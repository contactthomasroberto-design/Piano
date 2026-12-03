# Piano

Application web pour apprendre le piano, dans l’esprit de Simply Piano : cours progressifs, morceaux, retour en temps réel sur chaque note.

Elle fonctionne avec :

- **un clavier numérique / piano MIDI** (USB ou Bluetooth) via Web MIDI — Chrome, Edge, Opera, Android ;
- **un piano acoustique**, écouté par le micro (détection polyphonique, accords compris) — tous les navigateurs récents, iPhone et iPad inclus ;
- le **clavier de l’ordinateur** ou l’**écran tactile**, pour essayer sans instrument.

## Fonctionnalités

- **Cours** : 7 unités, 29 leçons (do central, position de do, main gauche, deux mains, accords, gammes, touches noires, classiques). Chaque leçon enchaîne des étapes *Écouter*, *Apprendre* et *Jouer*, avec étoiles et déblocage progressif.
- **Trois modes** : *Apprendre* (la musique s’arrête jusqu’à ce que tu joues les bonnes touches), *Jouer* (au tempo, notation parfaite / bonne / manquée / fausse, série, précision), *Écouter* (démo).
- **Deux vues** : notes qui tombent (cascade) ou partition défilante sur grande portée (clés de sol et de fa, altérations, lignes supplémentaires, hampes, crochets, points).
- Main droite, main gauche ou deux mains ; l’app peut jouer l’autre main.
- Tempo de 40 % à 150 %, métronome, boucle sur une plage de mesures, déplacement dans le morceau.
- Doigtés et noms des notes (Do Ré Mi ou C D E).
- **Bibliothèque** : 14 morceaux du domaine public (Beethoven, Bach, Mozart, Grieg, Pachelbel, traditionnels) et 18 exercices.
- **Import de fichiers MIDI** (.mid) : séparation automatique main droite / main gauche.
- **Jeu libre** : notes et accords reconnus en direct (Do, Lam/Do, Sol7…), affichés sur la portée.
- **Réglages** : choix du clavier MIDI, choix du micro, sensibilité, calibrage du bruit ambiant, test de latence, objectif quotidien.
- Progression enregistrée localement : étoiles, meilleurs scores, temps de pratique, série de jours.
- Son de piano échantillonné (Salamander Grand Piano), installable comme application (PWA).

## Détection au micro

`src/input/pitchDetector.ts` :

1. spectre sur fenêtre longue (~170 ms, zéro-paddée) pour séparer les demi-tons graves ;
2. blanchiment spectral ;
3. saillance harmonique de chaque note (avec l’inharmonicité des cordes de piano) ;
4. estimation itérative avec soustraction des harmoniques et critère de lissage spectral (les octaves jouées ensemble restent détectées) ;
5. bonus pour les notes attendues par l’exercice ;
6. détecteur d’attaques pour dater précisément chaque note et compter les notes répétées.

Tests : `npx vitest run` (signaux de piano synthétiques : notes isolées de do2 à sol6, accords, octaves, notes répétées, doubles croches, bruit, fausses notes).

Conseils : poser l’appareil près du piano, pièce calme, lancer le calibrage une fois. Sur un vrai piano, régler la sensibilité selon la pièce.

## Développement

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # version de production dans dist/
npx vitest run   # tests
```

React + TypeScript + Vite, Tone.js (son), @tonejs/midi (import MIDI). Rendu sur canvas.

## Mise en ligne

Le workflow `.github/workflows/deploy.yml` publie l’app sur GitHub Pages à chaque push sur `main`. À activer une fois : *Settings → Pages → Source : GitHub Actions*.

## Crédits

Échantillons de piano : Salamander Grand Piano V3, Alexander Holm (CC-BY 3.0), servis par tonejs.github.io.
