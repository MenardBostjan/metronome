// Audio Context setup
const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioCtx;

// State
let bpm = 80;
let beatsPerBar = 4;
let subdivision = 4; // default to 16th notes
let isPlaying = false;
let currentBeat = 0;
let currentSubdivisionBeat = 0;
let nextNoteTime = 0.0;
let timerID;

// Speed Trainer State
let trainerEnabled = false;
let trainerIncrement = 2;
let trainerBars = 4;
let trainerTarget = 160;
let barsPassed = 0;
let strumGuideEnabled = true;
let notesInQueue = [];

// Learning Lesson State
let lessonEnabled = false;
let lessonDifficulty = "All";
let currentPattern = null;
let lessonStep = 0;
let freeEdit = false;
const patternSlots = [];

// Patterns are laid out 4 slots per row. Each pattern has its own step grid:
// 2 = eighth notes, 3 = triplets (shuffle), 4 = sixteenth notes. Timing is
// taken from the pattern, not from the metronome's Subdivision control, so
// every slot is actually heard and the hand always moves at the right speed.
const PATTERN_COLUMNS = 4;
const PATTERN_BEATS = 4;

// Well-known guitar strumming patterns, one bar of 4/4 each.
// D = downstroke, U = upstroke, - = rest (hand moves, no contact),
// . = ghost/muted strum. Directions follow the strumming hand's continuous
// motion: on straight grids downs fall on even slots and ups on odd slots; on
// triplet grids the beat and middle split continue downward while the third
// split is the swung upstroke.
const STRUM_PATTERNS = [
    { id: "basic-downs", name: "Quarter-Note Downstrokes", difficulty: "Beginner", stepsPerBeat: 2,
      pattern: ["D","-","D","-","D","-","D","-"] },
    { id: "eighths", name: "Eighth-Note Strum", difficulty: "Beginner", stepsPerBeat: 2,
      pattern: ["D","U","D","U","D","U","D","U"] },
    { id: "down-down-up", name: "Down, Down-Up", difficulty: "Beginner", stepsPerBeat: 2,
      pattern: ["D","-","D","U","D","-","D","U"] },
    { id: "old-faithful", name: "Old Faithful", difficulty: "Beginner", stepsPerBeat: 2,
      pattern: ["D","-","D","U","-","U","D","U"] },
    { id: "pop-rock", name: "Pop Rock", difficulty: "Beginner", stepsPerBeat: 2,
      pattern: ["D","-","D","U","D","U","D","U"] },
    { id: "island", name: "Island Strum", difficulty: "Intermediate", stepsPerBeat: 2,
      pattern: ["D","U","-","U","D","U","-","U"] },
    { id: "muted-groove", name: "Muted Groove", difficulty: "Intermediate", stepsPerBeat: 2,
      pattern: ["D",".","D","U",".","U","D","U"] },
    { id: "ballad", name: "Ballad", difficulty: "Intermediate", stepsPerBeat: 2,
      pattern: ["D","-","-","U","-","U","D","-"] },
    { id: "rumba", name: "Rumba", difficulty: "Intermediate", stepsPerBeat: 2,
      pattern: ["D","U","D","U",".","U","D","U"] },
    { id: "reggae", name: "Reggae Skank", difficulty: "Intermediate", stepsPerBeat: 2,
      pattern: ["-","U","-","U","-","U","-","U"] },
    { id: "sixteenths", name: "Sixteenth-Note Strum", difficulty: "Advanced", stepsPerBeat: 4,
      pattern: ["D","U","D","U","D","U","D","U","D","U","D","U","D","U","D","U"] },
    { id: "funky", name: "Funky 16ths", difficulty: "Advanced", stepsPerBeat: 4,
      pattern: ["D",".","D","U","-","U",".","U","D",".","D","U","-","U",".","U"] },
    { id: "shuffle", name: "Shuffle", difficulty: "Advanced", stepsPerBeat: 3,
      pattern: ["D","-","U","D","-","U","D","-","U","D","-","U"] },
];

const GRID_LABELS = { 2: "8th notes", 3: "Triplet shuffle", 4: "16th notes" };

function getStepsPerBeat(pattern) {
    const value = pattern && pattern.stepsPerBeat;
    return (value === 2 || value === 3 || value === 4) ? value : 2;
}

// Which way the hand is travelling at a given slot. This is what "locked"
// editing and the strum guide use, so a stroke can never fight the motion.
function strokeDirection(pattern, index) {
    const stepsPerBeat = getStepsPerBeat(pattern);
    if (stepsPerBeat === 3) {
        return (index % 3 === 2) ? "U" : "D";
    }
    return (index % 2 === 0) ? "D" : "U";
}

// Old saved lessons did not store a grid; infer it from the pattern length.
function normalizePattern(pattern) {
    if (!pattern || !Array.isArray(pattern.pattern) || pattern.pattern.length === 0) {
        return null;
    }
    const clean = pattern.pattern.map(stroke => (typeof stroke === "string" ? stroke : "-"));
    let stepsPerBeat = pattern.stepsPerBeat;
    if (stepsPerBeat !== 2 && stepsPerBeat !== 3 && stepsPerBeat !== 4) {
        const length = clean.length;
        if (length === 12) stepsPerBeat = 3;
        else if (length === 6 || length === 8) stepsPerBeat = 2;
        else stepsPerBeat = 4;
    }
    return Object.assign({}, pattern, {
        stepsPerBeat: stepsPerBeat,
        pattern: clean,
        difficulty: pattern.difficulty || "Intermediate"
    });
}

