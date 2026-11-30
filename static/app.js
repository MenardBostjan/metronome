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
let freeEdit = false;
const patternSlots = [];

// The lesson grid is 4 columns x 4 rows. Strumming is one continuous hand
// motion, so every row reads Down, Up, Down, Up and never resets between rows.
const PATTERN_COLUMNS = 4;
const PATTERN_ROWS = 4;

// Well-known guitar strumming patterns (16 slots, 4 bars of 4).
const STRUM_PATTERNS = [
    { id: "basic-downs", name: "Basic Downstrokes", difficulty: "Beginner", pattern: ["D","-","-","-","D","-","-","-","D","-","-","-","D","-","-","-"] },
    { id: "eighths", name: "Eighth Notes", difficulty: "Beginner", pattern: ["D","U","D","U","D","U","D","U","D","U","D","U","D","U","D","U"] },
    { id: "campfire", name: "Campfire", difficulty: "Beginner", pattern: ["D","U","-","U","D","U","-","U","D","U","-","U","D","U","-","U"] },
    { id: "classic-rock", name: "Classic Rock", difficulty: "Beginner", pattern: ["D","-","D","U","-","U","D","-","D","-","D","U","-","U","D","-"] },
    { id: "pop-strum", name: "Pop Strum", difficulty: "Intermediate", pattern: ["D","D","U","U","D","U","-","-","D","D","U","U","D","U","-","-"] },
    { id: "folk", name: "Folk Strum", difficulty: "Intermediate", pattern: ["D","-","D","U","D","U","-","U","D","-","D","U","D","U","-","U"] },
    { id: "reggae", name: "Reggae Skank", difficulty: "Intermediate", pattern: ["-","-","D","U","-","-","D","U","-","-","D","U","-","-","D","U"] },
    { id: "island", name: "Island Strum", difficulty: "Intermediate", pattern: ["D","D","U","-","U","D","U","-","D","D","U","-","U","D","U","-"] },
    { id: "rumba", name: "Rumba", difficulty: "Intermediate", pattern: ["D","-","D","U","-","D","U","D","-","U","D","-","D","U","-","U"] },
    { id: "funky", name: "Funky 16ths", difficulty: "Advanced", pattern: ["D","-","D","U","-","D","U","D","-","U","D","-","D","U","-","U"] },
    { id: "ballad", name: "Ballad", difficulty: "Advanced", pattern: ["D","-","-","U","D","-","U","-","D","-","-","U","D","-","U","-"] },
    { id: "shuffle", name: "Shuffle", difficulty: "Advanced", pattern: ["D","-","-","D","-","U","D","-","-","D","-","U","D","-","-","D"] },
];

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
            currentPattern = data.pattern || null;
            freeEdit = data.freeEdit === true;

            lessonToggle.checked = lessonEnabled;
            lessonSettings.style.display = lessonEnabled ? 'block' : 'none';
            lessonDifficultySelect.value = lessonDifficulty;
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
    // Queue note for precise visual synchronization
    notesInQueue.push({ beat: beatNumber, subBeat: subBeatNumber, time: time });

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

    // When learning lesson is active, skip sound on rests and play ghost strums muted
    if (lessonEnabled && currentPattern) {
        const totalSlots = beatsPerBar * subdivision;
        const slotIndex = Math.floor(((beatNumber * subdivision + subBeatNumber) / totalSlots) * currentPattern.pattern.length);
        const stroke = currentPattern.pattern[slotIndex];
        if (stroke === '-') {
            return; // no sound on rests
        }
        if (stroke === '.' || stroke === '.D' || stroke === '.U') {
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
    }

    // Audio playback
    ensureAudio();
    playBeat(setting, time, kind);
}

