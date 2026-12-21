#!/usr/bin/env python3
"""Deploy executor for the games monorepo.

Usage: python3 deploy.py <commit-sha>

Checks out the given commit, pulls each service's CI-built image for it
one at a time, then restarts the containers, but only if the commit is newer than what is currently deployed.  Invoked by
listener.py as a subprocess — updates to this file take effect on the
next deploy without restarting the listener service.

Exit codes: 0 = success or skipped, non-zero = failure.
"""

import logging
import os
import subprocess
import sys
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_DIR = SCRIPT_DIR.parent.parent
LOG_FILE = SCRIPT_DIR / 'deploy.log'
IMAGES = [
    'adversarial-taboo',
    'charades',
    'odes-for-cave-men',
    'yip-yap',
    'two-rooms-and-a-boom',
    'decrypto',
    'interference',
    'games-landing',
]
# Images are built in CI (.github/workflows/ci.yml) and pushed to GHCR tagged
# with the commit SHA; the Pi only pulls them. Building on the Pi took ~30 min
# and wore on its SD card. Pulls go one service at a time to keep I/O gentle.
IMAGE_REPO = 'ghcr.io/jearmoo/games-and-vibes'
PULL_TIMEOUT = 600  # seconds, per service pull attempt
PULL_ATTEMPTS = 2  # retry once: registry pulls occasionally flake (TLS timeouts)
UP_TIMEOUT = 600  # seconds, for `docker compose up -d` once images are built

# --- Logging (shared log file with listener) ---

logger = logging.getLogger('deploy.exec')
logger.setLevel(logging.INFO)

formatter = logging.Formatter('[%(asctime)s] %(message)s', datefmt='%Y-%m-%dT%H:%M:%S%z')

file_handler = RotatingFileHandler(LOG_FILE, maxBytes=5 * 1024 * 1024, backupCount=3)
file_handler.setFormatter(formatter)
logger.addHandler(file_handler)


# --- Helpers ---

def run_cmd(cmd: list[str], **kwargs) -> subprocess.CompletedProcess:
    """Run a command, log and print its output, return the result.

    A timeout is reported as exit code 124 (like coreutils `timeout`) rather
    than raised, so a hung build fails the deploy cleanly instead of crashing.
    """
    try:
        result = subprocess.run(
            cmd,
            cwd=kwargs.pop('cwd', REPO_DIR),
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            **kwargs,
        )
    except subprocess.TimeoutExpired as e:
        output = e.output.decode(errors='replace') if isinstance(e.output, bytes) else (e.output or '')
        result = subprocess.CompletedProcess(cmd, 124, stdout=output)
        log_and_print(f'Timed out after {e.timeout}s: {" ".join(cmd)}')
    if result.stdout:
        for line in result.stdout.strip().splitlines():
            logger.info('  %s', line)
            print(f'  {line}', flush=True)
    return result


def is_ancestor(older: str, newer: str) -> bool | None:
    """Return True if *older* is an ancestor of *newer*, or None on error."""
    result = run_cmd(['git', 'merge-base', '--is-ancestor', older, newer])
    if result.returncode == 128:
        logger.warning('is_ancestor: unknown commit(s) — older=%s newer=%s', older, newer)
        return None
    return result.returncode == 0


def get_deployed_sha() -> str | None:
    """Return the commit SHA baked into the first running container, or None."""
    for img in IMAGES:
        result = run_cmd([
            'docker', 'inspect', '--format',
            '{{index .Config.Labels "org.opencontainers.image.revision"}}',
            img,
        ])
        if result.returncode != 0:
            continue
        sha = result.stdout.strip()
        if not sha or sha == '<no value>':
            continue
        # Sanity check: a valid SHA is 40 hex characters
        if len(sha) == 40 and all(c in '0123456789abcdef' for c in sha):
            return sha
        logger.warning('Unexpected docker inspect output for %s: %s', img, sha[:80])
    return None


def log_and_print(msg: str) -> None:
    logger.info(msg)
    print(msg, flush=True)


# --- Main ---

