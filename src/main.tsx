import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App, { bootInputs } from './App';
import { piano } from './audio/piano';
import { installKeyboard } from './input/keyboard';
import './index.css';

installKeyboard();
bootInputs();

// le navigateur n'autorise le son qu'après une interaction
const unlock = () => {
  piano.start();
  window.removeEventListener('pointerdown', unlock);
  window.removeEventListener('keydown', unlock);
};
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// accès de diagnostic depuis la console du navigateur
import { inputBus } from './input/bus';
import { micInput } from './input/mic';
(window as unknown as { __piano: unknown }).__piano = { inputBus, micInput };
