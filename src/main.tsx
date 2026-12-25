import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ContextMenuProvider } from './components/ContextMenu';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary areaName="Half Harness">
      <ContextMenuProvider>
        <App />
      </ContextMenuProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
