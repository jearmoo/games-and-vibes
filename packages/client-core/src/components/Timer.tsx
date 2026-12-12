import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { timerUrgency, timerUrgencyVariants } from '../motionPresets.js';

export default function Timer({ endTime, duration = 60 }: { endTime: number; duration?: number }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((endTime - Date.now()) / 1000)));

  useEffect(() => {
    const interval = setInterval(() => {
      const r = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
      setRemaining(r);
      if (r <= 0) clearInterval(interval);
    }, 200);
    return () => clearInterval(interval);
  }, [endTime]);

  const isLow = remaining <= 10;
  const pct = Math.min(100, (remaining / duration) * 100);

  return (
    <div className="w-full">
      <motion.div
        variants={timerUrgencyVariants}
        animate={timerUrgency(remaining)}
        className={`h-[3.75rem] text-center font-display text-5xl leading-none tracking-wider [font-variant-numeric:tabular-nums] ${isLow ? 'text-red-400' : 'text-white'}`}
      >
        <span className="inline-block min-w-[2.5ch]">{remaining}</span>
      </motion.div>
      <div className="w-full h-1 bg-surface-raised rounded-full mt-2 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ${isLow ? 'bg-red-500' : 'bg-indigo-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
