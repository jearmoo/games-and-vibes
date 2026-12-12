import type { BotMode } from './strategy.js';

/** What a seat event means for a bot: fail the run, stop quietly, or nothing. */
export type SeatLoss = 'fatal' | 'kicked' | null;

/**
 * `session:taken-over` always fails the run: another client is using this bot's name. A host kick is an ordinary
 * fill mode action (for example rebalancing teams), so only the kicked bot stops. Solo rooms have no human host, so
 * a kick there is a failure.
 */
export function seatLossFor({ event, mode }: { event: string; mode: BotMode }): SeatLoss {
  if (event === 'session:taken-over') return 'fatal';
  if (event !== 'room:kicked') return null;
  return mode === 'fill' ? 'kicked' : 'fatal';
}
