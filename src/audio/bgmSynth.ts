import type { BgmMood } from '../types/script';
import { toContextTime, type ScheduleWindow } from './bedRenderer';
import { createNoiseData, hashString, type NoiseColor } from './noise';

type ToneType = 'sine' | 'triangle' | 'square' | 'sawtooth';
type FilterKind = 'lowpass' | 'bandpass' | 'highpass';
type KeyMode = 'major' | 'minor' | 'dorian' | 'mixolydian';

/** Equal-tempered pitch reference (A4 = 440 Hz). */
function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

const CHORD_QUALITIES: Record<string, ReadonlyArray<number>> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  sus2: [0, 2, 7],
  dom7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  minAdd9: [0, 3, 7, 14],
};

/** Per-bar harmonic step: semitone offset of the chord root from the key tonic. */
interface ChordStep {
  pc: number;
  quality: keyof typeof CHORD_QUALITIES;
}

interface PadSpec {
  types: ReadonlyArray<ToneType>;
  gain: number;
  detuneCents: number;
  attackSec: number;
  register: readonly [number, number];
  minDensity: number;
}

interface VoiceSpec {
  types: ReadonlyArray<ToneType>;
  gain: number;
  noteSec: number;
  /** [beat within bar, chord tone index] — index -1 means the top voice. */
  pattern: ReadonlyArray<readonly [number, number]>;
  register: readonly [number, number];
  minDensity: number;
}

interface BassSpec {
  types: ReadonlyArray<ToneType>;
  gain: number;
  /** [beat, chord tone index used as the pitch source; 0 = root]. */
  pattern: ReadonlyArray<readonly [number, number]>;
  register: readonly [number, number];
  minDensity: number;
  /** Overrides the default one-beat note length (808 tails, drones). */
  noteSec?: number;
  /** Hold the level instead of decaying — drone-like basses. */
  sustain?: boolean;
}

/** Repeated-note ostinato — the engine behind trailer-style tension. */
interface PulseSpec {
  type: ToneType;
  gain: number;
  stepsPerBeat: number;
  noteSec: number;
  octave: number;
  minDensity: number;
}

interface ArpSpec {
  type: ToneType;
  gain: number;
  stepsPerBeat: number;
  noteSec: number;
  /** Chord-tone indices; values past the chord length fold up an octave. */
  order: ReadonlyArray<number>;
  register: readonly [number, number];
  minDensity: number;
}

/** Chord-tone melody line; every note is consonant with the bar's chord. */
interface MelodySpec {
  types: ReadonlyArray<ToneType>;
  gain: number;
  noteSec: number;
  beats: ReadonlyArray<number>;
  register: readonly [number, number];
  octaveUpChance: number;
  minDensity: number;
}

interface DrumHitSpec {
  beats: ReadonlyArray<number>;
  gain: number;
  /** Beat positions used as quiet ghosts when the bar is busy. */
  ghostBeats?: ReadonlyArray<number>;
  ghostGain?: number;
}

interface KickSpec extends DrumHitSpec {
  fromHz: number;
  toHz: number;
  durSec: number;
  clickGain: number;
}

interface NoiseHitSpec extends DrumHitSpec {
  durSec: number;
  filter: FilterKind;
  hz: number;
  q: number;
  color: NoiseColor;
  toneHz?: number;
  toneGain?: number;
  /** Every Nth hit is played louder (backbeat / offbeat accents). */
  accentEvery?: number;
}

interface DrumSpec {
  kick: KickSpec | null;
  snare: NoiseHitSpec | null;
  hat: NoiseHitSpec | null;
  perc: NoiseHitSpec | null;
  /** Bars (1-based) that end with a fill, relative to the section length. */
  fillAtSectionEnd: boolean;
  minDensity: number;
}

interface AccentSpec {
  subBoomGain: number;
  riserGain: number;
  /** Bars from the end of a section that get the riser. */
  riserBars: number;
}

interface BgmBlueprint {
  label: string;
  bpm: number;
  beatsPerBar: number;
  barsPerChord: number;
  mode: KeyMode;
  tonicMidi: number;
  progression: ReadonlyArray<ChordStep>;
  sectionBars: number;
  /** Arrangement intensity per bar inside the section, in [0, 1]. */
  density: ReadonlyArray<number>;
  pad: PadSpec | null;
  voices: ReadonlyArray<VoiceSpec>;
  bass: BassSpec | null;
  pulse: PulseSpec | null;
  arp: ArpSpec | null;
  melody: MelodySpec | null;
  drums: DrumSpec | null;
  accents: AccentSpec | null;
  filterHz: readonly [number, number];
  filterQ: number;
  swing: number;
}

const B4 = 71;

