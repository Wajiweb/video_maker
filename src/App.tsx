import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BrainCircuit,
  Clapperboard,
  FilePlus2,
  Film,
  KeyRound,
  Music,
  Volume2,
} from 'lucide-react';
import { alignOfflineWordRatio } from './audio/aligner';
import { getAudioPackStatus } from './audio/audioPack';
import { AudioPackModal } from './components/AudioPackModal';
import { HomeStudioPicker } from './components/HomeStudioPicker';
import { LyricStudioPanel } from './components/LyricStudioPanel';
import { PuzzleStudioPanel } from './components/PuzzleStudioPanel';
import { SettingsModal } from './components/SettingsModal';
import { Step1PromptBrief } from './components/Step1PromptBrief';
import { Step2PromptCopy } from './components/Step2PromptCopy';
import { Step2ScriptWorkspace } from './components/Step2ScriptWorkspace';
import { Step3VoiceAndSync } from './components/Step3VoiceAndSync';
import { Step4PreviewAndExport } from './components/Step4PreviewAndExport';
import { StepWizardNav } from './components/StepWizardNav';
import { useToast } from './components/ToastProvider';
import {
  SAMPLE_3_SCENE_JSON,
  SAMPLE_3_SCENE_SCRIPT,
  SAMPLE_4_SCENE_ACTING_JSON,
  SAMPLE_4_SCENE_ACTING_SCRIPT,
  SAMPLE_STICKMAN_JSON,
  SAMPLE_STICKMAN_SCRIPT,
} from './prompts/masterPrompt';
import {
  DEFAULT_PROMPT_STATE,
  type PromptState,
} from './prompts/promptState';
import { STYLE_CATALOG, STYLE_LABELS } from './prompts/styleCatalog';
import type {
  ActingMode,
  CameraMode,
  EndScreenConfig,
  RenderQuality,
  VisualMode,
} from './render/director';
import {
  countConfiguredKeys,
  loadByokSettings,
  type ByokSettings,
} from './store/settings';
import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_CAPTION_SETTINGS,
  resolveCaptionSettings,
  type AudioMixSettings,
  type CaptionSettings,
  type MasterScript,
  type VisualStyle,
} from './types/script';
import type { SyncedScene, SyncMode } from './types/timeline';
import {
  clearProjectDraft,
  loadProjectDraft,
  resolveStepAdvance,
  saveProjectDraft,
} from './utils/projectStorage';
import type { SceneVisualAsset } from './visuals/imageFetcher';

type StudioStep = 1 | 2 | 3 | 4 | 5 | 6;
type StudioMode = 'story' | 'puzzle' | 'lyric';

function disposeAssetResources(asset: SceneVisualAsset | undefined): void {
  if (!asset) return;
  if (asset.previewUrl) {
    URL.revokeObjectURL(asset.previewUrl);
  }
  if (asset.bitmap) {
    asset.bitmap.close();
  }
}

function createPlaceholderDurationBuffer(durationSec: number): AudioBuffer | null {
  const AudioCtxCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtxCtor) return null;
  const ctx = new AudioCtxCtor();
  try {
    const safeDuration = Math.max(1, durationSec);
    return ctx.createBuffer(
      1,
      Math.ceil(safeDuration * ctx.sampleRate),
      ctx.sampleRate,
    );
  } finally {
    void ctx.close().catch(() => {});
  }
}

