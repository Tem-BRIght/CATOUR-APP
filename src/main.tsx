import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installGlobalErrorHandlers } from './services/errorReporting';

// ── Global error handlers ─────────────────────────────────────────────────────
// React's ErrorBoundary only catches render-phase errors; unhandled promise
// rejections from Firebase, Groq, or geolocation calls silently disappear.
installGlobalErrorHandlers();

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);