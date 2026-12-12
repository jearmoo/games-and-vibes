import { useEffect, useCallback, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Timer, SwipeCard, ActionButtonBar, ConfirmModal } from '@games/client-core';
import type {
  SwipeZoneMapping,
  SwipeHint,
  SwipeAction,
  ActionButtonConfig,
  SwipeZone,
  SwipeDirection,
} from '@games/client-core';
import { useCharadesStore, calcRoundScore } from '../store';
import { useFitText } from '../fitText';

/** The word shrinks to fit its card down to this floor, which stays above the play timer digits (1.5rem) */
const WORD_MIN_PX = 28;
const WORD_MAX_PX = 72;

const CHARADES_ZONES: SwipeZoneMapping[] = [
  {
    direction: 'right',
    zone: {
      id: 'correct',
      label: 'CORRECT',
      labelColor: 'text-green-400',
      labelTextShadow: '0 0 30px rgba(16,185,129,0.6)',
      bgTint: 'rgba(16,185,129,0.12)',
      glowShadow: '0 0 60px rgba(16,185,129,0.4)',
      borderColor: 'rgba(16,185,129,0.5)',
    },
    threshold: 80,
  },
  {
    direction: 'left',
    zone: {
      id: 'pass',
      label: 'PASS',
      labelColor: 'text-red-400',
      labelTextShadow: '0 0 30px rgba(239,68,68,0.6)',
      bgTint: 'rgba(239,68,68,0.12)',
      glowShadow: '0 0 60px rgba(239,68,68,0.4)',
      borderColor: 'rgba(239,68,68,0.5)',
    },
    threshold: 80,
  },
];

const CHARADES_HINTS: SwipeHint[] = [
  { direction: 'left', label: 'Pass', color: 'text-red-400' },
  { direction: 'right', label: 'Correct', color: 'text-green-400' },
];

const BUTTON_ROWS: ActionButtonConfig[][] = [
  [
    {
      id: 'pass',
      label: 'Pass',
      className:
        'flex-1 py-3 rounded-2xl text-white font-display text-base tracking-wider btn-pass transition-all active:scale-[0.97]',
    },
    {
      id: 'correct',
      label: 'Correct',
      className:
        'flex-1 py-3 rounded-2xl text-white font-display text-base tracking-wider btn-correct transition-all active:scale-[0.97]',
    },
  ],
];

