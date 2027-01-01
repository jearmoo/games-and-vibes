import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import {
  YIP_YAP_POINTS,
  YipYapEvent,
  guessMajority,
  type YipYapPlayerDTO,
  type GuessingState,
  type PrivateRoundState,
  type PublicRoundState,
} from '@games/yip-yap-shared';
import { useAction, useGameStore, useIsHost, useOnline } from '../store';
import BottomBar from './BottomBar';
import LeaveGameButton from './LeaveGameButton';
import PlayersButton from './PlayersButton';

const WRONG_CLAP_LOSS = Math.abs(YIP_YAP_POINTS.wrongClapClapper);
const WORD_GUESS_GAIN = YIP_YAP_POINTS.wordGuessRightClapper;
const WORD_GUESS_LOSS = Math.abs(YIP_YAP_POINTS.wordGuessWrongClapper);

const label = 'text-gray-400 text-[10px] tracking-[0.3em] uppercase';
const primaryButton =
  'w-full min-h-12 py-3 rounded-2xl btn-primary text-white font-display text-lg tracking-wider active:scale-[0.97] transition-all disabled:opacity-40 disabled:active:scale-100';

function teammates(n: number): string {
  return `${n} ${n === 1 ? 'teammate' : 'teammates'}`;
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function useSecondsLeft(guessing: GuessingState | null): number | null {
  const endTime = guessing && guessing.timerSeconds > 0 ? guessing.startedAt + guessing.timerSeconds * 1000 : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endTime) return;
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [endTime]);
  if (!endTime) return null;
  return Math.max(0, Math.ceil((endTime - now) / 1000));
}

export default function RoundScreen() {
  const publicRound = useGameStore((s) => s.publicRound);
  const privateRound = useGameStore((s) => s.privateRound);
  const players = useGameStore((s) => s.room?.players ?? []);
  const roundsPlayed = useGameStore((s) => s.room?.roundsPlayed ?? 0);
  const myId = useGameStore((s) => s.playerId);

  if (!publicRound || !myId) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-500 font-display tracking-wider">
        Loading round...
      </div>
    );
  }
  // Keyed by the words, so a redeal starts with the new secret word hidden and no confirm left open
  return (
    <Round
      key={publicRound.words.join()}
      round={publicRound}
      secret={privateRound}
      players={players}
      roundNumber={roundsPlayed}
      myId={myId}
    />
  );
}

