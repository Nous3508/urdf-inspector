import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './inspection-workbench.css';
import './inspection-layouts.css';
import './inspection-assistant.css';
import './inspection-motion.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
