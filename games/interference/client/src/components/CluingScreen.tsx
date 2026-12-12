import { useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import {
  ClueState,
  InterferenceMode,
  InterferenceRole,
  MAX_CLUE_LENGTH,
  validateClue,
} from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useGameStore } from '../store';
import RoundBanner from './RoundBanner';
import SpectatorWaiting from './SpectatorWaiting';
import ClueProgress from './ClueProgress';
import RoleReveal from './RoleReveal';

export default function CluingScreen({ game }: { game: InterferenceGameView }) {
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserWaiting game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;
  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col p-4 gap-4 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Write a clue" />
      <div className="glass-card rounded-2xl p-6 border border-white/5 text-center">
        <div className="text-gray-500 text-[10px] uppercase tracking-wider mb-2">Secret word</div>
        <div className="font-display text-4xl text-white tracking-wider break-words">{game.secretWord}</div>
      </div>
      {game.mode === InterferenceMode.SOLO && <RoleReveal game={game} />}
      <ClueForm game={game} />
      <ClueProgress game={game} />
    </motion.div>
  );
}

function GuesserWaiting({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col p-4 gap-6 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Clues incoming" />
      <div className="glass-card rounded-2xl p-8 border border-white/5 w-full text-center">
        <div className="font-display text-2xl text-white tracking-wider mb-3">The others are writing clues</div>
        <div className="text-gray-500 text-sm">
          Keep your eyes off their screens. You see the clues once they are locked in.
        </div>
      </div>
      <ClueProgress game={game} />
    </motion.div>
  );
}

function ClueForm({ game }: { game: InterferenceGameView }) {
  const playerId = useGameStore((s) => s.playerId);
  const { submitClue, skipClue, retractClue } = useGameStore.getState();
  const [text, setText] = useState(game.myClue ?? '');
  const [touched, setTouched] = useState(false);

  const me = game.participants.find((p) => p.playerId === playerId);
  const optional = game.mode === InterferenceMode.TEAMS && me !== undefined && !me.required;
  const error = validateClue({ text, secretWord: game.secretWord! });
  const unchanged = game.myClue !== null && text.trim() === game.myClue;
  const showError = touched && text.length > 0 && error !== null;
  const canSend = error === null && !unchanged;

  const submit = () => {
    setTouched(true);
    if (!canSend) return;
    submitClue({ text: text.trim() });
  };

  return (
    <div className="space-y-3" aria-label="Your clue">
      {optional && (
        <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs space-y-1">
          <div className="font-semibold uppercase tracking-wider">Your clue is optional</div>
          <div>
            You are not on the guessing team. A clue that matches one of theirs cancels both. A clue that points
            elsewhere can mislead the guesser. Or skip this round.
          </div>
        </div>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          type="text"
          aria-label="One word clue"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setTouched(true);
          }}
          maxLength={MAX_CLUE_LENGTH + 5}
          placeholder="One word"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          aria-invalid={showError}
          aria-describedby="clue-help"
          className="game-input flex-1 min-w-0 px-5 py-4 rounded-2xl text-white text-lg placeholder-gray-600 font-medium"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="btn-primary px-6 rounded-2xl text-white font-display text-lg tracking-wider shrink-0 disabled:opacity-30 disabled:shadow-none transition-all active:scale-[0.97]"
        >
          {game.myClueState === ClueState.SUBMITTED ? 'Update' : 'Send'}
        </button>
      </form>

      <div
        id="clue-help"
        className={`text-xs min-h-[1rem] ${showError ? 'text-red-400' : 'text-gray-500'}`}
        aria-live="polite"
      >
        {showError ? error : <ClueStatus game={game} />}
      </div>

      {game.myClueState === ClueState.SUBMITTED && (
        <button
          type="button"
          onClick={retractClue}
          className="w-full min-h-[44px] py-3 bg-surface-raised hover:bg-surface-hover rounded-2xl text-white font-display tracking-wider transition-all active:scale-[0.97] border border-white/5"
        >
          Unsubmit
        </button>
      )}

      {optional && game.myClueState !== ClueState.SKIPPED && (
        <button
          onClick={skipClue}
          className="w-full py-3 bg-surface-raised hover:bg-surface-hover rounded-2xl text-white font-display tracking-wider transition-all active:scale-[0.97] border border-white/5"
        >
          {game.myClueState === ClueState.SUBMITTED ? 'Withdraw and Skip' : 'Skip This Round'}
        </button>
      )}
    </div>
  );
}

function ClueStatus({ game }: { game: InterferenceGameView }) {
  if (game.myClueState === ClueState.SUBMITTED) {
    return (
      <>
        Sent: <span className="text-emerald-400 font-semibold">{game.myClue}</span>. You can change it or unsubmit it
        until review starts.
      </>
    );
  }
  if (game.myClueState === ClueState.SKIPPED) return <>You skipped. Send a clue if you change your mind.</>;
  return <>One word, not the secret word or its plural.</>;
}
