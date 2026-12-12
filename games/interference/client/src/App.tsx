import { Component, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ErrorToast, KickedScreen, ReconnectBanner, useWakeLock } from '@games/client-core';
import { InterferencePhase } from '@games/interference-shared';
import type { InterferenceGameView } from '@games/interference-shared';
import { useGameStore, usePhase } from './store';
import { useVisualViewportHeight } from './visual-viewport';
import HomeScreen from './components/HomeScreen';
import LobbyScreen from './components/LobbyScreen';
import GameHeader from './components/GameHeader';
import CluingScreen from './components/CluingScreen';
import ReviewScreen from './components/ReviewScreen';
import GuessingScreen from './components/GuessingScreen';
import RoundResultScreen from './components/RoundResultScreen';
import GameOverScreen from './components/GameOverScreen';
import RoomNoticeToast from './components/RoomNoticeToast';

export default function App() {
  const phase = usePhase();
  const game = useGameStore((s) => s.game);
  const connected = useGameStore((s) => s.connected);
  const error = useGameStore((s) => s.error);
  const roomCode = useGameStore((s) => s.roomCode);
  const kickReason = useGameStore((s) => s.kickReason);
  const dismissError = () => useGameStore.setState({ error: null });
  useWakeLock(game !== null && game.phase !== InterferencePhase.GAME_OVER);
  useVisualViewportHeight();

  if (kickReason) {
    return <KickedScreen reason={kickReason} onReturn={useGameStore.getState().dismissKick} />;
  }

  if (!connected && !roomCode) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="font-display text-xl text-gray-500 animate-pulse-slow">Connecting...</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ height: 'var(--app-height, 100%)' }}>
      {game && <GameHeader game={game} />}
      <div className="flex-1 min-h-0 overflow-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={game ? `${game.roundNumber}-${game.phase}` : (phase ?? 'home')}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="h-full"
          >
            {game ? <GameScreen game={game} /> : phase === InterferencePhase.LOBBY ? <LobbyScreen /> : <HomeScreen />}
          </motion.div>
        </AnimatePresence>
      </div>
      {roomCode && <RoomNoticeToast />}
      <ReconnectBanner visible={!connected} />
      {/* Off the home screen only: HomeScreen shows join and create errors inline, next to the form. */}
      {roomCode && <ErrorToast message={error} onDismiss={dismissError} />}
    </div>
  );
}

function GameScreen({ game }: { game: InterferenceGameView }) {
  switch (game.phase) {
    case InterferencePhase.CLUING:
      return <CluingScreen game={game} />;
    case InterferencePhase.REVIEW:
      return <ReviewScreen game={game} />;
    case InterferencePhase.GUESSING:
      return <GuessingScreen game={game} />;
    case InterferencePhase.ROUND_RESULT:
      return <RoundResultScreen game={game} />;
    case InterferencePhase.GAME_OVER:
      return <GameOverScreen game={game} />;
  }
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="h-full flex flex-col items-center justify-center p-6 gap-6">
          <div className="font-display text-2xl text-white tracking-wider">Something went wrong</div>
          <button
            onClick={() => window.location.reload()}
            className="btn-primary px-8 py-3 rounded-2xl text-white font-display tracking-wider"
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
