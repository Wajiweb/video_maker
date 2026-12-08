import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  BrainCircuit,
  Clapperboard,
  Film,
  KeyRound,
  Layers,
  Music,
  Volume2,
  Wand2,
} from 'lucide-react';
import { getAudioPackStatus } from './audio/audioPack';
import { AudioPackModal } from './components/AudioPackModal';
import { LyricStudioPanel } from './components/LyricStudioPanel';
import { PuzzleStudioPanel } from './components/PuzzleStudioPanel';
import { SettingsModal } from './components/SettingsModal';
import { Step1PromptBuilder } from './components/Step1PromptBuilder';
import { Step2ScriptWorkspace } from './components/Step2ScriptWorkspace';
import { Step3VoiceAndSync } from './components/Step3VoiceAndSync';
import { Step4PreviewAndExport } from './components/Step4PreviewAndExport';
import { useToast } from './components/ToastProvider';
import {
  SAMPLE_3_SCENE_JSON,
  SAMPLE_3_SCENE_SCRIPT,
  SAMPLE_4_SCENE_ACTING_JSON,
  SAMPLE_4_SCENE_ACTING_SCRIPT,
} from './prompts/masterPrompt';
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
import type { MasterScript } from './types/script';
import type { SyncedScene, SyncMode } from './types/timeline';
import type { SceneVisualAsset } from './visuals/imageFetcher';

type StudioStep = 1 | 2 | 3 | 4;
type StudioMode = 'story' | 'puzzle' | 'lyric';

const STEPS: { id: StudioStep; label: string; Icon: typeof Wand2 }[] = [
  { id: 1, label: 'Master Prompt', Icon: Wand2 },
  { id: 2, label: 'Script & Voice', Icon: Layers },
  { id: 3, label: 'Audio & Sync', Icon: AudioWaveform },
  { id: 4, label: 'Visuals & Export', Icon: Clapperboard },
];

function disposeAssetResources(asset: SceneVisualAsset | undefined): void {
  if (!asset) return;
  if (asset.previewUrl) {
    URL.revokeObjectURL(asset.previewUrl);
  }
  if (asset.bitmap) {
    asset.bitmap.close();
  }
}

