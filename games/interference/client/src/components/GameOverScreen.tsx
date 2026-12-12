import { useState } from 'react';
import { motion } from 'motion/react';
import { ConfirmModal, fadeInMotion, scorePopMotion } from '@games/client-core';
import { InterferenceMode } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { teamHex, teamName, useGameStore, useIsHost } from '../store';
import RoundSummary from './RoundSummary';
import PlayerRoster from './PlayerRoster';
import SoloStandings from './SoloStandings';

export default function GameOverScreen({ game }: { game: InterferenceGameView }) {
  const host = useIsHost();
  const { startGame, resetGame } = useGameStore.getState();
  const [showLastRound, setShowLastRound] = useState(false);
  const [confirmLobby, setConfirmLobby] = useState(false);
  const final = game.final!;

  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-6 gap-6 max-w-xl mx-auto w-full">
      <div className="pinned-list flex-1 min-h-0 overflow-auto space-y-6 flex flex-col">
        <div className="my-auto space-y-6">
          {game.mode === InterferenceMode.SOLO ? (
            <SoloResult game={game} />
          ) : game.mode !== InterferenceMode.TEAMS ? (
            <motion.div {...scorePopMotion} className="text-center">
              <div className="text-gray-500 text-xs tracking-wider uppercase mb-1">Final score</div>
              <div className="font-display text-5xl text-white">
                {final.scores[0]}
                <span className="text-2xl text-gray-500">/{game.totalRounds}</span>
              </div>
              <div className="font-display text-2xl text-amber-400 tracking-wider mt-2">{final.rating}</div>
            </motion.div>
          ) : (
            <TeamStandings scores={final.scores} winners={final.winningTeams} />
          )}

          <PlayerRoster allowKick={false} />

          {game.result && (
            <div className="space-y-3">
              <button
                onClick={() => setShowLastRound((v) => !v)}
                className="w-full py-2 text-gray-500 hover:text-white transition-colors text-sm"
              >
                {showLastRound ? 'Hide Last Round' : 'Show Last Round'}
              </button>
              {showLastRound && <RoundSummary game={game} result={game.result} />}
            </div>
          )}
        </div>
      </div>

      <div className="w-full max-w-xs mx-auto space-y-3">
        {host ? (
          <>
            <button
              onClick={startGame}
              className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider transition-all active:scale-[0.97]"
            >
              Play Again
            </button>
            <button
              onClick={() => setConfirmLobby(true)}
              className="w-full py-3 text-gray-500 hover:text-white transition-colors text-sm"
            >
              Back to Lobby
            </button>
          </>
        ) : (
          <div className="text-center text-gray-600 text-xs py-2">Waiting for host...</div>
        )}
      </div>

      {confirmLobby && (
        <ConfirmModal
          destructive
          title="Back to Lobby?"
          message="Everyone leaves the final scores and returns to the lobby."
          confirmLabel="To Lobby"
          onConfirm={() => {
            setConfirmLobby(false);
            resetGame();
          }}
          onCancel={() => setConfirmLobby(false)}
        />
      )}
    </motion.div>
  );
}

function SoloResult({ game }: { game: InterferenceGameView }) {
  const winners = game.final!.winnerIds;
  const names = winners.map((id) => game.standings.find((s) => s.playerId === id)?.name ?? '');
  const headline = names.length === 1 ? `${names[0]} Wins!` : `Tie: ${names.join(' and ')}`;
  return (
    <div className="space-y-6">
      <motion.h1
        {...scorePopMotion}
        className="font-display text-4xl text-white tracking-wider text-center break-words"
      >
        {headline}
      </motion.h1>
      <SoloStandings standings={game.standings} winnerIds={winners} />
    </div>
  );
}

function TeamStandings({ scores, winners }: { scores: number[]; winners: number[] }) {
  const ranked = scores.map((score, team) => ({ score, team })).sort((a, b) => b.score - a.score);
  const headline =
    winners.length === 1 ? `${teamName(winners[0])} Wins!` : `Tie: ${winners.map((t) => teamName(t)).join(' and ')}`;

  return (
    <div className="space-y-6">
      <motion.h1
        {...scorePopMotion}
        className="font-display text-4xl text-white tracking-wider text-center"
        style={winners.length === 1 ? { textShadow: `0 0 40px ${teamHex(winners[0])}66` } : undefined}
      >
        {headline}
      </motion.h1>
      <div className="space-y-1">
        {ranked.map(({ score, team }, i) => {
          const winner = winners.includes(team);
          return (
            <div
              key={team}
              className={`flex items-center justify-between glass-card rounded-lg px-3 py-2 border ${
                winner ? '' : 'border-white/5 opacity-70'
              }`}
              style={winner ? { borderColor: `${teamHex(team)}80` } : undefined}
            >
              <div className="flex items-center gap-2">
                <span className="text-gray-600 text-xs w-4">{i + 1}.</span>
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: teamHex(team) }} />
                <span className="text-white text-sm">{teamName(team)}</span>
              </div>
              <span className="font-display text-lg" style={{ color: teamHex(team) }}>
                {score}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
