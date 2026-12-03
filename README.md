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
- **Réglages** : choix du clavier MIDI, choix du micro, sensibilité, accord du piano détecté, test de latence, objectif quotidien.
- Progression enregistrée localement : étoiles, meilleurs scores, temps de pratique, série de jours.
- Son de piano échantillonné (Salamander Grand Piano), installable comme application (PWA).

## Reconnaissance des notes au micro

Le micro passe par un AudioWorklet, et toute l'analyse tourne dans un Worker (`src/input/noteNet.ts`, `src/input/transcriber.ts`) :

1. un détecteur d'attaques très sensible (flux spectral) propose des instants où une note a pu être frappée ;
2. pour chaque attaque, l'app compare le spectre juste avant et juste après, en deux résolutions, sur une échelle de 3 cases par demi-ton recalée sur l'accord réel du piano (estimé en continu, un piano désaccordé est compensé) ;
3. un petit réseau convolutif (20 000 paramètres, 108 Ko) décide quelles notes viennent d'être jouées. Il a été entraîné sur environ 6 heures de musique générée à partir d'échantillons de 14 pianos et couches de vélocité, avec réverbération, bruit de pièce, micro de téléphone, désaccord et clics parasites ;
4. les notes attendues par l'exercice ont un seuil plus bas ; au micro, une « fausse note » à l'octave ou à la douzième d'une note juste n'est pas comptée comme une erreur.

Mesure de bout en bout (`npx tsx bench/run.ts`) sur deux pianos absents de l'entraînement, 23 scénarios (morceaux de la bibliothèque, accords de 2 à 5 sons, doubles croches, notes répétées, pédale, téléphone + bruit, jeu doux, piano désaccordé de −35 et +25 cents), soit 3 306 notes :

| | précision | rappel | F1 |
|---|---|---|---|
| ancien détecteur (sur FluidR3, même banc) | 39 % | 75 % | 52 % |
| nouveau, jeu libre | 94,7 % | 98,1 % | 96,4 % |
| nouveau, l'app connaît les notes attendues | 96,0 % | 98,9 % | 97,4 % |

Ces chiffres viennent d'une version du réseau entraînée sans ces deux pianos ; le réseau livré a ensuite été réentraîné en les ajoutant. L'heure d'attaque est estimée à 3 ms près (médiane). Une note est reconnue environ 0,2 s après avoir été jouée. Les notes extrêmes (sous do2, au-dessus de do7) restent les moins fiables.

Le banc d'essai et les scripts d'entraînement sont dans `bench/` (voir `bench/nn/README.md`).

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
