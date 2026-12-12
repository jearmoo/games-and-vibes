import { useState } from 'react';
import { InterferenceMode, RoundOutcome, VoidReason } from '@games/interference-shared';
import { motion } from 'motion/react';
import { ConfirmModal, scorePopMotion } from '@games/client-core';
import type { InterferenceGameView, RoundResult } from '@games/interference-shared';
import { teamHex, teamName, useGameStore } from '../store';
import ClueList from './ClueList';

const OUTCOME_COPY: Record<RoundOutcome, { title: string; tone: string }> = {
  [RoundOutcome.CORRECT]: { title: 'Got it', tone: 'text-emerald-400' },
  [RoundOutcome.WRONG]: { title: 'Not quite', tone: 'text-red-400' },
  [RoundOutcome.TIMEOUT]: { title: "Time's up", tone: 'text-gray-400' },
  [RoundOutcome.VOID]: { title: 'Round void', tone: 'text-amber-400' },
};

const VOID_COPY: Record<VoidReason, string> = {
  [VoidReason.GUESSER_REMOVED]: 'The guesser left the room, so this round does not count.',
  [VoidReason.NO_GUESSER]: 'Nobody was available to guess, so this round does not count.',
};

/** A guess that already ends a sentence ("The zookeeper.") gets no second full stop. */
const ENDS_SENTENCE = /[.!?]$/;

function guessLine({ result, guesserName }: { result: RoundResult; guesserName: string }): string {
  if (result.outcome === RoundOutcome.VOID) return VOID_COPY[result.voidReason!];
  if (result.outcome === RoundOutcome.TIMEOUT) return `Time ran out before ${guesserName} guessed.`;
  const guess = result.guess ?? '';
  return `${guesserName} guessed "${guess}"${ENDS_SENTENCE.test(guess) ? '' : '.'}`;
}

/** Names for everyone in the round, from the snapshot alone (a removed player shows by their clue). */
function namesFor({ game, result }: { game: InterferenceGameView; result: RoundResult }): Map<string, string> {
  const names = new Map<string, string>();
  for (const clue of result.clues) if (clue.authorId && clue.authorName) names.set(clue.authorId, clue.authorName);
  for (const p of game.participants) names.set(p.playerId, p.name);
  names.set(game.guesserId, game.guesserName);
  return names;
}

export default function RoundSummary({ game, result }: { game: InterferenceGameView; result: RoundResult }) {
  const copy = OUTCOME_COPY[result.outcome];
  const solo = game.mode === InterferenceMode.SOLO;
  return (
    <div className="space-y-4">
      <motion.div {...scorePopMotion} className="glass-card rounded-2xl p-6 border border-white/5 text-center">
        <div className={`font-display text-sm tracking-wider uppercase mb-1 ${copy.tone}`}>{copy.title}</div>
        <div className="font-display text-4xl text-white tracking-wider break-words">{result.word}</div>
        <div className="text-gray-400 text-sm mt-2">{guessLine({ result, guesserName: game.guesserName })}</div>
        {result.regradedByName !== null && (
          <div className="text-amber-400/90 text-xs mt-1">Changed by {result.regradedByName}</div>
        )}
        {game.canRegrade && <RegradeButton result={result} />}
        {solo ? <SoloDeltas game={game} result={result} /> : <ScoreDeltas game={game} deltas={result.scoreDeltas} />}
      </motion.div>
      {solo && <SaboteurReveal game={game} result={result} />}
      {result.clues.length > 0 && (
        <div aria-label="All clues">
          <div className="text-gray-500 text-[10px] uppercase tracking-wider text-center mb-2">
            All clues this round
          </div>
          <ClueList clues={result.clues} markDuplicates saboteurIds={result.saboteurIds} showRoles={solo} />
        </div>
      )}
    </div>
  );
}

