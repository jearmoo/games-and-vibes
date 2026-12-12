import React from 'react';
import { MotionConfig } from 'motion/react';
import ReactDOM from 'react-dom/client';
import App, { ErrorBoundary } from './App';
import './socketListeners';
import { unlockSoundsOnFirstGesture } from './sounds';
import './index.css';

unlockSoundsOnFirstGesture();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </MotionConfig>
  </React.StrictMode>,
);