function nextNote() {
    const secondsPerBeat = 60.0 / bpm;
    const secondsPerSubdivision = secondsPerBeat / subdivision;
    
    nextNoteTime += secondsPerSubdivision;
    currentSubdivisionBeat++;
    
    if (currentSubdivisionBeat === subdivision) {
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
// Chance that a slot is a rest (hand moves but does not strum), by difficulty.
const REST_CHANCE = {
    Beginner: 0.15,
    Intermediate: 0.28,
    Advanced: 0.4,
};
const GHOST_CHANCE = {
    Beginner: 0.08,
    Intermediate: 0.14,
    Advanced: 0.2,
};

// Build a 16-slot pattern where each 4-slot row is D U D U, then turn some
// slots into rests. The stroke direction follows the hand's continuous motion,
// so slot parity decides the direction: even = downstroke, odd = upstroke.
function generateRandomPattern() {
    const difficulty = lessonDifficulty === "All" ? "Intermediate" : lessonDifficulty;
    const restChance = REST_CHANCE[difficulty] ?? REST_CHANCE.Intermediate;
    const ghostChance = GHOST_CHANCE[difficulty] ?? GHOST_CHANCE.Intermediate;
    const slots = PATTERN_COLUMNS * PATTERN_ROWS;
    const pattern = [];

    for (let i = 0; i < slots; i++) {
        // Always strum the downbeat so the pattern starts with a sound.
        if (i !== 0 && Math.random() < restChance) {
            pattern.push('-');
        } else if (i !== 0 && Math.random() < ghostChance) {
            pattern.push('.');
        } else {
            pattern.push(i % 2 === 0 ? 'D' : 'U');
        }
    }

    // Never leave a whole row silent, so the hand motion stays readable.
    for (let row = 0; row < PATTERN_ROWS; row++) {
        const start = row * PATTERN_COLUMNS;
        const rowSlots = pattern.slice(start, start + PATTERN_COLUMNS);
        if (rowSlots.every(stroke => stroke === '-')) {
            const idx = start + (row % 2);
            pattern[idx] = idx % 2 === 0 ? 'D' : 'U';
        }
    }

    return {
        id: 'rnd-' + Date.now() + '-' + Math.floor(Math.random() * 10000),
        name: 'Strumming Pattern',
        difficulty: difficulty,
        pattern: pattern,
    };
}

function pickRandomPattern() {
    currentPattern = generateRandomPattern();
    renderPattern(currentPattern);
    saveLearning();
}

function renderPattern(pattern) {
    currentPattern = pattern;
    lessonNameEl.textContent = pattern.name;
    lessonDifficultyBadge.textContent = pattern.difficulty;
    lessonDifficultyBadge.className = `diff-badge ${pattern.difficulty.toLowerCase()}`;

    // Reflect the chosen preset in the dropdown (if any)
    if (presetPatternSelect) {
        const match = STRUM_PATTERNS.find(p => p.name === pattern.name);
        presetPatternSelect.value = match ? match.id : '';
    }

    patternGrid.innerHTML = '';
    patternSlots.length = 0;
    pattern.pattern.forEach((stroke, i) => {
        const slot = document.createElement('div');
        slot.className = 'pattern-slot';
        slot.dataset.index = i;
        if (stroke === 'D') {
            slot.textContent = '⬇';
            slot.classList.add('down');
        } else if (stroke === 'U') {
            slot.textContent = '⬆';
            slot.classList.add('up');
        } else if (stroke === '.D') {
            slot.textContent = '.⬇';
            slot.classList.add('ghost');
        } else if (stroke === '.U') {
            slot.textContent = '.⬆';
            slot.classList.add('ghost');
        } else if (stroke === '.') {
            slot.textContent = (i % 2 === 0 ? '.⬇' : '.⬆');
            slot.classList.add('ghost');
        } else {
            slot.textContent = '—';
            slot.classList.add('rest');
        }
        // Click to cycle: strum -> rest -> ghost (.) -> strum. Direction follows
        // the hand's motion for that slot (even = down, odd = up).
        slot.addEventListener('click', () => {
            const cur = currentPattern.pattern[i];
            let next;
            if (freeEdit) {
                // Free edit: cycle through every symbol, including both ghost directions
                if (cur === 'D') next = 'U';
                else if (cur === 'U') next = '-';
                else if (cur === '-') next = '.D';
                else if (cur === '.D') next = '.U';
                else next = 'D';
            } else {
                // Locked: direction follows hand motion
                if (cur === '-') next = '.';
                else if (cur === '.') next = (i % 2 === 0 ? 'D' : 'U');
                else next = '-';
            }
            currentPattern.pattern[i] = next;
            if (next === 'D') {
                slot.textContent = '⬇';
                slot.classList.remove('up', 'rest', 'ghost');
                slot.classList.add('down');
            } else if (next === 'U') {
                slot.textContent = '⬆';
                slot.classList.remove('down', 'rest', 'ghost');
                slot.classList.add('up');
            } else if (next === '.D') {
                slot.textContent = '.⬇';
                slot.classList.remove('down', 'up', 'rest');
                slot.classList.add('ghost');
            } else if (next === '.U') {
                slot.textContent = '.⬆';
                slot.classList.remove('down', 'up', 'rest');
                slot.classList.add('ghost');
            } else if (next === '.') {
                slot.textContent = (i % 2 === 0 ? '.⬇' : '.⬆');
                slot.classList.remove('down', 'up', 'rest');
                slot.classList.add('ghost');
            } else {
                slot.textContent = '—';
                slot.classList.remove('down', 'up', 'ghost');
                slot.classList.add('rest');
            }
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
                // Map the note being played (not the scheduler's next note)
                // to the 16-slot strumming pattern.
                const totalSlots = beatsPerBar * subdivision;
                const slotIndex = Math.min(
                    currentPattern.pattern.length - 1,
                    Math.floor(((b * subdivision + s) / totalSlots) * currentPattern.pattern.length)
                );
                const stroke = currentPattern.pattern[slotIndex];

                if (stroke === 'D') {
                    strumText.textContent = '⬇ DOWN';
                    strumText.className = 'down';
                } else if (stroke === 'U') {
                    strumText.textContent = '⬆ UP';
                    strumText.className = 'up';
                } else if (stroke === '.D') {
                    strumText.textContent = '.⬇ GHOST';
                    strumText.className = 'muted';
                } else if (stroke === '.U') {
                    strumText.textContent = '.⬆ GHOST';
                    strumText.className = 'muted';
                } else if (stroke === '.') {
                    strumText.textContent = (slotIndex % 2 === 0 ? '.⬇' : '.⬆') + ' GHOST';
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
    if (!lessonEnabled) {
        clearPatternHighlight();
        strumText.textContent = '-';
        strumText.className = '';
    }
    saveLearning();
});

lessonDifficultySelect.addEventListener('change', (e) => {
    lessonDifficulty = e.target.value;
    if (currentPattern) {
        currentPattern.difficulty = lessonDifficulty === "All" ? "Intermediate" : lessonDifficulty;
        lessonDifficultyBadge.textContent = currentPattern.difficulty;
        lessonDifficultyBadge.className = `diff-badge ${currentPattern.difficulty.toLowerCase()}`;
    }
    saveLearning();
});

if (presetPatternSelect) {
    presetPatternSelect.addEventListener('change', (e) => {
        const id = e.target.value;
        if (!id) return;
        const preset = STRUM_PATTERNS.find(p => p.id === id);
        if (!preset) return;
        currentPattern = {
            id: 'preset-' + preset.id + '-' + Date.now(),
            name: preset.name,
            difficulty: preset.difficulty,
            pattern: preset.pattern.slice()
        };
        lessonDifficulty = preset.difficulty;
        lessonDifficultySelect.value = preset.difficulty;
        renderPattern(currentPattern);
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
