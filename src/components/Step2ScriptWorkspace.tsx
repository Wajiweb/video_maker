import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Copy,
  FileCode2,
  FileText,
  Layers,
  Mic,
  Pencil,
  PlusCircle,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { MasterScript, SceneType } from '../types/script';
import {
  appendScriptPart,
  extractVoiceScript,
  formatDurationSeconds,
  parseMasterScript,
} from '../utils/scriptParser';
import { StepActionBar } from './StepActionBar';
import { useToast } from './ToastProvider';

interface Step2ScriptWorkspaceProps {
  rawJson: string;
  script: MasterScript | null;
  onRawJsonChange: (next: string) => void;
  onScriptChange: (next: MasterScript | null) => void;
  onLoadSample: () => void;
  onLoadActingSample: () => void;
  onBack: () => void;
  onNext: () => void;
  autoSavedAt: string | null;
}

type WorkspaceTab = 'scenes' | 'voice';

const SCENE_TYPE_BADGE: Record<SceneType, string> = {
  hook: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  story: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  stat: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  quote: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
};

export function Step2ScriptWorkspace({
  rawJson,
  script,
  onRawJsonChange,
  onScriptChange,
  onLoadSample,
  onLoadActingSample,
  onBack,
  onNext,
  autoSavedAt,
}: Step2ScriptWorkspaceProps) {
  const toast = useToast();
  const [errors, setErrors] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('scenes');
  const [showAppendPanel, setShowAppendPanel] = useState(false);
  const [appendInput, setAppendInput] = useState('');
  const [appendErrors, setAppendErrors] = useState<string[]>([]);
  const [includeVoiceDirection, setIncludeVoiceDirection] = useState(true);
  const [copiedVoice, setCopiedVoice] = useState(false);
  const [editingSceneId, setEditingSceneId] = useState<number | null>(null);

  const voiceExtraction = useMemo(() => {
    if (!script) return null;
    return extractVoiceScript(script, { includeVoiceDirection });
  }, [script, includeVoiceDirection]);

  const estimateSceneRuntime = (narration: string): string => {
    const wordCount = narration.trim().split(/\s+/).filter(Boolean).length;
    return formatDurationSeconds(wordCount / 2.5);
  };

  const handleScenePatch = (
    sceneId: number,
    patch: { narration?: string; overlayText?: string | null },
  ) => {
    if (!script) return;
    const next: MasterScript = {
      ...script,
      scenes: script.scenes.map((scene) =>
        scene.id === sceneId ? { ...scene, ...patch } : scene,
      ),
    };
    onScriptChange(next);
    onRawJsonChange(JSON.stringify(next, null, 2));
  };

  const handleValidateAndLoad = () => {
    const result = parseMasterScript(rawJson);
    if (!result.ok) {
      setErrors(result.errors);
      toast.error(
        'Script validation failed',
        `${result.errors.length} issue${result.errors.length > 1 ? 's' : ''} found.`,
      );
      return;
    }

    setErrors([]);
    onScriptChange(result.script);
    onRawJsonChange(JSON.stringify(result.script, null, 2));
    toast.success(
      'Master Script loaded',
      `${result.script.scenes.length} scene${result.script.scenes.length > 1 ? 's' : ''} validated.`,
    );
  };

  const handleAppendPart = () => {
    if (!script) {
      toast.error('Load Part 1 first', 'Validate a base script before appending parts.');
      return;
    }

    const result = appendScriptPart(script, appendInput);
    if (!result.ok) {
      setAppendErrors(result.errors);
      toast.error('Append Part failed', result.errors[0]);
      return;
    }

    setAppendErrors([]);
    setAppendInput('');
    setShowAppendPanel(false);
    onScriptChange(result.script);
    onRawJsonChange(JSON.stringify(result.script, null, 2));
    toast.success(
      `Appended ${result.addedCount} scene${result.addedCount > 1 ? 's' : ''}`,
      `Total scenes: ${result.script.scenes.length} (renumbered 1–${result.script.scenes.length}).`,
    );
  };

  const handleCopyVoiceScript = async () => {
    if (!voiceExtraction) return;
    try {
      await navigator.clipboard.writeText(voiceExtraction.text);
      setCopiedVoice(true);
      toast.success(
        'Voice Script copied',
        `${voiceExtraction.wordCount} words (~${voiceExtraction.formattedDuration}).`,
      );
      window.setTimeout(() => setCopiedVoice(false), 2000);
    } catch (err) {
      toast.error(
        'Clipboard copy failed',
        err instanceof Error ? err.message : 'Unable to access system clipboard.',
      );
    }
  };

  return (
    <div className="space-y-4">
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 flex flex-col space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              2. Master Script JSON
            </h2>
            <p className="text-xs text-zinc-400">
              Paste raw JSON or ```json fenced LLM output. Stray prose is stripped automatically.
            </p>
          </div>
          <FileCode2 className="h-5 w-5 text-amber-400 shrink-0" />
        </div>

        <textarea
          rows={15}
          value={rawJson}
          onChange={(e) => onRawJsonChange(e.target.value)}
          placeholder='Paste Master Script JSON here (e.g. ```json { "title": "...", "scenes": [...] } ```)...'
          spellCheck={false}
          className="w-full flex-1 rounded-xl border border-zinc-700 bg-zinc-950 p-3.5 font-mono text-xs leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
        />

        {errors.length > 0 ? (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Validation Errors ({errors.length})
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-rose-200/90">
              {errors.map((err, idx) => (
                <li key={`${idx}-${err}`}>{err}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleValidateAndLoad}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors"
          >
            <Check className="h-3.5 w-3.5" />
            Validate &amp; Load Script
          </button>

          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/70 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            3-Scene Sample
          </button>

          <button
            type="button"
            onClick={onLoadActingSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            4-Scene Acting Sample
          </button>

          <button
            type="button"
            disabled={!script}
            onClick={() => {
              setAppendErrors([]);
              setShowAppendPanel((prev) => !prev);
            }}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Append Next Part
          </button>
        </div>

        {showAppendPanel && script ? (
          <div className="rounded-xl border border-amber-500/30 bg-zinc-950/90 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-amber-300">
                Append Part 2 / Part 3 JSON
              </p>
              <span className="text-[11px] text-zinc-500">
                Current scenes: {script.scenes.length}
              </span>
            </div>
            <textarea
              rows={6}
              value={appendInput}
              onChange={(e) => setAppendInput(e.target.value)}
              placeholder='Paste Part 2 JSON ({ "scenes": [...] }, full script JSON, or [...] scenes array)...'
              spellCheck={false}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2.5 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
            />
            {appendErrors.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1 text-xs text-rose-300">
                {appendErrors.map((err, idx) => (
                  <li key={`${idx}-${err}`}>{err}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAppendPanel(false)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAppendPart}
                className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Merge &amp; Renumber
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3 mb-4">
          <div className="flex items-center gap-1.5 rounded-xl bg-zinc-950 p-1 border border-zinc-800">
            <button
              type="button"
              onClick={() => setActiveTab('scenes')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'scenes'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Scene Cards {script ? `(${script.scenes.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('voice')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'voice'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              Clean Voice Script
            </button>
          </div>

          {script ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
              <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-zinc-200">
                {script.scenes.length} scenes
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-0.5">
                <Clock className="h-3 w-3 text-amber-400" />~
                {voiceExtraction?.formattedDuration ?? '0s'}
              </span>
              <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-zinc-200">
                {script.aspectRatio}
              </span>
              <span className="rounded-md bg-zinc-800 px-2 py-0.5">
                {script.style}
              </span>
              <span className="rounded-md bg-zinc-800 px-2 py-0.5">
                {script.theme}
              </span>
              <span className="rounded-md bg-zinc-800 px-2 py-0.5">
                bgm: {script.bgmMood}
              </span>
              {script.style === 'stick_figure' ? (
                <span className="rounded-md border border-orange-500/40 bg-orange-500/15 px-2 py-0.5 font-medium text-orange-200">
                  Stickman rig: 12fps ink boil + expressive acting
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {!script ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-16 px-6 border border-dashed border-zinc-800 rounded-xl">
            <FileText className="h-10 w-10 text-zinc-600 mb-3" />
            <p className="text-sm font-medium text-zinc-300">
              No validated script loaded yet
            </p>
            <p className="mt-1 text-xs text-zinc-500 max-w-sm">
              Paste your Master Script JSON on the left and click Validate &amp; Load Script,
              or load the Sample 3-Scene Script to inspect scene cards and voice extraction.
            </p>
          </div>
        ) : activeTab === 'scenes' ? (
          <div className="space-y-3 overflow-y-auto max-h-[600px] pr-1">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-3">
              <h3 className="text-sm font-semibold text-zinc-100">{script.title}</h3>
              {script.voiceDirection ? (
                <p className="mt-1 text-xs text-zinc-400">
                  <span className="text-zinc-300 font-medium">Voice Direction:</span>{' '}
                  {script.voiceDirection}
                </p>
              ) : null}
            </div>

            {script.scenes.map((scene) => (
              <article
                key={scene.id}
                className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-zinc-800 px-1.5 text-xs font-semibold text-zinc-200">
                      #{scene.id}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${SCENE_TYPE_BADGE[scene.type]}`}
                    >
                      {scene.type}
                    </span>
                    {scene.overlayText ? (
                      <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                        Overlay: {scene.overlayText}
                      </span>
                    ) : null}
                    {scene.setting ? (
                      <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                        {scene.setting.replace(/_/g, ' ')}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-900 border border-zinc-800 px-2 py-0.5">
                      <Clock className="h-3 w-3 text-amber-400" />~
                      {estimateSceneRuntime(scene.narration)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-900 border border-zinc-800 px-2 py-0.5">
                      <Camera className="h-3 w-3 text-zinc-500" />
                      {scene.camera}
                    </span>
                    <span className="rounded bg-zinc-900 border border-zinc-800 px-2 py-0.5">
                      {scene.transition}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-900 border border-zinc-800 px-2 py-0.5">
                      <Volume2 className="h-3 w-3 text-zinc-500" />
                      {scene.sfx}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingSceneId((prev) =>
                          prev === scene.id ? null : scene.id,
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 transition-colors ${
                        editingSceneId === scene.id
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                          : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      {editingSceneId === scene.id ? 'Done' : 'Quick Edit'}
                    </button>
                  </div>
                </div>

                {editingSceneId === scene.id ? (
                  <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
                    <label className="block text-[11px] font-medium text-zinc-400">
                      Narration
                      <textarea
                        rows={3}
                        value={scene.narration}
                        onChange={(event) =>
                          handleScenePatch(scene.id, {
                            narration: event.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950 p-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                    </label>
                    <label className="block text-[11px] font-medium text-zinc-400">
                      Overlay Text
                      <input
                        type="text"
                        value={scene.overlayText ?? ''}
                        onChange={(event) =>
                          handleScenePatch(scene.id, {
                            overlayText: event.target.value || null,
                          })
                        }
                        placeholder="Optional on-screen text"
                        className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-zinc-100">
                      {scene.narration}
                    </p>

                    {script.style === 'stick_figure' && scene.characters?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {scene.characters.map((slot) => (
                          <span
                            key={slot.id}
                            className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
                          >
                            <span className="font-semibold text-zinc-100">{slot.id}</span>
                            {' · '}
                            {slot.action ?? 'auto'}
                            {slot.stickmanAccessory
                              ? ` · ${slot.stickmanAccessory.replace(/_/g, ' ')}`
                              : ''}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <p className="text-xs text-zinc-400 border-t border-zinc-800/80 pt-2">
                      <span className="text-zinc-500 font-medium">Visual Prompt:</span>{' '}
                      {scene.visualPrompt}
                    </p>
                  </>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="flex-1 flex flex-col space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 px-4 py-3">
              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeVoiceDirection}
                    onChange={(e) => setIncludeVoiceDirection(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-amber-500"
                  />
                  Include voiceDirection header
                </label>

                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <FileText className="h-3.5 w-3.5 text-amber-400" />
                  <strong className="text-zinc-200">
                    {voiceExtraction?.wordCount ?? 0}
                  </strong>{' '}
                  words
                </span>

                <span className="inline-flex items-center gap-1.5 text-zinc-400">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  Est.{' '}
                  <strong className="text-zinc-200">
                    {voiceExtraction?.formattedDuration ?? '0s'}
                  </strong>{' '}
                  (~150 wpm)
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyVoiceScript}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors"
              >
                {copiedVoice ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Voice Script
                  </>
                )}
              </button>
            </div>

            <pre className="flex-1 overflow-auto rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-sm leading-relaxed text-zinc-200 whitespace-pre-wrap max-h-[520px]">
              {voiceExtraction?.text ?? ''}
            </pre>
          </div>
        )}
      </section>
    </div>

    <StepActionBar
      onBack={onBack}
      onNext={onNext}
      nextLabel="Next Step: Voice & Audio Sync"
      autoSavedAt={autoSavedAt}
      hint="Next validates & normalizes your Master Script JSON automatically."
    />
    </div>
  );
}
