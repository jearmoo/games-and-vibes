import { useEffect, useState } from 'react';
import { BONK_COOLDOWN_MS } from '@games/odes-for-cave-men-shared';
import { useGameStore } from '../store';
import { socket } from '../socket';
import Timer from './Timer';
import { motion } from 'motion/react';
import { fadeInMotion } from '@games/client-core';

/** BONK once, then wait BONK_COOLDOWN_MS (the server drops taps inside it). Returns seconds left, 0 when ready. */
function useBonkCooldown() {
  const [readyAt, setReadyAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const coolingDown = now < readyAt;

  useEffect(() => {
    if (!coolingDown) return;
    const tick = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(tick);
  }, [coolingDown]);

  const bonk = () => {
    if (coolingDown) return;
    socket.emit('bonk:alert');
    const at = Date.now();
    setNow(at);
    setReadyAt(at + BONK_COOLDOWN_MS);
  };

  return { bonk, secondsLeft: coolingDown ? Math.ceil((readyAt - now) / 1000) : 0 };
}

export default function OpponentScreen() {
  const currentWord = useGameStore((s) => s.currentWord);
  const timerEnd = useGameStore((s) => s.timerEnd);
  const settings = useGameStore((s) => s.settings);
  const wordsResolved = useGameStore((s) => s.wordsResolved);
  const players = useGameStore((s) => s.players);
  const cluerId = useGameStore((s) => s.cluerId);
  const cluer = players.find((p) => p.id === cluerId);
  const cluerDisconnected = cluer ? !cluer.connected : false;

  const [wordsHidden, setWordsHidden] = useState(false);
  const { bonk, secondsLeft } = useBonkCooldown();

  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col p-4 gap-3">
      {/* Timer + stats */}
      <div className="flex items-start justify-between">
        <div className="flex-1">{timerEnd && <Timer endTime={timerEnd} duration={settings.timerSeconds} />}</div>
        <div className="text-right ml-4 space-y-1">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-gray-500">Cards</div>
            <div className="font-display text-lg text-emerald-400">{wordsResolved}</div>
          </div>
        </div>
      </div>

      {cluerDisconnected && (
        <div className="text-center px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs">
          Cluer disconnected — waiting for reconnect...
        </div>
      )}

      {/* Current word card in portrait style: fills the free height, never shorter than its words need */}
      <div className="flex-1 flex flex-col items-center justify-center">
        <div className="flex items-center justify-between w-56 mb-2">
          <div className="text-[10px] uppercase tracking-[0.2em] text-gray-500">They're describing</div>
          <button
            onClick={() => setWordsHidden(!wordsHidden)}
            className="text-[10px] uppercase tracking-wider text-gray-500 hover:text-gray-300 transition-colors px-2 py-0.5 rounded border border-white/10"
          >
            {wordsHidden ? 'Show' : 'Hide'}
          </button>
        </div>

        {currentWord && !wordsHidden ? (
          <div className="w-52 flex-1 min-h-[12.5rem] max-h-[20.8rem] flex flex-col rounded-2xl overflow-hidden border-2 border-white/[0.08]">
            <div className="flex-1 flex flex-col">
              {/* Top: 1pt word */}
              <div
                className="flex-1 flex flex-col items-center justify-center p-4 relative"
                style={{ background: 'linear-gradient(to bottom, #161c32, #0f1424)' }}
              >
                <div className="absolute top-2.5 left-3">
                  <span className="font-display text-[10px] tracking-wider px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400/70">
                    1 pt
                  </span>
                </div>
                <div
                  className="font-display text-2xl text-white tracking-wider text-center leading-tight"
                  style={{ textShadow: '0 0 20px rgba(251,191,36,0.15)' }}
                >
                  {currentWord.word1}
                </div>
              </div>
              <div className="relative h-0">
                <div className="absolute inset-x-0 -top-px h-[2px] bg-gradient-to-r from-transparent via-amber-500/40 to-transparent" />
              </div>
              {/* Bottom: 3pt phrase */}
              <div
                className="flex-1 flex flex-col items-center justify-center p-4 relative"
                style={{ background: 'linear-gradient(to bottom, #1a1525, #120e1e)' }}
              >
                <div className="absolute top-2.5 left-3">
                  <span className="font-display text-[10px] tracking-wider px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400/70">
                    3 pts
                  </span>
                </div>
                <div
                  className="font-display text-xl text-white tracking-wider text-center leading-tight"
                  style={{ textShadow: '0 0 20px rgba(251,191,36,0.15)' }}
                >
                  {currentWord.word3}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="w-52 flex-1 min-h-[12.5rem] max-h-[20.8rem] flex flex-col rounded-2xl overflow-hidden border-2 border-white/[0.08]"
            style={{ background: 'linear-gradient(to bottom, #161c32, #0f1424)' }}
          >
            <div className="flex-1 flex items-center justify-center">
              <div className="font-display text-xl text-gray-600 tracking-wider">
                {wordsHidden ? 'Words hidden' : '...'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Instruction */}
      <div className="text-center text-red-300/70 text-sm font-display tracking-wider">
        Bonk when they use a big word!
      </div>

      {/* BONK button */}
      <div className="flex items-center justify-center py-2">
        <button
          onClick={bonk}
          disabled={secondsLeft > 0}
          aria-label={secondsLeft > 0 ? `BONK again in ${secondsLeft} seconds` : undefined}
          className="bonk-btn w-36 h-36 rounded-full text-white font-display text-4xl tracking-wider
                     flex flex-col items-center justify-center disabled:opacity-40 disabled:shadow-none"
        >
          BONK!
          {secondsLeft > 0 && <span className="text-base tracking-normal opacity-90">{secondsLeft}s</span>}
        </button>
      </div>
    </motion.div>
  );
}
