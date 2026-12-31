import { useState } from 'react';
import { motion } from 'motion/react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { YipYapEvent, readyMajority, type FullReveal, type TeamId } from '@games/yip-yap-shared';
import { useAction, useGameStore, useIsHost, useOnline } from '../store';
import BottomBar from './BottomBar';
import LeaveGameButton from './LeaveGameButton';

const label = 'text-gray-400 text-[10px] tracking-[0.3em] uppercase';

function signed(points: number): string {
  return points > 0 ? `+${points}` : `${points}`;
}

function headline(reveal: FullReveal, nameOf: (id: string) => string): { title: string; detail: string } {
  if (reveal.shortTeam) {
    const winner = reveal.teamWords[reveal.shortTeam === 1 ? 2 : 1].toUpperCase();
    const loser = reveal.teamWords[reveal.shortTeam].toUpperCase();
    return { title: `${winner} team wins`, detail: `${loser} team has too few players left in to clap.` };
  }
  if (reveal.wordGuess) {
    const { clapperId, team, word, right } = reveal.wordGuess;
    const theirWord = reveal.teamWords[team === 1 ? 2 : 1].toUpperCase();
    return right
      ? { title: `${nameOf(clapperId)} named ${theirWord}`, detail: "That was the other team's word." }
      : {
          title: `${nameOf(clapperId)} guessed wrong`,
          detail: `They said ${word.toUpperCase()}. The other team's word was ${theirWord}.`,
        };
  }
  const rightClap = reveal.claps.find((c) => c.right);
  if (reveal.outcome === 'all-out' || !rightClap || !reveal.clapperTeam) {
    return { title: 'Everyone clapped wrong', detail: 'Nobody found their team this round.' };
  }
  const clapperWord = reveal.teamWords[reveal.clapperTeam].toUpperCase();
  const guessingWord = reveal.teamWords[reveal.clapperTeam === 1 ? 2 : 1].toUpperCase();
  const clapper = nameOf(rightClap.clapperId);
  if (reveal.outcome === 'word-stolen') {
    return {
      title: `${guessingWord} team stole the word`,
      detail: `${clapper} clapped right, then ${guessingWord} team named ${clapperWord}.`,
    };
  }
  return {
    title: `${clapperWord} team kept their word`,
    detail: reveal.guessedWord
      ? `${clapper} clapped right. ${guessingWord} team guessed ${reveal.guessedWord.toUpperCase()}.`
      : `${clapper} clapped right. ${guessingWord} team ran out of time.`,
  };
}

