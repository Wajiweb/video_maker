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
  Volume2,
} from 'lucide-react';
import { BGM_MOODS, type BgmMood, type MasterScript, type Scene, type SceneType } from '../types/script';
import {
  appendScriptPart,
  extractVoiceScript,
  formatDurationSeconds,
  parseMasterScript,
} from '../utils/scriptParser';
import { SceneEditorPanel } from './SceneEditorPanel';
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
  hook: 'border-cat-hook/40 bg-cat-hook/15 text-cat-hook',
  story: 'border-cat-story/40 bg-cat-story/15 text-cat-story',
  stat: 'border-cat-stat/40 bg-cat-stat/15 text-cat-stat',
  quote: 'border-cat-quote/40 bg-cat-quote/15 text-cat-quote',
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

  const handleScenePatch = (sceneId: number, patch: Partial<Scene>) => {
    if (!script) return;
    const next: MasterScript = {
      ...script,
      scenes: script.scenes.map((scene): Scene =>
        scene.id === sceneId ? { ...scene, ...patch } : scene,
      ),
    };
    onScriptChange(next);
    onRawJsonChange(JSON.stringify(next, null, 2));
  };

  const handleScriptPatch = (patch: Partial<MasterScript>) => {
    if (!script) return;
    const next: MasterScript = { ...script, ...patch };
    onScriptChange(next);
    onRawJsonChange(JSON.stringify(next, null, 2));
  };

  const handleCtaChange = (value: string) => {
    if (!script) return;
    // Never materialise an endScreen until the user actually types a CTA.
    if (!script.endScreen && value === '') return;
    handleScriptPatch({
      endScreen: {
        enabled: script.endScreen?.enabled ?? true,
        ctaText: value,
      },
    });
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
    if (result.warnings.length > 0) {
      toast.info(
        'Some layouts were adjusted',
        `${result.warnings.length} scene layout${result.warnings.length > 1 ? 's' : ''} used an unsupported name. ${result.warnings[0]}`,
      );
    }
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
    if (result.warnings.length > 0) {
      toast.info(
        'Some layouts were adjusted',
        `${result.warnings.length} scene layout${result.warnings.length > 1 ? 's' : ''} used an unsupported name. ${result.warnings[0]}`,
      );
    }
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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="lg:col-span-5 rounded-2xl panel p-5 flex flex-col space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-fg">
              3. Master Script JSON
            </h2>
            <p className="text-xs text-fg-3">
              Paste raw JSON or ```json fenced LLM output. Stray prose is stripped automatically.
            </p>
          </div>
          <FileCode2 className="h-5 w-5 text-brand shrink-0" />
        </div>

        <textarea
          rows={15}
          value={rawJson}
          onChange={(e) => onRawJsonChange(e.target.value)}
          placeholder='Paste Master Script JSON here (e.g. ```json { "title": "...", "scenes": [...] } ```)...'
          spellCheck={false}
          className="w-full flex-1 field p-3.5 font-mono text-xs leading-relaxed text-fg-2 placeholder:text-fg-3 focus:border-brand"
        />

        {errors.length > 0 ? (
          <div className="rounded-xl border border-err/40 bg-err/10 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-err">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Validation Errors ({errors.length})
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-err/90">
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-on-brand hover:bg-brand-hi transition-colors"
          >
            <Check className="h-3.5 w-3.5" />
            Validate &amp; Load Script
          </button>

          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-5 px-3 py-2 text-xs font-medium text-fg-2 hover:bg-surface-5 transition-colors"
          >
            3-Scene Sample
          </button>

          <button
            type="button"
            onClick={onLoadActingSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ok/35 bg-ok/10 px-3 py-2 text-xs font-medium text-ok hover:bg-ok/20 transition-colors"
          >
            4-Scene Acting Sample
          </button>

          <button
            type="button"
            disabled={!script}
            onClick={() => {
              setAppendErrors([]);
              setShowAppendPanel((prev) => !prev);
            }}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-brand/35 bg-brand-soft px-3 py-2 text-xs font-medium text-brand hover:bg-brand-soft disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Append Next Part
          </button>
        </div>

        {showAppendPanel && script ? (
          <div className="rounded-xl border border-brand/30 bg-surface-2 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-brand">
                Append Part 2 / Part 3 JSON
              </p>
              <span className="text-[11px] text-fg-3">
                Current scenes: {script.scenes.length}
              </span>
            </div>
            <textarea
              rows={6}
              value={appendInput}
              onChange={(e) => setAppendInput(e.target.value)}
              placeholder='Paste Part 2 JSON ({ "scenes": [...] }, full script JSON, or [...] scenes array)...'
              spellCheck={false}
              className="w-full field p-2.5 font-mono text-xs text-fg-2 placeholder:text-fg-3 focus:border-brand"
            />
            {appendErrors.length > 0 ? (
              <ul className="list-disc pl-5 space-y-1 text-xs text-err">
                {appendErrors.map((err, idx) => (
                  <li key={`${idx}-${err}`}>{err}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAppendPanel(false)}
                className="rounded-lg border border-line px-3 py-1.5 text-xs text-fg-2 hover:bg-surface-5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAppendPart}
                className="rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-hi"
              >
                Merge &amp; Renumber
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="lg:col-span-7 rounded-2xl panel p-5 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3 mb-4">
          <div className="flex items-center gap-1.5 rounded-xl bg-surface p-1 border border-line">
            <button
              type="button"
              onClick={() => setActiveTab('scenes')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors max-sm:min-h-9 ${
                activeTab === 'scenes'
                  ? 'bg-surface-5 text-fg'
                  : 'text-fg-3 hover:text-fg-2'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Scene Cards {script ? `(${script.scenes.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('voice')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors max-sm:min-h-9 ${
                activeTab === 'voice'
                  ? 'bg-surface-5 text-fg'
                  : 'text-fg-3 hover:text-fg-2'
              }`}
            >
              <Mic className="h-3.5 w-3.5" />
              Clean Voice Script
            </button>
          </div>

          {script ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-fg-3">
              <span className="rounded-md bg-surface-5 px-2 py-0.5 text-fg-2">
                {script.scenes.length} scenes
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-surface-5 px-2 py-0.5">
                <Clock className="h-3 w-3 text-brand" />~
                {voiceExtraction?.formattedDuration ?? '0s'}
              </span>
              <span className="rounded-md bg-surface-5 px-2 py-0.5 text-fg-2">
                {script.aspectRatio}
              </span>
              <span className="rounded-md bg-surface-5 px-2 py-0.5">
                {script.style}
              </span>
              <span className="rounded-md bg-surface-5 px-2 py-0.5">
                {script.theme}
              </span>
              <label className="inline-flex items-center gap-1.5 rounded-md bg-surface-5 px-2 py-0.5">
                bgm:
                <select
                  value={script.bgmMood}
                  onChange={(event) =>
                    handleScriptPatch({
                      bgmMood: event.target.value as BgmMood,
                    })
                  }
                  className="field px-1.5 py-0.5 text-[11px] text-fg-2 focus:border-brand max-sm:min-h-9"
                >
                  {BGM_MOODS.map((mood) => (
                    <option key={mood} value={mood}>
                      {mood.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 rounded-md bg-surface-5 px-2 py-0.5">
                End CTA:
                <input
                  type="text"
                  value={script.endScreen?.ctaText ?? ''}
                  onChange={(event) => handleCtaChange(event.target.value)}
                  placeholder="Optional call to action"
                  className="field w-36 px-1.5 py-0.5 text-[11px] text-fg-2 placeholder:text-fg-3 focus:border-brand sm:w-44 max-sm:min-h-9"
                />
              </label>
              {script.style === 'stick_figure' ? (
                <span className="rounded-md border border-warn/40 bg-warn/15 px-2 py-0.5 font-medium text-warn">
                  Stickman rig: 12fps ink boil + expressive acting
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {!script ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-16 px-6 border border-dashed border-line rounded-xl">
            <FileText className="h-10 w-10 text-fg-3 mb-3" />
            <p className="text-sm font-medium text-fg-2">
              No validated script loaded yet
            </p>
            <p className="mt-1 text-xs text-fg-3 max-w-sm">
              Paste your Master Script JSON on the left and click Validate &amp; Load Script,
              or load the Sample 3-Scene Script to inspect scene cards and voice extraction.
            </p>
          </div>
        ) : activeTab === 'scenes' ? (
          <div className="space-y-3 overflow-y-auto max-h-[600px] pr-1">
            <div className="rounded-xl panel px-4 py-3">
              <h3 className="text-sm font-semibold text-fg">{script.title}</h3>
              {script.voiceDirection ? (
                <p className="mt-1 text-xs text-fg-3">
                  <span className="text-fg-2 font-medium">Voice Direction:</span>{' '}
                  {script.voiceDirection}
                </p>
              ) : null}
            </div>

            {script.scenes.map((scene) => (
              <article
                key={scene.id}
                className="rounded-xl panel p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-surface-5 px-1.5 text-xs font-semibold text-fg-2">
                      #{scene.id}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${SCENE_TYPE_BADGE[scene.type]}`}
                    >
                      {scene.type}
                    </span>
                    {scene.overlayText ? (
                      <span className="rounded-md border border-brand/30 bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">
                        Overlay: {scene.overlayText}
                      </span>
                    ) : null}
                    {scene.setting ? (
                      <span className="rounded-md border border-info/30 bg-info/10 px-2 py-0.5 text-[11px] font-medium text-info">
                        {scene.setting.replace(/_/g, ' ')}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-fg-3">
                    <span className="inline-flex items-center gap-1 rounded bg-surface-2 border border-line px-2 py-0.5">
                      <Clock className="h-3 w-3 text-brand" />~
                      {estimateSceneRuntime(scene.narration)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-surface-2 border border-line px-2 py-0.5">
                      <Camera className="h-3 w-3 text-fg-3" />
                      {scene.camera}
                    </span>
                    <span className="rounded bg-surface-2 border border-line px-2 py-0.5">
                      {scene.transition}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-surface-2 border border-line px-2 py-0.5">
                      <Volume2 className="h-3 w-3 text-fg-3" />
                      {scene.sfx}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingSceneId((prev) =>
                          prev === scene.id ? null : scene.id,
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 transition-colors max-sm:min-h-9 ${
                        editingSceneId === scene.id
                          ? 'border-brand/60 bg-brand-soft text-brand'
                          : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-5'
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      {editingSceneId === scene.id ? 'Done' : 'Edit scene'}
                    </button>
                  </div>
                </div>

                {editingSceneId === scene.id ? (
                  <SceneEditorPanel
                    scene={scene}
                    onPatch={(patch) => handleScenePatch(scene.id, patch)}
                  />
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-fg">
                      {scene.narration}
                    </p>

                    {scene.characters?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {scene.characters.map((slot) => (
                          <span
                            key={slot.id}
                            className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-fg-2"
                          >
                            <span className="font-semibold text-fg">{slot.id}</span>
                            {' · '}
                            {slot.action ?? 'auto'}
                            {slot.stickmanAccessory
                              ? ` · ${slot.stickmanAccessory.replace(/_/g, ' ')}`
                              : ''}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <p className="text-xs text-fg-3 border-t border-line pt-2">
                      <span className="text-fg-3 font-medium">Visual Prompt:</span>{' '}
                      {scene.visualPrompt}
                    </p>
                  </>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="flex-1 flex flex-col space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl panel px-4 py-3">
              <div className="flex flex-wrap items-center gap-4 text-xs text-fg-2">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeVoiceDirection}
                    onChange={(e) => setIncludeVoiceDirection(e.target.checked)}
                    className="h-4 w-4 rounded border-line bg-surface-2 accent-brand"
                  />
                  Include voiceDirection header
                </label>

                <span className="inline-flex items-center gap-1.5 text-fg-3">
                  <FileText className="h-3.5 w-3.5 text-brand" />
                  <strong className="text-fg-2">
                    {voiceExtraction?.wordCount ?? 0}
                  </strong>{' '}
                  words
                </span>

                <span className="inline-flex items-center gap-1.5 text-fg-3">
                  <Clock className="h-3.5 w-3.5 text-brand" />
                  Est.{' '}
                  <strong className="text-fg-2">
                    {voiceExtraction?.formattedDuration ?? '0s'}
                  </strong>{' '}
                  (~150 wpm)
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyVoiceScript}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-hi transition-colors"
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

            <pre className="flex-1 overflow-auto rounded-xl border border-line bg-surface p-4 text-sm leading-relaxed text-fg-2 whitespace-pre-wrap max-h-[520px]">
              {voiceExtraction?.text ?? ''}
            </pre>
          </div>
        )}
      </section>
    </div>

    <StepActionBar
      onBack={onBack}
      onNext={onNext}
      nextLabel="Continue to voice"
      autoSavedAt={autoSavedAt}
      hint="Next validates & normalizes your Master Script JSON automatically."
    />
    </div>
  );
}
