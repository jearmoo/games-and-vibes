import { useState } from 'react';
import { ConfirmModal, slideUpMotion } from '@games/client-core';
import { useGameStore, useTeamPlayers, useMyPlayer, useMyRole, useTeamName } from '../store';
import { socket } from '../socket';
import HistoryPanel from './HistoryPanel';
import { HelpButton } from './HelpModal';
import LeaveRoomButton from './LeaveRoomButton';
import { motion } from 'motion/react';

const ROLE_LABELS: Record<string, string> = {
  'clue-giver': 'Clue-Giver',
  guesser: 'Guesser',
  'taboo-master': 'Taboo Master',
  'taboo-watcher': 'Watcher',
};

const PHASE_LABELS: Record<string, string> = {
  PARALLEL_SETUP: 'Setup',
  CLUING_A: 'Cluing',
  CLUING_B: 'Cluing',
  REVIEW_A: 'Review',
  REVIEW_B: 'Review',
  ROUND_RESULT: 'Results',
  GAME_OVER: 'Final',
};

/**
 * One header row during play: scores, who you are, round and phase, help. Tapping your name opens the sheet with
 * full team names, rosters, host controls, round history and Leave.
 */
export default function ScoreBoard() {
  const [expanded, setExpanded] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const scores = useGameStore((s) => s.scores);
  const round = useGameStore((s) => s.round);
  const settings = useGameStore((s) => s.settings);
  const phase = useGameStore((s) => s.phase);
  const cluingTeam = useGameStore((s) => s.cluingTeam);
  const tabooMasters = useGameStore((s) => s.tabooMasters);
  const hostId = useGameStore((s) => s.hostId);
  const roundHistory = useGameStore((s) => s.roundHistory);
  const teamA = useTeamPlayers('A');
  const teamB = useTeamPlayers('B');
  const me = useMyPlayer();
  const myRole = useMyRole();

  const teamColor = me?.team === 'A' ? 'text-team-a-glow' : me?.team === 'B' ? 'text-team-b-glow' : 'text-gray-300';
  const roundLabel = settings.rounds === null ? `R${round}` : `R${round}/${settings.rounds}`;
  const dimA = cluingTeam && cluingTeam !== 'A' ? 'opacity-50' : '';
  const dimB = cluingTeam && cluingTeam !== 'B' ? 'opacity-50' : '';

  return (
    <div className="relative z-30 bg-surface-card border-b border-white/5">
      <div className="flex items-center gap-2 px-3 h-12">
        <div className="flex items-center gap-1.5 shrink-0 font-display text-lg tabular-nums" aria-label="Scores">
          <span className={`text-team-a-glow ${dimA}`}>{scores.A}</span>
          <span className="text-gray-600 text-xs">:</span>
          <span className={`text-team-b-glow ${dimB}`}>{scores.B}</span>
        </div>

        <button
          data-testid="scoreboard-menu-button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          aria-label="Players and menu"
          className="flex-1 min-w-0 h-10 flex items-center justify-center gap-1 rounded-lg px-1 text-sm hover:bg-white/5 transition-colors"
        >
          <span className={`font-semibold truncate ${teamColor}`}>{me?.name}</span>
          {myRole && <span className="text-gray-500 shrink-0">&middot;</span>}
          {myRole && <span className="text-accent font-medium shrink-0">{ROLE_LABELS[myRole] ?? myRole}</span>}
          <svg
            className={`w-3 h-3 shrink-0 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`}
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path
              fillRule="evenodd"
              d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
        </button>

        <div className="shrink-0 text-right leading-tight">
          <div className="text-[11px] text-gray-300 font-medium">{phase ? PHASE_LABELS[phase] : ''}</div>
          <div className="text-[11px] text-gray-500 tabular-nums">{roundLabel}</div>
        </div>

        <HelpButton className="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg text-sm text-gray-400 hover:text-accent hover:bg-white/5 transition-colors font-semibold" />
      </div>

      {expanded && (
        <>
          <button
            aria-label="Close menu"
            className="fixed inset-0 top-12 bg-black/50 cursor-default"
            onClick={() => setExpanded(false)}
          />
          <motion.div
            {...slideUpMotion}
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto bg-surface-card border-b border-white/10 shadow-2xl px-3 pt-3 pb-4 space-y-3"
          >
            <div className="flex gap-3">
              <RosterColumn
                team="A"
                score={scores.A}
                players={teamA}
                myId={me?.id ?? null}
                tabooMasterId={tabooMasters.A}
                hostId={hostId}
                phase={phase}
              />
              <RosterColumn
                team="B"
                score={scores.B}
                players={teamB}
                myId={me?.id ?? null}
                tabooMasterId={tabooMasters.B}
                hostId={hostId}
                phase={phase}
              />
            </div>
            <div className="flex gap-3">
              {roundHistory.length > 0 && (
                <button
                  onClick={() => {
                    setExpanded(false);
                    setHistoryOpen(true);
                  }}
                  className="flex-1 min-h-11 rounded-xl bg-surface-raised border border-white/5 text-sm text-gray-300 hover:text-white transition-colors"
                >
                  Round History
                </button>
              )}
              <LeaveRoomButton className="flex-1 min-h-11 rounded-xl bg-surface-raised border border-white/5 text-sm text-gray-300 hover:text-team-b-glow transition-colors" />
            </div>
          </motion.div>
        </>
      )}

      {historyOpen && <HistoryPanel onClose={() => setHistoryOpen(false)} />}
    </div>
  );
}