function ZoneLabel({ zone, direction }: { zone: SwipeZone | null; direction: SwipeDirection | null }) {
  if (!zone || !direction) return null;
  return (
    <motion.div
      initial={{ scale: 0.5, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      className="absolute inset-x-0 top-4 flex justify-center pointer-events-none z-20"
    >
      <div
        className={`font-display text-lg tracking-wider ${zone.labelColor} drop-shadow-lg`}
        style={{ textShadow: zone.labelTextShadow }}
      >
        {zone.label}
      </div>
    </motion.div>
  );
}

export default function CompPlayScreen() {
  const {
    teams,
    currentTeamIndex,
    currentWord,
    timerEnd,
    timerDuration,
    pausedRemainingMs,
    roundCorrect,
    roundPasses,
    swipeFeedback,
    markCorrect,
    markPass,
    pauseRound,
    resumeRound,
    endRound,
    clearSwipeFeedback,
  } = useCharadesStore();

  const timerExpiredRef = useRef(false);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const paused = pausedRemainingMs !== null;

  useEffect(() => {
    if (swipeFeedback) {
      const timeout = setTimeout(clearSwipeFeedback, 400);
      return () => clearTimeout(timeout);
    }
  }, [swipeFeedback, clearSwipeFeedback]);

  useEffect(() => {
    if (!timerEnd) return;
    timerExpiredRef.current = false;
    const interval = setInterval(() => {
      if (Date.now() >= timerEnd && !timerExpiredRef.current) {
        timerExpiredRef.current = true;
        clearInterval(interval);
        endRound();
      }
    }, 200);
    return () => clearInterval(interval);
  }, [timerEnd, endRound]);

  const handleAction = useCallback(
    async (id: string) => {
      if (timerExpiredRef.current) return;
      if (id === 'correct') {
        await markCorrect();
      } else {
        await markPass();
      }
    },
    [markCorrect, markPass],
  );

  const handleSwipe = useCallback(
    (action: SwipeAction) => {
      handleAction(action.zoneId);
    },
    [handleAction],
  );

  const team = teams[currentTeamIndex];
  const liveScore = calcRoundScore(roundCorrect, roundPasses);
  const teamColorClass = currentTeamIndex === 0 ? 'text-team1' : 'text-team2';

  return (
    <div className="h-full flex flex-col relative select-none">
      {/* Header */}
      <div className="p-4 flex items-center justify-between gap-3">
        <div className={`${teamColorClass} font-display text-lg tracking-wider truncate min-w-0`}>{team.name}</div>
        <div className="flex items-center gap-4 text-sm text-gray-400 shrink-0 whitespace-nowrap">
          <span className="text-green-400">{roundCorrect} correct</span>
          <span className="text-red-400">{roundPasses} pass</span>
          <span className="text-white font-semibold">Score: {liveScore}</span>
        </div>
      </div>

      {paused ? (
        <PausedPanel remainingMs={pausedRemainingMs} onResume={resumeRound} onEndRound={() => setConfirmingEnd(true)} />
      ) : (
        <>
          {/* Timer and Pause */}
          <div className="px-6 flex items-center gap-3">
            <div className="flex-1 min-w-0 play-timer">
              {timerEnd && <Timer endTime={timerEnd} duration={timerDuration} />}
            </div>
            <button
              onClick={pauseRound}
              className="shrink-0 min-h-11 px-4 rounded-xl glass-card border border-white/10 text-gray-300 font-display tracking-wider active:scale-[0.97] transition-all"
            >
              Pause
            </button>
          </div>

          {/* Card area: a size container so the card height can shrink to the space left over (landscape, short phones) */}
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 relative [container-type:size]">
            <SwipeCard
              key={currentWord}
              dragAxis="x"
              dragElastic={0.8}
              zones={CHARADES_ZONES}
              hints={CHARADES_HINTS}
              onSwipe={handleSwipe}
              exitStyle="flyout"
              cooldownMs={200}
              widthClass="w-full max-w-xs"
              aspectRatio="auto"
              renderZoneLabel={(zone, dir) => <ZoneLabel zone={zone} direction={dir} />}
            >
              {/* Single-word card content */}
              <div
                // 3:4 of the card width (max-w-xs), capped by the card area height; minus the 4px card border
                className="h-[calc(min(133.333cqw,26.667rem,100cqh)_-_4px)] flex p-4 relative"
                style={{ background: 'linear-gradient(145deg, #1c2440 0%, #161c32 100%)' }}
              >
                <FittedWord word={currentWord || '...'} />
                {/* Score feedback */}
                {swipeFeedback === 'correct' && (
                  <motion.div
                    key="tap-correct"
                    initial={{ opacity: 1 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: 0.4 }}
                    className="absolute inset-x-0 top-4 flex justify-center text-green-400 font-display text-lg tracking-wider pointer-events-none"
                  >
                    CORRECT
                  </motion.div>
                )}
                {swipeFeedback === 'pass' && (
                  <motion.div
                    key="tap-pass"
                    initial={{ opacity: 1 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: 0.4 }}
                    className="absolute inset-x-0 top-4 flex justify-center text-red-400 font-display text-lg tracking-wider pointer-events-none"
                  >
                    PASS
                  </motion.div>
                )}
              </div>
            </SwipeCard>
          </div>

          {/* Action buttons */}
          <div className="px-6 pb-4">
            <ActionButtonBar rows={BUTTON_ROWS} onAction={handleAction} />
          </div>
        </>
      )}

      {confirmingEnd && (
        <ConfirmModal
          destructive
          title="End this round?"
          message="The round ends now and the score so far counts."
          confirmLabel="End Round"
          onConfirm={() => {
            setConfirmingEnd(false);
            endRound();
          }}
          onCancel={() => setConfirmingEnd(false)}
        />
      )}
    </div>
  );
}

/** The word at the largest font that fits the card (fitText.ts), so it is the biggest thing on screen */
function FittedWord({ word }: { word: string }) {
  const { boxRef, textRef } = useFitText<HTMLDivElement, HTMLSpanElement>({
    text: word,
    minPx: WORD_MIN_PX,
    maxPx: WORD_MAX_PX,
  });
  return (
    <div ref={boxRef} className="flex-1 min-w-0 flex items-center">
      <span
        ref={textRef}
        className="block w-full font-display text-white tracking-wide capitalize text-center leading-tight"
      >
        {word}
      </span>
    </div>
  );
}

/** Shown while paused: the word is hidden so nobody reads ahead, and the time left is frozen */
function PausedPanel({
  remainingMs,
  onResume,
  onEndRound,
}: {
  remainingMs: number;
  onResume: () => void;
  onEndRound: () => void;
}) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="min-h-full flex flex-col items-center justify-center gap-4 p-6 max-w-xs mx-auto w-full">
        <div className="font-display text-4xl text-white tracking-wider">Paused</div>
        <div className="text-gray-400">{Math.ceil(remainingMs / 1000)}s left</div>
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={onResume}
          className="w-full py-4 rounded-2xl btn-charades text-white font-display text-xl tracking-wider"
        >
          Resume
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.95 }}
          onClick={onEndRound}
          className="w-full py-3 rounded-2xl glass-card text-gray-300 font-display tracking-wider border border-white/10"
        >
          End Round
        </motion.button>
      </div>
    </div>
  );
}
