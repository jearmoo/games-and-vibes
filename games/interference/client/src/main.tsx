import React from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import App, { ErrorBoundary } from './App';
import WaveField from './waves/WaveField';
import './socketListeners';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <WaveField />
      {/* Everything sits in front of the waves. */}
      <div className="relative h-full">
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </div>
    </MotionConfig>
  </React.StrictMode>,
);