export default function GameOverScreen() {
  const reveal = useGameStore((s) => s.reveal);
  const myId = useGameStore((s) => s.playerId);
  const roster = useGameStore((s) => s.room?.players ?? []);
  const readyIds = useGameStore((s) => s.readyIds);
  const host = useIsHost();
  const online = useOnline();
  const { pending, run } = useAction();
  const [confirmingLobby, setConfirmingLobby] = useState(false);

  if (!reveal || !myId) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-500 font-display tracking-wider">
        Loading result...
      </div>
    );
  }

  const nameOf = (id: string) =>
    reveal.players.find((p) => p.id === id)?.name ?? roster.find((p) => p.id === id)?.name ?? 'Someone';
  const { title, detail } = headline(reveal, nameOf);
  const linesFor = (id: string) => reveal.scoreLines.filter((l) => l.playerId === id);
  const deltaFor = (id: string) => linesFor(id).reduce((sum, l) => sum + l.points, 0);
  const myTeam = reveal.players.find((p) => p.id === myId)?.team;
  const { wordGuess } = reveal;
  const clapperIds = new Set([...reveal.claps, ...(wordGuess ? [wordGuess] : [])].map((c) => c.clapperId));

  const connected = roster.filter((p) => p.connected);
  const readyNames = connected.filter((p) => readyIds.includes(p.id)).map((p) => p.name);
  const needed = readyMajority(connected.length);
  const amReady = readyIds.includes(myId);

  const teamCard = (team: TeamId) => {
    const members = reveal.players.filter((p) => p.team === team).sort((a, b) => deltaFor(b.id) - deltaFor(a.id));
    return (
      <div key={team} className="glass-card rounded-2xl border border-white/10 p-3">
        <div className={label}>{team === myTeam ? 'Your team' : 'Their team'}</div>
        <div className="font-display text-xl tracking-wider text-castle-gold-bright break-words mb-2">
          {reveal.teamWords[team].toUpperCase()}
        </div>
        <div className="space-y-1.5">
          {members.map((p) => {
            const delta = deltaFor(p.id);
            return (
              <div
                key={p.id}
                className={`rounded-lg px-2 py-1.5 ${p.id === myId ? 'bg-castle-gold/15 ring-1 ring-castle-gold/50' : 'bg-white/5'}`}
              >
                <div className="flex items-center gap-2 text-sm text-white">
                  <span className="flex-1 truncate">
                    {p.name}
                    {p.id === myId && <span className="ml-1 text-[10px] text-gray-400">you</span>}
                    {clapperIds.has(p.id) && <span className="ml-1 text-[10px] text-castle-gold-bright">clapped</span>}
                  </span>
                  <span
                    className={`font-display text-sm ${delta > 0 ? 'text-emerald-300' : delta < 0 ? 'text-red-300' : 'text-gray-500'}`}
                  >
                    {signed(delta)}
                  </span>
                  <span className="min-w-[2.25rem] rounded bg-black/30 px-1.5 py-0.5 text-center font-display text-xs text-castle-gold-bright">
                    {p.points}
                  </span>
                </div>
                {linesFor(p.id).map((line, i) => (
                  <div key={i} className="text-[11px] text-gray-400 pl-1">
                    {signed(line.points)} {line.reason}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <motion.div {...fadeInMotion} className="flex-1 flex flex-col px-4 pt-4 gap-4 max-w-2xl mx-auto w-full">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div
            className="font-display text-2xl tracking-wider leading-tight castle-gold-text break-words"
            style={{ textShadow: '0 0 30px rgba(212, 168, 75, 0.35)' }}
          >
            {title}
          </div>
          <div className="text-gray-300 text-sm mt-1">{detail}</div>
        </div>
        <LeaveGameButton />
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{([1, 2] as const).map(teamCard)}</div>

      <section className="glass-card rounded-2xl border border-white/10 p-3">
        <div className={`${label} mb-1.5`}>Claps this round</div>
        {reveal.claps.length === 0 && !wordGuess ? (
          <div className="text-gray-500 text-sm">No claps.</div>
        ) : (
          <ol className="space-y-1 text-sm text-gray-200">
            {reveal.claps.map((c, i) => (
              <li key={i}>
                {i + 1}. {nameOf(c.clapperId)} picked {c.selectedIds.map(nameOf).join(', ')}:{' '}
                <span className={c.right ? 'text-emerald-300' : 'text-red-300'}>{c.right ? 'right' : 'wrong'}</span>
              </li>
            ))}
            {wordGuess && (
              <li>
                {reveal.claps.length + 1}. {nameOf(wordGuess.clapperId)} guessed the word {wordGuess.word}:{' '}
                <span className={wordGuess.right ? 'text-emerald-300' : 'text-red-300'}>
                  {wordGuess.right ? 'right' : 'wrong'}
                </span>
              </li>
            )}
          </ol>
        )}
      </section>

      <BottomBar>
        <div className="space-y-2">
          <div role="status" aria-live="polite" className="text-center text-xs text-gray-300">
            {readyNames.length} of {connected.length} ready, next round deals at {needed}
            {readyNames.length > 0 && <span className="text-gray-500">: {readyNames.join(', ')}</span>}
          </div>
          <div className="flex gap-2">
            {host && (
              <button
                type="button"
                onClick={() => setConfirmingLobby(true)}
                disabled={!online || !!pending}
                className="min-h-12 px-3 rounded-2xl border border-white/10 bg-surface-raised text-gray-300 text-sm disabled:opacity-40"
              >
                Lobby
              </button>
            )}
            <button
              type="button"
              aria-pressed={amReady}
              onClick={() => void run({ key: 'ready', event: YipYapEvent.SetReady, payload: { ready: !amReady } })}
              disabled={!online || !!pending}
              className={`flex-1 min-h-12 rounded-2xl font-display text-lg tracking-wider text-white transition-all active:scale-[0.97] disabled:opacity-40 ${
                amReady ? 'bg-emerald-700/60 border border-emerald-400/60' : 'btn-success'
              }`}
            >
              {!online
                ? 'Reconnecting...'
                : pending
                  ? 'Sending...'
                  : amReady
                    ? 'Ready. Tap to undo'
                    : 'Ready for next round'}
            </button>
          </div>
        </div>
      </BottomBar>

      {confirmingLobby && (
        <ConfirmModal
          destructive
          title="Back to the lobby?"
          message="This result closes for everyone and the room goes back to the lobby."
          confirmLabel="Lobby"
          onConfirm={() => {
            setConfirmingLobby(false);
            void run({ key: 'lobby', event: YipYapEvent.BackToLobby });
          }}
          onCancel={() => setConfirmingLobby(false)}
        />
      )}
    </motion.div>
  );
}
