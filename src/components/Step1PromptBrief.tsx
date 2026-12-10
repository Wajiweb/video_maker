import { useState } from 'react';
import {
  normalizePromptLanguage,
  type MasterPromptConfig,
  type PromptWorkflowMode,
  type TargetLength,
} from '../prompts/masterPrompt';
import type { PromptState } from '../prompts/promptState';
import { STYLE_LABELS, THEME_LABELS } from '../prompts/styleCatalog';
import {
  ASPECT_RATIOS,
  BGM_MOODS,
  CORE_VISUAL_STYLES,
  SCRIPT_FORMATS,
  THEMES,
  type ScriptFormat,
  type VisualStyle,
} from '../types/script';
import { BGM_LABELS } from './bgmLabels';
import { StickyPreviewStage } from './StickyPreviewStage';
import { StepActionBar } from './StepActionBar';
import { SectionHeader } from './ui';

interface Step1PromptBriefProps {
  promptState: PromptState;
  onPromptStateChange: (next: PromptState) => void;
  onLoadSample: () => void;
  onLoadActingSample: () => void;
  onLoadStickmanSample: () => void;
  onLoadDemoProject: () => void;
  onNext: () => void;
  autoSavedAt: string | null;
}

const TARGET_LENGTHS: TargetLength[] = [
  '60–90 seconds',
  '2–3 minutes',
  '4–5 minutes',
];

const EXTRA_COMPAT_STYLES: VisualStyle[] = [
  'story_ai',
  'whiteboard_sketch',
  'stick_figure',
  'neon_cyber',
];


const WORKFLOW_OPTIONS: Array<{ id: PromptWorkflowMode; label: string; note: string }> = [
  { id: 'one_shot', label: 'One-shot script', note: 'One paste returns the whole JSON script.' },
  { id: 'director_chat', label: 'Director chat', note: 'Brainstorm ideas, then a beat outline, then JSON.' },
  { id: 'puzzle_master', label: 'Puzzle / quiz', note: 'BODMAS grids, odd-one-out, riddles.' },
  { id: 'lyrical_tower', label: 'Lyric formatter', note: 'Splits lyrics into short timed rows.' },
];

const INPUT_CLASS =
  'w-full border border-line bg-surface px-3 py-2 text-sm text-fg focus:border-brand';

const LABEL_CLASS =
  'block eyebrow text-fg-3 mb-1';

