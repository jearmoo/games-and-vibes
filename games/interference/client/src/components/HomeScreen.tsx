import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion, homePath, roomCodeFromUrl, slideUpMotion } from '@games/client-core';
import { MIN_PLAYERS_TOGETHER } from '@games/interference-shared';
import { useGameStore } from '../store';

const PENDING_RESET_MS = 5000;

export default function HomeScreen() {
  const urlCode = roomCodeFromUrl();
  const savedName = useGameStore((s) => s.playerName);
  const [name, setName] = useState(savedName);
  const [joinCode, setJoinCode] = useState(urlCode ?? '');
  const [mode, setMode] = useState<'menu' | 'join'>(urlCode ? 'join' : 'menu');
  const [loading, setLoading] = useState(false);
  const error = useGameStore((s) => s.error);
  const clearError = () => useGameStore.setState({ error: null });

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLoading(false), PENDING_RESET_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  // A join or create error is the answer: stop showing Joining... at once.
  useEffect(() => {
    if (error) setLoading(false);
  }, [error]);

  const trimmed = name.trim();
  const canJoin = trimmed.length > 0 && joinCode.length === 4 && !loading;

  const handleCreate = () => {
    if (!trimmed || loading) return;
    clearError();
    setLoading(true);
    useGameStore.getState().createRoom({ playerName: trimmed });
  };

  const handleJoin = () => {
    if (!canJoin) return;
    clearError();
    setLoading(true);
    useGameStore.getState().joinRoom({ roomCode: joinCode, playerName: trimmed });
  };

  return (
    <motion.div {...fadeInMotion} className="h-full flex flex-col items-center justify-center p-6 gap-10">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-indigo-600/10 rounded-full blur-[120px]" />
      </div>

      <div className="text-center relative z-10">
        <h1
          className="font-display text-[clamp(2rem,10.5vw,3.75rem)] leading-none tracking-wider text-white mb-3"
          style={{ textShadow: '0 0 40px rgba(99, 102, 241, 0.4)' }}
        >
          INTERFERENCE
        </h1>
        <p className="text-gray-500 text-sm tracking-widest uppercase">One word clues. Matches cancel out.</p>
      </div>

      <div className="w-full max-w-xs space-y-4 relative z-10">
        <input
          type="text"
          placeholder="Your name"
          aria-label="Your name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearError();
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            if (mode === 'menu') handleCreate();
            else handleJoin();
          }}
          maxLength={20}
          autoComplete="nickname"
          enterKeyHint="go"
          className="game-input w-full px-5 py-4 rounded-2xl text-white text-center text-lg placeholder-gray-600 font-medium"
        />

        {error && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-sm text-center"
          >
            {error}
          </div>
        )}

        {mode === 'menu' ? (
          <motion.div {...slideUpMotion} className="space-y-3">
            <button
              onClick={handleCreate}
              disabled={!trimmed || loading}
              className="btn-primary w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-30 disabled:shadow-none transition-all active:scale-[0.97]"
            >
              {loading ? 'Creating...' : 'Create Room'}
            </button>
            <button
              onClick={() => setMode('join')}
              disabled={!trimmed}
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
              aria-label="Room code"
              value={joinCode}
              onChange={(e) => {
                setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                clearError();
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
              maxLength={4}
              autoFocus={!urlCode}
              autoCapitalize="characters"
              enterKeyHint="go"
              className="game-input w-full px-5 py-4 rounded-2xl text-white text-center text-3xl tracking-[0.4em] font-display placeholder-gray-600 uppercase"
            />
            <button
              onClick={handleJoin}
              disabled={!canJoin}
              className="btn-success w-full py-4 rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-30 disabled:shadow-none transition-all active:scale-[0.97]"
            >
              {loading ? 'Joining...' : 'Join'}
            </button>
            <button
              onClick={() => {
                setMode('menu');
                setJoinCode('');
                window.history.replaceState(null, '', homePath());
              }}
              className="w-full py-3 text-gray-500 hover:text-white transition-colors text-sm"
            >
              Back
            </button>
          </motion.div>
        )}

        <p className="text-gray-600 text-xs text-center">
          {MIN_PLAYERS_TOGETHER} or more players, each on their own phone
        </p>
      </div>
    </motion.div>
  );
}