export const BGM_BLUEPRINTS: Record<Exclude<BgmMood, 'none'>, BgmBlueprint> = {
  // Minor key, two bars per chord, low 16th ostinato and sub booms: the
  // standard thriller/"dark story" bed. No four-on-the-floor kick, which is
  // what made the old version read as a ticking clock.
  suspense: {
    label: 'Slow-burn tension',
    bpm: 56,
    beatsPerBar: 4,
    barsPerChord: 2,
    mode: 'minor',
    tonicMidi: 45,
    progression: [
      { pc: 0, quality: 'min' },
      { pc: 7, quality: 'min' },
      { pc: 5, quality: 'maj' },
      { pc: 10, quality: 'maj' },
    ],
    sectionBars: 8,
    density: [0.5, 0.58, 0.68, 0.76, 0.85, 0.92, 1, 0.9],
    pad: {
      types: ['sawtooth', 'triangle'],
      gain: 0.05,
      detuneCents: 7,
      attackSec: 0.7,
      register: [45, 69],
      minDensity: 0.3,
    },
    voices: [],
    bass: {
      types: ['sine'],
      gain: 0.13,
      pattern: [
        [0, 0],
        [2.5, 0],
      ],
      register: [24, 40],
      minDensity: 0.4,
    },
    pulse: {
      type: 'triangle',
      gain: 0.035,
      stepsPerBeat: 4,
      noteSec: 0.05,
      octave: 1,
      minDensity: 0.55,
    },
    arp: null,
    melody: {
      types: ['sine', 'triangle'],
      gain: 0.04,
      noteSec: 1.6,
      beats: [2],
      register: [B4, 88],
      octaveUpChance: 0.25,
      minDensity: 0.85,
    },
    drums: {
      kick: {
        beats: [0],
        gain: 0.16,
        fromHz: 96,
        toHz: 38,
        durSec: 0.75,
        clickGain: 0.006,
        ghostBeats: [3.5],
        ghostGain: 0.07,
      },
      snare: null,
      hat: null,
      perc: null,
      fillAtSectionEnd: true,
      minDensity: 0.45,
    },
    accents: { subBoomGain: 0.2, riserGain: 0.05, riserBars: 2 },
    filterHz: [380, 950],
    filterQ: 0.4,
    swing: 0,
  },

  // I–V–vi–IV in C major with four-on-the-floor, offbeat hats and an 8th-note
  // bass: the royalty-free "uplifting explainer" shape.
  upbeat: {
    label: 'Bright pop drive',
    bpm: 118,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'major',
    tonicMidi: 48,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 7, quality: 'maj' },
      { pc: 9, quality: 'min' },
      { pc: 5, quality: 'maj' },
    ],
    sectionBars: 8,
    density: [0.7, 0.82, 0.92, 1, 0.86, 1, 1, 0.8],
    pad: {
      types: ['triangle', 'sawtooth'],
      gain: 0.026,
      detuneCents: 5,
      attackSec: 0.12,
      register: [57, 81],
      minDensity: 0.3,
    },
    voices: [
      {
        types: ['triangle', 'sine'],
        gain: 0.06,
        noteSec: 0.22,
        pattern: [
          [0, 0],
          [1.5, 1],
          [2, 2],
          [3.5, 1],
        ],
        register: [60, 84],
        minDensity: 0.5,
      },
    ],
    bass: {
      types: ['triangle'],
      gain: 0.12,
      pattern: [
        [0, 0],
        [0.5, 0],
        [1.5, 1],
        [2, 0],
        [2.5, 0],
        [3.5, 1],
      ],
      register: [36, 50],
      minDensity: 0.5,
    },
    pulse: null,
    arp: {
      type: 'triangle',
      gain: 0.035,
      stepsPerBeat: 2,
      noteSec: 0.16,
      order: [0, 1, 2, 3, 0, 2, 4, 2],
      register: [65, 92],
      minDensity: 0.85,
    },
    melody: {
      types: ['triangle', 'sine'],
      gain: 0.05,
      noteSec: 0.42,
      beats: [1, 2.5],
      register: [72, 88],
      octaveUpChance: 0.35,
      minDensity: 0.9,
    },
    drums: {
      kick: {
        beats: [0, 1, 2, 3],
        gain: 0.19,
        fromHz: 120,
        toHz: 44,
        durSec: 0.24,
        clickGain: 0.01,
      },
      snare: {
        beats: [1, 3],
        gain: 0.06,
        durSec: 0.15,
        filter: 'bandpass',
        hz: 2100,
        q: 0.8,
        color: 'white',
        toneHz: 190,
        toneGain: 0.02,
      },
      hat: {
        beats: [0.5, 1.5, 2.5, 3.5],
        gain: 0.035,
        durSec: 0.05,
        filter: 'highpass',
        hz: 8200,
        q: 0.7,
        color: 'white',
        accentEvery: 2,
      },
      perc: {
        beats: [0.75, 2.75],
        gain: 0.022,
        durSec: 0.09,
        filter: 'highpass',
        hz: 5400,
        q: 0.6,
        color: 'pink',
      },
      fillAtSectionEnd: true,
      minDensity: 0.5,
    },
    accents: null,
    filterHz: [1600, 3200],
    filterQ: 0.3,
    swing: 0,
  },

  // Long seventh chords, two bars each, no drums at all: reflection, outro,
  // wellness, "quiet truth" narration.
  calm: {
    label: 'Warm ambient bed',
    bpm: 66,
    beatsPerBar: 4,
    barsPerChord: 2,
    mode: 'major',
    tonicMidi: 53,
    progression: [
      { pc: 0, quality: 'maj7' },
      { pc: 9, quality: 'min7' },
      { pc: 5, quality: 'maj' },
      { pc: 7, quality: 'dom7' },
    ],
    sectionBars: 8,
    density: [0.5, 0.58, 0.66, 0.72, 0.66, 0.74, 0.8, 0.62],
    pad: {
      types: ['sine', 'triangle'],
      gain: 0.05,
      detuneCents: 4,
      attackSec: 0.9,
      register: [53, 77],
      minDensity: 0.3,
    },
    voices: [
      {
        types: ['sine', 'triangle'],
        gain: 0.04,
        noteSec: 1.1,
        pattern: [
          [0.5, 1],
          [2.5, 2],
        ],
        register: [62, 86],
        minDensity: 0.55,
      },
    ],
    bass: {
      types: ['sine'],
      gain: 0.09,
      pattern: [[0, 0]],
      register: [29, 45],
      minDensity: 0.45,
    },
    pulse: null,
    arp: {
      type: 'sine',
      gain: 0.028,
      stepsPerBeat: 1,
      noteSec: 0.7,
      order: [0, 1, 2, 4, 3, 2, 1, 0],
      register: [69, 93],
      minDensity: 0.7,
    },
    melody: {
      types: ['sine'],
      gain: 0.04,
      noteSec: 1.4,
      beats: [1],
      register: [69, 86],
      octaveUpChance: 0.2,
      minDensity: 0.75,
    },
    drums: null,
    accents: null,
    filterHz: [700, 1150],
    filterQ: 0.25,
    swing: 0,
  },

  // ii7–V7–Imaj7–vi7 in E-flat, swung eighths, dusty kit, ninth-friendly
  // voicings: study / nostalgia / late-night storytelling.
  lofi: {
    label: 'Swung jazz loop',
    bpm: 82,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'dorian',
    tonicMidi: 51,
    progression: [
      { pc: 2, quality: 'min7' },
      { pc: 7, quality: 'dom7' },
      { pc: 0, quality: 'maj7' },
      { pc: 9, quality: 'min7' },
    ],
    sectionBars: 8,
    density: [0.6, 0.74, 0.84, 0.9, 0.84, 0.9, 0.96, 0.8],
    pad: {
      types: ['sine', 'triangle'],
      gain: 0.034,
      detuneCents: 9,
      attackSec: 0.25,
      register: [55, 79],
      minDensity: 0.3,
    },
    voices: [
      {
        types: ['triangle', 'sine'],
        gain: 0.05,
        noteSec: 0.34,
        pattern: [
          [0, 0],
          [1.5, 2],
          [2.5, 1],
          [3.5, 3],
        ],
        register: [60, 84],
        minDensity: 0.5,
      },
    ],
    bass: {
      types: ['sine', 'triangle'],
      gain: 0.14,
      pattern: [
        [0, 0],
        [2, 1],
        [3, 2],
      ],
      register: [26, 43],
      minDensity: 0.45,
    },
    pulse: null,
    arp: null,
    melody: {
      types: ['triangle', 'sine'],
      gain: 0.045,
      noteSec: 0.55,
      beats: [1.5, 3],
      register: [68, 85],
      octaveUpChance: 0.3,
      minDensity: 0.85,
    },
    drums: {
      kick: {
        beats: [0, 2.5],
        gain: 0.15,
        fromHz: 108,
        toHz: 42,
        durSec: 0.3,
        clickGain: 0.006,
      },
      snare: {
        beats: [1, 3],
        gain: 0.055,
        durSec: 0.17,
        filter: 'bandpass',
        hz: 1750,
        q: 0.7,
        color: 'pink',
        toneHz: 175,
        toneGain: 0.016,
        ghostBeats: [3.75],
        ghostGain: 0.018,
      },
      hat: {
        beats: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        gain: 0.02,
        durSec: 0.045,
        filter: 'highpass',
        hz: 6400,
        q: 0.6,
        color: 'pink',
        accentEvery: 2,
      },
      perc: {
        beats: [2, 3.5],
        gain: 0.018,
        durSec: 0.12,
        filter: 'bandpass',
        hz: 3200,
        q: 1.4,
        color: 'white',
      },
      fillAtSectionEnd: true,
      minDensity: 0.4,
    },
    accents: null,
    filterHz: [950, 1600],
    filterQ: 0.5,
    swing: 0.16,
  },

  // Andalusian-flavoured i–VI–III–VII with a swelling string pad, taiko-ish
  // booms and a riser into each section: reveals, brand films, big truths.
  cinematic: {
    label: 'Orchestral build',
    bpm: 72,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'minor',
    tonicMidi: 45,
    progression: [
      { pc: 0, quality: 'min' },
      { pc: 5, quality: 'maj' },
      { pc: 8, quality: 'maj' },
      { pc: 10, quality: 'maj' },
    ],
    sectionBars: 8,
    density: [0.45, 0.55, 0.68, 0.78, 0.88, 0.95, 1, 0.85],
    pad: {
      types: ['sawtooth', 'sawtooth', 'triangle'],
      gain: 0.042,
      detuneCents: 11,
      attackSec: 0.55,
      register: [50, 74],
      minDensity: 0.3,
    },
    voices: [],
    bass: {
      types: ['sine', 'triangle'],
      gain: 0.15,
      pattern: [
        [0, 0],
        [2, 0],
      ],
      register: [24, 41],
      minDensity: 0.4,
    },
    pulse: {
      type: 'triangle',
      gain: 0.03,
      stepsPerBeat: 2,
      noteSec: 0.18,
      octave: 1,
      minDensity: 0.7,
    },
    arp: null,
    melody: {
      types: ['triangle', 'sine'],
      gain: 0.05,
      noteSec: 1.7,
      beats: [0, 2],
      register: [69, 86],
      octaveUpChance: 0.3,
      minDensity: 0.8,
    },
    drums: {
      kick: {
        beats: [0],
        gain: 0.24,
        fromHz: 100,
        toHz: 36,
        durSec: 0.6,
        clickGain: 0.008,
        ghostBeats: [2.5],
        ghostGain: 0.12,
      },
      snare: {
        beats: [2],
        gain: 0.05,
        durSec: 0.2,
        filter: 'bandpass',
        hz: 1500,
        q: 0.6,
        color: 'white',
        toneHz: 210,
        toneGain: 0.022,
      },
      hat: null,
      perc: {
        beats: [1.5, 3.5],
        gain: 0.02,
        durSec: 0.35,
        filter: 'lowpass',
        hz: 900,
        q: 0.8,
        color: 'brown',
      },
      fillAtSectionEnd: true,
      minDensity: 0.45,
    },
    accents: { subBoomGain: 0.22, riserGain: 0.055, riserBars: 2 },
    filterHz: [420, 2300],
    filterQ: 0.35,
    swing: 0,
  },

  // Oom-pah bass, staccato major/IV/V stabs and bright woodblock hits in
  // G mixolydian: pranks, fails, cartoon fights. Deliberately triangle-based,
  // not square, so it stays funny rather than harsh.
  comic: {
    label: 'Cartoon chase',
    bpm: 140,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'mixolydian',
    tonicMidi: 43,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 5, quality: 'maj' },
      { pc: 7, quality: 'maj' },
      { pc: 5, quality: 'sus2' },
    ],
    sectionBars: 8,
    density: [0.75, 0.86, 0.95, 1, 0.88, 1, 1, 0.8],
    pad: {
      types: ['triangle'],
      gain: 0.022,
      detuneCents: 3,
      attackSec: 0.06,
      register: [55, 79],
      minDensity: 0.6,
    },
    voices: [
      {
        types: ['triangle', 'sine'],
        gain: 0.055,
        noteSec: 0.13,
        pattern: [
          [1, 0],
          [3, 1],
        ],
        register: [60, 81],
        minDensity: 0.5,
      },
    ],
    bass: {
      types: ['triangle', 'sine'],
      gain: 0.11,
      pattern: [
        [0, 0],
        [0.5, 0],
        [1, 1],
        [1.5, 1],
        [2, 0],
        [2.5, 0],
        [3, 1],
        [3.5, 2],
      ],
      register: [31, 48],
      minDensity: 0.45,
    },
    pulse: null,
    arp: {
      type: 'triangle',
      gain: 0.03,
      stepsPerBeat: 2,
      noteSec: 0.11,
      order: [0, 1, 2, 3, 2, 4, 1, 0],
      register: [67, 95],
      minDensity: 0.85,
    },
    melody: {
      types: ['triangle'],
      gain: 0.045,
      noteSec: 0.26,
      beats: [0.5, 1.5, 2.5, 3.5],
      register: [72, 91],
      octaveUpChance: 0.45,
      minDensity: 0.9,
    },
    drums: {
      kick: {
        beats: [0, 2],
        gain: 0.17,
        fromHz: 130,
        toHz: 48,
        durSec: 0.2,
        clickGain: 0.012,
      },
      snare: {
        beats: [1, 3],
        gain: 0.075,
        durSec: 0.12,
        filter: 'bandpass',
        hz: 2400,
        q: 1.1,
        color: 'white',
        toneHz: 230,
        toneGain: 0.018,
      },
      hat: {
        beats: [0.5, 1.5, 2.5, 3.5],
        gain: 0.026,
        durSec: 0.04,
        filter: 'highpass',
        hz: 9000,
        q: 0.7,
        color: 'white',
      },
      perc: {
        beats: [0.75, 1.75, 2.75, 3.75],
        gain: 0.016,
        durSec: 0.035,
        filter: 'bandpass',
        hz: 2900,
        q: 4,
        color: 'white',
      },
      fillAtSectionEnd: true,
      minDensity: 0.45,
    },
    accents: { subBoomGain: 0.12, riserGain: 0.03, riserBars: 1 },
    filterHz: [2000, 3100],
    filterQ: 0.3,
    swing: 0,
  },

  // Marimba-style plucks over a restrained kit in C major: facts, listicles,
  // news-style narration. Low-passed so it never competes with consonants.
  documentary: {
    label: 'Neutral factual pulse',
    bpm: 92,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'major',
    tonicMidi: 48,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 9, quality: 'min' },
      { pc: 5, quality: 'maj' },
      { pc: 7, quality: 'sus2' },
    ],
    sectionBars: 8,
    density: [0.6, 0.7, 0.8, 0.86, 0.8, 0.9, 0.92, 0.75],
    pad: {
      types: ['sine', 'triangle'],
      gain: 0.032,
      detuneCents: 5,
      attackSec: 0.4,
      register: [55, 79],
      minDensity: 0.3,
    },
    voices: [
      {
        types: ['triangle', 'sine'],
        gain: 0.045,
        noteSec: 0.19,
        pattern: [
          [0, 0],
          [0.75, 1],
          [1.5, 2],
          [2, 1],
          [3, 2],
        ],
        register: [64, 88],
        minDensity: 0.5,
      },
    ],
    bass: {
      types: ['sine'],
      gain: 0.11,
      pattern: [
        [0, 0],
        [2, 1],
      ],
      register: [29, 45],
      minDensity: 0.45,
    },
    pulse: null,
    arp: {
      type: 'sine',
      gain: 0.024,
      stepsPerBeat: 2,
      noteSec: 0.12,
      order: [0, 2, 1, 3, 2, 4, 2, 0],
      register: [72, 96],
      minDensity: 0.85,
    },
    melody: {
      types: ['triangle', 'sine'],
      gain: 0.04,
      noteSec: 0.6,
      beats: [1],
      register: [72, 89],
      octaveUpChance: 0.25,
      minDensity: 0.9,
    },
    drums: {
      kick: {
        beats: [0, 2],
        gain: 0.13,
        fromHz: 112,
        toHz: 44,
        durSec: 0.26,
        clickGain: 0.006,
      },
      snare: null,
      hat: {
        beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        gain: 0.018,
        durSec: 0.04,
        filter: 'highpass',
        hz: 7800,
        q: 0.6,
        color: 'white',
        accentEvery: 2,
      },
      perc: {
        beats: [1.25, 3.25],
        gain: 0.014,
        durSec: 0.06,
        filter: 'bandpass',
        hz: 4200,
        q: 2,
        color: 'white',
      },
      fillAtSectionEnd: true,
      minDensity: 0.5,
    },
    accents: null,
    filterHz: [820, 1550],
    filterQ: 0.4,
    swing: 0.06,
  },

  // Phrygian-leaning minor (b2, bVII7) with a held tonic drone, a half-note
  // sub pulse and no melody at all: the "something is in the room" bed. Much
  // slower and sparser than `suspense`, which is a ticking thriller clock.
  dread: {
    label: 'Occult dread',
    bpm: 46,
    beatsPerBar: 4,
    barsPerChord: 2,
    mode: 'minor',
    tonicMidi: 41,
    progression: [
      { pc: 0, quality: 'min' },
      { pc: 1, quality: 'min7' },
      { pc: 0, quality: 'sus2' },
      { pc: 10, quality: 'dom7' },
    ],
    sectionBars: 8,
    density: [0.4, 0.48, 0.58, 0.66, 0.74, 0.82, 0.9, 0.7],
    pad: {
      types: ['sawtooth', 'sine'],
      gain: 0.046,
      detuneCents: 14,
      attackSec: 1.2,
      register: [41, 65],
      minDensity: 0.3,
    },
    voices: [],
    bass: {
      types: ['sine'],
      gain: 0.15,
      pattern: [[0, 0]],
      register: [24, 38],
      minDensity: 0.4,
      noteSec: 3.4,
      sustain: true,
    },
    pulse: {
      type: 'sine',
      gain: 0.03,
      stepsPerBeat: 1,
      noteSec: 0.14,
      octave: 0,
      minDensity: 0.8,
    },
    arp: null,
    melody: null,
    drums: {
      kick: {
        beats: [0],
        gain: 0.2,
        fromHz: 78,
        toHz: 30,
        durSec: 1.1,
        clickGain: 0.004,
      },
      snare: null,
      hat: null,
      perc: {
        beats: [2.5],
        gain: 0.03,
        durSec: 0.45,
        filter: 'lowpass',
        hz: 520,
        q: 0.9,
        color: 'brown',
      },
      fillAtSectionEnd: false,
      minDensity: 0.45,
    },
    accents: { subBoomGain: 0.27, riserGain: 0.035, riserBars: 1 },
    filterHz: [300, 620],
    filterQ: 0.5,
    swing: 0,
  },

  // Mixolydian I–bVII–IV–V over galloping low toms and a two-bar riser: the
  // "hero walks out of the smoke" trailer bed. The only mood with a sawtooth
  // tune carrying a war-drum kit.
  epic: {
    label: 'Heroic trailer',
    bpm: 104,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'mixolydian',
    tonicMidi: 45,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 10, quality: 'maj' },
      { pc: 5, quality: 'maj' },
      { pc: 7, quality: 'maj' },
    ],
    sectionBars: 8,
    density: [0.6, 0.7, 0.82, 0.9, 0.95, 1, 1, 0.85],
    pad: {
      types: ['sawtooth', 'sawtooth', 'triangle'],
      gain: 0.044,
      detuneCents: 9,
      attackSec: 0.35,
      register: [50, 74],
      minDensity: 0.3,
    },
    voices: [],
    bass: {
      types: ['sine', 'triangle'],
      gain: 0.16,
      pattern: [
        [0, 0],
        [1.5, 0],
        [2.5, 0],
      ],
      register: [24, 41],
      minDensity: 0.4,
    },
    pulse: {
      type: 'sawtooth',
      gain: 0.028,
      stepsPerBeat: 2,
      noteSec: 0.12,
      octave: 0,
      minDensity: 0.7,
    },
    arp: null,
    melody: {
      types: ['sawtooth', 'triangle'],
      gain: 0.052,
      noteSec: 1.3,
      beats: [0, 2],
      register: [69, 86],
      octaveUpChance: 0.3,
      minDensity: 0.7,
    },
    drums: {
      kick: {
        beats: [0, 0.75, 1.5, 2.5, 3],
        gain: 0.2,
        fromHz: 110,
        toHz: 40,
        durSec: 0.3,
        clickGain: 0.008,
      },
      snare: {
        beats: [1, 3],
        gain: 0.07,
        durSec: 0.22,
        filter: 'bandpass',
        hz: 900,
        q: 0.7,
        color: 'brown',
        toneHz: 150,
        toneGain: 0.03,
      },
      hat: null,
      perc: {
        beats: [1.75, 3.75],
        gain: 0.03,
        durSec: 0.3,
        filter: 'lowpass',
        hz: 700,
        q: 0.8,
        color: 'brown',
      },
      fillAtSectionEnd: true,
      minDensity: 0.45,
    },
    accents: { subBoomGain: 0.24, riserGain: 0.06, riserBars: 2 },
    filterHz: [600, 2600],
    filterQ: 0.35,
    swing: 0,
  },

  // 140 bpm with a pushed 16th hat grid, a single backbeat on beat three and
  // a decaying sub note held past the beat so it reads as an 808 tail rather
  // than a plucked bass: hip-hop / trap.
  trap: {
    label: 'Trap 808 bounce',
    bpm: 140,
    beatsPerBar: 4,
    barsPerChord: 2,
    mode: 'minor',
    tonicMidi: 43,
    progression: [
      { pc: 0, quality: 'min' },
      { pc: 0, quality: 'min7' },
      { pc: 8, quality: 'maj' },
      { pc: 10, quality: 'maj' },
    ],
    sectionBars: 8,
    density: [0.6, 0.72, 0.84, 0.92, 0.84, 0.94, 1, 0.8],
    pad: {
      types: ['triangle', 'sawtooth'],
      gain: 0.026,
      detuneCents: 6,
      attackSec: 0.2,
      register: [50, 74],
      minDensity: 0.5,
    },
    voices: [],
    bass: {
      types: ['sine'],
      gain: 0.2,
      pattern: [
        [0, 0],
        [1.5, 0],
        [2.5, 1],
      ],
      register: [24, 38],
      minDensity: 0.4,
      noteSec: 1.1,
    },
    pulse: null,
    arp: null,
    melody: {
      types: ['triangle', 'sine'],
      gain: 0.04,
      noteSec: 0.8,
      beats: [0.5, 2.5],
      register: [67, 84],
      octaveUpChance: 0.2,
      minDensity: 0.9,
    },
    drums: {
      kick: {
        beats: [0, 2.5],
        gain: 0.22,
        fromHz: 130,
        toHz: 40,
        durSec: 0.45,
        clickGain: 0.012,
      },
      snare: {
        beats: [2],
        gain: 0.075,
        durSec: 0.16,
        filter: 'bandpass',
        hz: 2000,
        q: 0.8,
        color: 'white',
        toneHz: 200,
        toneGain: 0.03,
      },
      hat: {
        beats: [
          0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25,
          3.5, 3.75,
        ],
        gain: 0.02,
        durSec: 0.03,
        filter: 'highpass',
        hz: 9000,
        q: 0.7,
        color: 'white',
        accentEvery: 4,
      },
      perc: {
        beats: [0.75, 2.75],
        gain: 0.022,
        durSec: 0.12,
        filter: 'highpass',
        hz: 6500,
        q: 0.6,
        color: 'white',
      },
      fillAtSectionEnd: true,
      minDensity: 0.5,
    },
    accents: { subBoomGain: 0.22, riserGain: 0.03, riserBars: 1 },
    filterHz: [900, 2400],
    filterQ: 0.4,
    swing: 0.14,
  },

  // I–IV–vi7–Vsus2 with a soft sine pad and a light plucked arp: the clean
  // explainer / pitch-deck bed. Drums are a soft kick and offbeat hats only,
  // so it never fights a voiceover.
  corporate: {
    label: 'Clean explainer',
    bpm: 108,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'major',
    tonicMidi: 50,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 5, quality: 'maj' },
      { pc: 9, quality: 'min7' },
      { pc: 7, quality: 'sus2' },
    ],
    sectionBars: 8,
    density: [0.6, 0.7, 0.8, 0.86, 0.8, 0.88, 0.92, 0.74],
    pad: {
      types: ['sine', 'triangle'],
      gain: 0.034,
      detuneCents: 4,
      attackSec: 0.35,
      register: [55, 79],
      minDensity: 0.3,
    },
    voices: [
      {
        types: ['triangle'],
        gain: 0.04,
        noteSec: 0.2,
        pattern: [
          [0, 0],
          [1, 2],
          [2, 1],
          [3, 2],
        ],
        register: [60, 84],
        minDensity: 0.5,
      },
    ],
    bass: {
      types: ['sine', 'triangle'],
      gain: 0.1,
      pattern: [
        [0, 0],
        [2, 0],
      ],
      register: [31, 45],
      minDensity: 0.45,
    },
    pulse: null,
    arp: {
      type: 'triangle',
      gain: 0.03,
      stepsPerBeat: 2,
      noteSec: 0.14,
      order: [0, 2, 1, 3, 2, 4, 1, 2],
      register: [67, 91],
      minDensity: 0.8,
    },
    melody: {
      types: ['sine', 'triangle'],
      gain: 0.034,
      noteSec: 0.5,
      beats: [1.5],
      register: [72, 88],
      octaveUpChance: 0.25,
      minDensity: 0.9,
    },
    drums: {
      kick: {
        beats: [0, 2],
        gain: 0.12,
        fromHz: 105,
        toHz: 46,
        durSec: 0.22,
        clickGain: 0.006,
      },
      snare: null,
      hat: {
        beats: [0.5, 1.5, 2.5, 3.5],
        gain: 0.02,
        durSec: 0.04,
        filter: 'highpass',
        hz: 8600,
        q: 0.6,
        color: 'white',
        accentEvery: 2,
      },
      perc: null,
      fillAtSectionEnd: false,
      minDensity: 0.55,
    },
    accents: null,
    filterHz: [1400, 2800],
    filterQ: 0.3,
    swing: 0,
  },

  // Slow major drone: the tonic bass is held for most of the bar and the
  // sine/triangle voices ring like bells. No kick at all, only a small high
  // tick, so the bed never turns into a rhythm section — bhajan / prayer.
  devotional: {
    label: 'Devotional drone',
    bpm: 60,
    beatsPerBar: 4,
    barsPerChord: 2,
    mode: 'major',
    tonicMidi: 50,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 0, quality: 'sus2' },
      { pc: 7, quality: 'dom7' },
      { pc: 0, quality: 'maj7' },
    ],
    sectionBars: 8,
    density: [0.5, 0.56, 0.62, 0.68, 0.62, 0.7, 0.76, 0.6],
    pad: {
      types: ['sine', 'triangle'],
      gain: 0.045,
      detuneCents: 6,
      attackSec: 1.0,
      register: [50, 74],
      minDensity: 0.3,
    },
    voices: [
      {
        types: ['sine', 'triangle'],
        gain: 0.05,
        noteSec: 1.4,
        pattern: [
          [0, 1],
          [1.5, 2],
          [3, 1],
        ],
        register: [62, 86],
        minDensity: 0.45,
      },
    ],
    bass: {
      types: ['sine', 'triangle'],
      gain: 0.12,
      pattern: [[0, 0]],
      register: [26, 42],
      minDensity: 0.3,
      noteSec: 3.6,
      sustain: true,
    },
    pulse: null,
    arp: {
      type: 'sine',
      gain: 0.03,
      stepsPerBeat: 1,
      noteSec: 0.9,
      order: [0, 2, 1, 3, 2, 4, 1, 2],
      register: [69, 93],
      minDensity: 0.7,
    },
    melody: {
      types: ['sine', 'triangle'],
      gain: 0.045,
      noteSec: 1.5,
      beats: [0, 2],
      register: [69, 86],
      octaveUpChance: 0.2,
      minDensity: 0.75,
    },
    drums: {
      kick: null,
      snare: null,
      hat: null,
      perc: {
        beats: [1, 3],
        gain: 0.014,
        durSec: 0.12,
        filter: 'bandpass',
        hz: 3400,
        q: 3,
        color: 'white',
        toneHz: 1200,
        toneGain: 0.012,
      },
      fillAtSectionEnd: false,
      minDensity: 0.4,
    },
    accents: null,
    filterHz: [900, 1600],
    filterQ: 0.25,
    swing: 0,
  },

  // 16th-note square ostinato over a tight i–bIII–iv–V7 with ticking hats and
  // short stabs: breaking-news urgency. The pulse is the hook, so there is no
  // melody line competing with it.
  news: {
    label: 'Breaking-news urgency',
    bpm: 126,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'minor',
    tonicMidi: 45,
    progression: [
      { pc: 0, quality: 'min' },
      { pc: 3, quality: 'maj' },
      { pc: 5, quality: 'min' },
      { pc: 7, quality: 'dom7' },
    ],
    sectionBars: 8,
    density: [0.7, 0.8, 0.88, 0.95, 0.85, 0.95, 1, 0.82],
    pad: {
      types: ['sawtooth', 'triangle'],
      gain: 0.026,
      detuneCents: 5,
      attackSec: 0.15,
      register: [52, 76],
      minDensity: 0.4,
    },
    voices: [
      {
        types: ['triangle', 'square'],
        gain: 0.048,
        noteSec: 0.11,
        pattern: [
          [0, 0],
          [0.75, 2],
          [1.5, 0],
          [2.5, 2],
        ],
        register: [57, 81],
        minDensity: 0.6,
      },
    ],
    bass: {
      types: ['triangle', 'sine'],
      gain: 0.13,
      pattern: [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [1.5, 0],
        [2, 0],
        [2.5, 0],
        [3, 0],
        [3.5, 0],
      ],
      register: [26, 40],
      minDensity: 0.5,
    },
    pulse: {
      type: 'square',
      gain: 0.026,
      stepsPerBeat: 4,
      noteSec: 0.05,
      octave: 1,
      minDensity: 0.5,
    },
    arp: null,
    melody: null,
    drums: {
      kick: {
        beats: [0, 1, 2, 3],
        gain: 0.14,
        fromHz: 115,
        toHz: 46,
        durSec: 0.18,
        clickGain: 0.008,
      },
      snare: {
        beats: [1, 3],
        gain: 0.05,
        durSec: 0.11,
        filter: 'bandpass',
        hz: 2600,
        q: 0.9,
        color: 'white',
        toneHz: 220,
        toneGain: 0.018,
      },
      hat: {
        beats: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        gain: 0.022,
        durSec: 0.035,
        filter: 'highpass',
        hz: 7600,
        q: 0.6,
        color: 'white',
        accentEvery: 2,
      },
      perc: {
        beats: [0.25, 1.25, 2.25, 3.25],
        gain: 0.014,
        durSec: 0.03,
        filter: 'bandpass',
        hz: 4800,
        q: 3,
        color: 'white',
      },
      fillAtSectionEnd: true,
      minDensity: 0.45,
    },
    accents: { subBoomGain: 0.14, riserGain: 0.03, riserBars: 1 },
    filterHz: [1200, 2600],
    filterQ: 0.4,
    swing: 0,
  },

  // Sawtooth pad, 16th sawtooth arp and four-on-the-floor over i–bVI–bVII–v:
  // the neon 80s outrun bed. The arp is the lead and the eighth-note bassline
  // is the hook, so there is no separate pulse layer.
  synthwave: {
    label: 'Neon synthwave',
    bpm: 112,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'minor',
    tonicMidi: 45,
    progression: [
      { pc: 0, quality: 'min' },
      { pc: 5, quality: 'maj' },
      { pc: 10, quality: 'maj' },
      { pc: 7, quality: 'min' },
    ],
    sectionBars: 8,
    density: [0.65, 0.76, 0.86, 0.94, 0.86, 0.96, 1, 0.8],
    pad: {
      types: ['sawtooth', 'sawtooth'],
      gain: 0.038,
      detuneCents: 12,
      attackSec: 0.25,
      register: [50, 74],
      minDensity: 0.3,
    },
    voices: [],
    bass: {
      types: ['sawtooth', 'square'],
      gain: 0.13,
      pattern: [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [1.5, 1],
        [2, 0],
        [2.5, 0],
        [3, 0],
        [3.5, 2],
      ],
      register: [26, 42],
      minDensity: 0.5,
    },
    pulse: null,
    arp: {
      type: 'sawtooth',
      gain: 0.038,
      stepsPerBeat: 4,
      noteSec: 0.09,
      order: [0, 1, 2, 3, 4, 3, 2, 1],
      register: [57, 88],
      minDensity: 0.6,
    },
    melody: {
      types: ['triangle', 'sawtooth'],
      gain: 0.044,
      noteSec: 0.8,
      beats: [0, 1.5, 3],
      register: [69, 88],
      octaveUpChance: 0.25,
      minDensity: 0.85,
    },
    drums: {
      kick: {
        beats: [0, 1, 2, 3],
        gain: 0.18,
        fromHz: 122,
        toHz: 42,
        durSec: 0.26,
        clickGain: 0.01,
      },
      snare: {
        beats: [1, 3],
        gain: 0.07,
        durSec: 0.2,
        filter: 'bandpass',
        hz: 1800,
        q: 0.7,
        color: 'white',
        toneHz: 180,
        toneGain: 0.02,
      },
      hat: {
        beats: [0.5, 1.5, 2.5, 3.5],
        gain: 0.028,
        durSec: 0.05,
        filter: 'highpass',
        hz: 8000,
        q: 0.7,
        color: 'white',
        accentEvery: 2,
      },
      perc: null,
      fillAtSectionEnd: true,
      minDensity: 0.5,
    },
    accents: { subBoomGain: 0.16, riserGain: 0.045, riserBars: 2 },
    filterHz: [1000, 3200],
    filterQ: 0.45,
    swing: 0,
  },

  // Mixolydian I–V–bVII–IV with a fingerpicked triangle line and brushed
  // percussion: acoustic folk. No sub boom and no drone — the warmth comes
  // from the mid register, not from low end.
  folk: {
    label: 'Acoustic folk',
    bpm: 96,
    beatsPerBar: 4,
    barsPerChord: 1,
    mode: 'mixolydian',
    tonicMidi: 43,
    progression: [
      { pc: 0, quality: 'maj' },
      { pc: 7, quality: 'maj' },
      { pc: 10, quality: 'maj' },
      { pc: 5, quality: 'maj' },
    ],
    sectionBars: 8,
    density: [0.6, 0.7, 0.78, 0.86, 0.8, 0.9, 0.94, 0.74],
    pad: {
      types: ['triangle', 'sine'],
      gain: 0.03,
      detuneCents: 4,
      attackSec: 0.3,
      register: [55, 79],
      minDensity: 0.4,
    },
    voices: [
      {
        types: ['triangle', 'sine'],
        gain: 0.045,
        noteSec: 0.3,
        pattern: [
          [0, 0],
          [0.5, 2],
          [1, 1],
          [2, 0],
          [2.5, 2],
          [3, 1],
        ],
        register: [55, 79],
        minDensity: 0.5,
      },
    ],
    bass: {
      types: ['triangle', 'sine'],
      gain: 0.11,
      pattern: [
        [0, 0],
        [2, 1],
      ],
      register: [31, 48],
      minDensity: 0.45,
    },
    pulse: null,
    arp: null,
    melody: {
      types: ['triangle', 'sine'],
      gain: 0.05,
      noteSec: 0.3,
      beats: [0, 1, 2, 3],
      register: [67, 88],
      octaveUpChance: 0.2,
      minDensity: 0.8,
    },
    drums: {
      kick: {
        beats: [0, 2],
        gain: 0.1,
        fromHz: 100,
        toHz: 50,
        durSec: 0.2,
        clickGain: 0.004,
      },
      snare: null,
      hat: {
        beats: [0.5, 1.5, 2.5, 3.5],
        gain: 0.014,
        durSec: 0.05,
        filter: 'highpass',
        hz: 6000,
        q: 0.5,
        color: 'pink',
      },
      perc: {
        beats: [1, 3],
        gain: 0.02,
        durSec: 0.09,
        filter: 'bandpass',
        hz: 1800,
        q: 1.2,
        color: 'pink',
      },
      fillAtSectionEnd: false,
      minDensity: 0.5,
    },
    accents: null,
    filterHz: [1100, 2200],
    filterQ: 0.3,
    swing: 0.05,
  },
};

