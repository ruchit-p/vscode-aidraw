import React from 'react';
import ReactDOM from 'react-dom/client';
import { CanvasApp } from './CanvasApp';

// Acquire VSCode API
declare const acquireVsCodeApi: () => any;

// Initialize vscode API if available
if (typeof acquireVsCodeApi !== 'undefined') {
  try {
    (window as any).vscode = acquireVsCodeApi();
    console.log('VSCode API acquired successfully');
  } catch (error) {
    console.error('Failed to acquire VSCode API:', error);
  }
} else {
  console.warn('VSCode API not available - running in development mode');
}

// Create root element
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element not found');
}

// Render the app
const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <CanvasApp />
  </React.StrictMode>
);