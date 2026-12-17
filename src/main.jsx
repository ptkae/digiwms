import React from 'react';
import ReactDOM from 'react-dom/client';
import 'driver.js/dist/driver.css';
import { Toaster } from 'sonner';
import { ThemeProvider } from './context/ThemeProvider';
import { LayoutProvider } from './context/LayoutProvider';
import App from './App';
import './config/fetchAuditInterceptor';
import './index.css';

// Reload otomatis sekali jika browser mencoba memuat chunk hash lama setelah deploy versi baru
window.addEventListener('vite:preloadError', () => {
  const key = 'digiwms_preload_reloaded';
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, '1');
    window.location.reload();
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider defaultTheme="light">
      <LayoutProvider>
        <App />
        <Toaster richColors position="bottom-right" />
      </LayoutProvider>
    </ThemeProvider>
  </React.StrictMode>
);
