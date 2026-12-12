import { pickStepSession, readStepSessions, releaseLines, requestRelease, statusLine } from './step-control.js';
import { STEP_NEXT_USAGE, parseStepNextArgs } from './step-next-args.js';

/** `pnpm run bots:next`: releases held actions of a running `pnpm run bots -- --step` session. */
async function main(): Promise<void> {
  const { count, roomCode } = parseStepNextArgs(process.argv.slice(2));
  const session = pickStepSession({ sessions: readStepSessions(), roomCode });
  const response = await requestRelease({ session, count });
  for (const line of releaseLines(response)) process.stdout.write(`${line}\n`);
  if (response.results.length > 0) process.stdout.write(`${statusLine(response.pending)}\n`);
}

main().catch((error: Error) => {
  console.error(`[bots:next] ${error.message}\n\n${STEP_NEXT_USAGE}`);
  process.exit(1);
});
