import { useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useMoreBelow } from '../more-below';
import { useGameStore } from '../store';
import RoundBanner from './RoundBanner';
import SpectatorWaiting from './SpectatorWaiting';
import ClueWords from './ClueWords';
import SecretCard from './SecretCard';

export default function GuessingScreen({ game }: { game: InterferenceGameView }) {
  const { ref: moreRef, moreBelow } = useMoreBelow<HTMLDivElement>();
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserView game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} />
      <p className="text-sm text-mist">Stay quiet. {game.guesserName} cannot see cancelled clues.</p>
      <motion.div ref={moreRef} layoutScroll className={`pinned-list flex-1 min-h-0 overflow-y-auto ${moreBelow}`}>
        {game.clues!.length === 0 ? (
          <div className="py-6 text-center text-foam text-2xl font-light">No clues made it through</div>
        ) : (
          <ClueWords clues={game.clues!} waves />
        )}
      </motion.div>
      <SecretCard game={game} compact />
    </motion.div>
  );
}

/**
 * Timer and clues on top, the guess form pinned at the bottom, with the clue list as the only scroll area. This stays
 * pinned on short screens too, so when the keyboard shrinks the viewport the clues and timer stay above the input.
 */
function GuesserView({ game }: { game: InterferenceGameView }) {
  const { submitGuess } = useGameStore.getState();
  const [guess, setGuess] = useState('');
  const clues = game.clues!;
  const trimmed = guess.trim();

  return (
    <motion.div {...fadeInMotion} className="guess-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} />

      <div className="flex-1 min-h-0 overflow-y-auto" aria-label="Clues">
        {clues.length === 0 ? (
          <div className="py-6 text-center text-foam text-2xl font-light">
            No clues made it through. Take a shot in the dark.
          </div>
        ) : (
          <ClueWords clues={clues} />
        )}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed || !game.canGuess) return;
          submitGuess({ text: trimmed });
        }}
      >
        <input
          type="text"
          aria-label="Your guess"
          value={guess}
          onChange={(e) => setGuess(e.target.value)}
          placeholder="Your guess"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          maxLength={40}
          className="tank-field flex-1 min-w-0 text-lg [@media(max-height:420px)]:py-2"
        />
        <button
          type="submit"
          disabled={!trimmed || !game.canGuess}
          className="tank-btn tank-btn-solid px-6 text-lg shrink-0 [@media(max-height:420px)]:py-2"
        >
          Guess
        </button>
      </form>
    </motion.div>
  );
}
