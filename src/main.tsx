import { Component, StrictMode, type ReactNode } from 'react';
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

class Boundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { err: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div style={{ padding: 30, textAlign: 'center' }}>
        <h2>Oups, une erreur est survenue</h2>
        <p className="muted">{this.state.err}</p>
        <button className="btn primary" onClick={() => (window.location.hash = '/') && window.location.reload()}>Recharger</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </StrictMode>,
);

// accès de diagnostic depuis la console du navigateur
import { inputBus } from './input/bus';
import { micInput } from './input/mic';
(window as unknown as { __piano: unknown }).__piano = { inputBus, micInput };
