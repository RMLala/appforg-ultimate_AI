import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        window.dispatchEvent(new CustomEvent('appforge-sw-offline-ready'));
      },
      onNeedRefresh() {
        window.dispatchEvent(new CustomEvent('appforge-sw-update-available'));
      },
      onRegisterError() {
        // Silently ignore SW registration errors inside restricted iframes/WebViews
      },
    });
  } catch {
    // Ignore unsupported runtime environments
  }
}

createRoot(document.getElementById('root')!).render(<App />);
