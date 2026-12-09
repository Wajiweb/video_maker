import { useMemo, useState } from 'react';
import {
  BrainCircuit,
  Check,
  Copy,
  MessageSquare,
  Music2,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  buildInteractiveDirectorPrompt,
  buildLyricalTowerPrompt,
  buildPuzzleMasterPrompt,
  buildViralMasterPrompt,
  DEFAULT_PROMPT_CONFIG,
  normalizePromptLanguage,
  type MasterPromptConfig,
  type PromptWorkflowMode,
  type TargetLength,
} from '../prompts/masterPrompt';
import {
  ASPECT_RATIOS,
  BGM_MOODS,
  CORE_VISUAL_STYLES,
  SCRIPT_FORMATS,
  THEMES,
  type ScriptFormat,
  type VisualStyle,
} from '../types/script';
import { StepActionBar } from './StepActionBar';
import { useToast } from './ToastProvider';

interface Step1PromptBuilderProps {
  onLoadSample: () => void;
  onLoadActingSample: () => void;
  onLoadStickmanSample: () => void;
  onLoadDemoProject: () => void;
  onProceedToStep2: () => void;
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

const STYLE_LABELS: Record<VisualStyle, string> = {
  flat_vector: 'Flat Vector (Explainer)',
  comic: 'Comic / 2-Char Twist',
  paper_cutout: 'Paper Cutout (7-Beat Truth)',
  horror: 'Horror / Thriller (Story / Rules / POV)',
  chalkboard: 'Chalkboard (Teacher Slate)',
  glow_sketch: 'Glow Sketch (Dark Gold Neon)',
  pixel_art: 'Pixel Art (8-Bit / 16-Bit RPG)',
  mythology: 'Mythology (Puranic / Epic)',
  story_ai: 'Story AI (Cloudflare Flux Images)',
  whiteboard_sketch: 'Whiteboard Sketch (Marker)',
  stick_figure: 'Stickman Animation (Viral Flagship)',
  neon_cyber: 'Neon Cyber (Synthwave)',
};

const THEME_LABELS: Record<(typeof THEMES)[number], string> = {
  dark_gold: 'Dark Gold',
  neon: 'Neon Cyber',
  clean_light: 'Clean Light',
};

const BGM_LABELS: Record<(typeof BGM_MOODS)[number], string> = {
  suspense: 'Suspense',
  upbeat: 'Upbeat',
  calm: 'Calm',
  none: 'None',
};

const WORKFLOW_TABS: Array<{
  id: PromptWorkflowMode;
  label: string;
  sub: string;
  Icon: typeof Zap;
}> = [
  {
    id: 'one_shot',
    label: 'One-Shot Instant JSON',
    sub: 'Single-paste complete JSON script',
    Icon: Zap,
  },
  {
    id: 'director_chat',
    label: '3-Step Director Chat',
    sub: 'Includes IDEAS brainstorm + Beat outline',
    Icon: MessageSquare,
  },
  {
    id: 'puzzle_master',
    label: 'Viral Puzzle Prompt',
    sub: 'BODMAS + 8x7 grids + Riddles',
    Icon: BrainCircuit,
  },
  {
    id: 'lyrical_tower',
    label: 'Lyrical Tower Formatter',
    sub: '2–5 words/row + [mm:ss.xx] +1.5s split',
    Icon: Music2,
  },
];

export function Step1PromptBuilder({
  onLoadSample,
  onLoadActingSample,
  onLoadStickmanSample,
  onLoadDemoProject,
  onProceedToStep2,
  autoSavedAt,
}: Step1PromptBuilderProps) {
  const toast = useToast();
  const [workflowMode, setWorkflowMode] =
    useState<PromptWorkflowMode>('one_shot');
  const [config, setConfig] = useState<MasterPromptConfig>(DEFAULT_PROMPT_CONFIG);
  const [puzzleThinkingSec, setPuzzleThinkingSec] = useState(5);
  const [puzzleRevealMode, setPuzzleRevealMode] = useState<'show' | 'comment'>(
    'show',
  );
  const [copied, setCopied] = useState(false);

  const generatedPrompt = useMemo(() => {
    switch (workflowMode) {
      case 'one_shot':
        return buildViralMasterPrompt(config);
      case 'director_chat':
        return buildInteractiveDirectorPrompt(config);
      case 'puzzle_master':
        return buildPuzzleMasterPrompt({
          topic: config.topic,
          language: config.language,
          aspectRatio: config.aspectRatio,
          theme: config.theme,
          bgmMood: config.bgmMood,
          thinkingSec: puzzleThinkingSec,
          revealMode: puzzleRevealMode,
        });
      case 'lyrical_tower':
        return buildLyricalTowerPrompt({ language: config.language });
    }
  }, [config, puzzleRevealMode, puzzleThinkingSec, workflowMode]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopied(true);
      toast.success(
        'Prompt copied to clipboard',
        workflowMode === 'puzzle_master'
          ? 'Paste into Gemini/ChatGPT/Claude, then load the JSON in Viral Puzzle Studio.'
          : workflowMode === 'lyrical_tower'
            ? 'Replace [PASTE LYRICS OR LRC FILE HERE] and paste into your LLM.'
            : 'Paste into Gemini, ChatGPT, or Claude to generate your JSON script.',
      );
      window.setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast.error(
        'Clipboard copy failed',
        err instanceof Error ? err.message : 'Unable to access system clipboard.',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* 10-Mode Prompt Library Selector */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
        <div
          role="tablist"
          aria-label="Prompt builder mode"
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
        >
          {WORKFLOW_TABS.map(({ id, label, sub, Icon }) => {
            const active = workflowMode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setWorkflowMode(id)}
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                    : 'border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:bg-zinc-900'
                }`}
              >
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    active ? 'text-amber-400' : 'text-zinc-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{label}</div>
                  <div className="text-[11px] text-zinc-400 truncate">{sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                1. Idea &amp; Setup
              </h2>
              <p className="text-xs text-zinc-400">
                Topic, language, aspect, style, theme &amp; BGM mood — then copy the schema-locked
                prompt for any external LLM.
              </p>
            </div>
            <Wand2 className="h-5 w-5 text-amber-400 shrink-0" />
          </div>

          <div>
            <label
              htmlFor="prompt-language"
              className="block text-xs font-medium text-zinc-300 mb-1"
            >
              Language
            </label>
            <select
              id="prompt-language"
              value={config.language}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  language: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="roman_urdu">Roman Urdu</option>
            </select>
            {normalizePromptLanguage(config.language) === 'roman_urdu' ? (
              <p className="mt-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-amber-200/90">
                Tip: In Step 3, use Gemini TTS or Offline Word-Ratio /
                Tap-to-Sync (avoid Groq Whisper, which outputs Urdu/Devanagari
                script).
              </p>
            ) : null}
          </div>

          {workflowMode === 'lyrical_tower' ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 text-xs text-zinc-300 space-y-2">
              <p className="font-semibold text-amber-300">
                Lyrical Tower Formatter
              </p>
              <p className="text-zinc-400">
                Copies the lyric line-splitter prompt (2–5 words/row, preserves English/Hindi/Urdu/Roman scripts, keeps{' '}
                <code className="text-zinc-200">[mm:ss.xx]</code> timestamps with a{' '}
                <code className="text-zinc-200">+1.5s</code> split offset, and strips{' '}
                <code className="text-zinc-200">[Verse]</code> /{' '}
                <code className="text-zinc-200">[Chorus]</code> section headers).
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="prompt-topic"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Topic / Video Idea
                </label>
                <textarea
                  id="prompt-topic"
                  rows={3}
                  value={config.topic}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, topic: e.target.value }))
                  }
                  placeholder={
                    workflowMode === 'puzzle_master'
                      ? 'e.g., Optical illusions, tricky BODMAS emoji math & quick trivia'
                      : 'e.g., Why the 3 AM convenience store shift follows 5 strange rules'
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              {workflowMode !== 'puzzle_master' ? (
                <div className="grid gap-3">
                  <div>
                    <label
                      htmlFor="prompt-length"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Target Length
                    </label>
                    <select
                      id="prompt-length"
                      value={config.targetLength}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          targetLength: e.target.value as TargetLength,
                        }))
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    >
                      {TARGET_LENGTHS.map((len) => (
                        <option key={len} value={len}>
                          {len}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="puzzle-prompt-timer"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Thinking Timer (sec)
                    </label>
                    <input
                      id="puzzle-prompt-timer"
                      type="number"
                      min={3}
                      max={10}
                      value={puzzleThinkingSec}
                      onChange={(e) =>
                        setPuzzleThinkingSec(
                          Math.min(10, Math.max(3, Number(e.target.value) || 5)),
                        )
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="puzzle-prompt-reveal"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Reveal Mode
                    </label>
                    <select
                      id="puzzle-prompt-reveal"
                      value={puzzleRevealMode}
                      onChange={(e) =>
                        setPuzzleRevealMode(
                          e.target.value as 'show' | 'comment',
                        )
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value="show">Show Answer + Explain</option>
                      <option value="comment">Comment Your Answer</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="prompt-aspect"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Aspect Ratio
                  </label>
                  <select
                    id="prompt-aspect"
                    value={config.aspectRatio}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        aspectRatio: e.target
                          .value as MasterPromptConfig['aspectRatio'],
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                  >
                    {ASPECT_RATIOS.map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio}
                      </option>
                    ))}
                  </select>
                </div>

                {workflowMode !== 'puzzle_master' ? (
                  <div>
                    <label
                      htmlFor="prompt-style"
                      className="block text-xs font-medium text-zinc-300 mb-1"
                    >
                      Visual Style (8 Core + Legacy)
                    </label>
                    <select
                      id="prompt-style"
                      value={config.style}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          style: e.target.value as VisualStyle,
                        }))
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    >
                      <optgroup label="8 Core Zed-King Styles">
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
              </div>

              {workflowMode !== 'puzzle_master' && config.style === 'stick_figure' ? (
                <div className="rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-transparent p-3">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-zinc-950">
                      Flagship Stickman
                    </span>
                    <span className="text-[11px] text-amber-200/90">
                      12fps ink boil · expressive faces · fight / dodge / shrug / facepalm
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-400">
                    Adds role accessories (crown, glasses, tie, headband, cape, pointer stick,
                    horns) and defaults captions to Comic Burst for maximum scroll-stopping energy.
                  </p>
                </div>
              ) : null}

              {workflowMode !== 'puzzle_master' && config.style === 'horror' ? (
                <div>
                  <label
                    htmlFor="horror-subformat"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Horror Sub-Format
                  </label>
                  <select
                    id="horror-subformat"
                    value={config.horrorFormat ?? 'story'}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        horrorFormat: e.target.value as ScriptFormat,
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                  >
                    {SCRIPT_FORMATS.map((fmt) => (
                      <option key={fmt} value={fmt}>
                        {fmt.toUpperCase()} ({fmt === 'story' ? 'Urban Legend' : fmt === 'rules' ? 'Strange Rules Challenge' : 'POV Camcorder/Phone'})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="prompt-theme"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Caption Theme
                  </label>
                  <select
                    id="prompt-theme"
                    value={config.theme}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        theme: e.target.value as MasterPromptConfig['theme'],
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                  >
                    {THEMES.map((theme) => (
                      <option key={theme} value={theme}>
                        {THEME_LABELS[theme]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="prompt-bgm"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    BGM Mood
                  </label>
                  <select
                    id="prompt-bgm"
                    value={config.bgmMood}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        bgmMood: e.target.value as MasterPromptConfig['bgmMood'],
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                  >
                    {BGM_MOODS.map((mood) => (
                      <option key={mood} value={mood}>
                        {BGM_LABELS[mood]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-zinc-800">
            <button
              type="button"
              onClick={onLoadDemoProject}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 px-3.5 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-amber-500/20 hover:from-amber-400 hover:to-orange-400 transition-colors sm:w-auto"
            >
              <Zap className="h-4 w-4" />
              Load Instant Demo Project
            </button>

            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              3-Scene Sample
            </button>

            <button
              type="button"
              onClick={onLoadActingSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              4-Scene Acting Sample
            </button>

            <button
              type="button"
              onClick={onLoadStickmanSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-orange-500/50 bg-orange-500/15 px-3 py-2 text-xs font-semibold text-orange-200 hover:bg-orange-500/25 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load Stickman Demo
            </button>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Generated Prompt ({WORKFLOW_TABS.find((t) => t.id === workflowMode)?.label})
              </h3>
              <p className="text-xs text-zinc-400">
                {workflowMode === 'director_chat'
                  ? 'Multi-turn IDEAS brainstorm -> Beat outline -> Schema-locked Part JSON.'
                  : workflowMode === 'puzzle_master'
                    ? 'Generates 5-type puzzle JSON (BODMAS emoji-math, 8x7 odd-one-out, pattern, mcq, riddle).'
                    : workflowMode === 'lyrical_tower'
                      ? 'Formats raw or .LRC lyrics into crisp 2–5 word rows with +1.5s timestamp splits.'
                      : 'Enforces a 3-second Hook, 25–35 scenes, style cues, and exact JSON schema.'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Prompt
                </>
              )}
            </button>
          </div>

          <pre className="flex-1 overflow-auto rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-300 font-mono whitespace-pre-wrap max-h-[540px]">
            {generatedPrompt}
          </pre>
        </section>
      </div>

      <StepActionBar
        onNext={onProceedToStep2}
        nextLabel="Next Step: Script & Scenes"
        nextIcon={<Wand2 className="h-4 w-4" />}
        autoSavedAt={autoSavedAt}
        hint="Copy the prompt to your LLM, or load the instant demo to skip setup."
      />
    </div>
  );
}