/** Flips the automatic verdict for tables that count word forms differently. The server re scores the round. */
function RegradeButton({ result }: { result: RoundResult }) {
  const regrade = useGameStore((s) => s.regrade);
  const [confirming, setConfirming] = useState(false);
  const correct = result.outcome === RoundOutcome.WRONG;
  const target = correct ? 'Correct' : 'Wrong';
  return (
    <>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="mt-3 min-h-[44px] px-4 rounded-xl bg-surface-raised hover:bg-surface-hover border border-white/10 text-gray-200 text-sm transition-all active:scale-[0.97]"
      >
        Change to {target}
      </button>
      {confirming && (
        <ConfirmModal
          title={`Change to ${target}?`}
          message="Points for this round will be corrected for everyone."
          confirmLabel={`Change to ${target}`}
          onConfirm={() => {
            setConfirming(false);
            regrade({ correct });
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  );
}

function ScoreDeltas({ game, deltas }: { game: InterferenceGameView; deltas: number[] }) {
  if (game.mode !== InterferenceMode.TEAMS) {
    return deltas[0] > 0 ? (
      <div className="font-display text-2xl text-emerald-400 mt-3">+1</div>
    ) : (
      <div className="text-gray-500 text-xs mt-3">No point this round</div>
    );
  }
  const scored = deltas.map((delta, team) => ({ delta, team })).filter(({ delta }) => delta > 0);
  if (scored.length === 0) return <div className="text-gray-500 text-xs mt-3">No points this round</div>;
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-3">
      {scored.map(({ delta, team }) => (
        <span key={team} className="font-display text-sm tracking-wider" style={{ color: teamHex(team) }}>
          {teamName(team)} +{delta}
        </span>
      ))}
    </div>
  );
}

/** Every nonzero point this round, the viewer first. */
function SoloDeltas({ game, result }: { game: InterferenceGameView; result: RoundResult }) {
  const playerId = useGameStore((s) => s.playerId);
  const names = namesFor({ game, result });
  const scored = Object.entries(result.playerDeltas)
    .filter(([, delta]) => delta > 0)
    .sort(([a], [b]) => (a === playerId ? -1 : b === playerId ? 1 : 0));
  if (scored.length === 0) return <div className="text-gray-500 text-xs mt-3">No points this round</div>;
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-3" aria-label="Points this round">
      {scored.map(([id, delta]) => (
        <span
          key={id}
          className={`font-display text-sm tracking-wider ${id === playerId ? 'text-emerald-300' : 'text-emerald-400/80'}`}
        >
          {id === playerId ? 'You' : names.get(id)} +{delta}
        </span>
      ))}
    </div>
  );
}

function SaboteurReveal({ game, result }: { game: InterferenceGameView; result: RoundResult }) {
  const playerId = useGameStore((s) => s.playerId);
  const names = namesFor({ game, result });
  const wasGiver = game.participants.some((p) => p.playerId === playerId);
  const wasSaboteur = playerId !== null && result.saboteurIds.includes(playerId);
  const saboteurNames = result.saboteurIds.map((id) =>
    id === playerId ? 'You' : (names.get(id) ?? 'A player who left'),
  );
  return (
    <motion.div
      {...scorePopMotion}
      className="glass-card rounded-2xl px-4 py-3 border border-red-500/20 text-center space-y-1"
      aria-label="Saboteurs"
    >
      <div className="text-sm">
        {saboteurNames.length === 0 ? (
          <span className="text-gray-400">No saboteurs this round</span>
        ) : (
          <>
            <span className="text-red-400 font-semibold uppercase tracking-wider text-xs">Saboteurs: </span>
            <span className="text-white">{saboteurNames.join(', ')}</span>
          </>
        )}
      </div>
      {wasGiver && (
        <div className={`text-xs ${wasSaboteur ? 'text-red-300' : 'text-gray-400'}`}>
          {wasSaboteur ? 'You were a saboteur' : 'You were honest'}
        </div>
      )}
    </motion.div>
  );
}
