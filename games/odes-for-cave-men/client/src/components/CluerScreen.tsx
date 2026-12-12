import { useState } from 'react';
import { ConfirmModal, fadeInMotion } from '@games/client-core';
import { useGameStore } from '../store';
import { socket } from '../socket';
import Timer from './Timer';
import OdesCardContent from './OdesCardContent';
import { SwipeCard, ActionButtonBar } from '@games/client-core';
import { ODES_ZONES, ODES_HINTS, BUTTON_ROWS, OUTCOME_MAP } from '../odesCardConfig';
import { motion } from 'motion/react';

export default function CluerScreen() {
  const currentWord = useGameStore((s) => s.currentWord);
  const timerEnd = useGameStore((s) => s.timerEnd);
  const settings = useGameStore((s) => s.settings);
  const wordsResolved = useGameStore((s) => s.wordsResolved);
  const bonkFlash = useGameStore((s) => s.bonkFlash);
  const [confirmEndTurn, setConfirmEndTurn] = useState(false);

  const handleAction = (id: string) => {
    const outcome = OUTCOME_MAP[id];
    if (outcome) socket.emit('word:resolve', { ...outcome, index: wordsResolved });
  };

  return (
    <motion.div {...fadeInMotion} className="h-full flex flex-col p-4 gap-2 relative">
      {/* Bonk flash overlay */}
      {bonkFlash && (
        <motion.div
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="absolute inset-0 z-50 bg-red-600 flex items-center justify-center pointer-events-none"
        >
          <div
            className="font-display text-7xl text-white tracking-wider"
            style={{ textShadow: '0 0 40px rgba(255,255,255,0.5)' }}
          >
            BONK!
          </div>
        </motion.div>
      )}

      {/* Timer + stats */}
      <div className="flex items-start justify-between">
        <div className="flex-1">{timerEnd && <Timer endTime={timerEnd} duration={settings.timerSeconds} />}</div>
        <div className="text-right ml-4">
          <div className="text-[10px] uppercase tracking-wider text-gray-500">Cards</div>
          <div className="font-display text-2xl text-emerald-400">{wordsResolved}</div>
        </div>
      </div>

      {/* Card and scoring buttons: side by side on short screens so the card never covers the buttons */}
      <div className="flex-1 min-h-0 flex flex-col gap-2 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:gap-4">
        {/* Swipeable card area: the card shrinks to the space left, so it never overflows onto the buttons */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center relative">
          {currentWord ? (
            <SwipeCard
              key={`${currentWord.word1}-${currentWord.word3}-${wordsResolved}`}
              zones={ODES_ZONES}
              hints={ODES_HINTS}
              onSwipe={(action) => handleAction(action.zoneId)}
              exitStyle="flyout"
              widthClass="w-52 max-w-full"
              aspectRatio="auto"
              className="h-full max-h-[20.8rem] [&>div]:h-full"
            >
              <OdesCardContent word1={currentWord.word1} word3={currentWord.word3} />
            </SwipeCard>
          ) : (
            <div
              className="w-52 max-w-full h-full max-h-[20.8rem] rounded-2xl border-2 border-white/[0.08] overflow-hidden"
              style={{ background: 'linear-gradient(to bottom, #161c32, #0f1424)' }}
            >
              <div className="h-full flex items-center justify-center">
                <div className="font-display text-3xl text-gray-600 tracking-wider animate-pulse-slow">...</div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:justify-center">
          {/* Action buttons */}
          <div className="pt-1">
            <ActionButtonBar rows={BUTTON_ROWS} onAction={handleAction} />
          </div>

          {/* End turn early */}
          <button
            onClick={() => setConfirmEndTurn(true)}
            className="w-full py-2 rounded-xl text-gray-600 hover:text-gray-400 text-xs font-display tracking-wider transition-colors"
          >
            End Turn
          </button>
        </div>
      </div>

      {confirmEndTurn && (
        <ConfirmModal
          destructive
          title="End your turn now?"
          message="The clock stops and your team goes to review."
          confirmLabel="End Turn"
          cancelLabel="Keep Going"
          onConfirm={() => {
            setConfirmEndTurn(false);
            socket.emit('clue:end-turn');
          }}
          onCancel={() => setConfirmEndTurn(false)}
        />
      )}
    </motion.div>
  );
}
