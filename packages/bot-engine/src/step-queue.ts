import { describeAction, type BotAction } from './strategy.js';

/** One action a bot decided on in step mode, waiting for the user to release it. */
export interface HeldAction {
  id: number;
  /** Bot name, for printing. */
  owner: string;
  action: BotAction;
  label: string;
}

interface HeldEntry extends HeldAction {
  /** Epoch ms when the bot decided it, so a release still honors the action's minDelayMs (a server side hold). */
  heldAt: number;
  emit: () => void;
  /** Re-runs the owner's decide() on its latest state. False once the action's key is no longer wanted. */
  stillWanted: () => boolean;
  /** Lets the owner decide this key again later, after the held action was dropped. */
  forget: () => void;
}

export type ReleaseOutcome = 'released' | 'stale';

export interface ReleaseResult {
  held: HeldAction;
  outcome: ReleaseOutcome;
}

export type StepChange = { type: 'held'; held: HeldAction } | { type: 'obsolete'; held: HeldAction };

/** What a scheduler hands its held actions to. One per bot, bound to that bot's name and decide(). */
export interface ActionHolder {
  hold(input: { action: BotAction; emit: () => void; forget: () => void }): void;
  /** Drops everything this bot holds, for a reset or a stop. */
  cancel(): void;
}

function publicView({ id, owner, action, label }: HeldEntry): HeldAction {
  return { id, owner, action, label };
}

/**
 * Swarm wide FIFO of held actions for step mode. Bots hold instead of emitting, and the user releases the oldest N
 * or all of them. Every action is revalidated right before it is emitted, and prune() drops actions a state change
 * made obsolete while they waited.
 */
export class StepQueue {
  private entries: HeldEntry[] = [];
  private nextId = 1;
  private readonly staggerMs: number;
  private readonly onChange: (change: StepChange) => void;

  constructor({ staggerMs, onChange }: { staggerMs: number; onChange: (change: StepChange) => void }) {
    this.staggerMs = staggerMs;
    this.onChange = onChange;
  }

  holderFor({ owner, stillWanted }: { owner: string; stillWanted: (action: BotAction) => boolean }): ActionHolder {
    return {
      hold: ({ action, emit, forget }) => {
        const entry: HeldEntry = {
          id: this.nextId++,
          owner,
          action,
          label: describeAction(action),
          heldAt: Date.now(),
          emit,
          forget,
          stillWanted: () => stillWanted(action),
        };
        this.entries.push(entry);
        this.onChange({ type: 'held', held: publicView(entry) });
      },
      cancel: () => {
        this.entries = this.entries.filter((entry) => entry.owner !== owner);
      },
    };
  }

  get pending(): HeldAction[] {
    return this.entries.map(publicView);
  }

  /** Drops held actions their bot no longer wants. Call after every state change. */
  prune(): HeldAction[] {
    const obsolete = this.entries.filter((entry) => !entry.stillWanted());
    if (obsolete.length === 0) return [];
    this.entries = this.entries.filter((entry) => !obsolete.includes(entry));
    for (const entry of obsolete) {
      entry.forget();
      this.onChange({ type: 'obsolete', held: publicView(entry) });
    }
    return obsolete.map(publicView);
  }

  /**
   * Emits the oldest `count` held actions, or all of them when count is null, oldest first and staggerMs apart so
   * the server sees them in a stable order. An action released before its minDelayMs has passed waits out the rest
   * first, so the server does not ignore it (a Next during the result hold would otherwise be lost). An action no
   * longer wanted at its turn is dropped as stale.
   */
  async release({ count }: { count: number | null }): Promise<ReleaseResult[]> {
    const batch = this.entries.slice(0, count ?? this.entries.length);
    this.entries = this.entries.slice(batch.length);
    const results: ReleaseResult[] = [];
    for (const [index, entry] of batch.entries()) {
      if (index > 0 && this.staggerMs > 0) await new Promise((wake) => setTimeout(wake, this.staggerMs));
      const earlyMs = entry.heldAt + (entry.action.minDelayMs ?? 0) - Date.now();
      if (earlyMs > 0) await new Promise((wake) => setTimeout(wake, earlyMs));
      if (!entry.stillWanted()) {
        entry.forget();
        results.push({ held: publicView(entry), outcome: 'stale' });
        continue;
      }
      entry.emit();
      results.push({ held: publicView(entry), outcome: 'released' });
    }
    return results;
  }
}
