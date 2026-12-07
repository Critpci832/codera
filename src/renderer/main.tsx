import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/space-grotesk/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import './styles.css';
import { App } from './App';
createRoot(document.getElementById('root')!).render(<App />);
