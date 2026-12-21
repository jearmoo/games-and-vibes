# Deploy Scripts

Webhook-triggered deployment for the games monorepo. A Python HTTP server listens for POST requests and swaps in the CI-built Docker images when the git commit changes.

## How It Works

1. Push to `main` triggers GitHub Actions CI
2. CI's `docker` job builds every image on an arm64 runner and pushes it to GHCR as `ghcr.io/jearmoo/games-and-vibes/<service>:<sha>` (and `:latest`)
3. CI calls an n8n webhook workflow (handles auth)
4. n8n forwards the request to `localhost:9877`
5. `deploy.py` resets the checkout to that commit, then, if the running containers are older, pulls each service's `<sha>` image one at a time (`docker compose pull <service>`, retried once on failure), swaps containers with `docker compose up -d --no-build`, and untags previous commits' images

Nothing is built on the Pi: building there took ~30 minutes, overran the deploy timeout, once hung the machine, and wore on its SD card. The old containers keep serving until every image is pulled.

### Running containers by hand

After each deploy, `deploy.py` tags the deployed images `:latest` locally, and `docker-compose.yml` defaults `IMAGE_TAG` to `latest`. So on the Pi a plain `docker compose up -d` (e.g. after a reboot or config change) runs exactly what was last deployed, without pulling or building. Never run `docker compose up --build` on the Pi.

### Registry access

The GHCR packages are private, so the Pi's Docker is logged in to `ghcr.io` (credentials in `~/.docker/config.json`) with a GitHub token that has the `read:packages` scope. If pulls start failing with `denied` or `unauthorized`, refresh it:

```bash
gh auth refresh -h github.com -s read:packages
gh auth token | docker login ghcr.io -u jearmoo --password-stdin
```

### Smart Rebuild

Images are tagged with the git commit via Docker labels (`org.opencontainers.image.revision`), set in CI. If the running containers already match the current commit, or are newer, the deploy is skipped.

## Systemd Service

```bash
# Service name
sudo systemctl status games-deploy
sudo systemctl restart games-deploy

# View live logs (systemd journal)
journalctl -u games-deploy -f
```

## Log Files

Logs are written to `deploy.log` in this directory with automatic rotation:
- **Max size**: 5 MB per file
- **Backups**: 3 rotated files (`deploy.log.1`, `.2`, `.3`)
- **Total cap**: ~20 MB

All subprocess output (git pull, docker inspect, docker compose) is captured in the log.

## Manual Trigger

```bash
curl -X POST http://localhost:9877
```

## Files

| File | Purpose |
|------|---------|
| `deploy.py` | Webhook listener + deploy executor (single file) |
| `deploy.log` | Rotating deployment log |
| `CLAUDE.md` | Instructions for Claude Code |
