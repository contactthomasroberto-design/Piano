import { useState } from 'react';
import { COURSE, type Lesson, type Unit } from '../music/course';
import { getSong } from '../music/library';
import { useProgress } from '../store/store';
import { Modal, Stars } from './common';
import { lessonStatus, nextLesson, startLessonStep } from './Home';

const MODE_ICON = { wait: '🐢', play: '🎯', listen: '🎧' } as const;
const HANDS = { R: 'Main droite', L: 'Main gauche', both: 'Deux mains' } as const;

export function Course() {
  const p = useProgress();
  const [open, setOpen] = useState<{ unit: Unit; lesson: Lesson } | null>(null);
  const next = nextLesson(p);
  const flat = COURSE.flatMap((u) => u.lessons);
  const lockedIds = new Set(flat.filter((_, i) => i > 0 && !lessonStatus(flat[i - 1], p).complete).map((l) => l.id));
  return (
    <div className="page">
      <h1 style={{ marginBottom: 6 }}>Cours</h1>
      <p className="muted" style={{ marginTop: 0, marginBottom: 26 }}>
        Chaque leçon alterne <b>Apprendre</b> (la musique attend que tu joues la bonne note), <b>Jouer</b> (en rythme, avec un score) et parfois <b>Écouter</b>.
      </p>
      {COURSE.map((unit, ui) => (
        <section className="unit" key={unit.id}>
          <div className="unit-head">
            <div className="unit-badge" style={{ background: unit.color }}>{ui + 1}</div>
            <div>
              <h2 style={{ fontSize: 20 }}>{unit.title}</h2>
              <div className="muted" style={{ fontSize: 13 }}>
                {unit.lessons.filter((l) => lessonStatus(l, p).complete).length} / {unit.lessons.length} leçons
              </div>
            </div>
          </div>
          <div className="lessons">
            {unit.lessons.map((lesson) => {
              const st = lessonStatus(lesson, p);
              const locked = lockedIds.has(lesson.id);
              const isNext = next.lesson.id === lesson.id;
              const total = st.stars.reduce((a, b) => a + b, 0);
              return (
                <button
                  key={lesson.id}
                  className={`lesson ${st.complete ? 'done' : ''} ${isNext ? 'next' : ''} ${locked && !isNext ? 'locked' : ''}`}
                  onClick={() => setOpen({ unit, lesson })}
                >
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <b>{lesson.title}</b>
                    {st.complete ? <span style={{ color: 'var(--ok)' }}>✓</span> : locked && !isNext ? <span>🔒</span> : null}
                  </div>
                  <div className="muted" style={{ fontSize: 13, minHeight: 34 }}>{lesson.goal}</div>
                  <div className="progressbar">
                    <div style={{ width: `${(st.done / st.total) * 100}%` }} />
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
                    <span className="muted">{st.done}/{st.total} étapes</span>
                    <Stars n={Math.round(total / st.total)} size={13} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {open && <LessonModal unit={open.unit} lesson={open.lesson} onClose={() => setOpen(null)} />}
    </div>
  );
}

function LessonModal({ unit, lesson, onClose }: { unit: Unit; lesson: Lesson; onClose: () => void }) {
  const p = useProgress();
  const st = lessonStatus(lesson, p);
  return (
    <Modal onClose={onClose}>
      <div className="muted" style={{ fontSize: 13, fontWeight: 700, color: unit.color }}>{unit.title.toUpperCase()}</div>
      <h2 style={{ margin: '4px 0 6px' }}>{lesson.title}</h2>
      <p className="muted" style={{ marginTop: 0 }}>{lesson.goal}</p>
      {lesson.steps.map((step, i) => {
        const song = getSong(step.song);
        const stars = st.stars[i];
        return (
          <div className="step" key={i}>
            <div className={`step-num ${stars > 0 ? 'done' : ''}`}>{stars > 0 ? '✓' : i + 1}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>
                {MODE_ICON[step.mode]} {step.label}
              </b>
              <div className="muted" style={{ fontSize: 13 }}>
                {song?.title} · {HANDS[step.hands]}
                {step.tempo && step.tempo !== 100 ? ` · tempo ${step.tempo} %` : ''}
              </div>
            </div>
            {step.mode !== 'listen' && <Stars n={stars} size={14} />}
            <button className="btn small primary" onClick={() => startLessonStep(lesson.id, i)}>▶</button>
          </div>
        );
      })}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn ghost" onClick={onClose}>Fermer</button>
        <button className="btn primary" onClick={() => startLessonStep(lesson.id, st.complete ? 0 : st.firstTodo)}>
          {st.complete ? 'Rejouer' : st.done ? 'Continuer' : 'Commencer'}
        </button>
      </div>
    </Modal>
  );
}
