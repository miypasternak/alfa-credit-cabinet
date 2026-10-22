import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app/App';

async function enableMocks() {
  // VITE_API_MODE=http — работаем с настоящим FastAPI; иначе встроенный мок-бэкенд в браузере
  if (import.meta.env.VITE_API_MODE === 'http') return;
  const { worker } = await import('./mocks/browser');
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
}

enableMocks().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
