import { InterferenceMode, SETTINGS_BOUNDS, saboteursFor } from '@games/interference-shared';
import type { InterferenceSettings, WordCategory } from '@games/interference-shared';
import { useGameStore } from '../store';
import { CLUE_TIMER_OPTIONS, GUESS_TIMER_OPTIONS } from '../constants';

interface Option<T> {
  value: T;
  label: string;
}

function timerLabel(seconds: number): string {
  if (seconds === 0) return 'No timer';
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} sec`;
}

function rangeOptions({ min, max }: { min: number; max: number }): Option<number>[] {
  return Array.from({ length: max - min + 1 }, (_, i) => ({ value: min + i, label: String(min + i) }));
}

const MODE_OPTIONS: Option<InterferenceSettings['mode']>[] = [
  { value: InterferenceMode.TOGETHER, label: 'Together' },
  { value: InterferenceMode.TEAMS, label: 'Teams' },
  { value: InterferenceMode.SOLO, label: 'Solo' },
];

const MODE_DESCRIPTIONS: Record<InterferenceSettings['mode'], string> = {
  [InterferenceMode.TOGETHER]: 'Everyone on one side, one shared score.',
  [InterferenceMode.TEAMS]: 'Teams take turns. Opponents may cancel or mislead.',
  [InterferenceMode.SOLO]: 'Every player for themselves. Secret saboteurs hide among the clue givers.',
};

function saboteurWord(count: number): string {
  return count === 1 ? 'saboteur' : 'saboteurs';
}

const AUTHOR_OPTIONS: Option<number>[] = [
  { value: 0, label: 'Hidden' },
  { value: 1, label: 'Shown' },
];

const CHIP_ACTIVE = 'bg-amber-500/20 text-amber-400 border-amber-500/30';
const CHIP_IDLE = 'bg-surface-raised text-gray-500 border-white/5';

export default function LobbySettings({
  settings,
  categories,
  editable,
  midGame = false,
}: {
  settings: InterferenceSettings;
  categories: WordCategory[];
  editable: boolean;
  /** Mode and team count are fixed once a game starts. */
  midGame?: boolean;
}) {
  const update = useGameStore((s) => s.updateSettings);
  // Every seated player, online or not: the server deals saboteurs from all of them (saboteursFor in shared).
  const players = useGameStore((s) => s.room?.players.length ?? 0);
  const teams = settings.mode === InterferenceMode.TEAMS;
  const solo = settings.mode === InterferenceMode.SOLO;
  const givers = Math.max(0, players - 1);
  const autoSaboteurs = saboteursFor({ givers, setting: 0 });
  const dealtSaboteurs = saboteursFor({ givers, setting: settings.saboteurCount });

  const toggleCategory = (id: string) => {
    const selected = settings.categories.includes(id);
    if (selected && settings.categories.length === 1) return;
    update({ categories: selected ? settings.categories.filter((c) => c !== id) : [...settings.categories, id] });
  };

  return (
    <div className="glass-card rounded-2xl border border-white/10 p-4 space-y-4">
      <div className="flex items-baseline justify-between">
        <div className="text-gray-400 text-xs tracking-widest uppercase">Settings</div>
        {!editable && <div className="text-gray-500 text-[10px] tracking-wider">set by the host</div>}
      </div>

      <div className="flex gap-2">
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={!editable || midGame}
            aria-pressed={settings.mode === option.value}
            onClick={() => update({ mode: option.value })}
            className={`flex-1 min-h-11 py-2 rounded-lg text-sm font-display tracking-wider border transition-all ${
              settings.mode === option.value ? CHIP_ACTIVE : CHIP_IDLE
            } ${editable && !midGame ? 'hover:text-white' : 'cursor-default'} ${
              midGame && settings.mode !== option.value ? 'opacity-40' : ''
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="text-gray-400 text-xs -mt-2">
        {midGame
          ? `${teams ? 'Mode and number of teams are' : 'Mode is'} fixed until the game ends. Timers change the next time they start${solo ? ', saboteurs' : ''} and words next round.`
          : MODE_DESCRIPTIONS[settings.mode]}
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        {teams && (
          <SettingSelect
            label="Teams"
            editable={editable && !midGame}
            value={settings.teamCount}
            options={rangeOptions(SETTINGS_BOUNDS.teamCount)}
            onChange={(teamCount) => update({ teamCount })}
          />
        )}
        {solo && (
          <>
            <SettingSelect
              label="Turns each"
              editable={editable}
              value={settings.turnsPerPlayer}
              options={rangeOptions(SETTINGS_BOUNDS.turnsPerPlayer)}
              onChange={(turnsPerPlayer) => update({ turnsPerPlayer })}
            />
            <SettingSelect
              label="Saboteurs"
              editable={editable}
              value={settings.saboteurCount}
              options={[{ value: 0, label: `Auto (${autoSaboteurs})` }, ...rangeOptions(SETTINGS_BOUNDS.saboteurCount)]}
              onChange={(saboteurCount) => update({ saboteurCount })}
            />
          </>
        )}
        {teams && (
          <SettingSelect
            label="Turns per team"
            editable={editable}
            value={settings.turnsPerTeam}
            options={rangeOptions(SETTINGS_BOUNDS.turnsPerTeam)}
            onChange={(turnsPerTeam) => update({ turnsPerTeam })}
          />
        )}
        {!teams && !solo && (
          <SettingSelect
            label="Rounds"
            editable={editable}
            value={settings.rounds}
            options={rangeOptions(SETTINGS_BOUNDS.rounds)}
            onChange={(rounds) => update({ rounds })}
          />
        )}
        <SettingSelect
          label="Clue timer"
          editable={editable}
          value={settings.clueTimerSeconds}
          options={CLUE_TIMER_OPTIONS.map((value) => ({ value, label: timerLabel(value) }))}
          onChange={(clueTimerSeconds) => update({ clueTimerSeconds })}
        />
        <SettingSelect
          label="Guess timer"
          editable={editable}
          value={settings.guessTimerSeconds}
          options={GUESS_TIMER_OPTIONS.map((value) => ({ value, label: timerLabel(value) }))}
          onChange={(guessTimerSeconds) => update({ guessTimerSeconds })}
        />
        <SettingSelect
          label="Clue authors"
          editable={editable}
          value={settings.showClueAuthors ? 1 : 0}
          options={AUTHOR_OPTIONS}
          onChange={(value) => update({ showClueAuthors: value === 1 })}
        />
      </div>
      {solo && (
        <div className="text-gray-500 text-xs -mt-2" aria-live="polite">
          {settings.saboteurCount === 0
            ? `Auto: ${autoSaboteurs} ${saboteurWord(autoSaboteurs)} a round with ${players} players`
            : dealtSaboteurs < settings.saboteurCount
              ? `Only ${dealtSaboteurs} ${saboteurWord(dealtSaboteurs)} a round with ${players} players`
              : `${dealtSaboteurs} ${saboteurWord(dealtSaboteurs)} each round`}
          . At least 2 clue givers are always honest.
        </div>
      )}

      <div>
        <div className="text-gray-400 text-xs mb-2">Word categories</div>
        <div className="flex flex-wrap gap-2">
          {categories.map((category) => {
            const selected = settings.categories.includes(category.id);
            return (
              <button
                key={category.id}
                type="button"
                disabled={!editable}
                aria-pressed={selected}
                onClick={() => toggleCategory(category.id)}
                className={`px-2.5 py-1 rounded-lg text-xs border transition-all ${selected ? CHIP_ACTIVE : CHIP_IDLE} ${
                  editable ? 'hover:text-white' : 'cursor-default'
                }`}
              >
                {category.label}
                <span className="ml-1.5 text-xs opacity-60">{category.count}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SettingSelect({
  label,
  editable,
  value,
  options,
  onChange,
}: {
  label: string;
  editable: boolean;
  value: number;
  options: Option<number>[];
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-gray-400 text-xs">{label}</span>
      {editable ? (
        <select
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value, 10))}
          className="bg-surface-raised text-white rounded-lg px-3 py-2 border border-white/10 w-full"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-white text-sm py-2">{options.find((o) => o.value === value)?.label ?? value}</span>
      )}
    </label>
  );
}