const NOISE_CACHE = new Map<string, Float32Array>();

function getNoiseData(sampleRate: number, seedKey: string, color: NoiseColor): Float32Array {
  const rate = Math.max(8000, Math.floor(sampleRate) || 48000);
  const cacheKey = `${seedKey}:${color}:${rate}`;
  const cached = NOISE_CACHE.get(cacheKey);
  if (cached) {
    return cached;
  }
  const data = createNoiseData(hashString(`bgm:${seedKey}`), rate, color);
  NOISE_CACHE.set(cacheKey, data);
  return data;
}

function foldRegister(midi: number, register: readonly [number, number]): number {
  const [lo, hi] = register;
  let out = midi;
  let guard = 0;
  while (out < lo && guard < 12) {
    out += 12;
    guard += 1;
  }
  guard = 0;
  while (out > hi && guard < 12) {
    out -= 12;
    guard += 1;
  }
  return out;
}

/**
 * Closest-neighbour inversion of a chord inside a register, so consecutive
 * chords share common tones instead of jumping an octave. Pure function of
 * (step, tonic, register, previous voicing), so it is seek/order invariant.
 */
function voiceLead(
  step: ChordStep,
  tonicMidi: number,
  register: readonly [number, number],
  prev: ReadonlyArray<number> | null,
): number[] {
  const offsets = CHORD_QUALITIES[step.quality];
  const root = tonicMidi + step.pc;
  const base = offsets.map((o) => root + o);
  let best = base.map((m) => foldRegister(m, register)).sort((a, b) => a - b);
  if (!prev || prev.length === 0) {
    return best;
  }

  let bestCost = Number.POSITIVE_INFINITY;
  for (let shift = -2; shift <= 2; shift += 1) {
    for (let rotate = 0; rotate < offsets.length; rotate += 1) {
      const voicing = offsets
        .map((_, i) =>
          foldRegister(base[(i + rotate) % offsets.length] + 12 * shift, register),
        )
        .sort((a, b) => a - b);
      let cost = 0;
      for (let i = 0; i < voicing.length; i += 1) {
        const previous = prev[Math.min(i, prev.length - 1)];
        cost += Math.abs(voicing[i] - previous) + (i === 0 ? 0 : Math.abs(voicing[i] - voicing[i - 1]) * 0.1);
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = voicing;
      }
    }
  }
  return best;
}

