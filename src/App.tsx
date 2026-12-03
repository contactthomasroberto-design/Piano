import { useEffect, useState } from 'react';
import { piano } from './audio/piano';
import { inputBus } from './input/bus';
import { midiManager } from './input/midi';
import { micInput } from './input/mic';
import { progressStore, settingsStore, useSettings } from './store/store';
import { InputChip, useRoute } from './ui/common';
import { Course } from './ui/Course';
import { FreePlay } from './ui/FreePlay';
import { Home } from './ui/Home';
import { InputSetup } from './ui/InputSetup';
import { Library } from './ui/Library';
import { Player } from './ui/Player';
import { Settings } from './ui/Settings';

let notesBuffer = 0;

export default function App() {
  const route = useRoute();
  const s = useSettings();
  const [setup, setSetup] = useState(false);

  // premier lancement : choix de l'entrée
  useEffect(() => {
    if (!settingsStore.get().onboarded) setSetup(true);
  }, []);

  // son de l'app pour les touches jouées (sauf micro : le piano sonne déjà)
  useEffect(() => {
    piano.setVolume(s.volume);
  }, [s.volume]);
  useEffect(
    () =>
      inputBus.subscribe((e) => {
        const st = settingsStore.get();
        if (e.source === 'mic') {
          if (e.type === 'on') notesBuffer++;
          return;
        }
        const wantSound = e.source === 'midi' ? st.soundOnInput : true;
        if (e.type === 'on') {
          notesBuffer++;
          if (wantSound) piano.noteOn(e.midi, e.velocity);
        } else if (wantSound && !(e.source === 'midi' && midiManager.sustain)) piano.noteOff(e.midi);
      }),
    [],
  );
  useEffect(() => {
    const id = window.setInterval(() => {
      if (notesBuffer) {
        const n = notesBuffer;
        notesBuffer = 0;
        progressStore.set((p) => ({ notesPlayed: p.notesPlayed + n }));
      }
    }, 5000);
    return () => clearInterval(id);
  }, []);

  const closeSetup = () => {
    setSetup(false);
    settingsStore.set({ onboarded: true });
  };

  const [page, ...rest] = route.path;
  if (page === 'play' && rest[0]) {
    return (
      <>
        <Player songId={decodeURIComponent(rest[0])} query={route.query} />
        {setup && <InputSetup onClose={closeSetup} />}
      </>
    );
  }

  const link = (href: string, label: string, icon: string, active: boolean) => (
    <a className={`navlink ${active ? 'active' : ''}`} href={`#${href}`}>
      {icon} <span>{label}</span>
    </a>
  );

  return (
    <div className="shell">
      <nav className="topnav">
        <a className="brand" href="#/">
          <span className="brand-logo">♪</span>
          <span>Piano</span>
        </a>
        {link('/', 'Accueil', '🏠', !page)}
        {link('/course', 'Cours', '🎓', page === 'course')}
        {link('/library', 'Morceaux', '🎼', page === 'library')}
        {link('/free', 'Jeu libre', '🎹', page === 'free')}
        {link('/settings', 'Réglages', '⚙️', page === 'settings')}
        <span className="spacer" />
        <InputChip onClick={() => setSetup(true)} />
      </nav>
      {!page && <Home />}
      {page === 'course' && <Course />}
      {page === 'library' && <Library />}
      {page === 'free' && <FreePlay />}
      {page === 'settings' && <Settings />}
      {setup && <InputSetup onClose={closeSetup} />}
    </div>
  );
}

// reprise automatique des entrées mémorisées
export function bootInputs() {
  const st = settingsStore.get();
  if (midiManager.status === 'idle' && (st.preferredInput === 'midi' || st.onboarded)) {
    midiManager.enable().then(() => {
      if (st.midiDevice) midiManager.select(st.midiDevice);
    });
  }
  micInput.setSensitivity(st.micSensitivity);
}
