import { describe, expect, it } from 'vitest';
import { BGM_MOODS, type BgmMood } from '../types/script';
import { AMBIENCE_KINDS } from './ambience';
import { scheduleProceduralAmbience } from './ambienceSynth';
import { BGM_BLUEPRINTS, scheduleProceduralBgm } from './bgmSynth';

interface StubResult {
  audio: BaseAudioContext;
  destination: AudioNode;
  ops: string[];
  starts: number[];
}


function createStubContext(sampleRate = 48000): StubResult {
  const ops: string[] = [];
  const starts: number[] = [];
  let counter = 0;

  const param = (owner: string, name: string) => ({
    value: 0,
    setValueAtTime: (v: number, t: number) => {
      ops.push(`${owner}.${name}.set(${fmt(v)},${fmt(t)})`);
    },
    linearRampToValueAtTime: (v: number, t: number) => {
      ops.push(`${owner}.${name}.lin(${fmt(v)},${fmt(t)})`);
    },
    exponentialRampToValueAtTime: (v: number, t: number) => {
      if (v === 0) {
        throw new Error(`${owner}.${name} ramps to zero`);
      }
      ops.push(`${owner}.${name}.exp(${fmt(v)},${fmt(t)})`);
    },
    setTargetAtTime: (v: number, t: number, tc: number) => {
      ops.push(`${owner}.${name}.tgt(${fmt(v)},${fmt(t)},${fmt(tc)})`);
    },
  });

  const node = (kind: string) => {
    const owner = `${kind}${(counter += 1)}`;
    const record: Record<string, unknown> = {
      type: '',
      loop: false,
      buffer: null,
      connect: (target: { __owner?: string } | undefined) => {
        ops.push(`${owner}->${target?.__owner ?? 'unknown'}`);
      },
      start: (when = 0, offset = 0, duration?: number) => {
        starts.push(when);
        ops.push(`${owner}.start(${fmt(when)},${fmt(offset)},${fmt(duration ?? -1)})`);
      },
      stop: (when = 0) => {
        ops.push(`${owner}.stop(${fmt(when)})`);
      },
      __owner: owner,
    };
    record.frequency = param(owner, 'frequency');
    record.Q = param(owner, 'Q');
    record.gain = param(owner, 'gain');
    record.detune = param(owner, 'detune');
    return record;
  };

  const recordDestination = {
    __owner: 'destination',
    connect: () => undefined,
    channelCount: 2,
  };

  const ctx = {
    sampleRate,
    destination: recordDestination,
    createOscillator: () => node('osc'),
    createGain: () => node('gain'),
    createBiquadFilter: () => node('filt'),
    createBufferSource: () => node('src'),
    createBuffer: (channels: number, length: number, rate: number) => {
      const samples = new Float32Array(Math.max(1, Math.floor(length)));
      return {
        numberOfChannels: channels,
        length: Math.max(1, Math.floor(length)),
        sampleRate: rate,
        duration: Math.max(1, Math.floor(length)) / rate,
        getChannelData: () => samples,
      };
    },
  };

  return {
    audio: ctx as unknown as BaseAudioContext,
    destination: recordDestination as unknown as AudioNode,
    ops,
    starts,
  };
}

function fmt(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error(`non-finite audio value: ${value}`);
  }
  return value.toFixed(6);
}

const MELDIC_MOODS = BGM_MOODS.filter((mood): mood is Exclude<BgmMood, 'none'> => mood !== 'none');

