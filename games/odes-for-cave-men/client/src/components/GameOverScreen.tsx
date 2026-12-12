import { useEffect, useRef, useState } from 'react';
import { ConfirmModal, fadeInMotion, scorePopMotion } from '@games/client-core';
import { useGameStore, useTeamPlayers, useIsHost } from '../store';
import { socket } from '../socket';
import { leaveRoom } from '../leaveRoom';
import { motion } from 'motion/react';

function Confetti({ color }: { color: 'A' | 'B' }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors =
      color === 'A'
        ? ['#d97706', '#f59e0b', '#fbbf24', '#fde68a', '#ffffff']
        : ['#059669', '#10b981', '#34d399', '#6ee7b7', '#ffffff'];

    const pieces = Array.from({ length: 80 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height - canvas.height,
      w: Math.random() * 8 + 4,
      h: Math.random() * 6 + 3,
      color: colors[Math.floor(Math.random() * colors.length)],
      vx: (Math.random() - 0.5) * 2,
      vy: Math.random() * 3 + 2,
      rot: Math.random() * 360,
      vr: (Math.random() - 0.5) * 10,
    }));

    let frame: number;
    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        p.vy += 0.03;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rot * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (pieces.some((p) => p.y < canvas.height + 20)) {
        frame = requestAnimationFrame(animate);
      }
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [color]);

  return <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-20" />;
}

export default function GameOverScreen() {
  const scores = useGameStore((s) => s.scores);
  const teamNames = useGameStore((s) => s.teamNames);
  const winner = scores.A > scores.B ? 'A' : scores.B > scores.A ? 'B' : null;
  const isHost = useIsHost();
  const teamA = useTeamPlayers('A');
  const teamB = useTeamPlayers('B');
  const [confirmLeave, setConfirmLeave] = useState(false);

  return (
    <motion.div {...fadeInMotion} className="h-full flex flex-col items-center justify-center p-6 gap-8">
      {/* Background effect + confetti */}
      <div className="fixed inset-0 pointer-events-none">
        {winner === 'A' && <div className="absolute inset-0 bg-amber-500/15" />}
        {winner === 'B' && <div className="absolute inset-0 bg-emerald-500/15" />}
      </div>
      {winner && <Confetti color={winner} />}

      <motion.div {...scorePopMotion} className="text-center relative z-10">
        <h1
          className="font-display text-4xl text-white tracking-wider mb-2"
          style={{
            textShadow: winner
              ? `0 0 40px ${winner === 'A' ? 'rgba(217,119,6,0.4)' : 'rgba(5,150,105,0.4)'}`
              : undefined,
          }}
        >
          {winner ? `${teamNames[winner]} Wins!` : "It's a Tie!"}
        </h1>
      </motion.div>

      {/* Final score is in the header; the body lists who played */}
      <div className="flex gap-10 text-center relative z-10 max-w-full">
        <div className={`min-w-0 transition-all ${winner === 'B' ? 'opacity-50' : ''}`}>
          <div className="text-amber-400 font-display text-sm tracking-wider break-words">{teamNames.A}</div>
          <div className="text-gray-600 text-xs mt-2">{teamA.map((p) => p.name).join(', ')}</div>
        </div>
        <div className={`min-w-0 transition-all ${winner === 'A' ? 'opacity-50' : ''}`}>
          <div className="text-emerald-400 font-display text-sm tracking-wider break-words">{teamNames.B}</div>
          <div className="text-gray-600 text-xs mt-2">{teamB.map((p) => p.name).join(', ')}</div>
        </div>
      </div>

      <div className="w-full max-w-xs space-y-3 relative z-10">
        {isHost ? (
          <button
            onClick={() => socket.emit('game:reset')}
            className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg
                       tracking-wider transition-all active:scale-[0.97]"
          >
            Play Again
          </button>
        ) : (
          <div className="text-center text-gray-600 text-xs py-2">Waiting for host...</div>
        )}
        <button
          onClick={() => setConfirmLeave(true)}
          className="w-full py-3 text-gray-500 hover:text-white transition-colors text-sm"
        >
          Leave Room
        </button>
      </div>

      {confirmLeave && (
        <ConfirmModal
          destructive
          title="Leave the room?"
          message="You will not be in the next game. You can rejoin with the room code."
          confirmLabel="Leave"
          cancelLabel="Stay"
          onConfirm={leaveRoom}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </motion.div>
  );
}