interface ToneOptions {
  types: ReadonlyArray<ToneType>;
  detuneCents?: number;
  attackSec: number;
  releaseSec: number;
  sustain: boolean;
}

function scheduleChordTone(
  ctx: BaseAudioContext,
  destination: AudioNode,
  midi: number,
  startSec: number,
  durSec: number,
  peakGain: number,
  options: ToneOptions,
  window?: ScheduleWindow,
): void {
  const at = toContextTime(window, startSec);
  if (at === null || durSec <= 0.01 || peakGain <= 0.00001) {
    return;
  }
  const stopSec = at + durSec;
  const attack = Math.min(options.attackSec, durSec * 0.5);
  const release = Math.min(options.releaseSec, Math.max(0.01, durSec - attack));

  options.types.forEach((type, voiceIndex) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    // Sum N detuned voices at constant power so more layers do not mean more level.
    const share = 1 / Math.sqrt(options.types.length);
    osc.type = type;
    osc.frequency.setValueAtTime(midiToHz(midi), at);
    if (options.detuneCents) {
      osc.detune.setValueAtTime(
        voiceIndex % 2 === 0 ? options.detuneCents : -options.detuneCents,
        at,
      );
    }

    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(peakGain * share, at + attack);
    if (options.sustain) {
      const releaseStart = Math.max(at + attack, stopSec - release);
      gain.gain.setValueAtTime(peakGain * share, releaseStart);
      gain.gain.linearRampToValueAtTime(0.0001, stopSec);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, stopSec);
    }

    osc.connect(gain);
    gain.connect(destination);
    osc.start(at);
    osc.stop(stopSec + 0.02);
  });
}

