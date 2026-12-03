# Entraînement du réseau de reconnaissance des notes

Ces scripts produisent `src/input/noteNetWeights.ts`. Le pipeline Python (`features.py`) est
volontairement identique, opération par opération, au code du navigateur (`src/input/noteNet.ts`).

```bash
bash bench/fetch-samples.sh                     # échantillons de 15 pianos / couches de vélocité
npx tsx bench/gen-train.ts /tmp/train <jeux> 25 # musique aléatoire réaliste + augmentations
npx tsx bench/dump.ts /tmp/benchdump Salamander # scénarios de test
python3 bench/nn/build2.py "/tmp/train/*.json" /tmp/nn/train.npz
python3 bench/nn/build2.py "/tmp/benchdump/Salamander__*.json" /tmp/nn/val.npz
python3 bench/nn/train2.py --train /tmp/nn/train.npz --val /tmp/nn/val.npz --out net.pt --long --epochs 14
python3 bench/nn/export.py net.pt 32 src/input/noteNetWeights.ts
npx tsx bench/run.ts --sets Salamander,Tonejs   # mesure de bout en bout avec le code TypeScript
```

Dépendances Python : numpy, torch (CPU suffit).
