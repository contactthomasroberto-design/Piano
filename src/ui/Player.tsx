import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { piano } from '../audio/piano';
import { Engine, type PlayMode, type Result } from '../game/engine';
import { inputBus } from '../input/bus';
import { micInput } from '../input/mic';
import { captureDiagnostic, shareOrDownload } from '../input/diagnostic';
import { ALL_LESSONS } from '../music/course';
import { getSong } from '../music/library';
import { noteName } from '../music/theory';
import type { HandsChoice, Song } from '../music/types';
import { rangeFor, type KeyRect } from '../render/keyboard';
import { render } from '../render/scene';
import { addPractice, recordScore, recordStep, settingsStore, useSettings } from '../store/store';
import { InputChip, Modal, Seg, go, useMic, useMidi } from './common';
import { startLessonStep } from './Home';
import { InputSetup } from './InputSetup';

export function Player({ songId, query }: { songId: string; query: URLSearchParams }) {
  const song = getSong(songId);
  if (!song) {
    return (
      <div className="page">
        <h2>Morceau introuvable</h2>
        <button className="btn" onClick={() => go('/library')}>Retour aux morceaux</button>
      </div>
    );
  }
  return <PlayerInner key={`${songId}|${query.toString()}`} song={song} query={query} />;
}

function PlayerInner({ song, query }: { song: Song; query: URLSearchParams }) {
  const settings = useSettings();
  const mic = useMic();
  const midi = useMidi();
  const lessonId = query.get('lesson');
  const stepIdx = query.has('step') ? +query.get('step')! : -1;
  const lessonEntry = lessonId ? ALL_LESSONS.find((x) => x.lesson.id === lessonId) : undefined;
  const lessonStep = lessonEntry?.lesson.steps[stepIdx];

  const hasL = song.notes.some((n) => n.hand === 'L');
  const hasR = song.notes.some((n) => n.hand === 'R');
  const [hands, setHands] = useState<HandsChoice>((query.get('hands') as HandsChoice) || (hasR ? 'R' : 'L'));
  const [mode, setMode] = useState<PlayMode>((query.get('mode') as PlayMode) || 'wait');
  const [tempo, setTempo] = useState(+(query.get('tempo') ?? 100) || 100);
  const [loop, setLoop] = useState(false);
  // au micro, l'accompagnement joué par le haut-parleur serait capté comme des notes : coupé par défaut
  const [accomp, setAccomp] = useState(() => micInput.status !== 'on');
  const [section, setSection] = useState<[number, number] | null>(null); // mesures
  const [started, setStarted] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [showInput, setShowInput] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [, setHud] = useState(0);

  const midiActive = midi.status === 'ready' && midi.devices.length > 0;
  const micMode = mic === 'on' && !midiActive;
  const barBeats = (song.timeSig[0] * 4) / song.timeSig[1];
  const pickup = song.pickup ?? 0;
  const measureStart = useCallback((k: number) => (pickup > 0 ? (k <= 1 ? 0 : pickup + (k - 2) * barBeats) : (k - 1) * barBeats), [pickup, barBeats]);
  const songEnd = useMemo(() => song.notes.reduce((m, n) => Math.max(m, n.time + n.dur), 0), [song]);
  const totalMeasures = Math.max(1, Math.ceil((songEnd - pickup) / barBeats - 1e-6) + (pickup > 0 ? 1 : 0));

  const engine = useMemo(() => {
    const sec: [number, number] | undefined = section ? [measureStart(section[0]), measureStart(section[1] + 1)] : undefined;
    return new Engine(song, {
      hands: mode === 'listen' ? 'both' : hands,
      mode,
      tempo: tempo / 100,
      section: sec,
      loop,
      metronome: settingsStore.get().metronome,
      accompaniment: accomp,
      latencyMs: settingsStore.get().latencyMs,
      micMode,
    });
  }, [song, hands, mode, tempo, section, loop, accomp, micMode, measureStart]);
  useEffect(() => {
    engine.opts.metronome = settings.metronome;
    engine.opts.latencyMs = settings.latencyMs;
  }, [engine, settings.metronome, settings.latencyMs]);

  const range = useMemo(() => rangeFor(song.notes.map((n) => n.midi), settings.fullKeyboard), [song, settings.fullKeyboard]);

  // ---- cycle de vie du moteur
  const engineRef = useRef(engine);
  useEffect(() => {
    engineRef.current = engine;
    let pending = false;
    engine.onChange = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        setHud((x) => x + 1);
      });
    };
    engine.onFinish = (r) => {
      piano.allOff();
      if (r.mode !== 'listen') recordScore(`${song.id}|${hands}|${mode}`, r.accuracy, r.stars);
      if (lessonId && lessonStep && lessonStep.mode === mode && (lessonStep.hands === hands || mode === 'listen')) {
        if (mode === 'listen' || r.stars > 0) recordStep(`${lessonId}#${stepIdx}`, mode === 'listen' ? 3 : r.stars);
      }
      setResult(r);
    };
    if (started) {
      setResult(null);
      engine.play();
    }
    return () => {
      engine.pause();
      engine.onChange = undefined;
      engine.onFinish = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  // ---- entrées
  useEffect(
    () =>
      inputBus.subscribe((e) => {
        engineRef.current.handleInput(e);
      }),
    [],
  );

  // ---- temps de pratique
  useEffect(() => {
    let acc = 0;
    const id = window.setInterval(() => {
      if (engineRef.current.playing) acc++;
      if (acc >= 10) {
        addPractice(acc);
        acc = 0;
      }
    }, 1000);
    return () => {
      clearInterval(id);
      addPractice(acc);
    };
  }, []);

  // ---- rendu canvas
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keysRef = useRef<{ keys: Map<number, KeyRect>; kbY: number } | null>(null);
  const optsRef = useRef({ settings, range });
  /** (temps, position) pour le diagnostic micro */
  const timeline = useRef<[number, number][]>([]);
  const [diagMsg, setDiagMsg] = useState('');
  const sendDiag = async () => {
    setDiagMsg('…');
    const file = await captureDiagnostic(30, {
      kind: 'player',
      song: song.id,
      hands,
      mode,
      tempo,
      bpm: song.bpm,
      timeline: timeline.current.slice(),
      expected: engine.expectedNow(),
    });
    if (!file) return setDiagMsg('micro inactif');
    setDiagMsg('');
    await shareOrDownload(file);
  };
  optsRef.current = { settings, range };
  useEffect(() => {
    const cv = canvasRef.current!;
    const ctx = cv.getContext('2d')!;
    let raf = 0;
    let lastHud = 0;
    const frame = (now: number) => {
      const e = engineRef.current;
      e.update(now);
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { settings: s, range: r } = optsRef.current;
      const out = render(ctx, w, h, e, inputBus.held, {
        naming: s.naming,
        showNoteNames: s.showNoteNames,
        showFingers: s.showFingers,
        range: r,
        view: s.view,
      }, now);
      keysRef.current = out;
      if (e.playing && now - (timeline.current[timeline.current.length - 1]?.[0] ?? 0) > 100) {
        timeline.current.push([Math.round(now), Math.round(e.beat * 1000) / 1000]);
        if (timeline.current.length > 600) timeline.current.shift();
      }
      if (e.playing && now - lastHud > 120) {
        lastHud = now;
        setHud((x) => x + 1);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---- clavier tactile
  const pointers = useRef(new Map<number, number>());
  const keyAt = (x: number, y: number): number | null => {
    const k = keysRef.current;
    if (!k || y < k.kbY) return null;
    const blackH = (canvasRef.current!.clientHeight - k.kbY) * 0.62;
    let hit: number | null = null;
    for (const r of k.keys.values()) {
      if (r.black && y < k.kbY + blackH && x >= r.x && x <= r.x + r.w) return r.midi;
      if (!r.black && x >= r.x && x < r.x + r.w) hit = r.midi;
    }
    return hit;
  };
  const onPointerDown = (ev: React.PointerEvent) => {
    piano.start();
    const rect = canvasRef.current!.getBoundingClientRect();
    const m = keyAt(ev.clientX - rect.left, ev.clientY - rect.top);
    if (m === null) return;
    (ev.target as HTMLElement).setPointerCapture(ev.pointerId);
    pointers.current.set(ev.pointerId, m);
    inputBus.emit({ type: 'on', midi: m, velocity: 90, source: 'screen', time: performance.now() });
  };
  const onPointerMove = (ev: React.PointerEvent) => {
    const prev = pointers.current.get(ev.pointerId);
    if (prev === undefined) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const m = keyAt(ev.clientX - rect.left, ev.clientY - rect.top);
    if (m !== null && m !== prev) {
      inputBus.emit({ type: 'off', midi: prev, velocity: 0, source: 'screen', time: performance.now() });
      inputBus.emit({ type: 'on', midi: m, velocity: 90, source: 'screen', time: performance.now() });
      pointers.current.set(ev.pointerId, m);
    }
  };
  const onPointerUp = (ev: React.PointerEvent) => {
    const m = pointers.current.get(ev.pointerId);
    if (m === undefined) return;
    pointers.current.delete(ev.pointerId);
    inputBus.emit({ type: 'off', midi: m, velocity: 0, source: 'screen', time: performance.now() });
  };

  // ---- commandes
  const begin = async () => {
    await piano.start();
    setStarted(true);
    setResult(null);
    engine.restart();
  };
  const togglePause = () => {
    if (!started) return begin();
    if (engine.finished) return begin();
    if (engine.playing) engine.pause();
    else engine.play();
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
      } else if (e.code === 'Escape' && !result) {
        go(lessonId ? '/course' : '/library');
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const handOpts: [HandsChoice, string][] = [];
  if (hasL) handOpts.push(['L', 'MG']);
  if (hasR) handOpts.push(['R', 'MD']);
  if (hasL && hasR) handOpts.push(['both', '2 mains']);

  // ---- HUD
  const g = engine.currentGroup;
  const waitingHint = engine.waiting && g ? g.notes.map((n) => noteName(n.midi, settings.naming, song.flats)).join(' + ') : null;
  const countIn = engine.playing && mode !== 'wait' && engine.beat < engine.start ? Math.ceil((engine.start - engine.beat) / engine.tickBeats - 1e-6) : 0;
  const acc = engine.accuracy();
  const [bannerOff, setBannerOff] = useState(() => sessionStorage.getItem('piano.bannerOff') === '1');
  const noInput = !midiActive && mic !== 'on' && !bannerOff;

  const nextAction = () => {
    if (!lessonEntry) return null;
    const steps = lessonEntry.lesson.steps;
    if (stepIdx + 1 < steps.length) return () => startLessonStep(lessonEntry.lesson.id, stepIdx + 1);
    const li = ALL_LESSONS.findIndex((x) => x.lesson.id === lessonEntry.lesson.id);
    const nl = ALL_LESSONS[li + 1];
    if (nl) return () => startLessonStep(nl.lesson.id, 0);
    return () => go('/course');
  };

  return (
    <div className="player">
      <div className="pbar">
        <button className="btn small ghost" onClick={() => go(lessonId ? '/course' : '/library')} title="Retour (Échap)">←</button>
        <div className="ptitle" title={song.title}>
          {song.title}
          {lessonStep && <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{lessonEntry?.lesson.title} · {lessonStep.label}</div>}
        </div>
        <button className="btn small primary" onClick={togglePause} style={{ minWidth: 44 }} title="Lecture / pause (Espace)">
          {engine.playing ? '❚❚' : '▶'}
        </button>
        <button className="btn small" onClick={begin} title="Recommencer">↺</button>
        <Seg value={mode} onChange={(v) => { setMode(v); setStarted(false); }} options={[['wait', '🐢 Apprendre'], ['play', '🎯 Jouer'], ['listen', '🎧 Écouter']]} />
        {mode !== 'listen' && handOpts.length > 1 && <Seg value={hands} onChange={(v) => { setHands(v); setStarted(false); }} options={handOpts} />}
        <div className="row" style={{ gap: 6 }} title="Tempo">
          <span className="muted" style={{ fontSize: 13 }}>♩</span>
          <input type="range" min={40} max={150} step={5} value={tempo} onChange={(e) => setTempo(+e.target.value)} style={{ width: 90 }} />
          <span style={{ fontSize: 13, width: 40 }}>{tempo}%</span>
        </div>
        <Seg value={settings.view} onChange={(v) => settingsStore.set({ view: v })} options={[['falling', 'Cascade'], ['staff', 'Partition']]} />
        <button className={`btn small ${showMore ? 'primary' : 'ghost'}`} onClick={() => setShowMore((x) => !x)}>⋯</button>
        <span className="spacer" />
        <InputChip onClick={() => setShowInput(true)} />
      </div>
      {showMore && (
        <div className="pbar" style={{ background: '#0f1226' }}>
          <label className="row" style={{ fontSize: 14 }}>
            <input type="checkbox" className="toggle" checked={settings.metronome} onChange={(e) => settingsStore.set({ metronome: e.target.checked })} /> Métronome
          </label>
          {mode !== 'listen' && hands !== 'both' && (
            <label className="row" style={{ fontSize: 14 }}>
              <input type="checkbox" className="toggle" checked={accomp} onChange={(e) => setAccomp(e.target.checked)} /> Jouer l’autre main
            </label>
          )}
          <label className="row" style={{ fontSize: 14 }}>
            <input type="checkbox" className="toggle" checked={settings.showNoteNames} onChange={(e) => settingsStore.set({ showNoteNames: e.target.checked })} /> Noms des notes
          </label>
          <label className="row" style={{ fontSize: 14 }}>
            <input type="checkbox" className="toggle" checked={settings.showFingers} onChange={(e) => settingsStore.set({ showFingers: e.target.checked })} /> Doigtés
          </label>
          <span className="row" style={{ fontSize: 14 }}>
            Mesures
            <select value={section?.[0] ?? 1} onChange={(e) => setSection([+e.target.value, Math.max(+e.target.value, section?.[1] ?? totalMeasures)])}>
              {Array.from({ length: totalMeasures }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            à
            <select value={section?.[1] ?? totalMeasures} onChange={(e) => setSection([Math.min(section?.[0] ?? 1, +e.target.value), +e.target.value])}>
              {Array.from({ length: totalMeasures }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            {section && <button className="btn small ghost" onClick={() => setSection(null)}>Tout</button>}
          </span>
          {mode !== 'listen' && (
            <label className="row" style={{ fontSize: 14 }}>
              <input type="checkbox" className="toggle" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Boucle
            </label>
          )}
          {mic === 'on' && (
            <button className="btn small ghost" onClick={sendDiag} title="Envoie les 30 dernières secondes entendues par le micro">
              🎤 Diagnostic micro (30 s) {diagMsg}
            </button>
          )}
        </div>
      )}
      {noInput && (
        <div className="banner">
          <span style={{ flex: 1, minWidth: 0 }}>🎹 Ni clavier MIDI ni micro : tu joues au clavier de l’ordinateur ou sur l’écran.</span>
          <button className="btn small" onClick={() => setShowInput(true)}>Connecter</button>
          <button className="btn small ghost" aria-label="Masquer" onClick={() => { sessionStorage.setItem('piano.bannerOff', '1'); setBannerOff(true); }}>✕</button>
        </div>
      )}
      <div
        className="timeline"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          engine.seek(engine.start + ((e.clientX - r.left) / r.width) * (engine.end - engine.start));
        }}
        title="Se déplacer dans le morceau"
      >
        <div style={{ width: `${engine.progress * 100}%` }} />
      </div>
      <div className="stage">
        <canvas ref={canvasRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
        {started && mode !== 'listen' && (
          <div className="hud">
            {mode === 'play' && (
              <div className="pill">
                <small>Série</small>
                {engine.stats.combo}
              </div>
            )}
            <div className="pill">
              <small>Précision</small>
              {engine.stats.perfect + engine.stats.good + engine.stats.missed + engine.stats.wrong > 0 ? `${acc}%` : '—'}
            </div>
            <div className="pill">
              <small>Mesure</small>
              {Math.max(1, engine.measureOf(Math.max(0, engine.beat)))}/{totalMeasures}
            </div>
          </div>
        )}
        {waitingHint && <div className={`hint ${settings.view === 'staff' ? 'light' : ''}`}>Joue : {waitingHint}</div>}
        {countIn > 0 && <div className="countin">{countIn}</div>}
        {!started && !result && (
          <div className="overlay-start">
            <div className="start-card">
              <h2 style={{ marginBottom: 6 }}>{song.title}</h2>
              <div className="muted" style={{ marginBottom: 16 }}>{song.composer}</div>
              <p style={{ marginTop: 0 }}>
                {mode === 'wait' && 'Les notes s’arrêtent sur la ligne jusqu’à ce que tu joues les bonnes touches. Prends ton temps.'}
                {mode === 'play' && 'Joue les notes au moment où elles touchent la ligne. Une mesure de décompte précède le départ.'}
                {mode === 'listen' && 'Écoute et regarde le morceau avant de le jouer.'}
              </p>
              {micMode && <p className="muted" style={{ fontSize: 13 }}>🎤 Micro actif : joue franchement, et laisse l’appareil près du piano.</p>}
              <button className="btn primary big" onClick={begin}>▶ Commencer</button>
              <div className="muted" style={{ fontSize: 12, marginTop: 12 }}>
                <kbd>Espace</kbd> lecture / pause · <kbd>Échap</kbd> quitter
              </div>
            </div>
          </div>
        )}
        {started && !engine.playing && !engine.finished && !result && (
          <div className="overlay-start" onClick={togglePause} style={{ cursor: 'pointer' }}>
            <div className="start-card">
              <h2>Pause</h2>
              <p className="muted">Clique ou appuie sur Espace pour reprendre.</p>
            </div>
          </div>
        )}
      </div>
      {result && (
        <ResultModal
          result={result}
          song={song}
          onRetry={begin}
          onClose={() => setResult(null)}
          onNext={nextAction()}
          onSlower={mode === 'play' && result.stars < 2 && tempo > 50 ? () => { setTempo(Math.max(40, tempo - 20)); setResult(null); setStarted(false); } : undefined}
          onLearn={mode === 'play' && result.stars < 1 ? () => { setMode('wait'); setResult(null); setStarted(false); } : undefined}
        />
      )}
      {showInput && <InputSetup onClose={() => setShowInput(false)} />}
    </div>
  );
}

function ResultModal({ result, song, onRetry, onClose, onNext, onSlower, onLearn }: {
  result: Result; song: Song; onRetry: () => void; onClose: () => void; onNext: (() => void) | null; onSlower?: () => void; onLearn?: () => void;
}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const ids = [1, 2, 3].map((i) => window.setTimeout(() => setShown(i), 250 + i * 300));
    return () => ids.forEach(clearTimeout);
  }, []);
  const listen = result.mode === 'listen';
  const title = listen ? 'Bien écouté !' : result.stars === 3 ? 'Parfait !' : result.stars === 2 ? 'Très bien !' : result.stars === 1 ? 'Réussi !' : 'Encore un effort';
  let tip = '';
  if (!listen) {
    if (result.early > result.late * 2 && result.early >= 3) tip = 'Tu joues souvent un peu en avance : écoute le métronome et attends que la note touche la ligne.';
    else if (result.late > result.early * 2 && result.late >= 3) tip = 'Tu joues souvent un peu en retard : anticipe la note suivante en regardant plus haut.';
    else if (result.wrong > result.total * 0.2) tip = 'Beaucoup de fausses notes : essaie le mode Apprendre ou baisse le tempo.';
    else if (result.missed > result.total * 0.2) tip = 'Plusieurs notes manquées : baisse le tempo, puis remonte-le petit à petit.';
  }
  return (
    <Modal width={480}>
      <h2 style={{ textAlign: 'center' }}>{title}</h2>
      <div className="muted" style={{ textAlign: 'center', marginTop: 4 }}>{song.title}</div>
      {!listen && (
        <>
          <div className="result-stars" style={{ margin: '14px 0 4px' }}>
            {[1, 2, 3].map((i) => (
              <span key={i} className={`s ${i <= result.stars && i <= shown ? 'on' : ''}`}>★</span>
            ))}
          </div>
          <div style={{ textAlign: 'center', fontSize: 34, fontWeight: 900 }}>{result.accuracy} %</div>
          <div className="kv">
            <div><b style={{ color: 'var(--ok)' }}>{result.perfect}</b><span>{result.mode === 'wait' ? 'Du 1er coup' : 'Parfaites'}</span></div>
            <div><b style={{ color: '#8fd3ff' }}>{result.good}</b><span>{result.mode === 'wait' ? 'Après erreur' : 'Bonnes'}</span></div>
            <div><b style={{ color: 'var(--accent2)' }}>{result.missed}</b><span>Manquées</span></div>
            <div><b style={{ color: 'var(--bad)' }}>{result.wrong}</b><span>Fausses</span></div>
          </div>
          {result.mode === 'play' && <p className="muted" style={{ textAlign: 'center', marginTop: 0 }}>Meilleure série : {result.maxCombo}</p>}
          {tip && <p style={{ background: 'var(--bg2)', padding: 12, borderRadius: 12, fontSize: 14 }}>💡 {tip}</p>}
        </>
      )}
      <div className="row wrap" style={{ justifyContent: 'center', marginTop: 16 }}>
        <button className="btn" onClick={onRetry}>↺ Rejouer</button>
        {onLearn && <button className="btn" onClick={onLearn}>🐢 Apprendre d’abord</button>}
        {onSlower && <button className="btn" onClick={onSlower}>Plus lent</button>}
        {onNext && (listen || result.stars > 0) ? (
          <button className="btn primary" onClick={onNext}>Suivant →</button>
        ) : (
          <button className="btn ghost" onClick={onClose}>Fermer</button>
        )}
      </div>
    </Modal>
  );
}
