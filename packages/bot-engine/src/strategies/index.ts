import { withoutOptions, type BotStrategy, type StrategyFactory } from '../strategy.js';
import { castlefallStrategy } from './castlefall.js';
import { createInterferenceStrategy, parseInterferenceOptions } from './interference.js';

/** Strategy factories keyed by game name. Add one line per game. */
export const strategies: Record<string, StrategyFactory> = {
  castlefall: withoutOptions(castlefallStrategy),
  interference: (options) => createInterferenceStrategy(parseInterferenceOptions(options)) as BotStrategy<unknown>,
};
