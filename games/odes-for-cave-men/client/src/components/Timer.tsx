import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { timerUrgency, timerUrgencyVariants } from '@games/client-core';

export default function Timer({ endTime, duration = 90 }: { endTime: number; duration?: number }) {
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
  const isCritical = remaining <= 5;
  const pct = Math.min(100, (remaining / duration) * 100);

  return (
    <div className="w-full">
      <motion.div
        variants={timerUrgencyVariants}
        animate={timerUrgency(remaining)}
        className={`text-center font-display text-5xl tracking-wider ${
          isCritical ? 'text-red-400' : isLow ? 'text-yellow-400' : 'text-white'
        }`}
      >
        {remaining}
      </motion.div>
      <div className="w-full h-1 bg-surface-raised rounded-full mt-2 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ${isLow ? 'bg-red-500' : 'bg-amber-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
