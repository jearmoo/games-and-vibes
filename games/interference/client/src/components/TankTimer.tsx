import { useEffect, useState } from 'react';

/** Seconds left beside a bar that only gets shorter. It looks the same at 60 seconds and at 3, so low time adds no stress. */
export default function TankTimer({ endTime, duration = 60 }: { endTime: number; duration?: number }) {
  const [remaining, setRemaining] = useState(() => Math.max(0, Math.ceil((endTime - Date.now()) / 1000)));

  useEffect(() => {
    const interval = setInterval(() => {
      const r = Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
      setRemaining(r);
      if (r <= 0) clearInterval(interval);
    }, 200);
    return () => clearInterval(interval);
  }, [endTime]);

  const pct = Math.min(100, (remaining / duration) * 100);

  return (
    <div className="flex w-full items-center gap-3">
      <div className="min-w-[2ch] text-3xl font-light leading-none tabular-nums text-foam">{remaining}</div>
      <div className="h-1 flex-1 overflow-hidden bg-line">
        <div className="h-full bg-foam transition-[width] duration-200 ease-linear" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
