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

- The grid is **4 columns × 4 rows** (16 slots)
- Every slot follows the hand's continuous motion: even slots are downstrokes, odd slots are upstrokes (so each row reads `D U D U`)
- **Difficulty** — Beginner / Intermediate / Advanced / All; controls how many slots become rests (more rests = harder)
- **Preset Pattern** — choose from well-known strumming patterns (Basic Downstrokes, Eighth Notes, Campfire, Classic Rock, Pop Strum, Folk, Reggae Skank, Island Strum, Rumba, Funky 16ths, Ballad, Shuffle)
- **Free Edit** — toggle on to place any symbol (D, U, —, .) on any beat; off keeps the hand-motion direction locked
- Click any slot to cycle it: strum → rest (`—`) → ghost (`.`) → strum
- Ghost strum (`.`) is a muted, cut-short strum (plays a quiet, percussive tick)
- Only strummed slots produce sound; rests are silent, ghost strums are quiet
- Only strummed slots produce sound; rests are silent
- Pattern grid highlights the active slot as you play
- Lesson state (enabled, difficulty, pattern) is saved automatically

Strumming is one unbroken motion, so the direction alternates on every slot: even slots are
downstrokes, odd slots are upstrokes. A rest (`—`) means the hand moves but does not strum,
which is a real technique (skipping an upstroke or downstroke).

```
D U D U
D — D U
— U D U
D U — U
```


## Run

```bash
pip install -r requirements.txt
python main.py
```

Then open `http://127.0.0.1:8000`.

## Project structure

- `main.py` — FastAPI backend (settings + learning lesson APIs)
- `static/index.html` — UI
- `static/app.js` — audio scheduler, strum guide, learning lesson logic
- `static/style.css` — styles
- `settings.json` — persisted sound settings
- `learning.json` — persisted learning lesson state