function strokeInfo(pattern, stroke, index) {
    if (stroke === "D") return { text: "⬇", className: "down" };
    if (stroke === "U") return { text: "⬆", className: "up" };
    if (stroke === ".D") return { text: ".⬇", className: "ghost" };
    if (stroke === ".U") return { text: ".⬆", className: "ghost" };
    if (stroke === ".") {
        const dir = strokeDirection(pattern, index);
        return { text: dir === "D" ? ".⬇" : ".⬆", className: "ghost" };
    }
    return { text: "—", className: "rest" };
}

function isGhostStroke(stroke) {
    return stroke === "." || stroke === ".D" || stroke === ".U";
}

// In lesson mode the pattern's own grid drives the scheduler. This means an
// eighth-note pattern is heard as eighth notes and a shuffle is heard in
// triplets, even if the metronome's subdivision is set to something else.
function getActiveSubdivision() {
    if (lessonEnabled && currentPattern) {
        return getStepsPerBeat(currentPattern);
    }
    return subdivision;
}

// Sound Settings State
let soundSettings = {
    firstBeat: { type: "triangle", frequency: 1100, volume: 1.0, percussiveDrop: true },
    mainBeat: { type: "sine", frequency: 850, volume: 0.9, percussiveDrop: true },
    subBeat: { type: "sine", frequency: 600, volume: 0.5, percussiveDrop: false },
    bpm: 80,
    soundSet: "classic",
    reverbMix: 0.15
};

// Sound set presets: a recipe for each beat group
const SOUND_SETS = {
    classic: {
        firstBeat: { type: "triangle", frequency: 1100, volume: 1.0, percussiveDrop: true },
        mainBeat: { type: "sine", frequency: 850, volume: 0.9, percussiveDrop: true },
        subBeat: { type: "sine", frequency: 600, volume: 0.5, percussiveDrop: false }
    },
    wood: {
        firstBeat: { type: "triangle", frequency: 900, volume: 1.0, percussiveDrop: true },
        mainBeat: { type: "triangle", frequency: 700, volume: 0.8, percussiveDrop: true },
        subBeat: { type: "sine", frequency: 500, volume: 0.4, percussiveDrop: true }
    },
    cowbell: {
        firstBeat: { type: "square", frequency: 800, volume: 1.0, percussiveDrop: true },
        mainBeat: { type: "square", frequency: 540, volume: 0.7, percussiveDrop: true },
        subBeat: { type: "square", frequency: 400, volume: 0.35, percussiveDrop: true }
    },
    beep: {
        firstBeat: { type: "sine", frequency: 1000, volume: 0.9, percussiveDrop: false },
        mainBeat: { type: "sine", frequency: 800, volume: 0.8, percussiveDrop: false },
        subBeat: { type: "sine", frequency: 600, volume: 0.4, percussiveDrop: false }
    },
    drum: {
        firstBeat: { type: "sine", frequency: 120, volume: 1.0, percussiveDrop: true },
        mainBeat: { type: "triangle", frequency: 400, volume: 0.7, percussiveDrop: true },
        subBeat: { type: "sine", frequency: 700, volume: 0.35, percussiveDrop: true }
    }
};

function makeImpulseResponse(ctx, duration, decay) {
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < length; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
        }
    }
    return impulse;
}

// Output bus (a gentle limiter so overlapping beats never clip) + reverb
let outputBus = null;
let reverbConvolver = null;
let reverbWetGain = null;

