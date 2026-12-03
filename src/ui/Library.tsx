import { useMemo, useRef, useState } from 'react';
import { addImported, allExercises, allSongs, deleteImported, songFromMidi } from '../music/library';
import type { HandsChoice, Song } from '../music/types';
import type { PlayMode } from '../game/engine';
import { useProgress } from '../store/store';
import { Level, Modal, Seg, Stars, go } from './common';

const COVERS = ['#4f8cff', '#ff9a3c', '#2fd3a0', '#b06cff', '#ff5a8a', '#3cc6ff', '#ffc940'];
const ICONS = ['🎵', '🎶', '🎼', '🎹', '✨', '🌙', '🎻'];

function coverFor(s: Song) {
  let h = 0;
  for (const c of s.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return { bg: COVERS[h % COVERS.length], icon: s.imported ? '📁' : s.composer === 'Exercice' ? '🏋️' : ICONS[h % ICONS.length] };
}

export function bestStars(p: ReturnType<typeof useProgress>, id: string) {
  let m = 0;
  for (const [k, v] of Object.entries(p.scores)) if (k.startsWith(`${id}|`)) m = Math.max(m, v.stars);
  return m;
}

export function Library() {
  const p = useProgress();
  const [tab, setTab] = useState<'songs' | 'ex' | 'mine'>('songs');
  const [q, setQ] = useState('');
  const [level, setLevel] = useState(0);
  const [pick, setPick] = useState<Song | null>(null);
  const [err, setErr] = useState('');
  const [, force] = useState(0);
  const file = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const src = tab === 'ex' ? allExercises() : allSongs().filter((s) => (tab === 'mine' ? s.imported : !s.imported));
    const qq = q.trim().toLowerCase();
    return src.filter((s) => (!qq || `${s.title} ${s.composer} ${s.tags.join(' ')}`.toLowerCase().includes(qq)) && (!level || s.level === level));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, q, level, p]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    try {
      const song = songFromMidi(await f.arrayBuffer(), f.name);
      addImported(song);
      setTab('mine');
      force((x) => x + 1);
      setPick(song);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Fichier MIDI illisible.');
    }
  };

  return (
    <div className="page">
      <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 18 }}>
        <h1>Morceaux</h1>
        <div className="row">
          <input ref={file} type="file" accept=".mid,.midi,audio/midi" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          <button className="btn" onClick={() => file.current?.click()}>＋ Importer un fichier MIDI</button>
        </div>
      </div>
      {err && <p style={{ color: 'var(--bad)' }}>{err}</p>}
      <div className="row wrap" style={{ marginBottom: 18, gap: 12 }}>
        <Seg value={tab} onChange={setTab} options={[['songs', 'Morceaux'], ['ex', 'Exercices'], ['mine', 'Mes imports']]} />
        <input type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
        <select value={level} onChange={(e) => setLevel(+e.target.value)}>
          <option value={0}>Tous niveaux</option>
          {[1, 2, 3, 4, 5].map((l) => (
            <option key={l} value={l}>Niveau {l}</option>
          ))}
        </select>
      </div>
      {tab === 'mine' && list.length === 0 && (
        <div className="card muted">
          Importe un fichier <b>.mid</b> : l’app le transforme en morceau jouable (main droite / main gauche séparées automatiquement par piste ou autour du do central).
        </div>
      )}
      <div className="songs">
        {list.map((s) => {
          const c = coverFor(s);
          return (
            <button key={s.id} className="song" onClick={() => setPick(s)}>
              <div className="cover" style={{ background: c.bg }}>{c.icon}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <b className="clamp2">{s.title}</b>
                <div className="muted" style={{ fontSize: 13 }}>{s.composer}</div>
                <div className="row" style={{ marginTop: 6, justifyContent: 'space-between' }}>
                  <Level n={s.level} />
                  <Stars n={bestStars(p, s.id)} size={13} />
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {pick && (
        <SongSetup
          song={pick}
          onClose={() => setPick(null)}
          onDelete={pick.imported ? () => { deleteImported(pick.id); setPick(null); force((x) => x + 1); } : undefined}
        />
      )}
    </div>
  );
}

export function SongSetup({ song, onClose, onDelete }: { song: Song; onClose: () => void; onDelete?: () => void }) {
  const hasL = song.notes.some((n) => n.hand === 'L');
  const hasR = song.notes.some((n) => n.hand === 'R');
  const [hands, setHands] = useState<HandsChoice>(hasR ? 'R' : 'L');
  const [mode, setMode] = useState<PlayMode>('wait');
  const [tempo, setTempo] = useState(100);
  const p = useProgress();
  const handOpts: [HandsChoice, string][] = [];
  if (hasL) handOpts.push(['L', 'Main gauche']);
  if (hasR) handOpts.push(['R', 'Main droite']);
  if (hasL && hasR) handOpts.push(['both', 'Deux mains']);
  const score = p.scores[`${song.id}|${hands}|${mode}`];
  return (
    <Modal onClose={onClose}>
      <h2>{song.title}</h2>
      <div className="muted" style={{ marginBottom: 6 }}>
        {song.composer} · {song.timeSig[0]}/{song.timeSig[1]} · ♩ = {song.bpm}
      </div>
      {song.note && <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>{song.note}</p>}
      <div className="grid" style={{ marginTop: 16 }}>
        <div>
          <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>Mains</div>
          <Seg value={hands} onChange={setHands} options={handOpts} />
        </div>
        <div>
          <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>Mode</div>
          <Seg value={mode} onChange={setMode} options={[['wait', '🐢 Apprendre'], ['play', '🎯 Jouer'], ['listen', '🎧 Écouter']]} />
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
            {mode === 'wait' && 'La musique s’arrête et attend que tu joues les bonnes notes.'}
            {mode === 'play' && 'La musique avance au tempo : précision et rythme sont notés.'}
            {mode === 'listen' && 'L’app joue le morceau pour que tu l’entendes et le voies.'}
          </div>
        </div>
        <div>
          <div className="muted" style={{ fontSize: 13, marginBottom: 6 }}>Tempo : {tempo} % (♩ = {Math.round((song.bpm * tempo) / 100)})</div>
          <input type="range" min={40} max={150} step={5} value={tempo} onChange={(e) => setTempo(+e.target.value)} style={{ width: '100%' }} />
        </div>
      </div>
      {score && (
        <p className="muted" style={{ fontSize: 13 }}>
          Meilleur score : {score.best} % <Stars n={score.stars} size={13} />
        </p>
      )}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 18 }}>
        {onDelete ? <button className="btn ghost small" onClick={onDelete}>Supprimer</button> : <span />}
        <div className="row">
          <button className="btn ghost" onClick={onClose}>Annuler</button>
          <button className="btn primary" onClick={() => go(`/play/${song.id}?hands=${hands}&mode=${mode}&tempo=${tempo}`)}>▶ Jouer</button>
        </div>
      </div>
    </Modal>
  );
}
