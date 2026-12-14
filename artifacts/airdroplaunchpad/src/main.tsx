import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { attemptChunkReload } from '@/lib/chunk-recovery';

import './index.css';

// When a new build is published while a browser tab is still open, lazy route
// chunks from the previous build no longer exist. Reload once to fetch the
// current index.html and matching asset hashes.
window.addEventListener('vite:preloadError', (event) => {
  if (attemptChunkReload()) {
    event.preventDefault();
  }
});

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
