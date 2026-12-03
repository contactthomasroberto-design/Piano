import type { HandsChoice } from './types';
import type { PlayMode } from '../game/engine';

export interface Step {
  song: string;
  hands: HandsChoice;
  mode: PlayMode;
  /** tempo en % du tempo du morceau */
  tempo?: number;
  label: string;
}

export interface Lesson {
  id: string;
  title: string;
  goal: string;
  steps: Step[];
}

export interface Unit {
  id: string;
  title: string;
  color: string;
  lessons: Lesson[];
}

const st = (song: string, hands: HandsChoice, mode: PlayMode, label: string, tempo?: number): Step => ({ song, hands, mode, label, tempo });

export const COURSE: Unit[] = [
  {
    id: 'u1', title: 'Premiers pas', color: '#5b8def',
    lessons: [
      { id: 'u1l1', title: 'Le do central', goal: 'Repérer le do et jouer en rythme.', steps: [
        st('ex-do', 'R', 'wait', 'Trouve le do'),
        st('ex-do', 'R', 'play', 'En rythme', 90),
      ] },
      { id: 'u1l2', title: 'Do, Ré, Mi', goal: 'Trois doigts, trois notes.', steps: [
        st('ex-cde', 'R', 'wait', 'Apprendre'),
        st('ex-cde', 'R', 'play', 'Jouer', 85),
      ] },
      { id: 'u1l3', title: 'Position de do', goal: 'Un doigt par touche, du do au sol.', steps: [
        st('ex-rh5', 'R', 'wait', 'Apprendre'),
        st('ex-rh5', 'R', 'play', 'Jouer', 90),
      ] },
      { id: 'u1l4', title: 'Première chanson', goal: 'Marie avait un petit agneau.', steps: [
        st('mary', 'R', 'listen', 'Écouter'),
        st('mary', 'R', 'wait', 'Apprendre'),
        st('mary', 'R', 'play', 'Jouer', 80),
      ] },
    ],
  },
  {
    id: 'u2', title: 'La main droite', color: '#2bb673',
    lessons: [
      { id: 'u2l1', title: 'Au clair de la lune', goal: 'Blanches et rondes.', steps: [
        st('clair', 'R', 'wait', 'Apprendre'),
        st('clair', 'R', 'play', 'Jouer', 85),
      ] },
      { id: 'u2l2', title: 'Frère Jacques', goal: 'Premières croches.', steps: [
        st('jacques', 'R', 'wait', 'Apprendre'),
        st('jacques', 'R', 'play', 'Jouer', 80),
      ] },
      { id: 'u2l3', title: 'Le rythme', goal: 'Rondes, blanches, noires, croches, notes pointées.', steps: [
        st('ex-rhythm', 'R', 'listen', 'Écouter'),
        st('ex-rhythm', 'R', 'play', 'Jouer', 85),
      ] },
      { id: 'u2l4', title: 'Hymne à la joie', goal: 'Un grand classique à la main droite.', steps: [
        st('ode', 'R', 'wait', 'Apprendre'),
        st('ode', 'R', 'play', 'Jouer', 80),
        st('ode', 'R', 'play', 'Au tempo', 100),
      ] },
    ],
  },
  {
    id: 'u3', title: 'La main gauche', color: '#f28c28',
    lessons: [
      { id: 'u3l1', title: 'Position de do à gauche', goal: 'Le pouce sur le sol, l’auriculaire sur le do.', steps: [
        st('ex-lh5', 'L', 'wait', 'Apprendre'),
        st('ex-lh5', 'L', 'play', 'Jouer', 85),
      ] },
      { id: 'u3l2', title: 'Les basses', goal: 'Alterner do et sol.', steps: [
        st('ex-bass', 'L', 'wait', 'Apprendre'),
        st('ex-bass', 'L', 'play', 'Jouer'),
      ] },
      { id: 'u3l3', title: 'Accompagner une chanson', goal: 'Jouer la basse pendant que l’app joue la mélodie.', steps: [
        st('twinkle', 'L', 'wait', 'Apprendre'),
        st('twinkle', 'L', 'play', 'Jouer', 90),
      ] },
    ],
  },
  {
    id: 'u4', title: 'Les deux mains', color: '#9b59b6',
    lessons: [
      { id: 'u4l1', title: 'Ensemble', goal: 'Mouvement parallèle et contraire.', steps: [
        st('ex-both-parallel', 'both', 'wait', 'Parallèle'),
        st('ex-both-contrary', 'both', 'wait', 'Contraire'),
        st('ex-both-contrary', 'both', 'play', 'Jouer', 90),
      ] },
      { id: 'u4l2', title: 'Question / réponse', goal: 'Passer d’une main à l’autre.', steps: [
        st('ex-both-alternate', 'both', 'wait', 'Apprendre'),
        st('ex-both-alternate', 'both', 'play', 'Jouer'),
      ] },
      { id: 'u4l3', title: 'Ah ! vous dirai-je, maman', goal: 'Mélodie et basse ensemble.', steps: [
        st('twinkle', 'R', 'play', 'Main droite', 90),
        st('twinkle', 'both', 'wait', 'Deux mains'),
        st('twinkle', 'both', 'play', 'Jouer', 85),
      ] },
      { id: 'u4l4', title: 'Hymne à la joie, deux mains', goal: 'La version complète.', steps: [
        st('ode', 'L', 'wait', 'Main gauche'),
        st('ode', 'both', 'wait', 'Deux mains'),
        st('ode', 'both', 'play', 'Jouer', 80),
      ] },
      { id: 'u4l5', title: 'Vive le vent', goal: 'Un morceau plus long.', steps: [
        st('jingle', 'R', 'wait', 'Main droite'),
        st('jingle', 'both', 'wait', 'Deux mains'),
        st('jingle', 'both', 'play', 'Jouer', 80),
      ] },
    ],
  },
  {
    id: 'u5', title: 'Accords', color: '#e74c3c',
    lessons: [
      { id: 'u5l1', title: 'Do, Fa, Sol', goal: 'Les trois accords de base à droite.', steps: [
        st('ex-chords-rh', 'R', 'wait', 'Apprendre'),
        st('ex-chords-rh', 'R', 'play', 'Jouer'),
      ] },
      { id: 'u5l2', title: 'Accords à gauche', goal: 'Les mêmes accords à la main gauche.', steps: [
        st('ex-chords-lh', 'L', 'wait', 'Apprendre'),
        st('ex-chords-lh', 'L', 'play', 'Jouer'),
      ] },
      { id: 'u5l3', title: 'Mélodie et accords', goal: 'Accompagner une mélodie.', steps: [
        st('ex-melody-chords', 'both', 'wait', 'Apprendre'),
        st('ex-melody-chords', 'both', 'play', 'Jouer', 90),
      ] },
      { id: 'u5l4', title: 'Joyeux anniversaire', goal: 'Mesure à 3 temps et anacrouse.', steps: [
        st('birthday', 'R', 'wait', 'Main droite'),
        st('birthday', 'both', 'wait', 'Deux mains'),
        st('birthday', 'both', 'play', 'Jouer', 85),
      ] },
    ],
  },
  {
    id: 'u6', title: 'Gammes et touches noires', color: '#16a085',
    lessons: [
      { id: 'u6l1', title: 'Gamme de do', goal: 'Le passage du pouce.', steps: [
        st('ex-scale-c-rh', 'R', 'wait', 'Main droite'),
        st('ex-scale-c-lh', 'L', 'wait', 'Main gauche'),
        st('ex-scale-c-both', 'both', 'play', 'Deux mains', 85),
      ] },
      { id: 'u6l2', title: 'Touches noires', goal: 'Se repérer sur les touches noires.', steps: [
        st('ex-black', 'R', 'wait', 'Apprendre'),
        st('ex-black', 'R', 'play', 'Jouer'),
      ] },
      { id: 'u6l3', title: 'Gamme de sol', goal: 'Le fa dièse.', steps: [
        st('ex-scale-g-rh', 'R', 'wait', 'Apprendre'),
        st('ex-scale-g-rh', 'R', 'play', 'Jouer'),
      ] },
      { id: 'u6l4', title: 'Le roi de la montagne', goal: 'Croches et altérations.', steps: [
        st('king', 'R', 'wait', 'Main droite'),
        st('king', 'both', 'wait', 'Deux mains'),
        st('king', 'both', 'play', 'Jouer', 75),
      ] },
    ],
  },
  {
    id: 'u7', title: 'Classiques', color: '#c0392b',
    lessons: [
      { id: 'u7l1', title: 'Arpèges', goal: 'Préparer les grands morceaux.', steps: [
        st('ex-arpeggio', 'R', 'wait', 'Main droite'),
        st('ex-arpeggio', 'both', 'play', 'Deux mains', 80),
      ] },
      { id: 'u7l2', title: 'Greensleeves', goal: 'Mesure à 3 temps et notes pointées.', steps: [
        st('greensleeves', 'R', 'wait', 'Main droite'),
        st('greensleeves', 'both', 'wait', 'Deux mains'),
        st('greensleeves', 'both', 'play', 'Jouer', 80),
      ] },
      { id: 'u7l3', title: 'Menuet en sol', goal: 'Le menuet du carnet d’Anna Magdalena Bach.', steps: [
        st('minuet', 'R', 'wait', 'Main droite'),
        st('minuet', 'both', 'wait', 'Deux mains'),
        st('minuet', 'both', 'play', 'Jouer', 75),
      ] },
      { id: 'u7l4', title: 'Lettre à Élise', goal: 'Le thème célèbre.', steps: [
        st('elise', 'R', 'wait', 'Main droite'),
        st('elise', 'both', 'wait', 'Deux mains'),
        st('elise', 'both', 'play', 'Jouer', 70),
      ] },
      { id: 'u7l5', title: 'Prélude de Bach', goal: 'Les arpèges du Clavier bien tempéré.', steps: [
        st('prelude', 'R', 'wait', 'Main droite'),
        st('prelude', 'both', 'wait', 'Deux mains'),
        st('prelude', 'both', 'play', 'Jouer', 75),
      ] },
    ],
  },
];

export const ALL_LESSONS = COURSE.flatMap((u) => u.lessons.map((l) => ({ unit: u, lesson: l })));
