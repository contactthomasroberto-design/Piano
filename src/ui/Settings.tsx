import { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { piano } from '../audio/piano';
import { inputBus } from '../input/bus';
import { midiManager } from '../input/midi';
import { micInput } from '../input/mic';
import { progressStore, settingsStore, useSettings } from '../store/store';
import { Seg, Toggle, useMic, useMidi } from './common';
import { MicStage } from './InputSetup';

export function Settings() {
  const s = useSettings();
  const midi = useMidi();
  const mic = useMic();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (mic === 'on') micInput.listDevices().then(setDevices);
  }, [mic]);
  const set = settingsStore.set;

  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <h1 style={{ marginBottom: 22 }}>Réglages</h1>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}>🎹 Clavier MIDI</h3>
        {midi.status === 'unsupported' && <p className="muted">Ce navigateur ne gère pas le Web MIDI (Safari / iOS). Utilise Chrome ou Edge, ou le micro.</p>}
        {midi.status === 'idle' && <button className="btn primary" onClick={() => midiManager.enable()}>Activer le MIDI</button>}
        {midi.status === 'denied' && <p>Accès MIDI refusé par le navigateur.</p>}
        {midi.status === 'ready' && (
          <>
            {midi.devices.length === 0 ? (
              <p className="muted">Aucun clavier branché pour l’instant.</p>
            ) : (
              <div className="row wrap">
                <span>Entrée :</span>
                <select value={s.midiDevice ?? ''} onChange={(e) => { const v = e.target.value || null; set({ midiDevice: v }); midiManager.select(v); }}>
                  <option value="">Tous ({midi.devices.map((d) => d.name).join(', ')})</option>
                  {midi.devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}
          </>
        )}
        <Toggle
          label="Son de l’application quand je joue"
          hint="À couper si ton clavier numérique a déjà son propre son."
          checked={s.soundOnInput}
          onChange={(v) => set({ soundOnInput: v })}
        />
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}>🎤 Piano acoustique (micro)</h3>
        <MicStage />
        {mic === 'on' && (
          <div className="row wrap" style={{ marginTop: 12 }}>
            {devices.length > 1 && (
              <select value={s.micDevice ?? ''} onChange={(e) => { const v = e.target.value || null; set({ micDevice: v }); micInput.start(v); }}>
                <option value="">Micro par défaut</option>
                {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Micro'}</option>)}
              </select>
            )}
            <button className="btn small ghost" onClick={() => micInput.stop()}>Couper le micro</button>
          </div>
        )}
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 4 }}>⏱️ Latence</h3>
        <p className="muted" style={{ marginTop: 0, fontSize: 14 }}>
          Si l’app te trouve toujours en retard alors que tu joues en rythme, calibre la latence : tape une touche en même temps que chaque clic.
        </p>
        <LatencyCalibration />
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}>👀 Affichage</h3>
        <div className="row wrap" style={{ justifyContent: 'space-between', padding: '6px 0 10px', borderBottom: '1px solid var(--line)' }}>
          <span>Noms des notes</span>
          <Seg value={s.naming} onChange={(v) => set({ naming: v })} options={[['fr', 'Do Ré Mi'], ['en', 'C D E']]} />
        </div>
        <div className="row wrap" style={{ justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
          <span>Vue par défaut</span>
          <Seg value={s.view} onChange={(v) => set({ view: v })} options={[['falling', 'Cascade'], ['staff', 'Partition']]} />
        </div>
        <Toggle label="Afficher le nom des notes" checked={s.showNoteNames} onChange={(v) => set({ showNoteNames: v })} />
        <Toggle label="Afficher les doigtés" checked={s.showFingers} onChange={(v) => set({ showFingers: v })} />
        <Toggle label="Clavier complet (88 touches)" checked={s.fullKeyboard} onChange={(v) => set({ fullKeyboard: v })} />
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}>🔊 Son</h3>
        <div className="row" style={{ padding: '6px 0 10px', borderBottom: '1px solid var(--line)' }}>
          <span style={{ width: 120 }}>Volume</span>
          <input type="range" min={-30} max={6} value={s.volume} style={{ flex: 1 }} onChange={(e) => { set({ volume: +e.target.value }); piano.setVolume(+e.target.value); }} />
        </div>
        <Toggle label="Métronome pendant le jeu" checked={s.metronome} onChange={(v) => set({ metronome: v })} />
        <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>
          Son de piano : Salamander Grand Piano (Alexander Holm, CC-BY 3.0), chargé à la première utilisation.
        </p>
      </section>

      <section className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}>🎯 Objectif</h3>
        <div className="row">
          <span style={{ width: 160 }}>Minutes par jour</span>
          <Seg value={String(s.dailyGoalMin)} onChange={(v) => set({ dailyGoalMin: +v })} options={[['5', '5'], ['10', '10'], ['15', '15'], ['20', '20'], ['30', '30']]} />
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginBottom: 10 }}>🗂️ Données</h3>
        <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>Ta progression est enregistrée dans ce navigateur.</p>
        <button
          className="btn ghost"
          onClick={() => {
            if (confirm('Effacer toute la progression (étoiles, leçons, série) ?')) progressStore.reset();
          }}
        >
          Réinitialiser la progression
        </button>
      </section>
    </div>
  );
}

