import { withoutOptions, type StrategyFactory } from '../strategy.js';
import { yipYapStrategy } from './yip-yap.js';

/** Strategy factories keyed by game name. Add one line per game. */
export const strategies: Record<string, StrategyFactory> = {
  'yip-yap': withoutOptions(yipYapStrategy),
};
