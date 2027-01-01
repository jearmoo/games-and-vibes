import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { fadeInMotion, homePath, roomCodeFromUrl, slideUpMotion } from '@games/client-core';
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
      <div className="text-center">
        {/* Two copies of the name, slightly apart: where they overlap they read as one. */}
        <h1 className="grid place-items-center text-[clamp(2rem,10.5vw,3.5rem)] font-semibold leading-none">
          <span className="col-start-1 row-start-1 text-foam">INTERFERENCE</span>
          <span
            aria-hidden="true"
            className="col-start-1 row-start-1 translate-x-[3px] translate-y-[2px] text-crest/60"
          >
            INTERFERENCE
          </span>
        </h1>
        <p className="mt-3 text-foam">One word clues. Matches cancel out.</p>
      </div>

      <div className="w-full max-w-xs space-y-3">
        <label className="block">
          <span className="block text-mist text-xs mb-1">Your name</span>
          <input
            type="text"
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
            className="tank-field text-lg"
          />
        </label>

        {error && (
          <motion.div {...fadeInMotion} role="alert" className="text-coral">
            {error}
          </motion.div>
        )}

        {mode === 'menu' ? (
          <motion.div {...slideUpMotion} className="space-y-3">
            <button onClick={handleCreate} disabled={!trimmed || loading} className="tank-btn tank-btn-solid w-full">
              <motion.span key={String(loading)} {...fadeInMotion}>
                {loading ? 'Creating...' : 'Create room'}
              </motion.span>
            </button>
            <button onClick={() => setMode('join')} disabled={!trimmed} className="tank-btn w-full">
              Join room
            </button>
          </motion.div>
        ) : (
          <motion.div {...slideUpMotion} className="space-y-3">
            <label className="block">
              <span className="block text-mist text-xs mb-1">Room code</span>
              <input
                type="text"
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
                className="tank-field text-center text-3xl font-light uppercase"
              />
            </label>
            <button onClick={handleJoin} disabled={!canJoin} className="tank-btn tank-btn-solid w-full">
              <motion.span key={String(loading)} {...fadeInMotion}>
                {loading ? 'Joining...' : 'Join'}
              </motion.span>
            </button>
            <button
              onClick={() => {
                setMode('menu');
                setJoinCode('');
                window.history.replaceState(null, '', homePath());
              }}
              className="tank-link block mx-auto min-h-[44px] px-3 text-sm"
            >
              Back
            </button>
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}
