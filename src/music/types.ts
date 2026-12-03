export type Hand = 'L' | 'R';

/** Une note de morceau. Les temps sont exprimés en noires (beats). */
export interface Note {
  midi: number;
  time: number;
  dur: number;
  hand: Hand;
  finger?: number;
}

export interface Song {
  id: string;
  title: string;
  composer: string;
  /** tempo en noires par minute */
  bpm: number;
  /** [numérateur, dénominateur] */
  timeSig: [number, number];
  /** décalage d'anacrouse en noires (la 1re barre de mesure tombe à `pickup`) */
  pickup?: number;
  /** écrire les altérations en bémols plutôt qu'en dièses */
  flats?: boolean;
  level: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  notes: Note[];
  /** morceau importé par l'utilisateur */
  imported?: boolean;
  note?: string;
}

export type HandsChoice = 'R' | 'L' | 'both';
