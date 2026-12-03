import { ALL_LESSONS, type Lesson } from '../music/course';
import { streak, today, useProgress, useSettings, type Progress } from '../store/store';
import { go } from './common';

export function lessonStatus(l: Lesson, p: Progress) {
  const stars = l.steps.map((_, i) => p.steps[`${l.id}#${i}`] ?? 0);
  const done = stars.filter((s) => s > 0).length;
  return { done, total: l.steps.length, complete: done === l.steps.length, stars, firstTodo: Math.max(0, stars.findIndex((s) => s === 0)) };
}

export function nextLesson(p: Progress) {
  return ALL_LESSONS.find(({ lesson }) => !lessonStatus(lesson, p).complete) ?? ALL_LESSONS[ALL_LESSONS.length - 1];
}

export function startLessonStep(lessonId: string, step: number) {
  const entry = ALL_LESSONS.find((x) => x.lesson.id === lessonId);
  if (!entry) return;
  const s = entry.lesson.steps[step];
  go(`/play/${s.song}?hands=${s.hands}&mode=${s.mode}&tempo=${s.tempo ?? 100}&lesson=${lessonId}&step=${step}`);
}

export function Home() {
  const p = useProgress();
  const s = useSettings();
  const next = nextLesson(p);
  const st = lessonStatus(next.lesson, p);
  const todayMin = Math.floor((p.practice[today()] ?? 0) / 60);
  const goal = s.dailyGoalMin;
  const completedLessons = ALL_LESSONS.filter(({ lesson }) => lessonStatus(lesson, p).complete).length;
  const totalStars = Object.values(p.scores).reduce((a, x) => a + x.stars, 0);
  const pct = Math.min(1, todayMin / goal);
  return (
    <div className="page">
      <div className="hero">
        <div className="continue">
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div style={{ opacity: 0.8, fontWeight: 700, fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              {completedLessons === 0 && st.done === 0 ? 'Commencer le cours' : 'Continuer le cours'} · {next.unit.title}
            </div>
            <h1 style={{ fontSize: 30, margin: '8px 0 6px' }}>{next.lesson.title}</h1>
            <div style={{ opacity: 0.9 }}>{next.lesson.goal}</div>
            <div style={{ marginTop: 10, opacity: 0.85, fontSize: 14 }}>
              Étape {Math.min(st.done + 1, st.total)} sur {st.total}
            </div>
          </div>
          <button className="btn big" onClick={() => startLessonStep(next.lesson.id, st.firstTodo)}>
            ▶ {st.done === 0 ? 'Commencer' : 'Reprendre'}
          </button>
        </div>
        <div className="stat-grid">
          <div className="stat">
            <span className="muted">Objectif du jour</span>
            <b>
              {todayMin} / {goal} min
            </b>
            <div className="progressbar" style={{ marginTop: 8 }}>
              <div style={{ width: `${pct * 100}%` }} />
            </div>
          </div>
          <div className="stat">
            <span className="muted">Série</span>
            <b>🔥 {streak(p)} j</b>
          </div>
          <div className="stat">
            <span className="muted">Leçons terminées</span>
            <b>
              {completedLessons} / {ALL_LESSONS.length}
            </b>
          </div>
          <div className="stat">
            <span className="muted">Étoiles</span>
            <b style={{ color: 'var(--gold)' }}>★ {totalStars}</b>
          </div>
        </div>
      </div>

      <h2 style={{ margin: '34px 0 14px' }}>Explorer</h2>
      <div className="tiles">
        <a className="tile" href="#/course">
          <div className="ico">🎓</div>
          <b>Cours</b>
          <div className="muted">{ALL_LESSONS.length} leçons, du do central à Bach.</div>
        </a>
        <a className="tile" href="#/library">
          <div className="ico">🎼</div>
          <b>Morceaux</b>
          <div className="muted">Classiques, comptines, exercices et tes fichiers MIDI.</div>
        </a>
        <a className="tile" href="#/free">
          <div className="ico">🎹</div>
          <b>Jeu libre</b>
          <div className="muted">Joue librement : notes, accords et portée en direct.</div>
        </a>
        <a className="tile" href="#/settings">
          <div className="ico">⚙️</div>
          <b>Réglages</b>
          <div className="muted">Clavier MIDI, micro, calibrage, affichage.</div>
        </a>
      </div>
    </div>
  );
}
