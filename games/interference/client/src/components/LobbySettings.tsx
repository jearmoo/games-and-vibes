import { useState } from 'react';
import { InterferenceMode, SETTINGS_BOUNDS, destructivesFor } from '@games/interference-shared';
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
  [InterferenceMode.SOLO]: 'Everyone for themselves, with secret destructive clue givers.',
};

function destructiveWord(count: number): string {
  return count === 1 ? 'destructive clue giver' : 'destructive clue givers';
}

const AUTHOR_OPTIONS: Option<number>[] = [
  { value: 0, label: 'Hidden' },
  { value: 1, label: 'Shown' },
];

/** A choice button. When it cannot be changed, the choice that is on stays at full strength and the others fade. */
function choiceClass(on: boolean): string {
  return `tank-btn min-h-11 py-2 text-sm ${on ? 'tank-btn-on disabled:opacity-100' : ''}`;
}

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
  // Every seated player, online or not: the server deals destructive clue givers from all of them (destructivesFor in shared).
  const players = useGameStore((s) => s.room?.players.length ?? 0);
  const teams = settings.mode === InterferenceMode.TEAMS;
  const solo = settings.mode === InterferenceMode.SOLO;
  const givers = Math.max(0, players - 1);
  const autoDestructives = destructivesFor({ givers, setting: 0 });
  const dealtDestructives = destructivesFor({ givers, setting: settings.destructiveCount });

  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const selectedCount = categories.filter((c) => settings.categories.includes(c.id)).length;

  const toggleCategory = (id: string) => {
    const selected = settings.categories.includes(id);
    if (selected && settings.categories.length === 1) return;
    update({ categories: selected ? settings.categories.filter((c) => c !== id) : [...settings.categories, id] });
  };

  return (
    <div className="p-4 pb-0 space-y-3">
      <div className="flex items-baseline justify-between">
        <div className="text-mist text-sm">Settings</div>
        {!editable && <div className="text-mist text-xs">set by the host</div>}
      </div>

      <div className="flex gap-2">
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={!editable || midGame}
            aria-pressed={settings.mode === option.value}
            onClick={() => update({ mode: option.value })}
            className={`flex-1 px-2 ${choiceClass(settings.mode === option.value)}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="text-mist text-xs -mt-1">
        {midGame
          ? `${teams ? 'Mode and teams are' : 'Mode is'} fixed until the game ends. Changes start with the next timer or round.`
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
              label="Destructive"
              editable={editable}
              value={settings.destructiveCount}
              options={[
                { value: 0, label: `Auto (${autoDestructives})` },
                ...rangeOptions(SETTINGS_BOUNDS.destructiveCount),
              ]}
              onChange={(destructiveCount) => update({ destructiveCount })}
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
      {/* The menu already says how many. This is only for when the room is too small for the number picked. */}
      {solo && dealtDestructives < settings.destructiveCount && (
        <div className="text-mist text-xs" aria-live="polite">
          Only {dealtDestructives} {destructiveWord(dealtDestructives)} a round with {players} players: at least 2 clue
          givers are always constructive.
        </div>
      )}

      <div>
        <button
          type="button"
          aria-expanded={categoriesOpen}
          onClick={() => setCategoriesOpen((open) => !open)}
          className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm"
        >
          <span className="text-mist">
            Word categories: {selectedCount === categories.length ? 'all' : `${selectedCount} of`} {categories.length}
          </span>
          <span className="tank-link">{categoriesOpen ? 'Hide' : editable ? 'Change' : 'Show'}</span>
        </button>
        <div className={categoriesOpen ? 'flex flex-wrap gap-2 pt-1' : 'hidden'}>
          {categories.map((category) => {
            const selected = settings.categories.includes(category.id);
            return (
              <button
                key={category.id}
                type="button"
                disabled={!editable}
                aria-pressed={selected}
                onClick={() => toggleCategory(category.id)}
                className={`px-3 ${choiceClass(selected)}`}
              >
                {category.label}
                <span className="ml-1.5 text-xs font-normal text-mist">{category.count}</span>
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
      <span className="text-mist text-xs">{label}</span>
      {editable ? (
        <select
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value, 10))}
          className="tank-field min-h-11 px-3 py-2"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-foam text-sm py-2">{options.find((o) => o.value === value)?.label ?? value}</span>
      )}
    </label>
  );
}
