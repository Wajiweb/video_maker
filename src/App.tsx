import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BrainCircuit,
  Clapperboard,
  FilePlus2,
  Film,
  KeyRound,
  Music,
  TriangleAlert,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { alignOfflineWordRatio } from './audio/aligner';
import { getAudioPackStatus } from './audio/audioPack';
import { AudioPackModal } from './components/AudioPackModal';
import { HomeLanding } from './components/home/HomeLanding';
import type { HomeComposerValue } from './components/home/HomeComposer';
import { LyricStudioPanel } from './components/LyricStudioPanel';
import { PuzzleStudioPanel } from './components/PuzzleStudioPanel';
import { SettingsModal } from './components/SettingsModal';
import { Step1PromptBrief } from './components/Step1PromptBrief';
import { Step2PromptCopy } from './components/Step2PromptCopy';
import { Step2ScriptWorkspace } from './components/Step2ScriptWorkspace';
import { Step3VoiceAndSync } from './components/Step3VoiceAndSync';
import { Step4PreviewAndExport } from './components/Step4PreviewAndExport';
import { StepWizardNav } from './components/StepWizardNav';
import { Button } from './components/ui';
import { useConfirmDialog } from './components/ui/ConfirmDialog';
import { Tabs, TabsList, TabsTrigger } from './components/shadcn/tabs';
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
  clearCorruptDraft,
  clearProjectDraft,
  loadProjectDraft,
  resolveStepAdvance,
  saveProjectDraft,
  type DraftInput,
} from './utils/projectStorage';
import { detectCapabilities } from './utils/capabilities';
import { useOnlineStatus } from './utils/useOnlineStatus';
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

  const [studioMode, setStudioMode] = useState<StudioMode>(
    () => bootDraft.draft?.studioMode ?? 'story',
  );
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
  const [exportQuality, setExportQuality] = useState<RenderQuality>(
    () => bootDraft.draft?.exportQuality ?? '1080p',
  );
  const [visualMode, setVisualMode] = useState<VisualMode>(() => {
    if (bootDraft.draft) return bootDraft.draft.visualMode;
    const initial = loadByokSettings().settings;
    return initial.cloudflareAccountId.trim() &&
      initial.cloudflareApiToken.trim()
      ? 'ai_images'
      : 'procedural';
  });
  const [actingMode, setActingMode] = useState<ActingMode>(
    () => bootDraft.draft?.actingMode ?? 'auto',
  );
  const [characterSeed, setCharacterSeed] = useState(
    () => bootDraft.draft?.characterSeed ?? 1,
  );
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    () => bootDraft.draft?.cameraMode ?? 'director_cuts',
  );
  const [endScreen, setEndScreen] = useState<EndScreenConfig>(
    () =>
      bootDraft.draft?.endScreen ?? {
        enabled: false,
        ctaText: 'Follow for Part 2!',
      },
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const capabilities = useMemo(() => detectCapabilities(), []);
  const online = useOnlineStatus();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  useEffect(() => {
    const initial = loadByokSettings();
    if (initial.error) {
      toast.error('Settings load error', initial.error);
    }
    if (bootDraft.error) {
      toast.error('Saved draft ignored', bootDraft.error);
      clearCorruptDraft();
    } else if (bootDraft.draft) {
      toast.info(
        'Draft restored',
        'Continuing from your last autosaved session. Re-upload the voiceover if Step 4 asks for it.',
      );
    }
    bootDraft.warnings.forEach((warning) => {
      toast.info('Draft partially restored', warning);
    });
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

  const draftInput: DraftInput = {
    activeStep,
    rawJson,
    script,
    promptState,
    captionSettings,
    audioMix,
    syncedScenes,
    syncMode,
    audioFileName,
    visualMode,
    actingMode,
    cameraMode,
    characterSeed,
    endScreen,
    exportQuality,
    studioMode,
  };
  const latestDraftRef = useRef<DraftInput>(draftInput);
  latestDraftRef.current = draftInput;

  // Debounced draft autosave (script JSON + wizard progress only; audio requires re-upload)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const result = saveProjectDraft(draftInput);
      if (result.ok) {
        setSaveError(null);
        setLastSavedAt(result.savedAt);
      } else {
        setSaveError(result.error);
        toast.error('Autosave failed', result.error);
      }
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    visualMode,
    actingMode,
    cameraMode,
    characterSeed,
    endScreen,
    exportQuality,
    studioMode,
    toast,
  ]);

  // The debounce would otherwise lose the last edits when the tab goes away.
  useEffect(() => {
    const flush = () => {
      saveProjectDraft(latestDraftRef.current);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, []);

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
    setStudioMode('story');
    setView('studio');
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

  const handlePickStyle = async (style: VisualStyle) => {
    const info = STYLE_CATALOG[style];
    if (hasProjectWork) {
      const confirmed = await confirm({
        title: `Start a new ${STYLE_LABELS[style]} project?`,
        description: 'The current draft will be cleared.',
        confirmLabel: 'Start new project',
        tone: 'danger',
      });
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

  const handleResetProject = async () => {
    const confirmed = await confirm({
      title: 'Start a new project?',
      description: 'The autosaved draft will be cleared.',
      confirmLabel: 'Clear draft',
      tone: 'danger',
    });
    if (!confirmed) return;

    resetProjectState();
    scrollWizardTop();
    toast.info('New project started', 'Draft cleared — you are back at Step 1.');
  };

  const handleStartFromComposer = () => {
    setStudioMode('story');
    setActiveStep(1);
    setView('studio');
    scrollWizardTop();
  };

  const handleComposerChange = (patch: Partial<HomeComposerValue>) => {
    setPromptState((prev) => {
      const config = { ...prev.config, ...patch };
      if (patch.style) {
        config.theme = STYLE_CATALOG[patch.style].theme;
      }
      return { ...prev, config };
    });
  };

  const composerValue: HomeComposerValue = {
    topic: promptState.config.topic,
    targetLength: promptState.config.targetLength,
    language: promptState.config.language,
    style: promptState.config.style,
  };

  const draftTopic = promptState.config.topic.trim().slice(0, 48);
  const draftSummary = script
    ? `${script.title} · ${script.scenes.length} scenes · Step ${activeStep} of 6`
    : rawJson.trim()
      ? 'Script JSON started'
      : draftTopic
        ? `Prompt in progress for "${draftTopic}"`
        : null;

  // Home, puzzle and lyric have no stepper, so they must not pay for the rail's width.
  const railShown = view === 'studio' && studioMode === 'story';

  return (
    <div className="flex min-h-dvh flex-col bg-surface text-fg">
      <header className="sticky top-0 z-40 shrink-0 border-b border-line bg-glass backdrop-blur-xl pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-5">
          <h1 className="shrink-0">
            <button
              type="button"
              onClick={() => setView('home')}
              aria-label="OpenGen home"
              title="OpenGen — Browser AI Video Maker · BYOK + WebCodecs"
              className="press flex items-center gap-2.5 rounded-md px-1 py-1 text-left"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-linear-to-b from-brand-hi to-brand text-on-brand shadow-glow">
                <Film className="h-4 w-4" />
              </span>
              <span className="hidden sm:block">
                <span className="block text-sm font-semibold leading-none tracking-[-0.01em] text-fg">
                  OpenGen
                </span>
                <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.16em] text-fg-4">
                  Studio
                </span>
              </span>
            </button>
          </h1>

          {view === 'home' ? (
            <nav
              aria-label="Landing sections"
              className="hidden min-w-0 items-center gap-5 lg:flex"
            >
              <a href="#how-it-works" className="text-sm text-fg-2 hover:text-brand">
                How it works
              </a>
              <a href="#video-ideas" className="text-sm text-fg-2 hover:text-brand">
                Video ideas
              </a>
              <a href="#styles" className="text-sm text-fg-2 hover:text-brand">
                Styles
              </a>
              <a href="#faq" className="text-sm text-fg-2 hover:text-brand">
                Questions
              </a>
            </nav>
          ) : (
            <Tabs
              value={activeTab ?? ''}
              onValueChange={(next) => openStudioMode(next as StudioMode)}
              className="min-w-0"
            >
              <TabsList
                aria-label="Studio mode"
                className="h-auto gap-1 rounded-lg border border-line bg-surface-3 p-1"
              >
                <TabsTrigger
                  value="story"
                  aria-label="Story / Explainer Studio"
                  className="press h-auto gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-fg-2 hover:text-fg data-[state=active]:bg-brand-soft data-[state=active]:text-brand data-[state=active]:ring-1 data-[state=active]:ring-brand/40 max-sm:min-h-8"
                >
                  <Clapperboard className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Story / Explainer Studio</span>
                  <span className="hidden sm:inline lg:hidden">Story Studio</span>
                </TabsTrigger>
                <TabsTrigger
                  value="puzzle"
                  aria-label="Viral Puzzle / Quiz Studio"
                  className="press h-auto gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-fg-2 hover:text-fg data-[state=active]:bg-brand-soft data-[state=active]:text-brand data-[state=active]:ring-1 data-[state=active]:ring-brand/40 max-sm:min-h-8"
                >
                  <BrainCircuit className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">Viral Puzzle / Quiz Studio</span>
                  <span className="hidden sm:inline lg:hidden">Puzzle Studio</span>
                </TabsTrigger>
                <TabsTrigger
                  value="lyric"
                  aria-label="Lyrical Tower Studio"
                  className="press h-auto gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-fg-2 hover:text-fg data-[state=active]:bg-brand-soft data-[state=active]:text-brand data-[state=active]:ring-1 data-[state=active]:ring-brand/40 max-sm:min-h-8"
                >
                  <Music className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Lyrical Tower</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {saveError ? (
              <span className="hidden items-center gap-1 rounded-sm border border-err/40 bg-err/10 px-2 py-1 text-[11px] font-medium text-err md:inline-flex">
                Unsaved changes
              </span>
            ) : null}

            {activeTab === 'story' && script ? (
              <span className="hidden items-center gap-1 rounded-sm border border-ok/35 bg-ok/10 px-2 py-1 text-[11px] font-medium text-ok md:inline-flex">
                <span className="font-mono">{script.scenes.length}</span>
                scenes · {script.aspectRatio}
                {syncedScenes ? ' · synced' : ''}
              </span>
            ) : null}

            {studioMode === 'story' ? (
              <Button
                variant="tertiary"
                size="sm"
                aria-label="New Project"
                onClick={handleResetProject}
              >
                <FilePlus2 className="h-3.5 w-3.5 text-fg-3" />
                <span className="hidden sm:inline">New Project</span>
              </Button>
            ) : null}

            <Button
              variant="tertiary"
              size="sm"
              aria-label="Sound Pack"
              onClick={() => setAudioPackOpen(true)}
            >
              <Volume2 className="h-3.5 w-3.5 text-ok" />
              <span className="hidden sm:inline">Sound Pack</span>
              {customAudioCount > 0 ? (
                <span className="rounded-sm bg-ok/20 px-1 font-mono text-[10px] text-ok">
                  {customAudioCount}/8
                </span>
              ) : null}
            </Button>

            <Button
              variant="tertiary"
              size="sm"
              aria-label="API Keys"
              onClick={() => setSettingsOpen(true)}
            >
              <KeyRound className="h-3.5 w-3.5 text-brand" />
              <span className="hidden sm:inline">API Keys</span>
              <span className="rounded-sm bg-surface-5 px-1 font-mono text-[10px] text-fg-3">
                {configuredCount}/3
              </span>
            </Button>
          </div>
        </div>

        {railShown ? (
          <div className="border-t border-line bg-glass px-2 py-1 lg:hidden">
            <StepWizardNav
              layout="bar"
              activeStep={activeStep}
              hasScript={Boolean(script)}
              hasSync={Boolean(syncedScenes)}
              hasVoice={Boolean(audioBuffer)}
              exportComplete={exportCompleted}
              onSelect={handleSelectStep}
            />
          </div>
        ) : null}
      </header>

      {!capabilities.ok || !online ? (
        <div className="mx-auto w-full max-w-[1440px] px-3 pt-2 sm:px-5">
          {!capabilities.ok ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-fg-2"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              <span>
                <strong className="font-semibold text-fg">
                  Video export is unavailable in this browser.
                </strong>{' '}
                {capabilities.missingCritical.map((status) => status.reason).join(' ')}{' '}
                You can still write the script and preview the look.
              </span>
            </p>
          ) : null}

          {!online ? (
            <p
              role="status"
              className="mt-2 flex items-start gap-2 rounded-xl border border-info/40 bg-info/10 px-3 py-2 text-xs leading-relaxed text-fg-2"
            >
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-info" />
              <span>
                You are offline. Drafts still save and the core styles still render — AI
                images, word sync and the built-in voice need a connection.
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      {railShown ? (
        <aside className="fixed bottom-0 left-0 top-14 z-20 hidden w-[232px] overflow-y-auto border-r border-line bg-surface-2/95 px-2 py-2 backdrop-blur-md lg:block">
          <StepWizardNav
            activeStep={activeStep}
            hasScript={Boolean(script)}
            hasSync={Boolean(syncedScenes)}
            hasVoice={Boolean(audioBuffer)}
            exportComplete={exportCompleted}
            onSelect={handleSelectStep}
          />
        </aside>
      ) : null}

      {/* The fixed rail only renders in the story studio, so only that view takes its
          232px as a margin; the column centres itself in whatever width is left. */}
      <main className={`flex-1 ${railShown ? 'lg:ml-[232px]' : ''}`}>
        {view === 'home' ? (
          <HomeLanding
            composer={composerValue}
            onComposerChange={handleComposerChange}
            onStart={handleStartFromComposer}
            draftSummary={draftSummary}
            onResumeDraft={handleResumeDraft}
            activeStyle={promptState.config.style}
            onPickStyle={handlePickStyle}
            onOpenPuzzle={() => openStudioMode('puzzle')}
            onOpenLyric={() => openStudioMode('lyric')}
            onOpenSettings={() => setSettingsOpen(true)}
            configuredKeys={configuredCount}
            onLoadDemo={handleLoadDemoProject}
          />
        ) : (
          <div className="mx-auto w-full max-w-[1100px] px-4 py-5 sm:px-6">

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
          </div>
        )}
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

      {confirmDialog}
    </div>
  );
}
