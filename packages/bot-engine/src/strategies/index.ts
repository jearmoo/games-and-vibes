import { withoutOptions, type BotStrategy, type StrategyFactory } from '../strategy.js';
import { yipYapStrategy } from './yip-yap.js';
import { createInterferenceStrategy, parseInterferenceOptions } from './interference.js';

/** Strategy factories keyed by game name. Add one line per game. */
export const strategies: Record<string, StrategyFactory> = {
  'yip-yap': withoutOptions(yipYapStrategy),
  interference: (options) => createInterferenceStrategy(parseInterferenceOptions(options)) as BotStrategy<unknown>,
};