def deploy(target_sha: str) -> int:
    """Deploy exactly *target_sha* if it is newer than what is running.

    Returns exit code (0 = success/skip, non-zero = failure).
    """
    log_and_print(f'Target commit: {target_sha}')

    deployed = get_deployed_sha()
    if deployed:
        log_and_print(f'Currently deployed: {deployed}')
        if target_sha == deployed:
            log_and_print('Already deployed. Skipping.')
            return 0
        ancestor = is_ancestor(target_sha, deployed)
        if ancestor is None:
            log_and_print('Cannot verify commit ancestry (unknown commits). Proceeding with deploy.')
        elif ancestor:
            log_and_print(
                f'Target {target_sha[:12]} is older than deployed {deployed[:12]}. Skipping.'
            )
            return 0
    else:
        log_and_print('No deployed commit found (first deploy or labels missing).')

    # Fetch then reset --hard rather than `git checkout`: the latter aborts on
    # dirty working-tree edits, *and* silently preserves them when the target
    # commit doesn't touch those files — letting uncommitted local changes
    # smuggle themselves into the build. Reset --hard makes the deploy
    # idempotent against whatever state the working tree happens to be in.
    log_and_print(f'Fetching origin...')
    result = run_cmd(['git', 'fetch', 'origin'])
    if result.returncode != 0:
        log_and_print(f'git fetch failed (exit {result.returncode})')
        return result.returncode

    log_and_print(f'Resetting to {target_sha}...')
    result = run_cmd(['git', 'reset', '--hard', target_sha])
    if result.returncode != 0:
        log_and_print(f'git reset --hard failed (exit {result.returncode})')
        return result.returncode

    # IMAGE_TAG selects the CI-built image for this commit in docker-compose.yml
    env = {**os.environ, 'GIT_COMMIT': target_sha, 'IMAGE_TAG': target_sha}
    code = pull_services(env)
    if code != 0:
        return code

    # Old containers keep serving until every image is pulled; only now swap.
    log_and_print('Starting containers...')
    result = run_cmd(['docker', 'compose', 'up', '-d', '--no-build'], env=env, timeout=UP_TIMEOUT)
    if result.returncode != 0:
        log_and_print(f'docker compose up failed (exit {result.returncode})')
        return result.returncode

    tag_as_latest(env, target_sha)
    remove_old_images(target_sha)
    log_and_print('Deploy complete.')
    return 0


def pull_services(env: dict[str, str]) -> int:
    """Pull every compose service's image for this commit, one at a time."""
    result = run_cmd(['docker', 'compose', 'config', '--services'], env=env)
    if result.returncode != 0:
        log_and_print(f'docker compose config failed (exit {result.returncode})')
        return result.returncode
    services = result.stdout.split()

    for service in services:
        for attempt in range(1, PULL_ATTEMPTS + 1):
            log_and_print(f'Pulling {service} (attempt {attempt}/{PULL_ATTEMPTS})...')
            started = time.monotonic()
            result = run_cmd(['docker', 'compose', 'pull', '--quiet', service], env=env, timeout=PULL_TIMEOUT)
            elapsed = time.monotonic() - started
            if result.returncode == 0:
                log_and_print(f'Pulled {service} in {elapsed:.0f}s')
                break
            log_and_print(f'Pull of {service} failed (exit {result.returncode}) after {elapsed:.0f}s')
        else:
            return result.returncode
    return 0


def tag_as_latest(env: dict[str, str], target_sha: str) -> None:
    """Tag the deployed images :latest locally.

    docker-compose.yml defaults IMAGE_TAG to latest, so a manual
    `docker compose up -d` then runs exactly what was deployed. Without a
    local :latest it would try to pull one, and if that pull failed Compose
    would fall back to building on the Pi.
    """
    result = run_cmd(['docker', 'compose', 'config', '--services'], env=env)
    if result.returncode != 0:
        return
    for service in result.stdout.split():
        run_cmd(['docker', 'tag', f'{IMAGE_REPO}/{service}:{target_sha}', f'{IMAGE_REPO}/{service}:latest'])


def remove_old_images(target_sha: str) -> None:
    """Untag previous commits' images so they don't pile up on disk.

    Keeps this commit's tags and the local :latest aliases of them.
    Failures are logged and ignored: a leftover image is harmless.
    """
    result = run_cmd([
        'docker', 'images', '--format', '{{.Repository}}:{{.Tag}}',
        '--filter', f'reference={IMAGE_REPO}/*',
    ])
    if result.returncode != 0:
        return
    old = [
        ref for ref in result.stdout.split()
        if not ref.endswith((f':{target_sha}', ':latest'))
    ]
    if old:
        log_and_print(f'Removing {len(old)} old image tag(s)...')
        run_cmd(['docker', 'rmi', *old])


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print(f'Usage: {sys.argv[0]} <commit-sha>', file=sys.stderr)
        sys.exit(2)
    sys.exit(deploy(sys.argv[1]))