function LatencyCalibration() {
  const s = useSettings();
  const [state, setState] = useState<'idle' | 'run' | 'done'>('idle');
  const [measured, setMeasured] = useState<number | null>(null);
  const clicks = useRef<number[]>([]);
  const taps = useRef<number[]>([]);
  useEffect(
    () =>
      inputBus.subscribe((e) => {
        if (e.type === 'on' && state === 'run') taps.current.push(e.time);
      }),
    [state],
  );
  const run = async () => {
    await piano.start();
    clicks.current = [];
    taps.current = [];
    setState('run');
    const ctx = Tone.getContext().rawContext as AudioContext;
    const outLat = ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
    const interval = 0.6;
    const t0 = performance.now();
    for (let i = 0; i < 12; i++) {
      piano.tick(i % 4 === 0, 0.5 + i * interval);
      if (i >= 4) clicks.current.push(t0 + (0.5 + i * interval) * 1000 + outLat);
    }
    window.setTimeout(() => {
      const offs: number[] = [];
      for (const c of clicks.current) {
        let best = Infinity;
        for (const t of taps.current) if (Math.abs(t - c) < Math.abs(best)) best = t - c;
        if (Math.abs(best) < 250) offs.push(best);
      }
      offs.sort((a, b) => a - b);
      const med = offs.length >= 4 ? Math.round(offs[Math.floor(offs.length / 2)]) : null;
      setMeasured(med);
      setState('done');
    }, (0.5 + 12 * interval) * 1000 + 400);
  };
  return (
    <div>
      <div className="row wrap">
        <button className="btn" onClick={run} disabled={state === 'run'}>
          {state === 'run' ? 'Tape sur les 8 derniers clics…' : 'Lancer le test (12 clics)'}
        </button>
        <span className="muted">Compensation actuelle : {s.latencyMs} ms</span>
        {s.latencyMs !== 0 && <button className="btn small ghost" onClick={() => settingsStore.set({ latencyMs: 0 })}>Remettre à 0</button>}
      </div>
      {state === 'done' &&
        (measured === null ? (
          <p className="muted">Pas assez de frappes détectées. Réessaie en jouant une touche sur chaque clic.</p>
        ) : (
          <p>
            Décalage mesuré : <b>{measured} ms</b>.{' '}
            <button className="btn small primary" onClick={() => settingsStore.set({ latencyMs: Math.max(-150, Math.min(300, measured)) })}>Appliquer</button>
          </p>
        ))}
    </div>
  );
}