function RosterColumn({
  team,
  score,
  players,
  myId,
  tabooMasterId,
  hostId,
  phase,
}: {
  team: 'A' | 'B';
  score: number;
  players: Array<{ id: string; name: string; connected: boolean }>;
  myId: string | null;
  tabooMasterId: string | null;
  hostId: string | null;
  phase: string | null;
}) {
  const borderColor = team === 'A' ? 'border-team-a/20' : 'border-team-b/20';
  const textColor = team === 'A' ? 'text-team-a-glow' : 'text-team-b-glow';
  const teamName = useTeamName(team);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const amHost = myId === hostId;

  return (
    <div className={`flex-1 min-w-0 rounded-xl border ${borderColor} bg-surface/50 p-2`}>
      <div className={`flex items-baseline justify-between gap-2 mb-1 px-1 font-display text-sm ${textColor}`}>
        <span className="truncate">{teamName}</span>
        <span className="tabular-nums shrink-0">{score}</span>
      </div>
      {players.map((p) => {
        const isTM = p.id === tabooMasterId;
        const isHost = p.id === hostId;

        return (
          <div
            key={p.id}
            className={`flex items-center justify-between px-2 py-1 text-xs rounded-lg ${
              p.id === myId ? `${textColor} font-semibold` : 'text-gray-300'
            }`}
          >
            <span className="min-w-0 truncate">
              {p.name}
              {isTM && <span className="text-accent text-[9px] ml-1">TM</span>}
              {isHost && <span className="text-indigo-400 text-[9px] ml-1">H</span>}
            </span>
            <span className="flex items-center gap-1 shrink-0">
              {amHost &&
                !isTM &&
                p.connected &&
                (!phase || phase === 'LOBBY' || phase === 'PARALLEL_SETUP' || phase === 'ROUND_RESULT') && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      socket.emit('taboo-master:set', { team, masterId: p.id });
                    }}
                    className="text-[9px] text-gray-500 hover:text-accent transition-colors"
                  >
                    Set TM
                  </button>
                )}
              {amHost && !isHost && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmKickId(p.id);
                  }}
                  className="text-[9px] text-gray-500 hover:text-red-400 transition-colors"
                  title="Kick"
                >
                  &times;
                </button>
              )}
            </span>
          </div>
        );
      })}

      {confirmKickId && (
        <ConfirmModal
          destructive
          title={`Kick ${players.find((p) => p.id === confirmKickId)?.name ?? 'player'}?`}
          message={
            phase === 'GAME_OVER'
              ? "They'll be removed from the room."
              : "They'll be removed and can rejoin only once the room is back in the lobby."
          }
          confirmLabel="Kick"
          cancelLabel="Cancel"
          onConfirm={() => {
            socket.emit('player:kick', { targetId: confirmKickId });
            setConfirmKickId(null);
          }}
          onCancel={() => setConfirmKickId(null)}
        />
      )}
    </div>
  );
}
