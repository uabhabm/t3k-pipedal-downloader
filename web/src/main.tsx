import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { T3kPlayerProvider } from 'neural-amp-modeler-wasm';
import 'neural-amp-modeler-wasm/styles.css';
import { App } from './App.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <T3kPlayerProvider>
      <App />
    </T3kPlayerProvider>
  </StrictMode>,
);

// Service workers need a secure context; with the self-signed certificate the browser refuses to register one.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker not registered:', e));
  });
}