export default function App() {
  const toast = useToast();
  const bootDraftRef = useRef<ReturnType<typeof loadProjectDraft> | null>(null);
  if (bootDraftRef.current === null) {
    bootDraftRef.current = loadProjectDraft();
  }
  const bootDraft = bootDraftRef.current;

  const [studioMode, setStudioMode] = useState<StudioMode>('story');
  const [view, setView] = useState<'home' | 'studio'>('home');
  const activeTab: StudioMode | null = view === 'studio' ? studioMode : null;
  const [activeStep, setActiveStep] = useState<StudioStep>(() => {
    const draft = bootDraft.draft;
    if (!draft) return 1;
    const raw = draft.activeStep;
    const step = raw >= 1 && raw <= 6 ? raw : 1;
    if (step <= 3) return step as StudioStep;
    if (!draft.script) return 1;
    // AudioBuffers cannot be restored from localStorage, so never resume past
    // Step 4; land there (or back on Step 3) so the voiceover can be re-uploaded.
    return draft.syncedScenes ? 4 : 3;
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioPackOpen, setAudioPackOpen] = useState(false);
  const [customAudioCount, setCustomAudioCount] = useState(0);
  const [soundPackRevision, setSoundPackRevision] = useState(0);
  const [settings, setSettings] = useState<ByokSettings>(() => {
    const initial = loadByokSettings();
    return initial.settings;
  });
  const [rawJson, setRawJson] = useState(() => bootDraft.draft?.rawJson ?? '');
  const [promptState, setPromptState] = useState<PromptState>(
    () => bootDraft.draft?.promptState ?? DEFAULT_PROMPT_STATE,
  );
  const [script, setScript] = useState<MasterScript | null>(
    () => bootDraft.draft?.script ?? null,
  );
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioFileName, setAudioFileName] = useState<string | null>(
    () => bootDraft.draft?.audioFileName ?? null,
  );
  const [audioDownloadBlob, setAudioDownloadBlob] = useState<Blob | null>(null);
  const [syncedScenes, setSyncedScenes] = useState<SyncedScene[] | null>(
    () => bootDraft.draft?.syncedScenes ?? null,
  );
  const [syncMode, setSyncMode] = useState<SyncMode | null>(
    () => bootDraft.draft?.syncMode ?? null,
  );
  const [captionSettings, setCaptionSettings] = useState<CaptionSettings>(
    () =>
      bootDraft.draft?.captionSettings ??
      resolveCaptionSettings(bootDraft.draft?.script ?? null),
  );
  const [audioMix, setAudioMix] = useState<AudioMixSettings>(
    () => bootDraft.draft?.audioMix ?? {
      ...DEFAULT_AUDIO_MIX,
      bgmMood:
        bootDraft.draft?.script?.bgmMood ?? DEFAULT_AUDIO_MIX.bgmMood,
    },
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    () => bootDraft.draft?.savedAt || null,
  );
  const [exportCompleted, setExportCompleted] = useState(false);
  const [visualAssets, setVisualAssets] = useState<
    Record<number, SceneVisualAsset>
  >({});
  const visualAssetsRef = useRef<Record<number, SceneVisualAsset>>({});
  visualAssetsRef.current = visualAssets;
  const [mixedAudioBuffer, setMixedAudioBuffer] = useState<AudioBuffer | null>(
    null,
  );
  const [exportQuality, setExportQuality] = useState<RenderQuality>('1080p');
  const [visualMode, setVisualMode] = useState<VisualMode>(() => {
    const initial = loadByokSettings().settings;
    return initial.cloudflareAccountId.trim() &&
      initial.cloudflareApiToken.trim()
      ? 'ai_images'
      : 'procedural';
  });
  const [actingMode, setActingMode] = useState<ActingMode>('auto');
  const [characterSeed, setCharacterSeed] = useState(1);
  const [cameraMode, setCameraMode] = useState<CameraMode>('director_cuts');
  const [endScreen, setEndScreen] = useState<EndScreenConfig>({
    enabled: false,
    ctaText: 'Follow for Part 2!',
  });
  const quotaWarnedRef = useRef(false);

  useEffect(() => {
    const initial = loadByokSettings();
    if (initial.error) {
      toast.error('Settings load error', initial.error);
    }
    if (bootDraft.error) {
      toast.error('Saved draft ignored', bootDraft.error);
    } else if (bootDraft.draft) {
      toast.info(
        'Draft restored',
        'Continuing from your last autosaved session. Re-upload the voiceover if Step 4 asks for it.',
      );
    }
    void getAudioPackStatus()
      .then((list) => {
        setCustomAudioCount(
          list.filter((item) => item.source === 'custom_upload').length,
        );
      })
      .catch(() => {});
    // Restore notices are intentionally one-shot for the booted draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);

  useEffect(() => {
    return () => {
      Object.values(visualAssetsRef.current).forEach(disposeAssetResources);
    };
  }, []);

  // Debounced draft autosave (script JSON + wizard progress only; audio requires re-upload)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const result = saveProjectDraft({
        activeStep,
        rawJson,
        script,
        promptState,
        captionSettings,
        audioMix,
        syncedScenes,
        syncMode,
        audioFileName,
      });
      if (result.ok) {
        quotaWarnedRef.current = false;
        setLastSavedAt(result.savedAt);
      } else if (!quotaWarnedRef.current) {
        quotaWarnedRef.current = true;
        toast.error('Autosave failed', result.error);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    activeStep,
    audioFileName,
    audioMix,
    captionSettings,
    promptState,
    rawJson,
    script,
    syncMode,
    syncedScenes,
    toast,
  ]);

  const configuredCount = countConfiguredKeys(settings);

  const handleClearAllVisualAssets = useCallback(() => {
    const toDispose = Object.values(visualAssetsRef.current);
    visualAssetsRef.current = {};
    setVisualAssets({});
    toDispose.forEach(disposeAssetResources);
  }, []);

  const handleVisualAssetUpdate = useCallback((nextAsset: SceneVisualAsset) => {
    const existing = visualAssetsRef.current[nextAsset.sceneId];
    if (
      (nextAsset.status === 'generating' || nextAsset.status === 'error') &&
      existing?.bitmap
    ) {
      const updated = {
        ...existing,
        status: nextAsset.status,
        error: nextAsset.error,
      };
      visualAssetsRef.current = {
        ...visualAssetsRef.current,
        [nextAsset.sceneId]: updated,
      };
      setVisualAssets((prev) => ({
        ...prev,
        [nextAsset.sceneId]: updated,
      }));
      return;
    }

    visualAssetsRef.current = {
      ...visualAssetsRef.current,
      [nextAsset.sceneId]: nextAsset,
    };
    setVisualAssets((prev) => ({
      ...prev,
      [nextAsset.sceneId]: nextAsset,
    }));

    if (
      existing &&
      (existing.previewUrl !== nextAsset.previewUrl ||
        existing.bitmap !== nextAsset.bitmap)
    ) {
      disposeAssetResources(existing);
    }
  }, []);

  const handleScriptChange = (nextScript: MasterScript | null) => {
    setScript(nextScript);
    setSyncedScenes(null);
    setSyncMode(null);
    setMixedAudioBuffer(null);
    setExportCompleted(false);
    handleClearAllVisualAssets();
    if (nextScript?.endScreen) {
      setEndScreen({
        enabled: nextScript.endScreen.enabled,
        ctaText: nextScript.endScreen.ctaText || 'Follow for Part 2!',
      });
    }
  };

  const scrollWizardTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadSample = () => {
    setRawJson(SAMPLE_3_SCENE_JSON);
    handleScriptChange(SAMPLE_3_SCENE_SCRIPT);
    setActiveStep(3);
    scrollWizardTop();
    toast.success(
      'Sample 3-Scene Script loaded',
      `"${SAMPLE_3_SCENE_SCRIPT.title}" ready in Step 3.`,
    );
  };

  const handleLoadActingSample = () => {
    setRawJson(SAMPLE_4_SCENE_ACTING_JSON);
    handleScriptChange(SAMPLE_4_SCENE_ACTING_SCRIPT);
    setVisualMode('procedural');
    setActiveStep(3);
    scrollWizardTop();
    toast.success(
      'Sample 4-Scene Acting Script loaded',
      `"${SAMPLE_4_SCENE_ACTING_SCRIPT.title}" ready in Step 3.`,
    );
  };

  const handleLoadStickmanSample = () => {
    setRawJson(SAMPLE_STICKMAN_JSON);
    handleScriptChange(SAMPLE_STICKMAN_SCRIPT);
    setVisualMode('procedural');
    setCaptionSettings({
      ...DEFAULT_CAPTION_SETTINGS,
      style: 'comic_burst',
    });
    setActiveStep(3);
    scrollWizardTop();
    toast.success(
      'Stickman Demo loaded',
      'Articulated ink rig, fight/dodge/shrug poses, and role accessories are ready in Step 3.',
    );
  };

  const handleLoadDemoProject = () => {
    const demoScript = SAMPLE_4_SCENE_ACTING_SCRIPT;
    setRawJson(SAMPLE_4_SCENE_ACTING_JSON);
    handleScriptChange(demoScript);
    setVisualMode('procedural');
    setCaptionSettings({ ...DEFAULT_CAPTION_SETTINGS });
    setAudioMix({ ...DEFAULT_AUDIO_MIX, bgmMood: demoScript.bgmMood });

    const wordCount = demoScript.scenes.reduce(
      (total, scene) =>
        total + scene.narration.trim().split(/\s+/).filter(Boolean).length,
      0,
    );
    const durationSec = Math.max(6, wordCount / 2.5 + 1.2);
    const placeholder = createPlaceholderDurationBuffer(durationSec);
    if (!placeholder) {
      toast.error(
        'Demo audio unavailable',
        'This browser does not support Web Audio AudioBuffers.',
      );
      return;
    }

    handleAudioChange(placeholder, 'demo-silent-voiceover.wav', null);
    setSyncedScenes(alignOfflineWordRatio(demoScript.scenes, durationSec));
    setSyncMode('offline_ratio');
    setExportCompleted(false);
    setActiveStep(5);
    scrollWizardTop();
    toast.success(
      'Instant demo project ready',
      'Script, silent voiceover placeholder, timings, and captions are fully wired for preview & export.',
    );
  };

  const handleAudioChange = (
    buffer: AudioBuffer | null,
    fileName: string | null,
    downloadBlob: Blob | null = null,
  ) => {
    setAudioBuffer(buffer);
    setAudioFileName(fileName);
    setAudioDownloadBlob(downloadBlob);
    setMixedAudioBuffer(null);
    setExportCompleted(false);
    if (!buffer) {
      setSyncedScenes(null);
      setSyncMode(null);
    }
  };

  const handleAdvance = (from: StudioStep) => {
    const result = resolveStepAdvance({
      step: from,
      rawJson,
      script,
      syncedScenes,
      audioDurationSec: audioBuffer?.duration ?? null,
    });

    if (!result.ok) {
      toast.error('Cannot continue yet', result.error);
      return;
    }

    if (from === 3 && result.script) {
      if (result.normalizedRawJson !== null) {
        setRawJson(result.normalizedRawJson);
      }
      handleScriptChange(result.script);
    }

    if (from === 4 && result.syncedScenes) {
      setSyncedScenes(result.syncedScenes);
      setSyncMode(result.syncMode);
    }

    if (result.notice) {
      toast.info('Timing auto-applied', result.notice);
    }

    if (from === 6) return;
    setActiveStep((from + 1) as StudioStep);
    scrollWizardTop();
  };

  const handleSelectStep = (step: StudioStep) => {
    if (step === activeStep) return;
    if (step >= 4 && !script) return;
    if (step >= 5 && (!syncedScenes || !audioBuffer)) return;
    setActiveStep(step);
    scrollWizardTop();
  };

  const openStudioMode = (mode: StudioMode) => {
    setStudioMode(mode);
    setView('studio');
    scrollWizardTop();
  };

  const handleResumeDraft = () => {
    setStudioMode('story');
    setView('studio');
    scrollWizardTop();
  };

  const resetProjectState = () => {
    clearProjectDraft();
    handleClearAllVisualAssets();
    setScript(null);
    setRawJson('');
    setSyncedScenes(null);
    setSyncMode(null);
    setAudioBuffer(null);
    setAudioFileName(null);
    setAudioDownloadBlob(null);
    setMixedAudioBuffer(null);
    setCaptionSettings({ ...DEFAULT_CAPTION_SETTINGS });
    setAudioMix({ ...DEFAULT_AUDIO_MIX });
    setEndScreen({ enabled: false, ctaText: 'Follow for Part 2!' });
    setExportCompleted(false);
    setLastSavedAt(null);
    setActiveStep(1);
  };

  const hasProjectWork = Boolean(script) || Boolean(rawJson.trim());

  const handlePickStyle = (style: VisualStyle) => {
    const info = STYLE_CATALOG[style];
    if (hasProjectWork) {
      const confirmed = window.confirm(
        `Start a new ${STYLE_LABELS[style]} project? The current draft will be cleared.`,
      );
      if (!confirmed) {
        openStudioMode('story');
        return;
      }
      resetProjectState();
    }
    setPromptState((prev) => ({
      ...prev,
      workflowMode:
        prev.workflowMode === 'puzzle_master' || prev.workflowMode === 'lyrical_tower'
          ? 'one_shot'
          : prev.workflowMode,
      config: { ...prev.config, style, theme: info.theme },
    }));
    setStudioMode('story');
    setView('studio');
    scrollWizardTop();
  };

  const handleResetProject = () => {
    const confirmed = window.confirm(
      'Start a new project? The autosaved draft will be cleared.',
    );
    if (!confirmed) return;

    resetProjectState();
    scrollWizardTop();
    toast.info('New project started', 'Draft cleared — you are back at Step 1.');
  };

  const draftTopic = promptState.config.topic.trim().slice(0, 48);
  const draftSummary = script
    ? `${script.title} · ${script.scenes.length} scenes · Step ${activeStep} of 6`
    : rawJson.trim()
      ? 'Script JSON started'
      : draftTopic
        ? `Prompt in progress for "${draftTopic}"`
        : null;

  return (
    <div className="min-h-screen bg-surface text-fg flex flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setView('home')}
            aria-label="OpenGen home"
            title="Back to the studio picker"
            className="flex items-center gap-3 text-left hover:opacity-90"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-sm border border-fg bg-fg text-surface">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">
                OpenGen
              </h1>
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-3">
                Browser AI Video Maker · BYOK + WebCodecs
              </p>
            </div>
          </button>

          <div
            role="tablist"
            aria-label="Studio mode"
            className="inline-flex flex-wrap items-center justify-center gap-1 rounded-sm border border-line bg-surface-2 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'story'}
              onClick={() => openStudioMode('story')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'story'
                  ? 'bg-fg text-surface font-semibold'
                  : 'text-fg-2 hover:text-fg'
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Story / Explainer Studio</span>
              <span className="lg:hidden">Story Studio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'puzzle'}
              onClick={() => openStudioMode('puzzle')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'puzzle'
                  ? 'bg-fg text-surface font-semibold'
                  : 'text-fg-2 hover:text-fg'
              }`}
            >
              <BrainCircuit className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Viral Puzzle / Quiz Studio</span>
              <span className="lg:hidden">Puzzle Studio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'lyric'}
              onClick={() => openStudioMode('lyric')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'lyric'
                  ? 'bg-fg text-surface font-semibold'
                  : 'text-fg-2 hover:text-fg'
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              <span>Lyrical Tower</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {activeTab === 'story' && script ? (
              <span className="hidden md:inline-flex items-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                {script.scenes.length} scenes · {script.aspectRatio}
                {syncedScenes ? ' · synced' : ''}
              </span>
            ) : null}

            {studioMode === 'story' ? (
              <button
                type="button"
                onClick={handleResetProject}
                className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-surface-5 transition-colors"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-fg-3" />
                <span className="hidden sm:inline">New Project</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setAudioPackOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-surface-5 transition-colors"
            >
              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>Sound Pack</span>
              {customAudioCount > 0 ? (
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                  {customAudioCount}/8
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-2 hover:bg-surface-5 transition-colors"
            >
              <KeyRound className="h-3.5 w-3.5 text-brand" />
              <span>API Keys</span>
              <span className="rounded bg-surface-5 px-1.5 py-0.5 text-[10px] text-fg-3">
                {configuredCount}/3
              </span>
            </button>
          </div>
        </div>

        {view === 'studio' && studioMode === 'story' ? (
          <div className="border-t border-line-subtle bg-surface-2">
            <div className="mx-auto max-w-7xl px-4 py-2 sm:px-6">
              <StepWizardNav
                activeStep={activeStep}
                hasScript={Boolean(script)}
                hasSync={Boolean(syncedScenes)}
                hasVoice={Boolean(audioBuffer)}
                exportComplete={exportCompleted}
                onSelect={handleSelectStep}
              />
            </div>
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {view === 'home' ? (
          <HomeStudioPicker
            activeStyle={promptState.config.style}
            draftSummary={draftSummary}
            onPickStyle={handlePickStyle}
            onResumeDraft={handleResumeDraft}
            onOpenPuzzle={() => openStudioMode('puzzle')}
            onOpenLyric={() => openStudioMode('lyric')}
          />
        ) : null}

        {view === 'studio' && studioMode === 'puzzle' ? (
          <PuzzleStudioPanel soundPackRevision={soundPackRevision} />
        ) : null}

        {view === 'studio' && studioMode === 'lyric' ? <LyricStudioPanel /> : null}

        {view === 'studio' && studioMode === 'story' && activeStep === 1 ? (
          <Step1PromptBrief
            promptState={promptState}
            onPromptStateChange={setPromptState}
            onLoadSample={handleLoadSample}
            onLoadActingSample={handleLoadActingSample}
            onLoadStickmanSample={handleLoadStickmanSample}
            onLoadDemoProject={handleLoadDemoProject}
            onNext={() => handleAdvance(1)}
            autoSavedAt={lastSavedAt}
          />
        ) : null}

        {view === 'studio' && studioMode === 'story' && activeStep === 2 ? (
          <Step2PromptCopy
            promptState={promptState}
            onBack={() => handleSelectStep(1)}
            onNext={() => handleAdvance(2)}
            autoSavedAt={lastSavedAt}
          />
        ) : null}

        {view === 'studio' && studioMode === 'story' && activeStep === 3 ? (
          <Step2ScriptWorkspace
            rawJson={rawJson}
            script={script}
            onRawJsonChange={setRawJson}
            onScriptChange={handleScriptChange}
            onLoadSample={handleLoadSample}
            onLoadActingSample={handleLoadActingSample}
            onBack={() => handleSelectStep(2)}
            onNext={() => handleAdvance(3)}
            autoSavedAt={lastSavedAt}
          />
        ) : null}

        {view === 'studio' && studioMode === 'story' && activeStep === 4 ? (
          <Step3VoiceAndSync
            script={script}
            settings={settings}
            audioBuffer={audioBuffer}
            audioFileName={audioFileName}
            audioDownloadBlob={audioDownloadBlob}
            syncedScenes={syncedScenes}
            syncMode={syncMode}
            onAudioChange={handleAudioChange}
            onTimelineChange={(nextScenes, nextMode) => {
              setSyncedScenes(nextScenes);
              setSyncMode(nextMode);
              setMixedAudioBuffer(null);
              setExportCompleted(false);
            }}
            audioMix={audioMix}
            onAudioMixChange={setAudioMix}
            autoSavedAt={lastSavedAt}
            onOpenSettings={() => setSettingsOpen(true)}
            onBackToStep2={() => handleSelectStep(3)}
            onProceedToStep4={() => handleAdvance(4)}
          />
        ) : null}

        {view === 'studio' && studioMode === 'story' && activeStep >= 5 ? (
          <Step4PreviewAndExport
            mode={activeStep === 5 ? 'look_and_sound' : 'download'}
            onNextToDownload={() => handleSelectStep(6)}
            onBackToStep5={() => handleSelectStep(5)}
            script={script}
            syncedScenes={syncedScenes}
            voiceBuffer={audioBuffer}
            settings={settings}
            visualAssets={visualAssets}
            onVisualAssetUpdate={handleVisualAssetUpdate}
            onClearAllVisualAssets={handleClearAllVisualAssets}
            mixedAudioBuffer={mixedAudioBuffer}
            onMixedAudioChange={setMixedAudioBuffer}
            exportQuality={exportQuality}
            onExportQualityChange={setExportQuality}
            visualMode={visualMode}
            onVisualModeChange={setVisualMode}
            actingMode={actingMode}
            onActingModeChange={setActingMode}
            characterSeed={characterSeed}
            onRerollCharacters={() => setCharacterSeed((prev) => prev + 1)}
            cameraMode={cameraMode}
            onCameraModeChange={setCameraMode}
            endScreen={endScreen}
            onEndScreenChange={setEndScreen}
            captionSettings={captionSettings}
            onCaptionSettingsChange={setCaptionSettings}
            audioMix={audioMix}
            onAudioMixChange={setAudioMix}
            autoSavedAt={lastSavedAt}
            onExportComplete={() => setExportCompleted(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onBackToStep2={() => handleSelectStep(3)}
            onBackToStep3={() => handleSelectStep(4)}
          />
        ) : null}
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onChange={setSettings}
      />

      <AudioPackModal
        open={audioPackOpen}
        onClose={() => setAudioPackOpen(false)}
        onPackUpdated={(nextCount) => {
          setCustomAudioCount(nextCount);
          setSoundPackRevision((v) => v + 1);
          setMixedAudioBuffer(null);
        }}
      />
    </div>
  );
}
