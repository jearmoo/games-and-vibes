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
import ClueGivers, { countLine } from './ClueGivers';
import FadingText from './FadingText';
import SecretCard from './SecretCard';

export default function CluingScreen({ game }: { game: InterferenceGameView }) {
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserWaiting game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;
  return <ClueGiver game={game} />;
}

function ClueGiver({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} />
      <SecretCard game={game} />
      <ClueForm game={game} />
      <ClueGivers game={game} showCount={false} />
    </motion.div>
  );
}

function GuesserWaiting({ game }: { game: InterferenceGameView }) {
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-6 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Clues incoming" />
      <div className="w-full text-center space-y-2">
        <div className="text-xl font-light text-foam">The others are writing clues</div>
        <p className="text-mist text-sm">
          Keep your eyes off their screens. You see the clues once they are locked in.
        </p>
      </div>
      <ClueGivers game={game} />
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
  const sent = game.myClueState === ClueState.SUBMITTED;
  const sendLabel = sent ? 'Update' : 'Send';
  const skipLabel = sent ? 'Skip instead' : 'Skip this round';
  const canSkip = optional && game.myClueState !== ClueState.SKIPPED;

  const submit = () => {
    setTouched(true);
    if (!canSend) return;
    submitClue({ text: text.trim() });
  };

  return (
    <div aria-label="Your clue">
      {optional && (
        <p className="mb-2 text-sm text-mist">
          <span className="font-semibold text-foam">Optional:</span> match a clue to cancel it, or mislead.
        </p>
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
          className="tank-field flex-1 min-w-0 text-lg"
        />
        <button type="submit" disabled={!canSend} className="tank-btn tank-btn-solid px-6 text-lg shrink-0">
          <FadingText id={sendLabel}>{sendLabel}</FadingText>
        </button>
      </form>

      {/* One line for errors, my clue and how many are in, with skip and unsubmit beside it. It never changes height. */}
      <div className="flex min-h-11 items-center justify-between gap-4">
        <div
          id="clue-help"
          className={`min-w-0 break-words text-xs ${showError ? 'text-coral' : 'text-mist'}`}
          aria-live="polite"
        >
          <FadingText id={showError ? error! : `${game.myClueState} ${game.myClue} ${countLine(game.participants)}`}>
            {showError ? error : <ClueStatus game={game} />}
          </FadingText>
        </div>
        <div className="flex shrink-0 items-center gap-4 text-sm">
          {sent && (
            <motion.button {...fadeInMotion} type="button" onClick={retractClue} className="tank-link min-h-11">
              Unsubmit
            </motion.button>
          )}
          {canSkip && (
            <button type="button" onClick={skipClue} className="tank-link min-h-11">
              <FadingText id={skipLabel}>{skipLabel}</FadingText>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ClueStatus({ game }: { game: InterferenceGameView }) {
  const count = countLine(game.participants);
  if (game.myClueState === ClueState.SUBMITTED) {
    return (
      <>
        Sent: <span className="text-crest font-semibold">{game.myClue}</span>, {count}
      </>
    );
  }
  if (game.myClueState === ClueState.SKIPPED) return <>You skipped, {count}</>;
  return <>{count}</>;
}
