import { useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';
import { InterferenceMode, InterferenceRole } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useGameStore } from '../store';
import RoundBanner from './RoundBanner';
import SpectatorWaiting from './SpectatorWaiting';
import ClueList from './ClueList';
import RoleReveal from './RoleReveal';

export default function GuessingScreen({ game }: { game: InterferenceGameView }) {
  if (game.myRole === InterferenceRole.GUESSER) return <GuesserView game={game} />;
  if (game.myRole === InterferenceRole.SPECTATOR) return <SpectatorWaiting game={game} />;
  return (
    <motion.div {...fadeInMotion} className="pinned-screen h-full flex flex-col p-4 gap-3 max-w-xl mx-auto w-full">
      <RoundBanner game={game} title="Guess in progress">
        <div className="text-gray-500 text-xs mt-1">
          Word: <span className="text-white font-semibold">{game.secretWord}</span>
        </div>
      </RoundBanner>
      <div className="text-gray-400 text-xs text-center">
        Stay quiet. {game.guesserName} sees only the clues that were not cancelled.
      </div>
      <div className="pinned-list flex-1 min-h-0 overflow-auto">
        {game.clues!.length === 0 ? (
          <div className="text-center text-gray-600 py-8">No clues made it through</div>
        ) : (
          <ClueList clues={game.clues!} />
        )}
      </div>
      {game.mode === InterferenceMode.SOLO && <RoleReveal game={game} compact />}
      <div className="text-center text-gray-600 text-xs tracking-wider py-3 animate-pulse-slow">
        Waiting for {game.guesserName}...
      </div>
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
      <RoundBanner game={game} title="Your clues" />

      <div className="flex-1 min-h-0 overflow-auto" aria-label="Clues">
        {clues.length === 0 ? (
          <div className="glass-card rounded-2xl p-6 border border-white/5 text-center text-gray-400 text-sm">
            No clues made it through. Take a shot in the dark.
          </div>
        ) : (
          <ClueList clues={clues} large />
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
          className="game-input flex-1 min-w-0 px-5 py-4 rounded-2xl text-white text-lg placeholder-gray-600 font-medium"
        />
        <button
          type="submit"
          disabled={!trimmed || !game.canGuess}
          className="btn-success px-6 rounded-2xl text-white font-display text-lg tracking-wider shrink-0 disabled:opacity-30 disabled:shadow-none transition-all active:scale-[0.97]"
        >
          Guess
        </button>
      </form>
    </motion.div>
  );
}