function scheduleKick(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  startSec: number,
  spec: KickSpec,
  hitIndex: number,
  window?: ScheduleWindow,
): void {
  const at = toContextTime(window, startSec);
  if (at === null) {
    return;
  }
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(spec.fromHz, at);
  osc.frequency.exponentialRampToValueAtTime(
    spec.toHz,
    at + Math.min(0.16, spec.durSec * 0.45),
  );
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(spec.gain, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + spec.durSec);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(at);
  osc.stop(at + spec.durSec + 0.02);

  if (spec.clickGain > 0) {
    scheduleNoiseHit(ctx, destination, buffer, {
      startSec: at,
      durSec: 0.02,
      peak: spec.clickGain,
      filter: 'highpass',
      hz: 2600,
      q: 0.5,
      hitIndex,
    });
  }
}

interface NoiseHitOptions {
  startSec: number;
  durSec: number;
  peak: number;
  filter: FilterKind;
  hz: number;
  q: number;
  hitIndex: number;
  toneHz?: number;
  toneGain?: number;
}

function scheduleNoiseHit(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  options: NoiseHitOptions,
  window?: ScheduleWindow,
): void {
  const { durSec, peak } = options;
  const startSec = toContextTime(window, options.startSec);
  if (startSec === null || durSec <= 0.005 || peak <= 0.00001) {
    return;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = options.filter;
  filter.frequency.setValueAtTime(options.hz, startSec);
  filter.Q.setValueAtTime(options.q, startSec);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(peak, startSec + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startSec + durSec);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  const offset =
    (options.hitIndex * 0.017) % Math.max(0.1, buffer.duration - durSec - 0.05);
  source.start(startSec, offset);
  source.stop(startSec + durSec + 0.01);

  if (options.toneHz && options.toneGain) {
    const osc = ctx.createOscillator();
    const toneGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(options.toneHz, startSec);
    toneGain.gain.setValueAtTime(0.0001, startSec);
    toneGain.gain.linearRampToValueAtTime(options.toneGain, startSec + 0.005);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, startSec + durSec * 0.7);
    osc.connect(toneGain);
    toneGain.connect(destination);
    osc.start(startSec);
    osc.stop(startSec + durSec);
  }
}

