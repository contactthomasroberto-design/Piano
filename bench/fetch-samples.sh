#!/usr/bin/env bash
# Télécharge des échantillons de vrais pianos (une note par fichier) et les convertit
# en PCM float32 mono 48 kHz : bench/samples/<jeu>/<midi>.f32
set -euo pipefail
cd "$(dirname "$0")/samples"
NAMES=(C Db D Eb E F Gb G Ab A Bb B)
fetch_gleitz() { # $1 = banque (FluidR3_GM, MusyngKite, FatBoy), $2 = instrument
  local bank=$1; local inst=${2:-acoustic_grand_piano}
  local set=$bank; [ "$inst" != acoustic_grand_piano ] && set="${bank}_${inst}"
  mkdir -p "$set"
  for m in $(seq 21 108); do
    [ -f "$set/$m.f32" ] && continue
    local n=${NAMES[$((m % 12))]}$(( m / 12 - 1 ))
    curl -sf "https://gleitz.github.io/midi-js-soundfonts/$bank/$inst-mp3/$n.mp3" -o /tmp/s_$set.mp3 || { echo "manque $set $n"; continue; }
    ffmpeg -loglevel error -y -i /tmp/s_$set.mp3 -ac 1 -ar 48000 -f f32le "$set/$m.f32"
  done &
}
fetch_salamander() {
  local set=Salamander; mkdir -p "$set"
  local SN=(C Cs D Ds E F Fs G Gs A As B)
  for m in $(seq 21 108); do
    local pc=$((m % 12)); case $pc in 0|3|6|9) ;; *) continue;; esac
    [ -f "$set/$m.f32" ] && continue
    local n=${SN[$pc]}$(( m / 12 - 1 ))
    curl -sf "https://tonejs.github.io/audio/salamander/$n.mp3" -o /tmp/sal.mp3 || { echo "manque sal $n"; continue; }
    ffmpeg -loglevel error -y -i /tmp/sal.mp3 -ac 1 -ar 48000 -f f32le "$set/$m.f32"
  done &
}
fetch_gleitz FluidR3_GM
fetch_gleitz MusyngKite
fetch_gleitz FatBoy
wait
# timbres supplémentaires pour l'entraînement (piano brillant, piano de bastringue désaccordé)
for b in FluidR3_GM MusyngKite FatBoy; do fetch_gleitz $b bright_acoustic_piano; fetch_gleitz $b honkytonk_piano; done
fetch_salamander
wait
du -sh .
# second jeu de test (piano échantillonné du dépôt nbrosowsky/tonejs-instruments)
if [ ! -d Tonejs ]; then
  mkdir -p Tonejs
  tmp=$(mktemp -d); (cd "$tmp" && GIT_LFS_SKIP_SMUDGE=1 git clone -q --depth 1 --filter=blob:none --sparse https://github.com/nbrosowsky/tonejs-instruments && cd tonejs-instruments && git sparse-checkout set samples/piano)
  for f in "$tmp"/tonejs-instruments/samples/piano/*.wav; do
    b=$(basename "$f" .wav); n=${b%%[0-9]*}; o=${b#$n}
    case $n in C) pc=0;; Cs) pc=1;; D) pc=2;; Ds) pc=3;; E) pc=4;; F) pc=5;; Fs) pc=6;; G) pc=7;; Gs) pc=8;; A) pc=9;; As) pc=10;; B) pc=11;; esac
    ffmpeg -loglevel error -y -i "$f" -ac 1 -ar 48000 -f f32le "Tonejs/$(( (o + 1) * 12 + pc )).f32"
  done
  rm -rf "$tmp"
fi
# Salamander Grand Piano multi-vélocité (sfzinstruments/SalamanderGrandPiano, CC-BY 3.0) : couches 4, 8, 12, 16
if [ ! -d SalamanderV16 ]; then
  tmp=$(mktemp -d)
  (cd "$tmp" && GIT_LFS_SKIP_SMUDGE=1 git clone -q --depth 1 --filter=blob:none --no-checkout https://github.com/sfzinstruments/SalamanderGrandPiano && cd SalamanderGrandPiano \
    && git sparse-checkout init --no-cone && printf 'Samples/*v4.flac\nSamples/*v8.flac\nSamples/*v12.flac\nSamples/*v16.flac\n' > .git/info/sparse-checkout && git checkout -q HEAD)
  for f in "$tmp"/SalamanderGrandPiano/Samples/*.flac; do
    b=$(basename "$f" .flac); v=${b##*v}; nm=${b%v*}; n=${nm%%[0-9]*}; o=${nm#$n}
    case $n in C) pc=0;; C#) pc=1;; D#|Ds) pc=3;; F#|Fs) pc=6;; A) pc=9;; esac
    mkdir -p "SalamanderV$v"
    ffmpeg -loglevel error -y -i "$f" -ac 1 -ar 48000 -f f32le "SalamanderV$v/$(( (o + 1) * 12 + pc )).f32"
  done
  rm -rf "$tmp"
fi