export function Step1PromptBrief({
  promptState,
  onPromptStateChange,
  onLoadSample,
  onLoadActingSample,
  onLoadStickmanSample,
  onLoadDemoProject,
  onNext,
  autoSavedAt,
}: Step1PromptBriefProps) {
  const [showMoreStyles, setShowMoreStyles] = useState(false);
  const { config, workflowMode } = promptState;

  const updateConfig = (patch: Partial<MasterPromptConfig>) => {
    onPromptStateChange({
      ...promptState,
      config: { ...config, ...patch },
    });
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Step 1 of 6"
        title="Understand the prompt"
        description="OpenGen does not write your script. It builds a locked prompt you paste into ChatGPT, Gemini or Claude, so the reply comes back in a format this studio can animate. Answer the questions below, then copy the prompt in the next step."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <section className="border border-line bg-surface-2 p-5">
            <h3 className="text-sm font-semibold text-fg">How this works</h3>
            <ol className="mt-3 space-y-2 text-sm text-fg-2">
              <li>
                <span className="font-mono text-xs text-fg-3">01</span> You describe the
                video: topic, language, length, look and music mood.
              </li>
              <li>
                <span className="font-mono text-xs text-fg-3">02</span> OpenGen turns
                that into a prompt with the exact JSON schema and scene rules baked in.
              </li>
              <li>
                <span className="font-mono text-xs text-fg-3">03</span> You paste the
                prompt into your own AI, then bring the JSON back here.
              </li>
            </ol>
          </section>

          <section className="space-y-4 border border-line bg-surface-2 p-5">
            <div>
              <label htmlFor="prompt-topic" className={LABEL_CLASS}>
                Topic / video idea
              </label>
              <textarea
                id="prompt-topic"
                rows={3}
                value={config.topic}
                onChange={(e) => updateConfig({ topic: e.target.value })}
                placeholder="e.g., Why the 3 AM convenience store shift follows 5 strange rules"
                className={INPUT_CLASS}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="prompt-language" className={LABEL_CLASS}>
                  Language
                </label>
                <select
                  id="prompt-language"
                  value={config.language}
                  onChange={(e) => updateConfig({ language: e.target.value })}
                  className={INPUT_CLASS}
                >
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                  <option value="roman_urdu">Roman Urdu</option>
                </select>
              </div>

              <div>
                <label htmlFor="prompt-length" className={LABEL_CLASS}>
                  Target length
                </label>
                <select
                  id="prompt-length"
                  value={config.targetLength}
                  onChange={(e) =>
                    updateConfig({ targetLength: e.target.value as TargetLength })
                  }
                  className={INPUT_CLASS}
                >
                  {TARGET_LENGTHS.map((len) => (
                    <option key={len} value={len}>
                      {len}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="prompt-aspect" className={LABEL_CLASS}>
                  Aspect ratio
                </label>
                <select
                  id="prompt-aspect"
                  value={config.aspectRatio}
                  onChange={(e) =>
                    updateConfig({
                      aspectRatio: e.target.value as MasterPromptConfig['aspectRatio'],
                    })
                  }
                  className={INPUT_CLASS}
                >
                  {ASPECT_RATIOS.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {normalizePromptLanguage(config.language) === 'roman_urdu' ? (
              <p className="border border-brand/25 bg-brand-soft px-2.5 py-1.5 text-xs leading-snug text-brand">
                Tip: in Step 4 use Gemini TTS or offline word-ratio sync. Groq Whisper
                returns Urdu script for Roman Urdu audio.
              </p>
            ) : null}

            {workflowMode !== 'puzzle_master' ? (
              <div>
                <label htmlFor="prompt-style" className={LABEL_CLASS}>
                  Visual style
                </label>
                <select
                  id="prompt-style"
                  value={config.style}
                  onChange={(e) => updateConfig({ style: e.target.value as VisualStyle })}
                  className={INPUT_CLASS}
                >
                  <optgroup label="8 Core OpenGen Styles">
                    {CORE_VISUAL_STYLES.map((style) => (
                      <option key={style} value={style}>
                        {STYLE_LABELS[style]}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="AI Images & Legacy Presets">
                    {EXTRA_COMPAT_STYLES.map((style) => (
                      <option key={style} value={style}>
                        {STYLE_LABELS[style]}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            ) : null}

            {workflowMode !== 'puzzle_master' && config.style === 'stick_figure' ? (
              <div className="border border-brand/40 bg-brand-soft p-3">
                <p className="eyebrow text-brand">
                  Flagship stickman
                </p>
                <p className="mt-1 text-xs leading-snug text-fg-2">
                  12fps ink boil, expressive faces, fight / dodge / shrug / facepalm
                  poses, role accessories, and Comic Burst captions by default.
                </p>
              </div>
            ) : null}

            {workflowMode !== 'puzzle_master' && config.style === 'horror' ? (
              <div>
                <label htmlFor="horror-subformat" className={LABEL_CLASS}>
                  Horror sub-format
                </label>
                <select
                  id="horror-subformat"
                  value={config.horrorFormat ?? 'story'}
                  onChange={(e) =>
                    updateConfig({ horrorFormat: e.target.value as ScriptFormat })
                  }
                  className={INPUT_CLASS}
                >
                  {SCRIPT_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt.toUpperCase()} (
                      {fmt === 'story'
                        ? 'Urban Legend'
                        : fmt === 'rules'
                          ? 'Strange Rules Challenge'
                          : 'POV Camcorder/Phone'}
                      )
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="prompt-theme" className={LABEL_CLASS}>
                  Caption theme
                </label>
                <select
                  id="prompt-theme"
                  value={config.theme}
                  onChange={(e) =>
                    updateConfig({ theme: e.target.value as MasterPromptConfig['theme'] })
                  }
                  className={INPUT_CLASS}
                >
                  {THEMES.map((theme) => (
                    <option key={theme} value={theme}>
                      {THEME_LABELS[theme]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="prompt-bgm" className={LABEL_CLASS}>
                  BGM mood
                </label>
                <select
                  id="prompt-bgm"
                  value={config.bgmMood}
                  onChange={(e) =>
                    updateConfig({
                      bgmMood: e.target.value as MasterPromptConfig['bgmMood'],
                    })
                  }
                  className={INPUT_CLASS}
                >
                  {BGM_MOODS.map((mood) => (
                    <option key={mood} value={mood}>
                      {BGM_LABELS[mood]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-fg-3">
                  Saved into the script — Auto BGM can adjust it from the narration.
                </p>
              </div>
            </div>

            {workflowMode === 'puzzle_master' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="puzzle-thinking" className={LABEL_CLASS}>
                    Thinking time (seconds)
                  </label>
                  <input
                    id="puzzle-thinking"
                    type="number"
                    min={1}
                    max={30}
                    value={promptState.puzzleThinkingSec}
                    onChange={(e) =>
                      onPromptStateChange({
                        ...promptState,
                        puzzleThinkingSec: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="puzzle-reveal" className={LABEL_CLASS}>
                    Reveal mode
                  </label>
                  <select
                    id="puzzle-reveal"
                    value={promptState.puzzleRevealMode}
                    onChange={(e) =>
                      onPromptStateChange({
                        ...promptState,
                        puzzleRevealMode:
                          e.target.value === 'comment' ? 'comment' : 'show',
                      })
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="show">Show answer on screen</option>
                    <option value="comment">Answer in the caption/comment</option>
                  </select>
                </div>
              </div>
            ) : null}

            <div className="border-t border-line pt-3">
              <button
                type="button"
                onClick={() => setShowMoreStyles((prev) => !prev)}
                aria-expanded={showMoreStyles}
                className="eyebrow text-fg-3 hover:text-fg max-sm:inline-flex max-sm:min-h-9 max-sm:items-center"
              >
                {showMoreStyles ? 'Hide' : 'More prompt styles'}
              </button>

              {showMoreStyles ? (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {WORKFLOW_OPTIONS.map((option) => {
                    const active = workflowMode === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() =>
                          onPromptStateChange({
                            ...promptState,
                            workflowMode: option.id,
                          })
                        }
                        className={`border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-brand bg-brand-soft text-brand'
                            : 'border-line bg-surface text-fg-2 hover:bg-surface-3'
                        }`}
                      >
                        <div className="text-xs font-semibold">{option.label}</div>
                        <div className="text-[11px] text-fg-3">{option.note}</div>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </section>

          <section className="border border-line bg-surface-2 p-5">
            <h3 className="text-sm font-semibold text-fg">
              Skip the prompt entirely
            </h3>
            <p className="mt-1 text-xs text-fg-3">
              Load a finished project to see how the studio behaves end to end.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onLoadDemoProject}
                className="border border-brand bg-brand px-3.5 py-2 text-xs font-semibold text-on-brand transition-colors hover:bg-brand-hi"
              >
                Load instant demo project
              </button>
              <button
                type="button"
                onClick={onLoadSample}
                className="rounded-sm border border-line bg-surface-2 px-3 py-2 text-xs font-medium text-fg-2 transition-colors hover:bg-surface-4 hover:text-fg"
              >
                3-scene sample
              </button>
              <button
                type="button"
                onClick={onLoadActingSample}
                className="rounded-sm border border-line bg-surface-2 px-3 py-2 text-xs font-medium text-fg-2 transition-colors hover:bg-surface-4 hover:text-fg"
              >
                4-scene acting sample
              </button>
              <button
                type="button"
                onClick={onLoadStickmanSample}
                className="rounded-sm border border-line bg-surface-2 px-3 py-2 text-xs font-medium text-fg-2 transition-colors hover:bg-surface-4 hover:text-fg"
              >
                Stickman demo
              </button>
            </div>
          </section>
        </div>

        <aside className="self-start lg:col-span-4 lg:sticky lg:top-16">
          <StickyPreviewStage />
        </aside>
      </div>

      <StepActionBar
        onNext={onNext}
        nextLabel="Continue to copy the prompt"
        autoSavedAt={autoSavedAt}
        hint="Nothing is sent anywhere — the prompt is generated in your browser."
      />
    </div>
  );
}