// Create/reuse the AudioContext
function ensureAudio() {
    if (!audioCtx) audioCtx = new AudioContext();
    if (!outputBus) {
        outputBus = audioCtx.createDynamicsCompressor();
        outputBus.threshold.value = -6;
        outputBus.knee.value = 6;
        outputBus.ratio.value = 12;
        outputBus.attack.value = 0.003;
        outputBus.release.value = 0.12;
        outputBus.connect(audioCtx.destination);

        reverbConvolver = audioCtx.createConvolver();
        reverbConvolver.buffer = makeImpulseResponse(audioCtx, 0.22, 3.2);
        reverbWetGain = audioCtx.createGain();
        reverbWetGain.gain.value = (typeof soundSettings.reverbMix === 'number') ? soundSettings.reverbMix * 0.45 : 0.06;
        reverbConvolver.connect(reverbWetGain);
        reverbWetGain.connect(outputBus);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
}

// Fetch initial settings
fetch('/api/settings')
    .then(res => res.json())
    .then(data => {
        if(data && data.firstBeat) {
            soundSettings = data;
            if (typeof data.bpm === 'number') {
                bpm = data.bpm;
                bpmText.textContent = bpm;
                bpmSlider.value = bpm;
            }
            if (typeof data.reverbMix === 'number') {
                applyReverbMix(data.reverbMix);
            }
            const ss = document.getElementById('soundSetSelect');
            if (ss) ss.value = data.soundSet || 'classic';
        }
    })
    .catch(err => console.error("Could not load settings", err));

// Load saved learning lesson state
function loadLearning() {
    fetch('/api/learning')
        .then(res => res.json())
        .then(data => {
            lessonEnabled = data.enabled === true;
            lessonDifficulty = data.difficulty || "All";
            currentPattern = normalizePattern(data.pattern);
            freeEdit = data.freeEdit === true;

            lessonToggle.checked = lessonEnabled;
            lessonSettings.style.display = lessonEnabled ? 'block' : 'none';
            lessonDifficultySelect.value = lessonDifficulty;
            if (!currentPattern && lessonEnabled) {
                currentPattern = generateRandomPattern();
            }
            if (currentPattern) renderPattern(currentPattern);
            applyFreeEditUI();
        })
        .catch(err => console.error("Could not load learning lesson", err));
}
loadLearning();

// Populate preset pattern menu
function populatePresetSelect() {
    if (!presetPatternSelect) return;
    presetPatternSelect.innerHTML = '<option value="">— Choose a preset —</option>';
    STRUM_PATTERNS.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.name} (${p.difficulty})`;
        presetPatternSelect.appendChild(opt);
    });
}

function saveLearning() {
    const payload = {
        enabled: lessonEnabled,
        difficulty: lessonDifficulty,
        pattern: currentPattern,
        patternId: currentPattern ? currentPattern.id : null,
        freeEdit: freeEdit
    };
    fetch('/api/learning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    }).catch(err => console.error("Failed to save learning lesson", err));
}

// UI Elements
const bpmSlider = document.getElementById('bpmSlider');
const downBpmBtn = document.getElementById('downBpmBtn');
const upBpmBtn = document.getElementById('upBpmBtn');
const bpmText = document.getElementById('bpmText');
const beatsText = document.getElementById('beatsText');
const minusBeatsBtn = document.getElementById('minusBeatsBtn');
const plusBeatsBtn = document.getElementById('plusBeatsBtn');
const playBtn = document.getElementById('playBtn');
const indicatorsContainer = document.getElementById('indicators');

// New UI Elements
const subdivisionSelect = document.getElementById('subdivisionSelect');
const trainerToggle = document.getElementById('trainerToggle');
const trainerSettings = document.getElementById('trainerSettings');
const trainerIncrementInput = document.getElementById('trainerIncrement');
const trainerBarsInput = document.getElementById('trainerBars');
const trainerTargetInput = document.getElementById('trainerTarget');
const strumToggle = document.getElementById('strumToggle');
const strumText = document.getElementById('strumText');

// Learning Lesson UI Elements
const lessonToggle = document.getElementById('lessonToggle');
const lessonSettings = document.getElementById('lessonSettings');
const lessonDifficultySelect = document.getElementById('lessonDifficulty');
const lessonGridInfo = document.getElementById('lessonGridInfo');
const newPatternBtn = document.getElementById('newPatternBtn');
const presetPatternSelect = document.getElementById('presetPatternSelect');
const freeEditBtn = document.getElementById('freeEditBtn');
populatePresetSelect();

function applyFreeEditUI() {
    if (!freeEditBtn) return;
    freeEditBtn.textContent = freeEdit ? 'On' : 'Off';
    freeEditBtn.classList.toggle('active', freeEdit);
    freeEditBtn.setAttribute('aria-pressed', freeEdit ? 'true' : 'false');
}

if (freeEditBtn) {
    freeEditBtn.addEventListener('click', () => {
        freeEdit = !freeEdit;
        applyFreeEditUI();
        saveLearning();
    });
}
const lessonNameEl = document.getElementById('lessonName');
const lessonDifficultyBadge = document.getElementById('lessonDifficultyBadge');
const patternGrid = document.getElementById('patternGrid');

// Mobile menu
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const advancedControls = document.getElementById('advancedControls');

// Modal UI Elements
const settingsModal = document.getElementById('settingsModal');
const settingsBtn = document.getElementById('settingsBtn');
const closeSettingsBtn = document.getElementById('closeSettingsBtn');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const resetSettingsBtn = document.getElementById('resetSettingsBtn');

const DEFAULT_SETTINGS = {
    firstBeat: { type: "triangle", frequency: 1100, volume: 1.0, percussiveDrop: true },
    mainBeat: { type: "sine", frequency: 850, volume: 0.9, percussiveDrop: true },
    subBeat: { type: "sine", frequency: 600, volume: 0.5, percussiveDrop: false },
    bpm: 80,
    soundSet: "classic",
    reverbMix: 0.15
};

// Initialize visual indicators
function setupIndicators() {
    indicatorsContainer.innerHTML = '';
    for (let i = 0; i < beatsPerBar; i++) {
        const ind = document.createElement('div');
        ind.className = 'indicator';
        indicatorsContainer.appendChild(ind);
    }
}
setupIndicators();

// Short decaying noise burst used for the click transient
let clickBuffer = null;
function getClickBuffer() {
    if (clickBuffer) return clickBuffer;
    const len = Math.floor(audioCtx.sampleRate * 0.03);
    clickBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = clickBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return clickBuffer;
}

// Synthesize one beat with a smooth, musical envelope.
// kind: 'accent' (first beat), 'main' (other beats) or 'sub' (subdivision)
function playBeat(setting, time, kind) {
    const freq = setting.frequency;
    const vol = Math.max(0.0001, setting.volume);
    const isAccent = kind === 'accent';
    const isGhost = kind === 'ghost';
    const decay = isGhost ? 0.05 : (isAccent ? 0.25 : (kind === 'main' ? 0.16 : 0.09));
    const attack = 0.002;

    // Softening low-pass filter removes harsh upper harmonics
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(10000, freq * (isAccent ? 6 : 4)), time);
    filter.Q.value = 0.6;
    filter.connect(outputBus);
    if (reverbConvolver) filter.connect(reverbConvolver);

    // Tonal body
    const osc = audioCtx.createOscillator();
    osc.type = setting.type;
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(filter);

    const peak = vol * 0.6;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    if (setting.percussiveDrop) {
        osc.frequency.setValueAtTime(freq * 1.2, time);
        osc.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.9), time + 0.035);
    } else {
        osc.frequency.setValueAtTime(freq, time);
    }

    osc.start(time);
    osc.stop(time + decay + 0.02);

    // Accent harmonic for a bell-like richness
    if (isAccent) {
        const harm = audioCtx.createOscillator();
        harm.type = 'sine';
        harm.frequency.setValueAtTime(freq * 2, time);
        const hg = audioCtx.createGain();
        harm.connect(hg);
        hg.connect(filter);
        hg.gain.setValueAtTime(0.0001, time);
        hg.gain.linearRampToValueAtTime(vol * 0.2, time + attack);
        hg.gain.exponentialRampToValueAtTime(0.0001, time + decay * 0.6);
        harm.start(time);
        harm.stop(time + decay);
    }

    // Subtle click transient for crisp definition
    const click = audioCtx.createBufferSource();
    click.buffer = getClickBuffer();
    const cf = audioCtx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.setValueAtTime(isAccent ? 4000 : 2800, time);
    cf.Q.value = 0.8;
    const cg = audioCtx.createGain();
    cg.gain.setValueAtTime(0.0001, time);
    cg.gain.linearRampToValueAtTime(vol * (isAccent ? 0.16 : 0.1), time + 0.001);
    click.connect(cf);
    cf.connect(cg);
    cg.connect(outputBus);
    if (reverbConvolver) cg.connect(reverbConvolver);
    click.start(time);
    click.stop(time + 0.03);
}

// Scheduler functions
function scheduleNote(beatNumber, subBeatNumber, time) {
    // In lesson mode the pattern advances as one continuous sequence, so every
    // slot is reached even if the time signature changes. The slot index is
    // stored with the queued note so the visuals use exactly the same slot.
    const lessonSlotIndex = (lessonEnabled && currentPattern && currentPattern.pattern.length)
        ? (lessonStep % currentPattern.pattern.length)
        : -1;
    notesInQueue.push({ beat: beatNumber, subBeat: subBeatNumber, time: time, slotIndex: lessonSlotIndex });

    // Determine which sound setting applies to this slot
    let setting, kind;
    if (beatNumber === 0 && subBeatNumber === 0) {
        setting = soundSettings.firstBeat;
        kind = 'accent';
    } else if (subBeatNumber === 0) {
        setting = soundSettings.mainBeat;
        kind = 'main';
    } else {
        setting = soundSettings.subBeat;
        kind = 'sub';
    }

    // When learning lesson is active, play the pattern's own grid. Rests are
    // silent, ghost strums are muted, and every other slot is a real strum.
    if (lessonEnabled && currentPattern) {
        const stroke = lessonSlotIndex >= 0 ? currentPattern.pattern[lessonSlotIndex] : '-';
        if (!stroke || stroke === '-') {
            return; // no sound on rests
        }
        if (isGhostStroke(stroke)) {
            ensureAudio();
            const ghostSetting = {
                type: setting.type,
                frequency: setting.frequency,
                volume: Math.max(0.0001, setting.volume * 0.22),
                percussiveDrop: true
            };
            playBeat(ghostSetting, time, 'ghost');
            return;
        }
        // Only real down/up strokes make a normal sound.
        if (stroke !== 'D' && stroke !== 'U') {
            return;
        }
    }

    // Audio playback
    ensureAudio();
    playBeat(setting, time, kind);
}

function nextNote() {
    const stepsPerBeat = getActiveSubdivision();
    const secondsPerBeat = 60.0 / bpm;
    const secondsPerSubdivision = secondsPerBeat / stepsPerBeat;
    
    nextNoteTime += secondsPerSubdivision;
    currentSubdivisionBeat++;
    if (lessonEnabled && currentPattern) lessonStep++;
    
    if (currentSubdivisionBeat >= stepsPerBeat) {
        currentSubdivisionBeat = 0;
        currentBeat++;
        
        if (currentBeat === beatsPerBar) {
            currentBeat = 0;
            barsPassed++;
            
            // Speed Trainer Logic
            if (trainerEnabled && barsPassed >= trainerBars) {
                barsPassed = 0;
                if (bpm < trainerTarget) {
                    bpm = Math.min(bpm + trainerIncrement, trainerTarget);
                    bpmText.textContent = bpm;
                    bpmSlider.value = bpm;
                }
            }
        }
    }
}

function scheduler() {
    // Schedule notes further ahead than browser timer interval to ensure no skips
    while (nextNoteTime < audioCtx.currentTime + 0.1) {
        scheduleNote(currentBeat, currentSubdivisionBeat, nextNoteTime);
        nextNote();
    }
    timerID = setTimeout(scheduler, 25.0);
}

// Learning Lesson functions
// Random patterns are generated on a musical grid (8th or 16th notes) instead
// of always using sixteenths, so the learner practises every subdivision.
const DIFFICULTY_PROFILES = {
    Beginner: { grids: [2], restChance: 0.18, ghostChance: 0.04 },
    Intermediate: { grids: [2, 4], restChance: 0.26, ghostChance: 0.10 },
    Advanced: { grids: [2, 4, 4], restChance: 0.34, ghostChance: 0.18 },
};
const DIFFICULTY_ORDER = ["Beginner", "Intermediate", "Advanced"];

function generateRandomPattern() {
    const difficulty = lessonDifficulty === "All"
        ? DIFFICULTY_ORDER[Math.floor(Math.random() * DIFFICULTY_ORDER.length)]
        : (DIFFICULTY_PROFILES[lessonDifficulty] ? lessonDifficulty : "Intermediate");
    const profile = DIFFICULTY_PROFILES[difficulty];
    const stepsPerBeat = profile.grids[Math.floor(Math.random() * profile.grids.length)];
    const slots = PATTERN_BEATS * stepsPerBeat;
    const gridPattern = { stepsPerBeat: stepsPerBeat };
    const pattern = [];

    for (let i = 0; i < slots; i++) {
        const direction = strokeDirection(gridPattern, i);
        const isBeatStart = i % stepsPerBeat === 0;
        // Keep downbeats more likely to sound; offbeats carry the syncopation.
        const restChance = isBeatStart ? profile.restChance * 0.35 : profile.restChance;

        if (i !== 0 && Math.random() < restChance) {
            pattern.push('-');
        } else if (i !== 0 && Math.random() < profile.ghostChance) {
            pattern.push('.');
        } else {
            pattern.push(direction);
        }
    }

    // Never leave a whole beat silent, so the hand motion stays readable.
    for (let beat = 0; beat < PATTERN_BEATS; beat++) {
        const start = beat * stepsPerBeat;
        const beatStrokes = pattern.slice(start, start + stepsPerBeat);
        if (beatStrokes.every(stroke => stroke === '-')) {
            pattern[start] = strokeDirection(gridPattern, start);
        }
    }

    return {
        id: 'rnd-' + Date.now() + '-' + Math.floor(Math.random() * 10000),
        name: 'Random ' + (GRID_LABELS[stepsPerBeat] || 'strum'),
        difficulty: difficulty,
        stepsPerBeat: stepsPerBeat,
        pattern: pattern,
    };
}

function pickRandomPattern() {
    currentPattern = generateRandomPattern();
    renderPattern(currentPattern);
    resetLessonPosition();
    saveLearning();
}

function applyStrokeToSlot(slot, pattern, index) {
    const info = strokeInfo(pattern, pattern.pattern[index], index);
    slot.textContent = info.text;
    slot.className = `pattern-slot ${info.className}`;
    slot.dataset.index = index;
}

function renderPattern(pattern) {
    pattern = normalizePattern(pattern);
    if (!pattern) {
        currentPattern = null;
        patternGrid.innerHTML = '';
        patternSlots.length = 0;
        lessonNameEl.textContent = 'No lesson selected';
        lessonDifficultyBadge.textContent = '';
        lessonDifficultyBadge.className = 'diff-badge';
        if (lessonGridInfo) lessonGridInfo.textContent = '';
        return;
    }

    currentPattern = pattern;
    lessonNameEl.textContent = pattern.name;
    lessonDifficultyBadge.textContent = pattern.difficulty;
    lessonDifficultyBadge.className = `diff-badge ${String(pattern.difficulty).toLowerCase()}`;
    if (lessonGridInfo) {
        lessonGridInfo.textContent = GRID_LABELS[getStepsPerBeat(pattern)] || '';
    }

    // Reflect the chosen preset in the dropdown (if any)
    if (presetPatternSelect) {
        const match = STRUM_PATTERNS.find(p => p.name === pattern.name);
        presetPatternSelect.value = match ? match.id : '';
    }

    patternGrid.style.gridTemplateColumns = `repeat(${PATTERN_COLUMNS}, 1fr)`;
    patternGrid.innerHTML = '';
    patternSlots.length = 0;
    pattern.pattern.forEach((stroke, i) => {
        const slot = document.createElement('div');
        applyStrokeToSlot(slot, pattern, i);

        // Click to cycle: strum -> rest -> ghost (.) -> strum. When free edit
        // is off, the direction comes from the hand's motion for that slot.
        slot.addEventListener('click', () => {
            const cur = currentPattern.pattern[i];
            let next;
            if (freeEdit) {
                // Free edit: cycle through every symbol, including ghost directions.
                if (cur === 'D') next = 'U';
                else if (cur === 'U') next = '-';
                else if (cur === '-') next = '.D';
                else if (cur === '.D') next = '.U';
                else next = 'D';
            } else {
                // Locked: the hand direction is fixed for this slot.
                if (cur === '-') next = '.';
                else if (cur === '.') next = strokeDirection(currentPattern, i);
                else next = '-';
            }
            currentPattern.pattern[i] = next;
            applyStrokeToSlot(slot, currentPattern, i);
            saveLearning();
        });
        patternGrid.appendChild(slot);
        patternSlots.push(slot);
    });

    saveLearning();
}

function clearPatternHighlight() {
    patternSlots.forEach(slot => slot.classList.remove('active'));
}

function highlightPatternSlot(index) {
    clearPatternHighlight();
    if (patternSlots[index]) patternSlots[index].classList.add('active');
}

// Restart the lesson from the top of the pattern when its timing changes.
// The metronome keeps its clock; only the pattern position is rewound.
function resetLessonPosition() {
    lessonStep = 0;
    if (!isPlaying) return;
    currentBeat = 0;
    currentSubdivisionBeat = 0;
    notesInQueue = [];
}

// Visual drawing loop
function draw() {
    requestAnimationFrame(draw);
    if (!isPlaying || !audioCtx) return;

    let currentTime = audioCtx.currentTime;

    // Process all notes whose time has come
    while (notesInQueue.length && notesInQueue[0].time <= currentTime + 0.01) {
        let currentNote = notesInQueue[0];
        notesInQueue.splice(0, 1); // remove from queue

        let b = currentNote.beat;
        let s = currentNote.subBeat;

        const indicators = document.querySelectorAll('.indicator');
        indicators.forEach(ind => ind.className = 'indicator'); 
        
        if (b === 0 && s === 0) {
            if (indicators[b]) indicators[b].classList.add('accent');
        } else if (s === 0) {
            if (indicators[b]) indicators[b].classList.add('active');
        } else {
            if (indicators[b]) indicators[b].classList.add('sub-active');
        }
        
        // Strum direction (learning lesson overrides default down/up)
        if (strumGuideEnabled) {
            if (lessonEnabled && currentPattern) {
                // Use the slot the scheduler stored with this note, so visuals
                // and audio always stay on the same step of the pattern.
                const slotIndex = (typeof currentNote.slotIndex === 'number') ? currentNote.slotIndex : -1;
                const stroke = slotIndex >= 0 ? currentPattern.pattern[slotIndex] : '-';
                const info = strokeInfo(currentPattern, stroke, slotIndex);

                if (info.className === 'down') {
                    strumText.textContent = '⬇ DOWN';
                    strumText.className = 'down';
                } else if (info.className === 'up') {
                    strumText.textContent = '⬆ UP';
                    strumText.className = 'up';
                } else if (info.className === 'ghost') {
                    strumText.textContent = info.text + ' GHOST';
                    strumText.className = 'muted';
                } else {
                    strumText.textContent = '—';
                    strumText.className = '';
                }
                highlightPatternSlot(slotIndex);
            } else {
                clearPatternHighlight();
                if (s % 2 === 0) {
                    strumText.textContent = '⬇ DOWN';
                    strumText.className = 'down';
                } else {
                    strumText.textContent = '⬆ UP';
                    strumText.className = 'up';
                }
            }
        } else {
            clearPatternHighlight();
        }
        
        // Remove pulse quickly
        setTimeout(() => {
            if(isPlaying && indicators[b]) {
                indicators[b].className = 'indicator';
            }
        }, 60);
    }
}
draw();

// Controls
function togglePlay() {
    if (isPlaying) {
        isPlaying = false;
        clearTimeout(timerID);
        playBtn.textContent = 'PLAY';
        playBtn.classList.remove('playing');
        
        // Reset visuals
        const indicators = document.querySelectorAll('.indicator');
        indicators.forEach(ind => ind.className = 'indicator');
        strumText.textContent = '-';
        strumText.className = '';
        clearPatternHighlight();
        notesInQueue = [];
    } else {
        ensureAudio();

        isPlaying = true;
        currentBeat = 0;
        currentSubdivisionBeat = 0;
        lessonStep = 0;
        barsPassed = 0;
        notesInQueue = [];
        nextNoteTime = audioCtx.currentTime + 0.05;
        playBtn.textContent = 'STOP';
        playBtn.classList.add('playing');
        scheduler();
    }
}

// Event Listeners
bpmSlider.addEventListener('input', (e) => {
    bpm = parseInt(e.target.value);
    bpmText.textContent = bpm;
    soundSettings.bpm = bpm;
    persistSoundSettings();
});

downBpmBtn.addEventListener('click', () => {
    if (bpm > 30) {
        bpm--;
        bpmText.textContent = bpm;
        bpmSlider.value = bpm;
        soundSettings.bpm = bpm;
        persistSoundSettings();
    }
});

upBpmBtn.addEventListener('click', () => {
    if (bpm < 300) {
        bpm++;
        bpmText.textContent = bpm;
        bpmSlider.value = bpm;
        soundSettings.bpm = bpm;
        persistSoundSettings();
    }
});

minusBeatsBtn.addEventListener('click', () => {
    if (beatsPerBar > 1) {
        beatsPerBar--;
        beatsText.textContent = `${beatsPerBar}/4`;
        setupIndicators();
        if(isPlaying) {
            currentBeat = 0;
            currentSubdivisionBeat = 0;
        }
    }
});

plusBeatsBtn.addEventListener('click', () => {
    if (beatsPerBar < 12) {
        beatsPerBar++;
        beatsText.textContent = `${beatsPerBar}/4`;
        setupIndicators();
        if(isPlaying) {
            currentBeat = 0;
            currentSubdivisionBeat = 0;
        }
    }
});

subdivisionSelect.addEventListener('change', (e) => {
    subdivision = parseInt(e.target.value);
    if(isPlaying) currentSubdivisionBeat = 0;
});

trainerToggle.addEventListener('change', (e) => {
    trainerEnabled = e.target.checked;
    trainerSettings.style.display = trainerEnabled ? 'block' : 'none';
    if(trainerEnabled) barsPassed = 0;
});

trainerIncrementInput.addEventListener('input', (e) => {
    trainerIncrement = parseInt(e.target.value) || 1;
});

trainerBarsInput.addEventListener('input', (e) => {
    trainerBars = parseInt(e.target.value) || 1;
});

trainerTargetInput.addEventListener('input', (e) => {
    trainerTarget = parseInt(e.target.value) || 30;
});

strumToggle.addEventListener('change', (e) => {
    strumGuideEnabled = e.target.checked;
    const strumIndicator = document.getElementById('strumIndicator');
    strumIndicator.style.display = strumGuideEnabled ? 'flex' : 'none';
    if (!strumGuideEnabled) {
        strumText.textContent = '-';
        strumText.className = '';
    }
});

// Learning Lesson controls
lessonToggle.addEventListener('change', (e) => {
    lessonEnabled = e.target.checked;
    lessonSettings.style.display = lessonEnabled ? 'block' : 'none';
    if (lessonEnabled && !currentPattern) {
        currentPattern = generateRandomPattern();
        renderPattern(currentPattern);
    }
    if (!lessonEnabled) {
        clearPatternHighlight();
        strumText.textContent = '-';
        strumText.className = '';
    }
    resetLessonPosition();
    saveLearning();
});

lessonDifficultySelect.addEventListener('change', (e) => {
    lessonDifficulty = e.target.value;
    // Difficulty is a setting for the Random generator. Presets keep their
    // own grade so selecting one never relabels the pattern inaccurately.
    if (currentPattern && String(currentPattern.id).startsWith('rnd-')) {
        pickRandomPattern();
    } else {
        saveLearning();
    }
});

if (presetPatternSelect) {
    presetPatternSelect.addEventListener('change', (e) => {
        const id = e.target.value;
        if (!id) return;
        const preset = STRUM_PATTERNS.find(p => p.id === id);
        if (!preset) return;
        currentPattern = normalizePattern({
            id: 'preset-' + preset.id + '-' + Date.now(),
            name: preset.name,
            difficulty: preset.difficulty,
            stepsPerBeat: preset.stepsPerBeat,
            pattern: preset.pattern.slice()
        });
        lessonDifficulty = preset.difficulty;
        lessonDifficultySelect.value = preset.difficulty;
        renderPattern(currentPattern);
        resetLessonPosition();
        saveLearning();
    });
}

newPatternBtn.addEventListener('click', () => {
    pickRandomPattern();
    if (presetPatternSelect) presetPatternSelect.value = '';
});

// Settings Modal Listeners
function populateSettingsForm() {
    document.getElementById('fbType').value = soundSettings.firstBeat.type;
    document.getElementById('fbFreq').value = soundSettings.firstBeat.frequency;
    document.getElementById('fbVol').value = soundSettings.firstBeat.volume;
    document.getElementById('fbDrop').checked = soundSettings.firstBeat.percussiveDrop;

    document.getElementById('mbType').value = soundSettings.mainBeat.type;
    document.getElementById('mbFreq').value = soundSettings.mainBeat.frequency;
    document.getElementById('mbVol').value = soundSettings.mainBeat.volume;
    document.getElementById('mbDrop').checked = soundSettings.mainBeat.percussiveDrop;

    document.getElementById('sbType').value = soundSettings.subBeat.type;
    document.getElementById('sbFreq').value = soundSettings.subBeat.frequency;
    document.getElementById('sbVol').value = soundSettings.subBeat.volume;
    document.getElementById('sbDrop').checked = soundSettings.subBeat.percussiveDrop;

    const ss = document.getElementById('soundSetSelect');
    if (ss) ss.value = soundSettings.soundSet || 'classic';
    const rm = document.getElementById('reverbMix');
    if (rm) rm.value = (typeof soundSettings.reverbMix === 'number') ? soundSettings.reverbMix : 0.15;
    const rmv = document.getElementById('reverbMixValue');
    if (rmv) rmv.textContent = Math.round(((typeof soundSettings.reverbMix === 'number') ? soundSettings.reverbMix : 0.15) * 100) + '%';
}

function applyReverbMix(mix) {
    soundSettings.reverbMix = mix;
    if (reverbWetGain) reverbWetGain.gain.value = mix * 0.45;
}

function applySoundSet(name) {
    const recipe = SOUND_SETS[name];
    if (!recipe) return;
    soundSettings.soundSet = name;
    soundSettings.firstBeat = JSON.parse(JSON.stringify(recipe.firstBeat));
    soundSettings.mainBeat = JSON.parse(JSON.stringify(recipe.mainBeat));
    soundSettings.subBeat = JSON.parse(JSON.stringify(recipe.subBeat));
    populateSettingsForm();
}

settingsBtn.addEventListener('click', () => {
    populateSettingsForm();
    settingsModal.classList.add('show');
});

// Collapse/expand the advanced tools. Works on every screen size.
function setToolsOpen(open) {
    if (!advancedControls || !mobileMenuBtn) return;
    advancedControls.classList.toggle('open', open);
    mobileMenuBtn.classList.toggle('open', open);
    mobileMenuBtn.setAttribute('aria-expanded', String(open));
    mobileMenuBtn.setAttribute('aria-label', open ? 'Hide tools' : 'Show tools');
}

if (mobileMenuBtn && advancedControls) {
    mobileMenuBtn.addEventListener('click', () => {
        setToolsOpen(!advancedControls.classList.contains('open'));
    });

    // Start expanded on desktop (there is room) and collapsed on phones.
    const desktopQuery = window.matchMedia('(min-width: 601px)');
    setToolsOpen(desktopQuery.matches);
    const syncToolsToViewport = (event) => setToolsOpen(event.matches);
    if (desktopQuery.addEventListener) {
        desktopQuery.addEventListener('change', syncToolsToViewport);
    } else if (desktopQuery.addListener) {
        desktopQuery.addListener(syncToolsToViewport);
    }
}

closeSettingsBtn.addEventListener('click', () => {
    settingsModal.classList.remove('show');
});

resetSettingsBtn.addEventListener('click', () => {
    soundSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    soundSettings.soundSet = 'classic';
    soundSettings.reverbMix = 0.15;
    bpm = (typeof soundSettings.bpm === 'number') ? soundSettings.bpm : bpm;
    bpmText.textContent = bpm;
    bpmSlider.value = bpm;
    applyReverbMix(0.15);
    populateSettingsForm();
});

function persistSoundSettings() {
    fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(soundSettings)
    }).catch(err => console.error("Failed to save", err));
}

// Read every sound control into soundSettings (including the first beat / accent)
function readSoundSettingsFromForm() {
    const num = (id, fallback) => {
        const v = parseFloat(document.getElementById(id).value);
        return isNaN(v) ? fallback : v;
    };
    soundSettings.firstBeat = {
        type: document.getElementById('fbType').value,
        frequency: num('fbFreq', soundSettings.firstBeat.frequency),
        volume: num('fbVol', soundSettings.firstBeat.volume),
        percussiveDrop: document.getElementById('fbDrop').checked
    };
    soundSettings.mainBeat = {
        type: document.getElementById('mbType').value,
        frequency: num('mbFreq', soundSettings.mainBeat.frequency),
        volume: num('mbVol', soundSettings.mainBeat.volume),
        percussiveDrop: document.getElementById('mbDrop').checked
    };
    soundSettings.subBeat = {
        type: document.getElementById('sbType').value,
        frequency: num('sbFreq', soundSettings.subBeat.frequency),
        volume: num('sbVol', soundSettings.subBeat.volume),
        percussiveDrop: document.getElementById('sbDrop').checked
    };
    const rm = parseFloat(document.getElementById('reverbMix').value);
    if (!isNaN(rm)) {
        soundSettings.reverbMix = rm;
        applyReverbMix(rm);
    }
    soundSettings.soundSet = 'custom';
    const ss = document.getElementById('soundSetSelect');
    if (ss) ss.value = 'custom';
    soundSettings.bpm = bpm;
}

// Apply sound changes immediately while the metronome is playing,
// so every sound (first beat, main beats, subdivisions) is adjustable live.
const liveSettingIds = [
    'fbType', 'fbFreq', 'fbVol', 'fbDrop',
    'mbType', 'mbFreq', 'mbVol', 'mbDrop',
    'sbType', 'sbFreq', 'sbVol', 'sbDrop'
];
liveSettingIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', readSoundSettingsFromForm);
    el.addEventListener('change', readSoundSettingsFromForm);
});

const soundSetSelect = document.getElementById('soundSetSelect');
if (soundSetSelect) {
    soundSetSelect.addEventListener('change', (e) => {
        const v = e.target.value;
        if (v && v !== 'custom' && SOUND_SETS[v]) {
            applySoundSet(v);
        } else {
            soundSettings.soundSet = v;
        }
    });
}

const reverbMixSlider = document.getElementById('reverbMix');
const reverbMixValue = document.getElementById('reverbMixValue');
if (reverbMixSlider) {
    reverbMixSlider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        applyReverbMix(v);
        if (reverbMixValue) reverbMixValue.textContent = Math.round(v * 100) + '%';
        soundSettings.soundSet = 'custom';
        if (soundSetSelect) soundSetSelect.value = 'custom';
    });
    reverbMixSlider.addEventListener('change', () => {
        persistSoundSettings();
    });
}

playBtn.addEventListener('click', togglePlay);

// Keyboard control
document.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
    }
});
