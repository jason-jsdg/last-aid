import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { App } from './ui/App';
import { listenForNotificationActions } from './state/alarms';
import './styles.css';

registerSW({ immediate: true });
listenForNotificationActions();
// Ask the browser not to evict race data under storage pressure.
navigator.storage?.persist?.().catch(() => undefined);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
