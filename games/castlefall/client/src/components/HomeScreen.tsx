import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion, slideUpMotion } from '@games/client-core';
import { useGameStore, getRoomCodeFromUrl } from '../store';

export default function HomeScreen() {
  const urlCode = getRoomCodeFromUrl();
  const error = useGameStore((s) => s.error);
  const [name, setName] = useState(() => useGameStore.getState().playerName);
  const [joinCode, setJoinCode] = useState(urlCode || '');
  const [mode, setMode] = useState<'menu' | 'join'>(urlCode ? 'join' : 'menu');
  const [loading, setLoading] = useState(false);

  // A refused join (name taken, kicked until the lobby) answers right away, so free the button for another try
  useEffect(() => {
    if (error) setLoading(false);
  }, [error]);

  const handleCreate = () => {
    if (!name.trim() || loading) return;
    setLoading(true);
    useGameStore.getState().setPlayerName(name.trim());
    useGameStore.getState().createRoom({ playerName: name.trim() });
    setTimeout(() => setLoading(false), 5000);
  };

  const handleJoin = () => {
    if (!name.trim() || !joinCode.trim() || loading) return;
    setLoading(true);
    useGameStore.getState().setPlayerName(name.trim());
    useGameStore.getState().joinRoom({ roomCode: joinCode.trim().toUpperCase(), playerName: name.trim() });
    setTimeout(() => setLoading(false), 5000);
  };

  return (
    <motion.div {...fadeInMotion} className="h-full flex flex-col items-center justify-center p-6 gap-10">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-amber-600/10 rounded-full blur-[120px]" />
      </div>

      <div className="text-center relative z-10">
        <h1
          className="font-display text-6xl tracking-wider text-white mb-3 castle-gold-text"
          style={{ textShadow: '0 0 40px rgba(212, 168, 75, 0.45)' }}
        >
          CASTLEFALL
        </h1>
        <p className="text-gray-400 text-sm tracking-widest uppercase">Two secret teams. One betrayal away.</p>
      </div>

      <div className="w-full max-w-xs space-y-4 relative z-10">
        {error && (
          <p role="alert" className="text-red-300 text-sm text-center leading-snug">
            {error}
          </p>
        )}
        <input
          type="text"
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) {
              if (mode === 'menu') handleCreate();
              else if (mode === 'join' && joinCode.length >= 4) handleJoin();
            }
          }}
          maxLength={20}
          className="game-input w-full px-5 py-4 rounded-2xl text-white text-center text-lg placeholder-gray-600 font-medium"
        />

        {mode === 'menu' ? (
          <motion.div {...slideUpMotion} className="space-y-3">
            <button
              onClick={handleCreate}
              disabled={!name.trim() || loading}
              className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-30 disabled:shadow-none transition-all active:scale-[0.97]"
            >
              {loading ? 'Forging...' : 'Create Room'}
            </button>
            <button
              onClick={() => setMode('join')}
              disabled={!name.trim()}
              className="w-full py-4 bg-surface-raised hover:bg-surface-hover rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-30 transition-all active:scale-[0.97] border border-white/5"
            >
              Join Room
            </button>
          </motion.div>
        ) : (
          <motion.div {...slideUpMotion} className="space-y-3">
            <input
              type="text"
              placeholder="CODE"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={4}
              autoFocus={!urlCode}
              className="game-input w-full px-5 py-4 rounded-2xl text-white text-center text-3xl tracking-[0.4em] font-display placeholder-gray-600 uppercase"
            />
            <button
              onClick={handleJoin}
              disabled={!name.trim() || joinCode.length < 4 || loading}
              className="btn-success w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-30 disabled:shadow-none transition-all active:scale-[0.97]"
            >
              {loading ? 'Entering...' : 'Enter'}
            </button>
            {!urlCode && (
              <button
                onClick={() => {
                  setMode('menu');
                  setJoinCode('');
                }}
                className="w-full py-3 text-gray-500 hover:text-white transition-colors text-sm"
              >
                Back
              </button>
            )}
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}
