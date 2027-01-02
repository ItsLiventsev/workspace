import { render } from 'preact';
import { App } from './app';
import './styles/tokens.css';
import './styles/app.css';

const root = document.getElementById('root');
if (root) render(<App />, root);

// P1-6: регистрация service worker (только http/https; file:// и отсутствие API — тихо пропускаем).
if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
