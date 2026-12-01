# metronome

A premium, precise, web metronome powered by FastAPI and the Web Audio API, with a guitar **Learning Lesson** mode for practicing strumming patterns.

## Features

- **BPM control** (30–300) with slider and increment/decrement buttons
- **Time signature** (1–12 beats per bar)
- **Subdivisions** (quarter, 8th, 16th notes)
- **Sound settings** per beat type (first beat / accent, main beats, subdivisions) — wave type, pitch, volume, percussive drop
- **Warm, click-free synthesis** — smooth attack, filtered tone, bell-like accent and a subtle transient click
- **Live editing** — changing any sound control applies immediately, even while the metronome is playing
- **Speed Trainer** — auto-increases BPM every N bars up to a target
- **Strum Guide** — visual down/up strumming indicator
- **Learning Lesson** — random guitar strumming patterns as a practice lesson
- **Collapsible tools** — a menu button shows/hides the advanced tools on any screen (expanded on desktop, collapsed on phones)

## Sound Settings

Open the gear icon to edit each sound group:

- **Sound Set** — quick presets: Classic Click, Wood Block, Cowbell, Beep, Drum (or Custom after manual tweaks)
- **Reverb** — subtle room ambience (0–100%) to soften the harsh "in-your-ear" sound
- **First Beat (accent · red)** — the red downbeat that plays on beat 1 of every bar
- **Main Beats** — the remaining beats of the bar
- **Subdivisions** — the in-between notes

Each group has **Wave Type**, **Pitch (Hz)**, **Volume**, and **Percussive Drop**. Changes take
effect immediately as you edit them (no need to press SAVE while listening), and are persisted
with **SAVE SETTINGS**.

## Learning Lesson

Toggle **Learning Lesson** on to practice guitar strumming patterns.

- Every pattern is one bar of 4/4 and carries its own grid: **8th notes**, **16th notes**, or **triplets** (shuffle)
- Lesson timing follows the pattern's grid, so an 8th-note pattern is heard as 8th notes and a shuffle is heard in triplets — even when the metronome's **Subdivision** control is set to something else
- The grid uses 4 slots per row; the number of rows depends on the pattern length (8th-note patterns = 2 rows, triplets = 3 rows, 16th-note patterns = 4 rows)
- The hand moves continuously: on straight grids even slots are downstrokes and odd slots are upstrokes. On triplet/shuffle grids the beat and middle split continue downward while the third split is the swung upstroke
- **Difficulty** — Beginner / Intermediate / Advanced / All; controls the Random generator's grid and density. A preset keeps its own grade
- **Preset Pattern** — accurate, well-known patterns: Quarter-Note Downstrokes, Eighth-Note Strum, Down, Down-Up, Old Faithful, Pop Rock, Island Strum, Muted Groove, Ballad, Rumba, Reggae Skank, Sixteenth-Note Strum, Funky 16ths, Shuffle
- **Free Edit** — toggle on to place any symbol (D, U, —, .) on any slot; off keeps the hand-motion direction locked
- Click any slot to cycle it: strum → rest (`—`) → ghost (`.`) → strum
- Ghost strum (`.`) is a muted, cut-short strum (plays a quiet, percussive tick)
- Rests are silent, but the hand keeps moving through them
- Pattern grid highlights the active slot as you play
- Lesson state (enabled, difficulty, pattern) is saved automatically

The direction always comes from the strumming hand's continuous motion, not from an arbitrary
sequence. A rest (`—`) means the hand moves but does not touch the strings, which is a real
technique (a missed downstroke or upstroke).

```
Eighth-note grid (Old Faithful)
D — D U — U D U

Sixteenth-note grid (Funky 16ths)
D . D U — U . U D . D U — U . U

Triplet/shuffle grid (Shuffle)
D — U D — U D — U D — U
```


## Run

```bash
pip install -r requirements.txt
python main.py
```

Then open `http://127.0.0.1:8000`.

The app is served at `/` (the old `/static/index.html` URL redirects to it). To host
it under a subpath such as `/metronome/`, proxy that prefix to the app and strip it
(note the trailing slash in `proxy_pass`):

```nginx
location = /metronome { return 301 /metronome/; }

location /metronome/ {
    proxy_pass http://127.0.0.1:8000/;
    proxy_set_header Host $host;
}
```

All asset and API paths are relative, so the same build works at `/` locally and at
`/metronome/` behind the proxy.

## Project structure

- `main.py` — FastAPI backend (settings + learning lesson APIs)
- `static/index.html` — UI
- `static/app.js` — audio scheduler, strum guide, learning lesson logic
- `static/style.css` — styles
- `settings.json` — persisted sound settings
- `learning.json` — persisted learning lesson state
