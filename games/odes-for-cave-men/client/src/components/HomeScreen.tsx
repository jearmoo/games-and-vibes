import { useEffect, useState } from 'react';
import { socket } from '../socket';
import { useGameStore, getRoomCodeFromUrl } from '../store';
import { useCompStore } from '../compStore';
import { motion } from 'motion/react';
import { fadeInMotion, slideUpMotion } from '@games/client-core';

export default function HomeScreen() {
  const urlCode = getRoomCodeFromUrl();
  const [name, setName] = useState('');
  const [joinCode, setJoinCode] = useState(urlCode || '');
  const [mode, setMode] = useState<'menu' | 'join'>(urlCode ? 'join' : 'menu');
  const [loading, setLoading] = useState(false);
  // A join error (name taken, kicked until the lobby, disconnected too long) stays under the form until the next try
  const error = useGameStore((s) => s.error);
  const [shownError, setShownError] = useState<string | null>(null);
  useEffect(() => {
    if (!error) return;
    setShownError(error);
    setLoading(false);
  }, [error]);

  const startRequest = () => {
    useGameStore.getState().setError(null);
    setShownError(null);
    setLoading(true);
  };

  const handleCreate = () => {
    if (!name.trim() || loading) return;
    startRequest();
    useGameStore.getState().setPlayerName(name.trim());
    socket.emit('room:create', { playerName: name.trim() });
    setTimeout(() => setLoading(false), 5000);
  };

  const handleJoin = () => {
    if (!name.trim() || !joinCode.trim() || loading) return;
    startRequest();
    useGameStore.getState().setPlayerName(name.trim());
    socket.emit('room:join', { roomCode: joinCode.trim().toUpperCase(), playerName: name.trim() });
    setTimeout(() => setLoading(false), 5000);
  };

  return (
    <motion.div {...fadeInMotion} className="min-h-full flex flex-col items-center justify-center p-6 gap-10">
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-amber-600/10 rounded-full blur-[120px]" />
      </div>

      <div className="text-center relative z-10">
        <h1
          className="font-display text-6xl tracking-wider text-white mb-3"
          style={{ textShadow: '0 0 40px rgba(217, 119, 6, 0.4)' }}
        >
          ODES FOR CAVE MEN
        </h1>
        <p className="text-gray-500 text-sm tracking-widest uppercase">Use small words. Describe big things.</p>
      </div>

      <div className="w-full max-w-xs space-y-4 relative z-10">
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
              {loading ? 'Creating...' : 'Create Room'}
            </button>
            <button
              onClick={() => setMode('join')}
              disabled={!name.trim()}
              className="w-full py-4 bg-surface-raised hover:bg-surface-hover rounded-2xl text-white font-display text-lg tracking-wider disabled:opacity-30 transition-all active:scale-[0.97] border border-white/5"
            >
              Join Room
            </button>
            <button
              onClick={() => {
                useCompStore.setState({ active: true, phase: 'setup' });
                window.history.pushState(null, '', '/pass');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              className="w-full py-4 bg-surface-raised hover:bg-surface-hover rounded-2xl text-white font-display text-lg tracking-wider transition-all active:scale-[0.97] border border-white/5"
            >
              Pass the Phone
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
              {loading ? 'Joining...' : 'Join'}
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

        {shownError && (
          <p role="alert" className="text-red-400 text-sm text-center leading-snug">
            {shownError}
          </p>
        )}
      </div>
    </motion.div>
  );
}
