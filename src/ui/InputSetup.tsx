import { useEffect, useState } from 'react';
import { piano } from '../audio/piano';
import { inputBus } from '../input/bus';
import { midiManager } from '../input/midi';
import { micInput } from '../input/mic';
import { noteName } from '../music/theory';
import { settingsStore, useSettings } from '../store/store';
import { Modal, useMic, useMidi } from './common';

/** Assistant de connexion : clavier MIDI, piano acoustique (micro) ou clavier d'ordinateur. */
export function InputSetup({ onClose }: { onClose: () => void }) {
  const [stage, setStage] = useState<'choose' | 'midi' | 'mic' | 'keys'>('choose');
  return (
    <Modal onClose={onClose} width={540}>
      {stage === 'choose' && (
        <>
          <h2 style={{ marginBottom: 6 }}>Comment vas-tu jouer ?</h2>
          <p className="muted" style={{ marginTop: 0 }}>Tu peux changer à tout moment.</p>
          <button className="choice" onClick={() => { setStage('midi'); midiManager.enable(); settingsStore.set({ preferredInput: 'midi' }); }}>
            <span className="ico">🎹</span>
            <span>
              <b>Clavier numérique ou piano MIDI</b>
              <div className="muted" style={{ fontSize: 14 }}>Câble USB ou Bluetooth. Détection parfaite, même pour les accords rapides.</div>
            </span>
          </button>
          <button className="choice" onClick={() => { setStage('mic'); settingsStore.set({ preferredInput: 'mic' }); }}>
            <span className="ico">🎤</span>
            <span>
              <b>Piano acoustique (micro)</b>
              <div className="muted" style={{ fontSize: 14 }}>L’app écoute ton piano avec le micro de l’appareil.</div>
            </span>
          </button>
          <button className="choice" onClick={() => { setStage('keys'); settingsStore.set({ preferredInput: 'keyboard' }); }}>
            <span className="ico">⌨️</span>
            <span>
              <b>Clavier de l’ordinateur ou écran</b>
              <div className="muted" style={{ fontSize: 14 }}>Pour tester l’app sans instrument.</div>
            </span>
          </button>
        </>
      )}
      {stage === 'midi' && <MidiStage onDone={onClose} onBack={() => setStage('choose')} />}
      {stage === 'mic' && <MicStage onDone={onClose} onBack={() => setStage('choose')} />}
      {stage === 'keys' && (
        <>
          <h2>Clavier de l’ordinateur</h2>
          <p className="muted">Deux rangées de touches imitent un clavier de piano :</p>
          <p>
            Rangée du bas : <kbd>Z</kbd> <kbd>S</kbd> <kbd>X</kbd> <kbd>D</kbd> <kbd>C</kbd> <kbd>V</kbd> … = Do, Do♯, Ré, Ré♯, Mi, Fa…
            <br />
            Rangée du haut : <kbd>Q</kbd> <kbd>2</kbd> <kbd>W</kbd> <kbd>3</kbd> <kbd>E</kbd> … une octave au-dessus.
            <br />
            <kbd>←</kbd> <kbd>→</kbd> changent d’octave. Tu peux aussi toucher le clavier à l’écran.
          </p>
          <p className="muted" style={{ fontSize: 13 }}>Les touches suivent leur position physique : sur un clavier AZERTY, la rangée du bas commence par W.</p>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 18 }}>
            <button className="btn ghost" onClick={() => setStage('choose')}>Retour</button>
            <button className="btn primary" onClick={onClose}>C’est parti</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function useLastNotes() {
  const [last, setLast] = useState<number[]>([]);
  useEffect(
    () =>
      inputBus.subscribe((e) => {
        if (e.type === 'on') setLast((l) => [...l.slice(-7), e.midi]);
      }),
    [],
  );
  return last;
}

function MidiStage({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { devices, status } = useMidi();
  const last = useLastNotes();
  const s = useSettings();
  return (
    <>
      <h2>Clavier MIDI</h2>
      {status === 'unsupported' && (
        <p>
          Ce navigateur ne gère pas le MIDI (c’est le cas de Safari, notamment sur iPhone et iPad). Utilise Chrome, Edge ou Opera sur ordinateur ou Android,
          ou choisis le micro.
        </p>
      )}
      {status === 'denied' && <p>L’accès MIDI a été refusé. Autorise-le dans les réglages du site, puis recharge la page.</p>}
      {status === 'ready' && devices.length === 0 && <p className="muted">Aucun clavier détecté. Branche-le (ou allume le Bluetooth) : il apparaîtra ici automatiquement.</p>}
      {devices.length > 0 && (
        <>
          <p>
            Détecté : <b>{devices.map((d) => d.name).join(', ')}</b>
          </p>
          {devices.length > 1 && (
            <select value={s.midiDevice ?? ''} onChange={(e) => { const v = e.target.value || null; settingsStore.set({ midiDevice: v }); midiManager.select(v); }}>
              <option value="">Tous les claviers</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          )}
          <p className="muted">Appuie sur quelques touches pour vérifier :</p>
          <div className="notes-big">{last.map((m) => noteName(m, s.naming, false, true)).join(' ')}</div>
        </>
      )}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 18 }}>
        <button className="btn ghost" onClick={onBack}>Retour</button>
        <button className="btn primary" onClick={onDone}>Terminé</button>
      </div>
    </>
  );
}

export function MicStage({ onDone, onBack }: { onDone?: () => void; onBack?: () => void }) {
  const mic = useMic();
  const s = useSettings();
  const last = useLastNotes();
  const [level, setLevel] = useState(0);
  const [live, setLive] = useState<number[]>([]);
  const [calib, setCalib] = useState<'idle' | 'running' | 'done'>('idle');
  useEffect(() => {
    let raf = 0;
    const off = micInput.onFrame((f) => setLive(f.detected));
    const loop = () => {
      setLevel(micInput.level);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      off();
    };
  }, []);
  const start = async () => {
    micInput.setSensitivity(s.micSensitivity);
    await micInput.start(s.micDevice);
  };
  const runCalib = async () => {
    setCalib('running');
    await micInput.calibrate();
    setCalib('done');
  };
  return (
    <>
      <h2>Piano acoustique</h2>
      {mic === 'unsupported' && <p>Ce navigateur ne permet pas d’utiliser le micro.</p>}
      {mic === 'denied' && <p>L’accès au micro a été refusé. Autorise-le dans les réglages du navigateur puis réessaie.</p>}
      {mic === 'error' && <p>Impossible d’ouvrir le micro. Vérifie qu’aucune autre application ne l’utilise.</p>}
      {(mic === 'off' || mic === 'denied' || mic === 'error') && (
        <>
          <p className="muted">Place l’appareil sur le pupitre, près des cordes, dans une pièce calme. Évite les écouteurs Bluetooth (latence).</p>
          <button className="btn primary" onClick={start}>Activer le micro</button>
        </>
      )}
      {mic === 'starting' && <p className="muted">Ouverture du micro…</p>}
      {mic === 'on' && (
        <>
          <div className="row" style={{ marginBottom: 8 }}>
            <span className="muted" style={{ width: 70 }}>Niveau</span>
            <div className="meter" style={{ flex: 1 }}>
              <div style={{ width: `${Math.min(100, level * 900)}%` }} />
            </div>
          </div>
          <div className="row" style={{ marginBottom: 14 }}>
            <span className="muted" style={{ width: 70 }}>Sensibilité</span>
            <input
              type="range" min={0.1} max={1} step={0.05} value={s.micSensitivity} style={{ flex: 1 }}
              onChange={(e) => { const v = +e.target.value; settingsStore.set({ micSensitivity: v }); micInput.setSensitivity(v); }}
            />
          </div>
          <p style={{ marginBottom: 6 }}>
            <b>1.</b> Calibrage : reste silencieux 2 secondes.{' '}
            <button className="btn small" disabled={calib === 'running'} onClick={runCalib}>
              {calib === 'running' ? 'Écoute du silence…' : calib === 'done' ? 'Recalibrer ✓' : 'Calibrer'}
            </button>
          </p>
          <p style={{ marginBottom: 4 }}>
            <b>2.</b> Joue quelques notes, puis un accord :
          </p>
          <div className="muted" style={{ fontSize: 13 }}>Entendu maintenant : {live.map((m) => noteName(m, s.naming, false, true)).join(' + ') || '—'}</div>
          <div className="notes-big">{last.map((m) => noteName(m, s.naming, false, true)).join(' ')}</div>
          <p className="muted" style={{ fontSize: 13 }}>
            Des notes apparaissent alors que tu ne joues pas ? Baisse la sensibilité ou recalibre. Des notes manquent ? Monte-la, ou rapproche l’appareil.
          </p>
        </>
      )}
      {(onBack || onDone) && (
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 18 }}>
          {onBack ? <button className="btn ghost" onClick={onBack}>Retour</button> : <span />}
          {onDone && <button className="btn primary" onClick={() => { piano.start(); onDone(); }}>Terminé</button>}
        </div>
      )}
    </>
  );
}