describe('scheduleProceduralBgm', () => {
  it('schedules every mood within the requested duration', () => {
    for (const mood of MELDIC_MOODS) {
      const stub = createStubContext();
      scheduleProceduralBgm(stub.audio, stub.destination, mood, 12);
      expect(stub.starts.length, mood).toBeGreaterThan(0);
      for (const start of stub.starts) {
        expect(start, `${mood} start`).toBeGreaterThanOrEqual(0);
        expect(start, `${mood} start`).toBeLessThan(12.4);
      }
    }
  });

  it('schedules nothing for none or non-positive durations', () => {
    const stub = createStubContext();
    scheduleProceduralBgm(stub.audio, stub.destination, 'none', 10);
    scheduleProceduralBgm(stub.audio, stub.destination, 'lofi', 0);
    expect(stub.starts).toEqual([]);
    expect(stub.ops).toEqual([]);
  });

  it('is deterministic across contexts', () => {
    for (const mood of MELDIC_MOODS) {
      const first = createStubContext();
      const second = createStubContext();
      scheduleProceduralBgm(first.audio, first.destination, mood, 9);
      scheduleProceduralBgm(second.audio, second.destination, mood, 9);
      expect(second.ops, mood).toEqual(first.ops);
    }
  });

  it('produces a distinct pattern per mood', () => {
    const logs = new Set<string>();
    for (const mood of MELDIC_MOODS) {
      const stub = createStubContext();
      scheduleProceduralBgm(stub.audio, stub.destination, mood, 8);
      logs.add(stub.ops.join('\n'));
    }
    expect(logs.size).toBe(MELDIC_MOODS.length);
  });

  it('grows with the duration', () => {
    const short = createStubContext();
    const long = createStubContext();
    scheduleProceduralBgm(short.audio, short.destination, 'cinematic', 3);
    scheduleProceduralBgm(long.audio, long.destination, 'cinematic', 12);
    expect(long.ops.length).toBeGreaterThan(short.ops.length);
  });

  it('moves through harmony instead of looping one chord', () => {
    for (const mood of MELDIC_MOODS) {
      const stub = createStubContext();
      scheduleProceduralBgm(stub.audio, stub.destination, mood, 32);
      const pitchClasses = new Set<number>();
      for (const op of stub.ops) {
        const match = /^osc\d+\.frequency\.set\(([\d.]+),/.exec(op);
        if (!match) continue;
        const hz = Number(match[1]);
        if (!(hz > 0)) continue;
        const midi = Math.round(69 + 12 * Math.log2(hz / 440));
        pitchClasses.add(((midi % 12) + 12) % 12);
      }
      expect(pitchClasses.size, `${mood} pitch classes`).toBeGreaterThanOrEqual(4);
    }
  });

  it('stays inside a usable musical register', () => {
    for (const mood of MELDIC_MOODS) {
      const stub = createStubContext();
      scheduleProceduralBgm(stub.audio, stub.destination, mood, 20);
      for (const op of stub.ops) {
        const match = /^osc\d+\.frequency\.set\(([\d.]+),/.exec(op);
        if (!match) continue;
        const hz = Number(match[1]);
        expect(hz, `${mood} frequency ${hz}`).toBeGreaterThanOrEqual(28);
        expect(hz, `${mood} frequency ${hz}`).toBeLessThanOrEqual(6000);
      }
    }
  });
});

describe('BGM_BLUEPRINTS', () => {
  const NEW_MOODS = [
    'dread',
    'epic',
    'trap',
    'corporate',
    'devotional',
    'news',
    'synthwave',
    'folk',
  ] as const satisfies ReadonlyArray<Exclude<BgmMood, 'none'>>;

  it('gives every mood a labelled blueprint with a playable tempo', () => {
    for (const mood of MELDIC_MOODS) {
      const blueprint = BGM_BLUEPRINTS[mood];
      expect(blueprint.label.length, mood).toBeGreaterThan(0);
      expect(blueprint.bpm, mood).toBeGreaterThanOrEqual(40);
      expect(blueprint.bpm, mood).toBeLessThanOrEqual(160);
      expect(blueprint.progression.length, mood).toBeGreaterThanOrEqual(3);
      expect(blueprint.density.length, mood).toBe(blueprint.sectionBars);
    }
  });

  it('keeps dread slower, sparser and more dissonant than suspense', () => {
    const dread = BGM_BLUEPRINTS.dread;
    const suspense = BGM_BLUEPRINTS.suspense;
    expect(dread.bpm).toBeLessThan(suspense.bpm);
    expect(dread.melody).toBeNull();
    expect(dread.pulse?.stepsPerBeat ?? 0).toBeLessThan(
      suspense.pulse?.stepsPerBeat ?? 0,
    );
    expect(dread.accents?.subBoomGain ?? 0).toBeGreaterThan(
      suspense.accents?.subBoomGain ?? 0,
    );
    // Dissonant-leaning: the progression must contain a non-triad quality.
    const qualities = new Set(dread.progression.map((step) => step.quality));
    expect(qualities.has('min7') || qualities.has('sus2')).toBe(true);
    expect(qualities.has('dom7')).toBe(true);
  });

  it('builds the genre-defining layers the brief asks for', () => {
    expect(BGM_BLUEPRINTS.epic.accents?.riserBars ?? 0).toBeGreaterThan(0);
    expect(BGM_BLUEPRINTS.epic.melody).not.toBeNull();

    expect(BGM_BLUEPRINTS.trap.bpm).toBeGreaterThanOrEqual(130);
    expect(BGM_BLUEPRINTS.trap.bpm).toBeLessThanOrEqual(150);
    expect(BGM_BLUEPRINTS.trap.swing).toBeGreaterThan(0);
    expect(BGM_BLUEPRINTS.trap.drums?.snare?.beats).toEqual([2]);
    expect(BGM_BLUEPRINTS.trap.bass?.noteSec ?? 0).toBeGreaterThan(0.6);

    expect(BGM_BLUEPRINTS.corporate.arp).not.toBeNull();
    expect(BGM_BLUEPRINTS.corporate.accents).toBeNull();

    expect(BGM_BLUEPRINTS.devotional.drums?.kick).toBeNull();
    expect(BGM_BLUEPRINTS.devotional.bass?.sustain).toBe(true);
    expect(BGM_BLUEPRINTS.devotional.accents).toBeNull();

    expect(BGM_BLUEPRINTS.news.pulse).not.toBeNull();
    expect(BGM_BLUEPRINTS.news.melody).toBeNull();

    expect(BGM_BLUEPRINTS.synthwave.arp).not.toBeNull();
    expect(BGM_BLUEPRINTS.synthwave.drums?.kick?.beats).toEqual([0, 1, 2, 3]);
    expect(BGM_BLUEPRINTS.synthwave.pad?.types).toContain('sawtooth');

    expect(BGM_BLUEPRINTS.folk.melody).not.toBeNull();
    expect(BGM_BLUEPRINTS.folk.accents).toBeNull();
  });

  it('keeps every new blueprint on its own tempo', () => {
    const tempos = new Set(NEW_MOODS.map((mood) => BGM_BLUEPRINTS[mood].bpm));
    expect(tempos.size).toBe(NEW_MOODS.length);
  });
});

describe('scheduleProceduralAmbience', () => {
  it('schedules a bed for every ambience kind', () => {
    for (const kind of AMBIENCE_KINDS) {
      const stub = createStubContext();
      scheduleProceduralAmbience(
        stub.audio,
        stub.destination,
        [{ kind, startSec: 0, endSec: 6 }],
        6,
      );
      expect(stub.starts.length, kind).toBeGreaterThan(0);
      for (const start of stub.starts) {
        expect(start, kind).toBeGreaterThanOrEqual(0);
        expect(start, kind).toBeLessThan(6.4);
      }
    }
  });

  it('ramps segment gains without touching zero targets', () => {
    const stub = createStubContext();
    scheduleProceduralAmbience(
      stub.audio,
      stub.destination,
      [
        { kind: 'rain', startSec: 0, endSec: 4 },
        { kind: 'city', startSec: 4, endSec: 8 },
      ],
      8,
    );
    const ramps = stub.ops.filter((op) => /\.gain\.(lin|exp)\(/.test(op));
    expect(ramps.length).toBeGreaterThanOrEqual(4);
  });

  it('ignores empty, off, and out-of-range segments', () => {
    const stub = createStubContext();
    scheduleProceduralAmbience(stub.audio, stub.destination, [], 5);
    scheduleProceduralAmbience(
      stub.audio,
      stub.destination,
      [{ kind: 'wind', startSec: 6, endSec: 20 }],
      5,
    );
    expect(stub.starts).toEqual([]);
    expect(stub.ops).toEqual([]);
  });

  it('is deterministic across contexts', () => {
    const segments = AMBIENCE_KINDS.slice(0, 6).map((kind, index) => ({
      kind,
      startSec: index * 2,
      endSec: (index + 1) * 2,
    }));
    const first = createStubContext();
    const second = createStubContext();
    scheduleProceduralAmbience(first.audio, first.destination, segments, 12);
    scheduleProceduralAmbience(second.audio, second.destination, segments, 12);
    expect(second.ops).toEqual(first.ops);
  });
});
