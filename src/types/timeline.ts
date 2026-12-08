import type { Scene } from './script';

export type SyncMode = 'groq_whisper' | 'offline_ratio' | 'tap_sync';

export interface TimedWord {
  word: string;
  startSec: number;
  endSec: number;
}

export interface SyncedScene extends Scene {
  startSec: number;
  endSec: number;
  words: TimedWord[];
}