function Round({
  round,
  secret,
  players,
  roundNumber,
  myId,
}: {
  round: PublicRoundState;
  secret: PrivateRoundState | null;
  players: YipYapPlayerDTO[];
  roundNumber: number;
  myId: string;
}) {
  const online = useOnline();
  const { pending, run } = useAction();
  const [wordShown, setWordShown] = useState(false);
  const [confirming, setConfirming] = useState<'clap' | 'lockClap' | 'redeal' | null>(null);
  /** The word the clapper tapped, waiting on their confirm. Stays on this phone until then. */
  const [wordToGuess, setWordToGuess] = useState<string | null>(null);
  const isHost = useIsHost();

  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? 'Someone';
  const outIds = new Set(round.outIds);
  const amOut = outIds.has(myId);
  const { clap, guessing } = round;
  const amClapper = clap?.clapperId === myId;
  const amGuesser = !!guessing && !!secret && secret.team === guessing.team && !amOut;
  const needed = round.claimSize - 1;
  const inRound = players.filter((p) => p.inRound);
  const canPickTeam = inRound.filter((p) => p.id !== myId && !outIds.has(p.id)).length >= needed;
  const canTapWord = amGuesser || amClapper;
  const busy = !online || pending !== null;

  // The clapper picks from the table: bring it into view wherever they had scrolled to
  const tableRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (amClapper) tableRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [amClapper]);

  // A clap or guess that opens under an open confirm makes it moot
  useEffect(() => {
    if (clap || guessing) setConfirming((c) => (c === 'clap' ? null : c));
    if (!clap) {
      setConfirming((c) => (c === 'lockClap' ? null : c));
      setWordToGuess(null);
    }
  }, [clap, guessing]);

  const myPick = guessing?.picks[myId];

  const tapWord = (word: string) => {
    if (busy) return;
    if (amClapper) {
      // The tile looks like any other, so nobody looking over reads the word off it
      if (word === secret?.secretWord) {
        useGameStore.setState({ error: "That is your own word. Pick the other team's." });
        return;
      }
      setWordToGuess(word);
      return;
    }
    if (!amGuesser) return;
    if (myPick?.word === word && !myPick.locked) return;
    void run({ key: 'pick', event: YipYapEvent.PickWord, payload: { word } });
  };

  const toggleTeammate = (playerId: string) => {
    if (!amClapper || busy) return;
    void run({ key: 'toggle', event: YipYapEvent.ToggleTeammate, payload: { playerId } });
  };

  const pickers = (word: string) =>
    guessing
      ? Object.entries(guessing.picks)
          .filter(([, pick]) => pick.word === word)
          .map(([id, pick]) => ({ id, locked: pick.locked }))
      : [];

  const wordGrid = (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className={`${label}`}>
          {amClapper
            ? "Or tap the other team's word to guess it"
            : amGuesser
              ? 'Tap the word you think they have'
              : 'The 18 words'}
        </div>
        {isHost && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming('redeal')}
            className="min-h-11 shrink-0 text-gray-500 hover:text-white text-xs tracking-wider transition-colors px-3 border border-white/5 rounded-lg disabled:opacity-50"
          >
            New words
          </button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {round.words.map((word) => {
          const isMine = wordShown && word === secret?.secretWord;
          const isMyPick = myPick?.word === word;
          const wordPickers = pickers(word);
          const tone = isMyPick
            ? 'bg-castle-gold/25 border-castle-gold text-white'
            : isMine
              ? 'bg-castle-gold/10 border-castle-gold/50 text-castle-gold-bright'
              : 'bg-surface-raised border-white/5 text-gray-200';
          // A long unbroken word would split mid word on a 320px phone, so it gets smaller type instead.
          const longWord = word.split(' ').some((part) => part.length >= 10);
          return (
            <button
              key={word}
              type="button"
              disabled={!canTapWord || busy}
              onClick={() => tapWord(word)}
              aria-pressed={amGuesser ? isMyPick : undefined}
              className={`min-h-12 px-1.5 py-2 rounded-xl border text-center font-medium break-words transition-all disabled:cursor-default ${longWord ? 'text-xs' : 'text-sm'} ${tone} ${
                canTapWord ? 'active:scale-[0.97]' : ''
              }`}
            >
              {word}
              {wordPickers.length > 0 && (
                <span className="mt-1 flex flex-wrap justify-center gap-0.5">
                  {wordPickers.map((p) => (
                    <span
                      key={p.id}
                      className={`max-w-full truncate rounded px-1 text-[10px] leading-4 ${
                        p.locked
                          ? 'bg-castle-gold text-black font-semibold'
                          : 'border border-castle-gold/60 text-castle-gold-bright'
                      }`}
                    >
                      {p.locked ? '✓ ' : ''}
                      {nameOf(p.id)}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );

  const playerList = (
    <section ref={tableRef} className="scroll-mt-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className={label}>
          {amClapper ? `Pick ${teammates(needed)} (${clap.selectedIds.length} of ${needed})` : 'At the table'}
        </div>
        <PlayersButton className="min-h-11 shrink-0 text-gray-500 hover:text-white text-xs tracking-wider transition-colors px-3 border border-white/5 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {inRound.map((p) => {
          const isMe = p.id === myId;
          const selected = clap?.selectedIds.includes(p.id) ?? false;
          const isClapper = clap?.clapperId === p.id || guessing?.clapperId === p.id;
          const selectable = amClapper && !isMe && !outIds.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              disabled={!selectable || busy}
              onClick={() => toggleTeammate(p.id)}
              aria-pressed={selectable ? selected : undefined}
              className={`min-h-11 px-2.5 py-1.5 rounded-xl border text-left text-sm flex items-center gap-1.5 transition-all disabled:cursor-default ${
                selected
                  ? 'bg-castle-gold/25 border-castle-gold text-white'
                  : selectable
                    ? 'bg-surface-raised border-white/15 text-white active:scale-[0.97]'
                    : 'bg-white/5 border-transparent text-gray-300'
              }`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${p.connected ? 'bg-emerald-400' : 'bg-gray-600'}`} />
              <span className={`flex-1 truncate ${outIds.has(p.id) ? 'line-through text-gray-500' : ''}`}>
                {p.name}
              </span>
              {isMe && <span className="text-[10px] text-gray-500">you</span>}
              {isClapper && <span className="text-[10px] text-castle-gold-bright tracking-wider">CLAP</span>}
              {outIds.has(p.id) && <span className="text-[10px] text-red-300 tracking-wider">OUT</span>}
              {selected && <span className="text-castle-gold-bright">{'✓'}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <motion.div {...fadeInMotion} className="flex-1 flex flex-col px-4 pt-4 gap-4 max-w-3xl mx-auto w-full">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className={label}>Round {roundNumber}</div>
          <div className="text-gray-300 text-sm">A clap names {teammates(needed)} besides the clapper.</div>
        </div>
        <LeaveGameButton />
      </header>

      {secret ? (
        <button
          type="button"
          onClick={() => setWordShown((v) => !v)}
          className="glass-card min-h-12 rounded-2xl border border-castle-gold/30 px-4 py-3 text-center w-full active:scale-[0.99] transition-all"
        >
          <div className={label}>Your word</div>
          <div className="font-display text-3xl tracking-wider text-white break-words">
            {wordShown ? secret.secretWord : 'Tap to show'}
          </div>
          {wordShown && <div className={`${label} mt-1 text-gray-500`}>Tap to hide</div>}
        </button>
      ) : (
        <div className="glass-card rounded-2xl border border-white/10 px-4 py-3 text-center">
          <div className={label}>Watching</div>
          <div className="text-gray-200 text-sm">You joined mid round. You are dealt in next round.</div>
        </div>
      )}

      {/* While a clap is open the table comes first: that is where the picking happens */}
      {clap ? (
        <>
          {playerList}
          {wordGrid}
        </>
      ) : (
        <>
          {wordGrid}
          {playerList}
        </>
      )}

      <BottomBar>
        <ActionBar
          round={round}
          secret={secret}
          myId={myId}
          nameOf={nameOf}
          amOut={amOut}
          amClapper={amClapper}
          canPickTeam={canPickTeam}
          amGuesser={amGuesser}
          online={online}
          pending={pending}
          onClap={() => setConfirming('clap')}
          onLockClap={() => setConfirming('lockClap')}
          onLockGuess={() => void run({ key: 'lockGuess', event: YipYapEvent.LockGuess })}
        />
      </BottomBar>

      {confirming === 'clap' && (
        <ConfirmModal
          title="You clapped?"
          message={`Next you either pick ${teammates(needed)} you think share your word, or guess the other team's word. A wrong pick costs ${WRONG_CLAP_LOSS} points and puts you out, which can hand the other team the round. A word guess ends the round, right or wrong. This cannot be undone.`}
          confirmLabel="I clapped"
          onConfirm={() => {
            setConfirming(null);
            void run({ key: 'clap', event: YipYapEvent.Clap });
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
      {wordToGuess && amClapper && (
        <ConfirmModal
          title={`Guess ${wordToGuess}?`}
          message={`This ends the round, right or wrong. If it is the other team's word you gain ${WORD_GUESS_GAIN} points. If not, you lose ${WORD_GUESS_LOSS}.`}
          confirmLabel="Guess"
          onConfirm={() => {
            setWordToGuess(null);
            void run({ key: 'guessWord', event: YipYapEvent.ClapperGuessWord, payload: { word: wordToGuess } });
          }}
          onCancel={() => setWordToGuess(null)}
        />
      )}
      {confirming === 'redeal' && (
        <ConfirmModal
          destructive
          title="Get new words?"
          message="Everyone gets new words and new teams. This round does not count, and anyone who lost points for a wrong clap gets them back."
          confirmLabel="New words"
          onConfirm={() => {
            setConfirming(null);
            void run({ key: 'redeal', event: YipYapEvent.RedealRound });
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
      {confirming === 'lockClap' && clap && (
        <ConfirmModal
          title={`Lock in ${listNames(clap.selectedIds.map(nameOf))}?`}
          message={`If they all share your word, the other team gets one chance to name it. If not, you lose ${WRONG_CLAP_LOSS} points and are out, which can hand the other team the round.`}
          confirmLabel="Lock in"
          onConfirm={() => {
            setConfirming(null);
            void run({ key: 'lockClap', event: YipYapEvent.LockClap });
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </motion.div>
  );
}

function ActionBar({
  round,
  secret,
  myId,
  nameOf,
  amOut,
  amClapper,
  canPickTeam,
  amGuesser,
  online,
  pending,
  onClap,
  onLockClap,
  onLockGuess,
}: {
  round: PublicRoundState;
  secret: PrivateRoundState | null;
  myId: string;
  nameOf: (id: string) => string;
  amOut: boolean;
  amClapper: boolean;
  canPickTeam: boolean;
  amGuesser: boolean;
  online: boolean;
  pending: string | null;
  onClap: () => void;
  onLockClap: () => void;
  onLockGuess: () => void;
}) {
  const { clap, guessing } = round;
  const needed = round.claimSize - 1;
  const secondsLeft = useSecondsLeft(guessing);
  const lastClap = round.claps[round.claps.length - 1];
  const busyLabel = !online ? 'Reconnecting...' : pending ? 'Sending...' : null;

  const status = (text: string, tone = 'text-gray-200') => (
    <div role="status" aria-live="polite" className={`text-center text-sm font-medium ${tone}`}>
      {text}
    </div>
  );

  if (guessing) {
    const myPick = guessing.picks[myId];
    const majority = guessMajority(guessing.eligibleCount);
    const lockedCounts = new Map<string, number>();
    for (const pick of Object.values(guessing.picks)) {
      if (pick.locked) lockedCounts.set(pick.word, (lockedCounts.get(pick.word) ?? 0) + 1);
    }
    const bestLocked = Math.max(0, ...lockedCounts.values());
    const onGuessingTeam = !!secret && secret.team === guessing.team;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-castle-gold-bright text-xs tracking-wider">{nameOf(guessing.clapperId)} was right</div>
            <div className="font-display text-lg tracking-wider text-white break-words leading-tight">
              {guessing.teamWord.toUpperCase()} team is guessing
            </div>
          </div>
          {secondsLeft !== null && (
            <div
              className={`font-display text-3xl tabular-nums shrink-0 ${secondsLeft <= 10 ? 'text-red-400' : 'text-white'}`}
              aria-label={`${secondsLeft} seconds left`}
            >
              {secondsLeft}
            </div>
          )}
        </div>
        {amGuesser ? (
          <>
            <div className="text-center text-xs text-gray-300">
              {bestLocked} of {majority} needed locked on one word
            </div>
            <button
              type="button"
              onClick={onLockGuess}
              disabled={!online || !!pending || !myPick || myPick.locked}
              className={primaryButton}
            >
              {busyLabel ??
                (!myPick ? 'Tap a word above' : myPick.locked ? `Locked: ${myPick.word}` : `Lock in ${myPick.word}`)}
            </button>
          </>
        ) : (
          status(
            onGuessingTeam && amOut
              ? 'You are out, so you cannot guess. Your team still can.'
              : `They need ${majority} locked on one word. Your word is safe if they miss.`,
            'text-gray-300',
          )
        )}
      </div>
    );
  }

  if (clap) {
    const picked = clap.selectedIds.map(nameOf);
    if (amClapper && !canPickTeam) {
      return status("Too few players are left to pick. Tap the other team's word to guess it.");
    }
    if (amClapper) {
      const ready = clap.selectedIds.length === needed;
      return (
        <div className="space-y-2">
          {status(
            ready
              ? `Picked ${listNames(picked)}. Lock in when sure.`
              : `Pick ${teammates(needed)} (${clap.selectedIds.length} of ${needed}), or tap the other team's word`,
          )}
          <button
            type="button"
            onClick={onLockClap}
            disabled={!online || !!pending || !ready}
            className={primaryButton}
          >
            {busyLabel ?? 'Lock in'}
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-1">
        {status(`${nameOf(clap.clapperId)} clapped`, 'text-castle-gold-bright font-display text-lg tracking-wider')}
        {status(
          picked.length > 0
            ? `Picking: ${listNames(picked)} (${picked.length} of ${needed})`
            : `Picking ${teammates(needed)}, or guessing the other team's word...`,
          'text-gray-300',
        )}
      </div>
    );
  }

  const lastWrong = lastClap && !lastClap.right ? `${nameOf(lastClap.clapperId)} was wrong and is out.` : null;
  if (!secret) return status(lastWrong ?? 'You are watching this round.', 'text-gray-300');
  if (amOut) {
    return (
      <div className="space-y-1">
        {lastWrong && status(lastWrong, 'text-red-300')}
        {status('You are out this round. Nobody can pick you.', 'text-gray-300')}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {lastWrong && status(lastWrong, 'text-red-300')}
      <button type="button" onClick={onClap} disabled={!online || !!pending} className={primaryButton}>
        {busyLabel ?? 'I clapped'}
      </button>
    </div>
  );
}
