import './styles/tokens.css';
import './styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { caseFile } from './case';
import { GameProvider } from './game';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GameProvider caseFile={caseFile}>
      <App />
    </GameProvider>
  </StrictMode>,
);
