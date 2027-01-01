import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { InterferenceMode } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useMoreBelow } from '../more-below';
import { teamHex, teamName, useGameStore, useIsHost } from '../store';
import { WaveBehind } from '../waves/wave-lines';
import RoundSummary from './RoundSummary';
import SoloStandings from './SoloStandings';

export default function GameOverScreen({ game }: { game: InterferenceGameView }) {
  const { ref: moreRef, moreBelow } = useMoreBelow<HTMLDivElement>();
  const host = useIsHost();
  const { startGame, resetGame } = useGameStore.getState();
  const [showLastRound, setShowLastRound] = useState(false);
  const [confirmLobby, setConfirmLobby] = useState(false);
  const final = game.final!;
  const lastRoundRef = useRef<HTMLDivElement>(null);
  // It opens below the fold on a phone, so bring it up.
  useEffect(() => {
    if (showLastRound) lastRoundRef.current?.scrollIntoView({ block: 'start' });
  }, [showLastRound]);

  // The buttons are painted in the page colour, so a wave never runs under them when the result scrolls.
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col">
      <motion.div
        ref={moreRef}
        layoutScroll
        className={`pinned-list flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col ${moreBelow}`}
      >
        <div className="my-auto w-full max-w-xl mx-auto px-5 py-4 space-y-5">
          {game.mode === InterferenceMode.SOLO ? (
            <SoloResult game={game} />
          ) : game.mode !== InterferenceMode.TEAMS ? (
            <div className="text-center">
              <div className="text-mist mb-1">Final score</div>
              <div className="text-7xl font-light leading-none text-foam tabular-nums">
                {final.scores[0]}
                <span className="text-3xl text-mist">/{game.totalRounds}</span>
              </div>
              <div className="text-3xl font-light text-foam mt-3">{final.rating}</div>
            </div>
          ) : (
            <TeamStandings scores={final.scores} winners={final.winningTeams} />
          )}

          {game.result && (
            <div className="space-y-3">
              <button onClick={() => setShowLastRound((v) => !v)} className="tank-link w-full min-h-11 text-sm">
                <motion.span key={String(showLastRound)} {...fadeInMotion}>
                  {showLastRound ? 'Hide last round' : 'Show last round'}
                </motion.span>
              </button>
              <AnimatePresence>
                {showLastRound && (
                  <motion.div key="last-round" ref={lastRoundRef} {...fadeInMotion} exit={{ opacity: 0 }}>
                    <RoundSummary game={game} result={game.result} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </motion.div>

      <div className="relative z-10 shrink-0 bg-deep">
        <div className="w-full max-w-xs mx-auto px-5 pt-2 pb-4 space-y-3">
          {host ? (
            <>
              <button onClick={startGame} className="tank-btn tank-btn-solid w-full text-lg">
                Play again
              </button>
              <button onClick={() => setConfirmLobby(true)} className="tank-btn w-full">
                Back to lobby
              </button>
            </>
          ) : (
            <div className="text-center text-mist py-2">Waiting for the host.</div>
          )}
        </div>
      </div>

      {confirmLobby && (
        <ConfirmModal
          destructive
          title="Back to lobby?"
          message="Everyone leaves the final scores and returns to the lobby."
          confirmLabel="To lobby"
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
  const headline = names.length === 1 ? `${names[0]} wins!` : `Tie: ${names.join(' and ')}`;
  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-light text-foam text-center break-words">{headline}</h1>
      <SoloStandings standings={game.standings} winnerIds={winners} />
    </div>
  );
}

function TeamStandings({ scores, winners }: { scores: number[]; winners: number[] }) {
  const ranked = scores.map((score, team) => ({ score, team })).sort((a, b) => b.score - a.score);
  const headline =
    winners.length === 1 ? `${teamName(winners[0])} wins!` : `Tie: ${winners.map((t) => teamName(t)).join(' and ')}`;

  return (
    <div className="space-y-6">
      <h1
        className="text-4xl font-light text-foam text-center"
        style={winners.length === 1 ? { color: teamHex(winners[0]) } : undefined}
      >
        {headline}
      </h1>
      <div>
        {ranked.map(({ score, team }, i) => {
          const winner = winners.includes(team);
          return (
            <div
              key={team}
              className={`relative flex items-baseline justify-between gap-3 py-1.5 text-3xl ${winner ? 'font-semibold' : 'font-light'}`}
              style={{ color: teamHex(team) }}
            >
              {winner && <WaveBehind shape={teamName(team)} on tone="sun" />}
              <span className="relative flex items-baseline gap-2">
                <span className="text-mist text-sm font-normal w-5 tabular-nums">{i + 1}.</span>
                {teamName(team)}
              </span>
              <span className="relative tabular-nums">{score}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
