import { useState } from 'react';
import { ConfirmModal, fadeInMotion, scorePopMotion, slideUpMotion } from '@games/client-core';
import { useGameStore, useIsHost, useTeamName } from '../store';
import { socket } from '../socket';
import { motion } from 'motion/react';

export default function ScoringScreen() {
  const turnResults = useGameStore((s) => s.turnResults);
  const scores = useGameStore((s) => s.scores);
  const round = useGameStore((s) => s.round);
  const settings = useGameStore((s) => s.settings);
  const host = useIsHost();
  const teamAName = useTeamName('A');
  const teamBName = useTeamName('B');
  const [confirmingEndGame, setConfirmingEndGame] = useState(false);

  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col items-center justify-center p-6 gap-6">
      <h2 className="font-display text-2xl text-white tracking-wider">Round {round} Complete</h2>

      {/* Per-team turn results */}
      <div className="flex gap-4 w-full max-w-sm">
        <TurnResult team="A" result={turnResults.A} />
        <TurnResult team="B" result={turnResults.B} />
      </div>

      {/* Overall scores */}
      <motion.div {...scorePopMotion} className="flex gap-10 text-center">
        <div>
          <div className="text-team-a-glow font-display text-sm tracking-wider">{teamAName}</div>
          <div
            className="font-display text-4xl text-white mt-1"
            style={{ textShadow: '0 0 20px rgba(59, 130, 246, 0.3)' }}
          >
            {scores.A}
          </div>
        </div>
        <div className="text-gray-600 font-display text-2xl self-end mb-1">vs</div>
        <div>
          <div className="text-team-b-glow font-display text-sm tracking-wider">{teamBName}</div>
          <div
            className="font-display text-4xl text-white mt-1"
            style={{ textShadow: '0 0 20px rgba(239, 68, 68, 0.3)' }}
          >
            {scores.B}
          </div>
        </div>
      </motion.div>

      {/* The last round's review goes straight to GAME_OVER, so with a round limit another round always follows */}
      <div className="text-gray-400 text-xs tracking-wider uppercase">
        {settings.rounds === null ? `Round ${round} complete` : `Round ${round + 1} next`}
      </div>

      {/* Anyone can start the next round; only the host can end the game */}
      <div className="w-full max-w-xs space-y-3">
        <button
          data-testid="scoring-next-round-button"
          onClick={() => socket.emit('round:next')}
          className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider transition-all active:scale-[0.97]"
        >
          Next Round
        </button>
        {host && settings.rounds === null && (
          <button
            data-testid="scoring-end-game-button"
            onClick={() => setConfirmingEndGame(true)}
            className="w-full min-h-12 py-3 text-gray-400 hover:text-white transition-colors text-sm"
          >
            End Game
          </button>
        )}
      </div>
      {confirmingEndGame && (
        <ConfirmModal
          destructive
          title="End the game?"
          message="The game ends for everyone and the final scores are shown."
          confirmLabel="End Game"
          onConfirm={() => {
            socket.emit('game:end');
            setConfirmingEndGame(false);
          }}
          onCancel={() => setConfirmingEndGame(false)}
        />
      )}
    </motion.div>
  );
}

function TurnResult({
  team,
  result,
}: {
  team: 'A' | 'B';
  result: { correct: number; missed: number; buzzes: number; points: number } | null;
}) {
  const color = team === 'A' ? 'border-team-a/20' : 'border-team-b/20';
  const textColor = team === 'A' ? 'text-team-a-glow' : 'text-team-b-glow';
  const teamName = useTeamName(team);

  return (
    <motion.div {...slideUpMotion} className={`flex-1 glass-card rounded-xl p-3 border ${color}`}>
      <div className={`font-display text-sm tracking-wider mb-2 ${textColor}`}>{teamName}</div>
      {result ? (
        <div className="space-y-1 text-xs">
          <div className="flex justify-between">
            <span className="text-emerald-400">Correct</span>
            <span className="font-display text-emerald-400">+{result.correct * 3}</span>
          </div>
          {result.buzzes > 0 && (
            <div className="flex justify-between">
              <span className="text-team-b-glow">Buzzes</span>
              <span className="font-display text-team-b-glow">-{result.buzzes}</span>
            </div>
          )}
          <div className="border-t border-white/10 pt-1 flex justify-between">
            <span className="text-white font-medium">Turn</span>
            <span className="font-display text-white">
              {result.points >= 0 ? '+' : ''}
              {result.points}
            </span>
          </div>
        </div>
      ) : (
        <div className="text-gray-500 text-xs">—</div>
      )}
    </motion.div>
  );
}
