import { useMemo } from 'react';
import { analyzeBgmForScript, type BgmSceneInput } from '../audio/bgmSelect';
import {
  BGM_MODES,
  BGM_MOODS,
  type AudioMixSettings,
  type BgmMode,
  type BgmMood,
} from '../types/script';
import { BGM_LABELS, BGM_USAGE_NOTES } from './bgmLabels';

const MODE_LABELS: Record<BgmMode, string> = {
  auto: 'Auto — detect from the voice script',
  manual: 'Manual — use the mood I picked',
};

interface BgmModeControlProps {
  audioMix: AudioMixSettings;
  onChange: (next: AudioMixSettings) => void;
  scenes: ReadonlyArray<BgmSceneInput> | null;
  totalDurationSec?: number;
  idPrefix?: string;
}

/**
 * Auto/Manual BGM mode plus the mood picker. In Auto the narration text and scene
 * metadata vote for a mood; the picker still acts as the declared prior.
 */
export function BgmModeControl({
  audioMix,
  onChange,
  scenes,
  totalDurationSec,
  idPrefix = 'bgm',
}: BgmModeControlProps) {
  const isAuto = audioMix.bgmMode === 'auto';
  const analysis = useMemo(
    () =>
      isAuto && scenes && scenes.length > 0
        ? analyzeBgmForScript(scenes, {
            declaredMood: audioMix.bgmMood,
            totalDurationSec,
          })
        : null,
    [isAuto, scenes, audioMix.bgmMood, totalDurationSec],
  );
  // Mirrors mixProjectAudio: an explicitly muted script stays muted in Auto.
  const detected = analysis && audioMix.bgmMood !== 'none' ? analysis.mood : null;
  const effectiveMood: BgmMood = detected ?? audioMix.bgmMood;
  const confidencePct = analysis ? Math.round(analysis.confidence * 100) : 0;
  const declaredConflict = analysis?.changed ?? false;
  const reasons = analysis?.reasons ?? [];

  return (
    <div>
      <label
        htmlFor={`${idPrefix}-mode`}
        className="block text-xs font-medium text-ink-2 mb-1"
      >
        BGM Selection
      </label>
      <select
        id={`${idPrefix}-mode`}
        value={audioMix.bgmMode}
        onChange={(event) => {
          onChange({
            ...audioMix,
            bgmMode: event.target.value as BgmMode,
          });
        }}
        className="w-full rounded-lg border border-rule bg-paper px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
      >
        {BGM_MODES.map((mode) => (
          <option key={mode} value={mode}>
            {MODE_LABELS[mode]}
          </option>
        ))}
      </select>

      <label
        htmlFor={`${idPrefix}-mood`}
        className="block text-xs font-medium text-ink-2 mt-3 mb-1"
      >
        {isAuto ? 'Declared Mood (hint for Auto)' : 'BGM Mood'}
      </label>
      <select
        id={`${idPrefix}-mood`}
        value={audioMix.bgmMood}
        onChange={(event) => {
          onChange({
            ...audioMix,
            bgmMood: event.target.value as BgmMood,
          });
        }}
        className="w-full rounded-lg border border-rule bg-paper px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
      >
        {BGM_MOODS.map((mood) => (
          <option key={mood} value={mood}>
            {BGM_LABELS[mood]}
          </option>
        ))}
      </select>

      <p className="mt-1.5 text-[11px] leading-snug text-ink-3">
        <span className="text-ink-2">
          {detected ? `Using ${BGM_LABELS[detected]}` : BGM_LABELS[effectiveMood]}
        </span>{' '}
        — {BGM_USAGE_NOTES[effectiveMood]}
        {detected
          ? ` · ${confidencePct}% confidence${
              declaredConflict ? ', script declared otherwise' : ''
            }`
          : ''}
      </p>
      {reasons.length > 0 ? (
        <p className="mt-1 text-[11px] leading-snug text-ink-3">
          Evidence: {reasons.join(' · ')}
        </p>
      ) : null}
    </div>
  );
}