export default function App() {
  const toast = useToast();
  const [studioMode, setStudioMode] = useState<StudioMode>('story');
  const [activeStep, setActiveStep] = useState<StudioStep>(1);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioPackOpen, setAudioPackOpen] = useState(false);
  const [customAudioCount, setCustomAudioCount] = useState(0);
  const [soundPackRevision, setSoundPackRevision] = useState(0);
  const [settings, setSettings] = useState<ByokSettings>(() => {
    const initial = loadByokSettings();
    return initial.settings;
  });
  const [rawJson, setRawJson] = useState('');
  const [script, setScript] = useState<MasterScript | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioDownloadBlob, setAudioDownloadBlob] = useState<Blob | null>(null);
  const [syncedScenes, setSyncedScenes] = useState<SyncedScene[] | null>(null);
  const [syncMode, setSyncMode] = useState<SyncMode | null>(null);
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

  useEffect(() => {
    const initial = loadByokSettings();
    if (initial.error) {
      toast.error('Settings load error', initial.error);
    }
    void getAudioPackStatus()
      .then((list) => {
        setCustomAudioCount(
          list.filter((item) => item.source === 'custom_upload').length,
        );
      })
      .catch(() => {});
  }, [toast]);

  useEffect(() => {
    return () => {
      Object.values(visualAssetsRef.current).forEach(disposeAssetResources);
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
    handleClearAllVisualAssets();
    if (nextScript?.endScreen) {
      setEndScreen({
        enabled: nextScript.endScreen.enabled,
        ctaText: nextScript.endScreen.ctaText || 'Follow for Part 2!',
      });
    }
  };

  const handleLoadSample = () => {
    setRawJson(SAMPLE_3_SCENE_JSON);
    handleScriptChange(SAMPLE_3_SCENE_SCRIPT);
    setActiveStep(2);
    toast.success(
      'Sample 3-Scene Script loaded',
      `"${SAMPLE_3_SCENE_SCRIPT.title}" ready in Step 2.`,
    );
  };

  const handleLoadActingSample = () => {
    setRawJson(SAMPLE_4_SCENE_ACTING_JSON);
    handleScriptChange(SAMPLE_4_SCENE_ACTING_SCRIPT);
    setVisualMode('procedural');
    setActiveStep(2);
    toast.success(
      'Sample 4-Scene Acting Script loaded',
      `"${SAMPLE_4_SCENE_ACTING_SCRIPT.title}" ready in Step 2.`,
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
    if (!buffer) {
      setSyncedScenes(null);
      setSyncMode(null);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                Zed-King Studio
              </h1>
              <p className="text-[11px] text-zinc-400">
                Browser AI Video Maker · BYOK + WebCodecs
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Studio mode"
            className="inline-flex flex-wrap items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={studioMode === 'story'}
              onClick={() => setStudioMode('story')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                studioMode === 'story'
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              <span>Story / Explainer Studio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioMode === 'puzzle'}
              onClick={() => setStudioMode('puzzle')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                studioMode === 'puzzle'
                  ? 'bg-emerald-500 text-zinc-950 font-semibold'
                  : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              <BrainCircuit className="h-3.5 w-3.5" />
              <span>Viral Puzzle / Quiz Studio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studioMode === 'lyric'}
              onClick={() => setStudioMode('lyric')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                studioMode === 'lyric'
                  ? 'bg-sky-500 text-zinc-950 font-semibold'
                  : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              <span>Lyrical Tower</span>
            </button>
          </div>

          {studioMode === 'story' ? (
            <nav aria-label="Studio workflow steps" className="flex flex-wrap items-center gap-1.5">
              {STEPS.map(({ id, label, Icon }) => {
                const isActive = activeStep === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveStep(id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-amber-500 text-zinc-950 font-semibold'
                        : 'border border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>
                      {id}. {label}
                    </span>
                  </button>
                );
              })}
            </nav>
          ) : null}

          <div className="flex items-center gap-2.5">
            {studioMode === 'story' && script ? (
              <span className="hidden md:inline-flex items-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                {script.scenes.length} scenes · {script.aspectRatio}
                {syncedScenes ? ' · synced' : ''}
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => setAudioPackOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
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
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              <span>API Keys</span>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                {configuredCount}/3
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {studioMode === 'puzzle' ? (
          <PuzzleStudioPanel soundPackRevision={soundPackRevision} />
        ) : null}

        {studioMode === 'lyric' ? <LyricStudioPanel /> : null}

        {studioMode === 'story' && activeStep === 1 ? (
          <Step1PromptBuilder
            onLoadSample={handleLoadSample}
            onLoadActingSample={handleLoadActingSample}
            onProceedToStep2={() => setActiveStep(2)}
          />
        ) : null}

        {studioMode === 'story' && activeStep === 2 ? (
          <Step2ScriptWorkspace
            rawJson={rawJson}
            script={script}
            onRawJsonChange={setRawJson}
            onScriptChange={handleScriptChange}
            onLoadSample={handleLoadSample}
            onLoadActingSample={handleLoadActingSample}
          />
        ) : null}

        {studioMode === 'story' && activeStep === 3 ? (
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
            }}
            onOpenSettings={() => setSettingsOpen(true)}
            onBackToStep2={() => setActiveStep(2)}
            onProceedToStep4={() => setActiveStep(4)}
          />
        ) : null}

        {studioMode === 'story' && activeStep === 4 ? (
          <Step4PreviewAndExport
            script={script}
            syncedScenes={syncedScenes}
            syncMode={syncMode}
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
            onOpenSettings={() => setSettingsOpen(true)}
            onBackToStep2={() => setActiveStep(2)}
            onBackToStep3={() => setActiveStep(3)}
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
