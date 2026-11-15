import React from 'react';
import { createRoot } from 'react-dom/client';
import { TodoProvider } from './context/TodoContext';
import { App } from './components/App';
import './index.css';

// Initialize Capacitor status bar styling if running on native device
try {
  import('@capacitor/status-bar').then(({ StatusBar, Style }) => {
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    StatusBar.setBackgroundColor({ color: '#1a1b26' }).catch(() => {});
  });
} catch {}

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <React.StrictMode>
      <TodoProvider>
        <App />
      </TodoProvider>
    </React.StrictMode>
  );
}
