import React from 'react';
import { createRoot } from 'react-dom/client';
import { TodoProvider } from './context/TodoContext';
import { App } from './components/App';

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  root.render(
    <TodoProvider>
      <App />
    </TodoProvider>
  );
}