/** Rallentando-free 16th snare roll used to end a section. */
function scheduleFill(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  barStart: number,
  beatSec: number,
  beatsPerBar: number,
  limitSec: number,
  spec: NoiseHitSpec,
  hitBase: number,
  window?: ScheduleWindow,
): void {
  const steps = 8;
  const startBeat = beatsPerBar - 1;
  for (let i = 0; i < steps; i += 1) {
    const t = barStart + (startBeat + i / steps) * beatSec;
    if (t >= limitSec) {
      break;
    }
    const at = toContextTime(window, t);
    if (at === null) {
      continue;
    }
    scheduleNoiseHit(ctx, destination, buffer, {
      startSec: at,
      durSec: 0.05,
      peak: spec.gain * (0.3 + (0.7 * i) / steps),
      filter: spec.filter,
      hz: spec.hz,
      q: spec.q,
      hitIndex: hitBase + i,
    });
  }
}

function scheduleRiser(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  startSec: number,
  durSec: number,
  peak: number,
  hitIndex: number,
  window?: ScheduleWindow,
): void {
  const at = toContextTime(window, startSec);
  if (at === null || durSec <= 0.05 || peak <= 0.00001) {
    return;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(420, at);
  filter.frequency.exponentialRampToValueAtTime(5200, at + durSec * 0.96);
  filter.Q.setValueAtTime(1.2, at);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak, at + durSec * 0.85);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + durSec);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  source.start(at, (hitIndex * 0.021) % Math.max(0.2, buffer.duration - durSec - 0.05));
  source.stop(at + durSec + 0.01);
}

function scheduleSubBoom(
  ctx: BaseAudioContext,
  destination: AudioNode,
  startSec: number,
  peak: number,
  window?: ScheduleWindow,
): void {
  const at = toContextTime(window, startSec);
  if (at === null || peak <= 0.00001) {
    return;
  }
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(64, at);
  osc.frequency.exponentialRampToValueAtTime(30, at + 1.1);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(at);
  osc.stop(at + 1.45);
}

/**
 * Longest node a mood can create, which is how much pre-roll a windowed render
 * needs before the region it keeps.
 */
export function getBgmBarSec(mood: BgmMood): number {
  if (mood === 'none') {
    return 0;
  }
  const blueprint = BGM_BLUEPRINTS[mood];
  const barSec = (60 / blueprint.bpm) * blueprint.beatsPerBar;
  const longestNote = Math.max(
    barSec,
    blueprint.bass?.noteSec ?? 0,
    blueprint.pulse?.noteSec ?? 0,
    blueprint.arp?.noteSec ?? 0,
    blueprint.melody?.noteSec ?? 0,
    ...blueprint.voices.map((voice) => voice.noteSec),
    1.45,
  );
  return longestNote;
}

/**
 * Deterministic, key-aware background music for the whole timeline.
 *
 * Each mood is a blueprint: a tonic, a functional chord progression, a voicing
 * register per layer, an 8-bar arrangement (density) curve and a genre-correct
 * drum pattern. Everything is derived from the bar index — no accumulators, no
 * Math.random — so the preview and the export worker render identical audio.
 *
 * `window` restricts node creation to one slice of the timeline for windowed
 * rendering. Bars are still walked from the start so voicing and hit offsets
 * stay identical to a full render.
 */
export function scheduleProceduralBgm(
  ctx: BaseAudioContext,
  destination: AudioNode,
  mood: BgmMood,
  durationSec: number,
  window?: ScheduleWindow,
): void {
  if (mood === 'none' || !(durationSec > 0)) {
    return;
  }
  const blueprint = BGM_BLUEPRINTS[mood];
  const beatSec = 60 / blueprint.bpm;
  const barSec = beatSec * blueprint.beatsPerBar;
  const totalBars = Math.ceil(durationSec / barSec);
  const originSec = window?.originSec ?? 0;
  const windowEndSec = window ? Math.min(durationSec, window.endSec) : durationSec;

  const sampleRate = ctx.sampleRate > 0 ? ctx.sampleRate : 48000;
  const buffers = new Map<NoiseColor, AudioBuffer>();
  const noiseBuffer = (color: NoiseColor): AudioBuffer => {
    const existing = buffers.get(color);
    if (existing) {
      return existing;
    }
    const data = getNoiseData(sampleRate, `percussion-${color}`, color);
    const created = ctx.createBuffer(1, data.length, sampleRate);
    created.getChannelData(0).set(data);
    buffers.set(color, created);
    return created;
  };

  const toneFilter = ctx.createBiquadFilter();
  toneFilter.type = 'lowpass';
  toneFilter.Q.setValueAtTime(blueprint.filterQ, 0);
  toneFilter.connect(destination);

  const pad = blueprint.pad;
  const chordRegister: readonly [number, number] = pad?.register ?? [52, 76];
  const qualityOffsets = CHORD_QUALITIES[blueprint.progression[0].quality];
  const toneOffset = (chord: ChordStep, index: number): number => {
    const offsets = CHORD_QUALITIES[chord.quality] ?? qualityOffsets;
    const wrapped = ((index % offsets.length) + offsets.length) % offsets.length;
    const octave = 12 * Math.floor(Math.max(0, index) / offsets.length);
    return offsets[wrapped] + octave;
  };

  let hitIndex = 0;
  let prevVoicing: number[] | null = null;

  for (let bar = 0; bar < totalBars; bar += 1) {
    const barStart = bar * barSec;
    if (barStart >= durationSec) {
      break;
    }
    const barEnd = Math.min(durationSec, barStart + barSec);
    const sectionBar = bar % blueprint.sectionBars;
    const density = blueprint.density[sectionBar % blueprint.density.length];
    const level = 0.72 + 0.28 * density;

    const chordIndex =
      Math.floor(bar / blueprint.barsPerChord) % blueprint.progression.length;
    const step = blueprint.progression[chordIndex];
    const voicing = voiceLead(step, blueprint.tonicMidi, chordRegister, prevVoicing);
    prevVoicing = voicing;
    const chordRoot = blueprint.tonicMidi + step.pc;
    const chordTone = (index: number): number => {
      if (index < 0) {
        return voicing[voicing.length - 1];
      }
      return voicing[index % voicing.length];
    };

    if (barStart >= windowEndSec) {
      continue;
    }

    if (barEnd > originSec) {
      const filterStart =
        blueprint.filterHz[0] +
        (blueprint.filterHz[1] - blueprint.filterHz[0]) * density;
      const startAt = barStart - originSec;
      if (startAt < 0) {
        const covered = (originSec - barStart) / (barEnd - barStart);
        toneFilter.frequency.setValueAtTime(
          filterStart + (blueprint.filterHz[1] - filterStart) * covered,
          0,
        );
      } else {
        toneFilter.frequency.setValueAtTime(filterStart, startAt);
      }
      toneFilter.frequency.linearRampToValueAtTime(
        blueprint.filterHz[1],
        barEnd - originSec,
      );
    }

    if (pad && density >= pad.minDensity) {
      voicing.forEach((midi, i) => {
        scheduleChordTone(
          ctx,
          toneFilter,
          midi,
          barStart,
          barEnd - barStart,
          (pad.gain * level) / (1 + i * 0.15),
          {
            types: pad.types,
            detuneCents: pad.detuneCents,
            attackSec: pad.attackSec,
            releaseSec: 0.35,
            sustain: true,
          },
          window,
        );
      });
    }

    if (blueprint.bass && density >= blueprint.bass.minDensity) {
      const bass = blueprint.bass;
      const bassNoteSec = bass.noteSec ?? beatSec * 0.92;
      for (const [beat, toneIndex] of bass.pattern) {
        const t = barStart + beat * beatSec;
        if (t >= durationSec) {
          break;
        }
        const midi = foldRegister(
          chordRoot + toneOffset(step, toneIndex),
          bass.register,
        );
        scheduleChordTone(ctx, toneFilter, midi, t, Math.min(bassNoteSec, durationSec - t), bass.gain * level, {
          types: bass.types,
          attackSec: 0.008,
          releaseSec: 0.12,
          sustain: bass.sustain ?? false,
        }, window);
      }
    }

    if (blueprint.pulse && density >= blueprint.pulse.minDensity) {
      const pulse = blueprint.pulse;
      const steps = pulse.stepsPerBeat * blueprint.beatsPerBar;
      const stepSec = beatSec / pulse.stepsPerBeat;
      const pulseMidi = foldRegister(chordRoot + 12 * pulse.octave, chordRegister);
      for (let s = 0; s < steps; s += 1) {
        const t = barStart + s * stepSec + (s % 2 === 1 ? blueprint.swing * stepSec : 0);
        if (t >= durationSec) {
          break;
        }
        const accent = s % blueprint.beatsPerBar === 0 ? 1 : 0.62;
        scheduleChordTone(ctx, toneFilter, pulseMidi, t, Math.min(pulse.noteSec, durationSec - t), pulse.gain * level * accent, {
          types: [pulse.type],
          attackSec: 0.004,
          releaseSec: 0.05,
          sustain: false,
        }, window);
      }
    }

    for (const voice of blueprint.voices) {
      if (density < voice.minDensity) {
        continue;
      }
      for (const [beat, toneIndex] of voice.pattern) {
        const t = barStart + beat * beatSec + (beat % 1 !== 0 ? blueprint.swing * beatSec : 0);
        if (t >= durationSec) {
          break;
        }
        scheduleChordTone(ctx, toneFilter, foldRegister(chordTone(toneIndex), voice.register), t, Math.min(voice.noteSec, durationSec - t), voice.gain * level, {
          types: voice.types,
          attackSec: 0.006,
          releaseSec: 0.14,
          sustain: false,
        }, window);
      }
    }

    if (blueprint.arp && density >= blueprint.arp.minDensity) {
      const arp = blueprint.arp;
      const steps = arp.stepsPerBeat * blueprint.beatsPerBar;
      const stepSec = beatSec / arp.stepsPerBeat;
      for (let s = 0; s < steps; s += 1) {
        const t = barStart + s * stepSec + (s % 2 === 1 ? blueprint.swing * stepSec : 0);
        if (t >= durationSec) {
          break;
        }
        const orderIndex = arp.order[s % arp.order.length];
        const midi = foldRegister(chordRoot + toneOffset(step, orderIndex), arp.register);
        scheduleChordTone(ctx, toneFilter, midi, t, Math.min(arp.noteSec, durationSec - t), arp.gain * level, {
          types: [arp.type],
          attackSec: 0.005,
          releaseSec: 0.1,
          sustain: false,
        }, window);
      }
    }

    if (blueprint.melody && density >= blueprint.melody.minDensity) {
      const melody = blueprint.melody;
      melody.beats.forEach((beat, i) => {
        const t = barStart + beat * beatSec;
        if (t >= durationSec) {
          return;
        }
        const seed = hashString(`${mood}:mel:${bar}:${i}`);
        const tone = voicing[seed % voicing.length];
        const lift = (seed >>> 8) % 100 < melody.octaveUpChance * 100 ? 12 : 0;
        scheduleChordTone(ctx, toneFilter, foldRegister(tone + lift, melody.register), t, Math.min(melody.noteSec, durationSec - t), melody.gain * level, {
          types: melody.types,
          attackSec: 0.03,
          releaseSec: 0.25,
          sustain: false,
        }, window);
      });
    }

    const drums = blueprint.drums;
    if (drums && density >= drums.minDensity) {
      const drumDest = destination;
      if (drums.kick && density >= 0.45) {
        for (const beat of drums.kick.beats) {
          const t = barStart + beat * beatSec;
          if (t >= durationSec) {
            break;
          }
          hitIndex += 1;
          scheduleKick(ctx, drumDest, noiseBuffer('white'), t, drums.kick, hitIndex, window);
        }
        for (const beat of drums.kick.ghostBeats ?? []) {
          const t = barStart + beat * beatSec;
          if (t >= durationSec || density < 0.8) {
            break;
          }
          hitIndex += 1;
          scheduleKick(
            ctx,
            drumDest,
            noiseBuffer('white'),
            t,
            { ...drums.kick, gain: (drums.kick.ghostGain ?? drums.kick.gain * 0.4) * level },
            hitIndex,
            window,
          );
        }
      }

      for (const spec of [drums.snare, drums.hat, drums.perc]) {
        if (!spec) {
          continue;
        }
        const buffer = noiseBuffer(spec.color);
        for (let i = 0; i < spec.beats.length; i += 1) {
          const t = barStart + spec.beats[i] * beatSec + (spec.beats[i] % 1 !== 0 ? blueprint.swing * beatSec : 0);
          if (t >= durationSec) {
            break;
          }
          const accent =
            spec.accentEvery && i % spec.accentEvery === 0 ? 1.35 : 1;
          hitIndex += 1;
          scheduleNoiseHit(ctx, drumDest, buffer, {
            startSec: t,
            durSec: spec.durSec,
            peak: spec.gain * level * accent,
            filter: spec.filter,
            hz: spec.hz,
            q: spec.q,
            hitIndex,
            toneHz: spec.toneHz,
            toneGain: spec.toneGain,
          }, window);
        }
        for (const beat of spec.ghostBeats ?? []) {
          const t = barStart + beat * beatSec;
          if (t >= durationSec) {
            break;
          }
          hitIndex += 1;
          scheduleNoiseHit(ctx, drumDest, buffer, {
            startSec: t,
            durSec: spec.durSec * 0.8,
            peak: (spec.ghostGain ?? spec.gain * 0.35) * level,
            filter: spec.filter,
            hz: spec.hz,
            q: spec.q,
            hitIndex,
          }, window);
        }
      }

      if (
        drums.fillAtSectionEnd &&
        sectionBar === blueprint.sectionBars - 1 &&
        drums.snare &&
        density >= 0.75
      ) {
        hitIndex += 1;
        scheduleFill(
          ctx,
          drumDest,
          noiseBuffer(drums.snare.color),
          barStart,
          beatSec,
          blueprint.beatsPerBar,
          durationSec,
          drums.snare,
          hitIndex,
          window,
        );
      }
    }

    const accents = blueprint.accents;
    if (accents) {
      if (sectionBar === 0) {
        scheduleSubBoom(
          ctx,
          destination,
          Math.min(barStart, Math.max(0, durationSec - 0.05)),
          accents.subBoomGain * level,
          window,
        );
      }
      const barsToRiserEnd = blueprint.sectionBars - 1 - sectionBar;
      if (
        accents.riserBars > 0 &&
        barsToRiserEnd < accents.riserBars &&
        barStart + beatSec < durationSec
      ) {
        hitIndex += 1;
        scheduleRiser(
          ctx,
          toneFilter,
          noiseBuffer('white'),
          barStart,
          Math.min(barSec, durationSec - barStart),
          accents.riserGain,
          hitIndex,
          window,
        );
      }
    }
  }
}
