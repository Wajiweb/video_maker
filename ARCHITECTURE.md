# Architecture & Technical Handoff — Zed-King Studio

> **What this document is.** A single-file, code-accurate map of the Browser AI Video Maker
> (`video-maker`) so a new developer or an LLM assistant can make a correct change without
> re-reading 24,000 lines of source. Every path, symbol, constant and storage key below exists
> in this repository and was verified against the working tree on 2026-12-08.
>
> **What it is not.** Not a product pitch (see [`README.md`](./README.md)) and not a tutorial.
> It is the contract: invariants you must not break, and the mechanics that make the render
> pipeline deterministic.

**Contents**

1. [System Architecture & Key Invariants](#1-system-architecture--key-invariants)
2. [Repository & Module Map](#2-repository--module-map)
3. [The Three Studio Modes & Pipelines](#3-the-three-studio-modes--pipelines)
4. [Core Technical Mechanics & Audio Resolution](#4-core-technical-mechanics--audio-resolution)
5. [Verification & Deployment](#5-verification--deployment)
6. [Appendices](#appendix-a--contributor-change-checklist)

---

## 1. System Architecture & Key Invariants

### 1.1 Mental model

Everything the user sees is **a single React SPA with no backend state**. There is no account, no
database, no job queue, no media upload. Script JSON, audio, images and the final MP4 are produced
and consumed entirely inside the browser tab. The only server-side code in the repo is a
**stateless, host-allowlisted POST proxy** whose entire purpose is to defeat CORS for BYOK API
calls; it never logs, stores or inspects credentials beyond forwarding them for one request.

Consequently three things are always true:

- **The browser is the renderer.** Frames are drawn with Canvas 2D on an `OffscreenCanvas` inside a
  Web Worker and encoded by WebCodecs through `mediabunny`. There is no `ffmpeg.wasm`, no
  `MediaRecorder`, and no server-side transcode step.
- **The browser is the store.** `localStorage` holds API keys; `IndexedDB` holds generated images
  and custom audio; both are user-machine-local and disposable.
- **Determinism is a feature, not an accident.** The same script + same audio + same seed must
  produce the same pixels. This is what allows the Web Worker render (and the Vitest suite) to run
  without a DOM.

### 1.2 Runtime topology

```
┌──────────────────────── Browser tab (100% client-side) ─────────────────────────┐
│                                                                                 │
│  React UI (src/App.tsx + src/components/*)                                      │
│    ├── localStorage  zedking_byok_settings_v1   ← API keys (never leaves device  │
│    │                                               except as request headers)     │
│    ├── IndexedDB     zedking_visual_cache_v1     ← generated scene images         │
│    ├── IndexedDB     zedking_audio_pack_v1       ← uploaded BGM / SFX slots       │
│    │                                                                             │
│    ├── Web Audio (main thread)              Web Worker (src/render/exportWorker) │
│    │   decodeAudioFile()                      OffscreenCanvas 2D                 │
│    │   OfflineAudioContext mix    ────────►   renderFrame() / renderPuzzleFrame() │
│    │   → 48 kHz stereo AudioBuffer            renderLyricFrame()                  │
│    │   → planar Float32 PCM chunks  ───────►  mediabunny CanvasSource             │
│    │                                          AudioSampleSource                  │
│    │                                          StreamTarget → showSaveFilePicker()│
│    │                                          BufferTarget → blob download       │
│    │                                                                             │
│    └── fetch('/api/proxy', { 'x-target-url': 'https://api.groq.com/…' })         │
└────────────────────────────────────────┬────────────────────────────────────────┘
                                         │  POST only, https only, allowlisted host
                     ┌───────────────────▼────────────────────┐
                     │ /api/proxy  (Cloudflare Pages Function │
                     │  functions/api/proxy.ts                │
                     │  → functions/api/proxyCore.ts)         │
                     │  stateless · no storage · no logging   │
                     └───────────────────┬────────────────────┘
                                         │
        ┌────────────────────────────────┼──────────────────────────────────┐
        ▼                                ▼                                  ▼
 api.groq.com                 generativelanguage.googleapis.com      api.cloudflare.com
 whisper-large-v3-turbo        gemini-3.8-flash-tts / -lite-tts        flux-1-schnell /
 (word timestamps)             (optional built-in voiceover)           flux-2-klein-4b
```

In dev, the exact same proxy handler runs as Vite middleware (`localByokProxyPlugin` in
[`vite.config.ts`](./vite.config.ts) → `handleProxyRequest`), so `/api/proxy` behaves identically at
`npm run dev` and on Cloudflare Pages. This is why the browser code can hard-code a relative
`/api/proxy` URL everywhere.

### 1.3 The invariants

Break one of these and the app silently degrades in ways that are hard to debug. Each row lists
where the invariant lives and how to check it.

| # | Invariant | Enforced in | How to verify |
|---|-----------|-------------|---------------|
| 1 | **100% client-side studio.** Vite + React 19 + TypeScript 5.7 + Tailwind v4. No server state, no media uploads. | Whole app; `functions/` is the only server code | `ls functions` must contain only `api/` |
| 2 | **30 FPS deterministic frame export.** Frame *n* is always drawn at `n / 30` s and encoded for `1 / 30` s. | `EXPORT_FPS` in `src/render/exportUtils.ts`; `LYRIC_RENDER_FPS` in `src/render/lyricRenderer.ts`; frame loop in `src/render/exportWorker.ts` | `computeFrameTimestampSec(n)` must equal `n / 30` |
| 3 | **`mediabunny`-only encoding.** `Output` + `Mp4OutputFormat` + `CanvasSource` + `AudioSampleSource` + `StreamTarget`/`BufferTarget`, backed by WebCodecs. | `src/render/exportWorker.ts` imports | `grep -rn "ffmpeg\|MediaRecorder" src/` → no hits |
| 4 | **Procedural zero-DOM rendering.** `renderFrame`, `renderPuzzleFrame`, `renderLyricFrame`, the procedural character/world layers and `exportWorker` reference no `window`, `document`, `HTMLElement` or `SVGElement`. | All of `src/render/*` **except** the two intentional main-thread bridges in §1.6 | `grep -rn "window\.\|document\.\|HTMLElement\|SVGElement" src/render/*.ts \| grep -v test` → only `fonts.ts`, `exporter.ts` |
| 5 | **Zod-first schemas.** Every persisted/parsed structure is a Zod schema; types are `z.infer` results, not hand-written duplicates. | `src/types/script.ts`, `puzzle.ts`, `lyric.ts` | Types are declared as `z.infer<typeof …Schema>` |
| 6 | **Closed-form analytical physics.** No numeric integration, no frame-to-frame accumulator, no `Math.random()`. Springs, squash, trauma and visemes are pure functions of time. | `src/render/motionPhysics.ts` | `grep -n "random" src/render/*.ts` → no hits |
| 7 | **Browser-local persistence.** API keys **only** in `localStorage`; binary assets in `IndexedDB`. Nothing is written server-side. | `src/store/settings.ts`, `src/visuals/imageCache.ts`, `src/audio/audioPack.ts` | Only two `indexedDB.open` sites and one `localStorage` key exist |
| 8 | **Stateless allowlisted proxy.** `POST` only, `https:` only, hostname ∈ `{api.groq.com, generativelanguage.googleapis.com, api.cloudflare.com}`, credentials forwarded per-request. | `functions/api/proxyCore.ts` | `ALLOWED_PROXY_HOSTS` |
| 9 | **Errors surface as toasts, never swallowed.** WebCodecs, `AudioContext`, IndexedDB and proxy failures reach `ToastProvider` with an actionable message. | `src/components/ToastProvider.tsx` + every `catch` that calls `toast.error` | Any `catch {}` should be a *documented* last-resort fallback (e.g. optional MP3 missing → synth) |
| 10 | **No build-time secrets.** `dist/` is fully static; the function has no bindings, no KV, no D1. | `wrangler.jsonc`, `public/_routes.json` | `wrangler.jsonc` declares only `pages_build_output_dir` |

### 1.4 The export pipeline, end to end

This is the single most delicate path in the codebase. Five stages, two threads:

**Stage 0 — user gesture (main thread).** `Step4PreviewAndExport.tsx` / `PuzzleStudioPanel.tsx` /
`LyricStudioPanel.tsx` call `acquireExportFileHandle()` (`src/render/exporter.ts`) as the **very first
async operation in the click handler**, before any mixing or cloning, so Chromium's transient
user-activation is not lost. Returns `{ handle, canceledByUser }`; a user abort resolves as
`canceledByUser: true` (not an error), and `handle` is `null` when `showSaveFilePicker` is unavailable
(Firefox / Safari), which silently switches the export to buffer mode.

**Stage 1 — mix + PCM slab (main thread).** `mixProjectAudio()` / `mixPuzzleAudio()` renders the
final 48 kHz stereo `AudioBuffer` via `OfflineAudioContext` (§4.8). Then
`sliceAudioBufferIntoPlanarChunks(buffer, 48000, durationSec)` converts it to `PlanarPcmChunk[]` —
contiguous `f32-planar` slabs of ≤ 48,000 frames with an explicit `timestampSec`. If the timeline is
longer than the audio (end screen CTA, puzzle end card), `createSilentPlanarChunks()` appends
digital silence so audio and video never diverge.

**Stage 2 — transfer (main thread).** `executeWorkerMp4Export()` spawns
`new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' })` and posts a
structured-clone payload whose `Transferable[]` list is exactly: cloned `ImageBitmap`s,
`chunk.data.buffer` for every PCM chunk, and `packedBands.buffer` for lyric mode. After transfer the
main thread owns none of that memory, so callers must `slice()` anything they still need (the lyric
exporter does this for `packedBands`).

**Stage 3 — render + encode (worker).** In `runExport()`:

1. `ensureStudioFontsLoaded()` registers bundled `.woff2` faces (worker path uses `self.fonts`).
2. Capability probes: `canEncodeVideo('avc', { width, height, frameRate: 30, quality })` and, when
   audio exists, `getFirstEncodableAudioCodec(['aac', 'opus'], …)`. Both failures throw a specific,
   user-readable message instead of producing a broken file.
3. `new OffscreenCanvas(w, h)` → 2D context (throws if `null`).
4. Target selection: `StreamTarget(writable, { chunked: true, chunkSize: 4 MiB })` when a file
   handle exists, else `BufferTarget`.
5. `new Mp4OutputFormat({ fastStart: targetMode === 'buffer' ? 'in-memory' : false })` — streamed
   files skip the `moov` rewrite because they cannot seek backwards.
6. Tracks: `CanvasSource(offscreen, { codec: 'avc', quality, keyFrameInterval: 2 })` at 30 fps;
   optional `AudioSampleSource({ codec, quality })` at 128 kbps. Video bitrate is 4.5 Mbps for
   1080p and 2.5 Mbps for 720p.
7. `output.start()`, then the frame loop: dispatch to the story, puzzle or lyric renderer, call
   `canvasSource.add(timestampSec, 1/30)`, and post progress every 3rd frame (plus first/last).
8. Audio: one `AudioSample({ data, format: 'f32-planar', numberOfChannels, sampleRate, timestamp })`
   per chunk into `audioSource.add()`, closed in a `finally`.
9. `canvasSource.close()` → `audioSource.close()` → `output.finalize()`.
   Buffer mode transfers the resulting `ArrayBuffer` back and the main thread triggers an `<a download>`;
   stream mode is already on disk.

**Stage 4 — cleanup.** `finally` closes every transferred `ImageBitmap`; `cancel` messages are
honoured at each loop iteration (`output.cancel()` → `{ type: 'canceled' }`), and `worker.terminate()`
runs on completion, cancellation and error. Cancellation after a partial write leaves a truncated file
the user can discard — the worker never pretends the export succeeded.

### 1.5 Application state & data flow

`src/App.tsx` is the single owner of the story pipeline's state; children are controlled components.

```
rawJson ──parseMasterScript()──► script ──┬─► Step3 ──audioBuffer + syncedScenes──► Step4
                                          └─► Step4 ──visualAssets (Map<sceneId, SceneVisualAsset>)
                                                        │
                                   mixProjectAudio() ───┴──► mixedAudioBuffer
                                                                │
                                    startMp4Export() ───────────┴──► MP4
```

Notable rules encoded in `App.tsx`:

- `handleScriptChange` invalidates everything downstream (`syncedScenes`, `syncMode`,
  `mixedAudioBuffer`, all visual assets) because scene ids/timings just changed.
- `handleAudioChange` invalidates sync **and** the mix, but keeps generated visuals.
- `visualAssetsRef` mirrors state so the `unmount` effect can `URL.revokeObjectURL()` + `bitmap.close()`
  without stale closures. Replacing an asset disposes the previous bitmap; a `generating`/`error`
  update deliberately *keeps* the last good bitmap so the preview doesn't flicker to black.
- `puzzle` and `lyric` modes keep their entire state inside their own panels and are therefore
  independent of the story pipeline.

### 1.6 Where the invariants deliberately bend

Two files under `src/render/` touch DOM APIs. Both are **main-thread bridges, never renderers**, and
must stay that way:

| File | Touch | Why it is allowed |
|------|-------|-------------------|
| `src/render/fonts.ts` | `document.fonts` (fallback `self.fonts`) | `FontFace` registration is the only way to make a font available to Canvas 2D. It is capability-guarded (`typeof document !== 'undefined'`, `typeof FontFace === 'undefined'`) and resolves to a no-op instead of throwing, so it is safe in the worker and in Node/Vitest. |
| `src/render/exporter.ts` | `document.createElement('a')`, `window.setTimeout`, `window.showSaveFilePicker` | This is the UI-facing orchestrator: save picker, blob download, worker lifecycle. It never draws a frame. |

Everything that *draws* — `director.ts`, `motionPhysics.ts`, `proceduralCharacters.ts`,
`proceduralWorld.ts`, `puzzleRenderer.ts`, `lyricRenderer.ts`, `roughCanvas.ts`, `exportWorker.ts` —
is DOM-free. Keep new drawing code on that side of the line.

> **Path correction vs. earlier notes:** export chunking helpers live in
> **`src/render/exportUtils.ts`**, not `src/utils/`. `src/utils/` holds only parsers
> (`scriptParser.ts`, `lyricParser.ts`).

---

## 2. Repository & Module Map

### 2.1 Tree

```
.
├── AGENTS.md                     # project rules (stack, BYOK, invariants, verification)
├── ARCHITECTURE.md               # this document
├── README.md                     # product overview, setup, deployment, key setup
├── index.html                    # Vite entry, mounts #root
├── package.json                  # scripts: dev, build, preview, typecheck, test, pages:dev
├── vite.config.ts                # react + tailwind plugins, /api/proxy dev middleware
├── wrangler.jsonc                # Cloudflare Pages project (pages_build_output_dir ./dist)
├── tsconfig.json                 # app: src, DOM libs, strict
├── tsconfig.node.json            # vite.config.ts + functions/api/proxyCore.ts (node types)
├── tsconfig.functions.json       # functions/ (Cloudflare Workers types, no DOM)
├── functions/
│   └── api/
│       ├── proxy.ts              # PagesFunction onRequest → handleProxyRequest
│       └── proxyCore.ts          # allowlist, CORS, header forwarding, error JSON
├── public/
│   ├── _routes.json              # include ["/api/*"] → static assets bypass Functions
│   └── audio/
│       └── README.txt            # optional CC0 MP3 pack: exact filenames
└── src/
    ├── main.tsx                  # createRoot + StrictMode + ToastProvider
    ├── App.tsx                   # shell, studio-mode tabs, story state owner
    ├── index.css                 # Tailwind v4 entry
    ├── types/                    # Zod schemas + inferred types
    ├── prompts/                  # prompt builders + built-in puzzle banks
    ├── utils/                    # tolerant parsers (script JSON, LRC)
    ├── audio/                    # decode, align, mix, synth, TTS, spectrum, audio pack
    ├── render/                   # pure renderers, physics, worker, export orchestration
    ├── visuals/                  # Cloudflare Workers AI image fetch + IndexedDB cache
    ├── store/                    # localStorage BYOK settings
    └── components/               # React UI (steps, panels, modals, toasts)
```

### 2.2 `functions/api/` — the only server code

| File | Responsibility |
|------|----------------|
| `proxy.ts` (5 lines) | Cloudflare Pages adapter. Exports `onRequest: PagesFunction` that forwards `context.request` to `handleProxyRequest`. Contains no logic so the handler stays testable and framework-agnostic. |
| `proxyCore.ts` | The whole proxy. `ALLOWED_PROXY_HOSTS = {api.groq.com, generativelanguage.googleapis.com, api.cloudflare.com}`. Rejects non-`POST` with 405, missing/invalid `x-target-url` with 400, non-`https:` and off-allowlist hosts with 403, upstream `fetch` failure with 502. Handles `OPTIONS` preflight with 204 + permissive CORS. Forwards only `Content-Type`, `Accept`, `Authorization`/`x-proxy-auth`, and `x-goog-api-key`; streams the upstream body back with `content-type`/`content-disposition` preserved. Holds no state between requests. |

`tsconfig.functions.json` typechecks this directory with `@cloudflare/workers-types` and **no DOM
lib**, which is what keeps accidental DOM usage out of the function.

### 2.3 `public/`

| File | Responsibility |
|------|----------------|
| `_routes.json` | `include: ["/api/*"]`, `exclude: []`. Cloudflare only invokes a Function for `/api/*`; the entire SPA, fonts and audio files are served from the static asset layer for free. |
| `audio/README.txt` | Human documentation of the optional CC0 audio pack: exact filenames for 3 BGM tracks (`bgm-suspense/upbeat/calm.mp3`) and 5 SFX (`sfx-deep_boom/whoosh/pop/ding/tick.mp3`), plus the two override paths (IndexedDB upload in the Sound Pack modal, or drop MP3s here). Missing files fall back to synthesis silently. |

### 2.4 `src/types/` — Zod-first contracts

| File | Contents |
|------|----------|
| `script.ts` (494 lines) | The master schema. Enum sources of truth: `ASPECT_RATIOS` (`9:16`, `16:9`, `4:5`, `1:1`), `SCRIPT_LANGUAGES` (`en`, `hi`, `roman_urdu`), `CORE_VISUAL_STYLES` (8), `VISUAL_STYLES` (core + `story_ai`, `whiteboard_sketch`, `stick_figure`, `neon_cyber`), `THEMES`, `BGM_MOODS`, `SCENE_TYPES`, `CAMERA_MOVES`, `TRANSITIONS`, `SFX_OPTIONS` (45 values incl. `none`), `SCENE_LAYOUTS`, `SCENE_SETTINGS`, `WEATHER_TYPES`, `CHARACTER_EMOTIONS/ACTIONS`, `SHOT_TYPES`, `HORROR_LIGHTS`, `SCRIPT_FORMATS`. Sub-schemas: `SceneSchema` (with `.passthrough()` and optional rich blocks `number`/`bars`/`list`/`quote`/`characters`/`lurk`/`scare`/`rule`/`message`/`shots`/`worldBiome`), `CharacterSlotSchema`, `CastMemberSchema`, `EndScreenSchema`, `MasterScriptSchema`. `ScriptLanguageSchema` is a `z.preprocess` canonicalizer so `ur`/`ur_latn`/`Urdu` all land on `roman_urdu`. |
| `timeline.ts` (15 lines) | Post-alignment shape: `SyncMode = 'groq_whisper' \| 'offline_ratio' \| 'tap_sync'`, `TimedWord { word, startSec, endSec }`, `SyncedScene extends Scene { startSec, endSec, words }`. This is what every renderer and the mixer actually consume. |
| `puzzle.ts` (215 lines) | `PUZZLE_FORMATS` (`emoji_maths`, `odd_one_out`, `number_sequence`, `trivia_mcq`, `riddle`), `PUZZLE_REVEAL_MODES` (`show_answer`, `comment_answer`), timing constants (`MIN_THINKING_SEC` 3, `MAX_THINKING_SEC` 10, `DEFAULT_REVEAL_SEC` 2.5, `ROUND_INTRO_SEC` 0.8, `PUZZLE_END_CARD_SEC` 2.8), per-format round schemas with `superRefine` bounds checks (`imposterIndex < cols*rows`, `missingIndex < sequence.length`), `PuzzlePackSchema`, and the timeline shapes `TimedPuzzleRound` / `PuzzleTimeline`. |
| `lyric.ts` (44 lines) | `LYRIC_THEMES` (`neon_night`, `golden_sunset`, `minimal_dark`, `cyber_pulse`, `warm_vinyl`), `LyricLineSchema`, `LyricProjectSchema` — note `fps: z.literal(30)`, so a project can never declare a non-30 FPS render. |

All type aliases in these files are `z.infer` results; do not hand-write parallel interfaces.

### 2.5 `src/prompts/`

| File | Responsibility |
|------|----------------|
| `masterPrompt.ts` (722 lines) | The prompt compiler. `PROMPT_LANGUAGES` + aliasing, `ROMAN_URDU_OUTPUT_RULES` (Latin-script-only, spelled-out numbers, verbatim `on` anchors), `STYLE_DIRECTIVES` (per-style summary + rules + schema extras for all 12 styles), `BASE_RETENTION_RULES` (3-second hook, 25–35 scenes, part splitting, auto-foley), `BASE_SCHEMA_SPEC` (the exact JSON block the model must emit), and the four builders: `buildViralMasterPrompt` (one-shot), `buildInteractiveDirectorPrompt` (3-step chat), `buildPuzzleMasterPrompt` (5 formats, BODMAS verification, 8×7 grids, `explain` lines), `buildLyricalTowerPrompt`. Also ships `SAMPLE_3_SCENE_SCRIPT` and `SAMPLE_4_SCENE_ACTING_SCRIPT` (+ their JSON strings) used by the "load sample" buttons and by tests. |
| `puzzleTemplates.ts` (591 lines) | Zero-API puzzle generation. Hand-authored banks per format (`EMOJI_MATHS_BANK`, `ODD_ONE_OUT_BANK`, `NUMBER_SEQUENCE_BANK`, `TRIVIA_MCQ_BANK`, `RIDDLE_BANK`), `clampThinkingSec`, `generateBuiltInFiveRoundPack` (order: odd_one_out → emoji_maths → trivia_mcq → number_sequence → riddle, rotated by `variantIndex`), `computePuzzleTimeline`, `buildPuzzleSfxEvents` (tick per thinking second, ding on answer, pop on comment mode, pop/whoosh on round starts), `parsePuzzlePackJson` (lenient: format aliases, `grid: [cols, rows]` normalization, snake/camel tolerance), `buildCustomPuzzlePrompt`. |

### 2.6 `src/utils/` — tolerant parsers

| File | Responsibility |
|------|----------------|
| `scriptParser.ts` (285 lines) | `stripJsonFencesAndNoise` (brace-matched extraction from prose/markdown), `formatZodErrors` (dotted paths + messages for the UI), `renumberScenes`, `parseMasterScript` → `{ ok, script } \| { ok: false, errors }`, `appendScriptPart` (merges a later part into the current script, renumbers, accumulates `parts`), `formatDurationSeconds`, `extractVoiceScript` (spoken-only text + word count + ~150 WPM duration estimate). |
| `lyricParser.ts` (154 lines) | `parseLyricText(raw, songDurationSec)`: handles `[mm:ss]`, `[mm:ss.xx]`, `[mm:ss.xxx]`, strips `(2x)` repeat markers, and when timestamps are absent/incomplete distributes lines proportionally across the song so the tower is never empty. `formatLyricsToLrc` exports the reverse for copy-to-clipboard. |

### 2.7 `src/audio/`

| File | Responsibility |
|------|----------------|
| `aligner.ts` (510 lines) | Three alignment modes + one shared primitive. `alignOfflineWordRatio` — offline, punctuation-weighted word-ratio distribution (Mode 2). `buildTapSyncedTimeline` — space-bar taps → monotonic scene windows with words interpolated inside each (Mode 3). `alignTranscriptWordsToScenes` — monotonic fuzzy match of Whisper words to script tokens (inflection/stem tolerant), with `distributeWordsInWindow` filling gaps. `alignWithGroqWhisper` (Mode 1) — encodes to 16 kHz mono WAV, POSTs to `/api/proxy` with `x-target-url: https://api.groq.com/openai/v1/audio/transcriptions`, `model: whisper-large-v3-turbo`. Missing key and empty-word responses throw actionable messages. |
| `mixer.ts` (608 lines) | The `OfflineAudioContext` mix. `computeSpeechEnvelope` (50 ms RMS windows, threshold 0.018) drives BGM ducking; `inferSceneAutoSfx` turns scene `sfx`/`characters[].action`/`on` anchors into timed events under `MIN_SFX_SPACING_SEC = 0.35`, `MAX_SFX_PER_SCENE = 3`, `SFX_PERCEPTUAL_LEAD_SEC = 0.04`. Voice → normalizer → limiter; BGM → duck gain (fade to 0.001 by the end) → limiter; SFX bus gain is mapped into the 0.60–0.75 band and per-event ducked by −3 dB near speech. `mixProjectAudio` (bgm 0.24 / sfx 0.65) and `mixPuzzleAudio` (bgm 0.20 with voice, 0.28 without; sfx 0.72). |
| `sfxSynth.ts` (1414 lines) | Deterministic procedural foley + ambient BGM. `synthesizeSfx` renders every non-`none` cue (whoosh/swoosh/whip, deep_boom/impact/explosion, pop/click/tick/ding/chime/coin/bell/temple_bell/gong, success/levelup/reveal, riser/heartbeat/sting/scream/glitch/laser/zap/thunder/roar, conch/damru/om/flute, applause, …) into a cached `Float32Array`, soft-clipped with `Math.tanh` and peak-normalized. `triggerSceneSfx` schedules any cue on an arbitrary Web Audio graph; `scheduleProceduralBgm` builds looped mood beds. Seeded hashing (`hashString`) keeps output identical across runs. |
| `audioPack.ts` (667 lines) | The 3-tier resolver (§4.7). `AUDIO_PACK_SLOTS` = 8 descriptors (3 BGM + 5 SFX) with exact `filename`s. `resolveSlotAudio` caches hits in `resolvedCache` and de-dupes concurrent loads via `inflightLoads`. IndexedDB `zedking_audio_pack_v1` / store `slots`; MIME/extension validation on upload; `getAudioPackStatus`, `saveCustomAudioSlot`, `clearCustomAudioSlot`, `previewAudioSlot`, `invalidateAudioPackSlotCache`, `clearAudioPackCache`. |
| `lyricAudio.ts` (140 lines) | 30 FPS spectrum extraction. Hann-windowed **Goertzel** over 40 Hz–14 kHz, log-spaced bands (`bandCount = 24` default), window ≤ 1024 samples. Returns one packed `Float32Array` of `totalFrames * bandCount` values normalized to `[0, 1]` — a single transferable buffer instead of thousands of small arrays. `getFrameBands(packed, frameIndex, bandCount)` reads a frame, zero-filling out of range. |
| `geminiTts.ts` (238 lines) | Optional built-in voiceover. `GEMINI_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']`. Groups scene narration into ~1,800-character chunks, calls `generateContent` with `responseModalities: ['AUDIO']`, `speechConfig.prebuiltVoiceConfig.voiceName`, `systemInstruction` for voice direction, forwarded through `/api/proxy` with `x-goog-api-key`. Decodes base64 PCM16 (sample rate parsed from the MIME type), concatenates chunks, and returns an `AudioBuffer` plus a downloadable WAV blob. |
| `audioUtils.ts` (356 lines) | Environment-safe audio primitives: `decodeAudioFile`/`decodeAudioBytes`, `trimDeadAir(buffer, 0.25, 0.015)` (threshold + max-silence arguments), `mixAudioBufferToMono`, `encodePcm16WavBytes` / `encodeMono16kWav(Bytes)` (16 kHz mono, for Whisper), `encodeWavBlob`, `decodePcm16Samples`, `pcm16ToAudioBuffer`, `parseSampleRateFromMime`, `concatenateAudioBuffers`, and the structural `AudioBufferLike` type that lets tests and the worker slice buffers without a real `AudioContext`. |

### 2.8 `src/render/` — the deterministic core

| File | Responsibility |
|------|----------------|
| `director.ts` (2154 lines) | The story renderer. Owns theme palettes (`THEME_PALETTES`), timing constants (`TRANSITION_DURATION_SEC` 0.35, `HOOK_CARD_DURATION_SEC` 2.5, `END_SCREEN_DURATION_SEC` 2.5), easing functions, safe-frame camera helpers, `resolveBeatTime`, `getCanvasDimensions`, scene lookup (`findActiveSceneAtTime`), retention captions (`getCaptionChunks` / `getActiveCaptionChunk`), per-shot camera transforms (`getShotCameraTransform`), and the entry point `renderFrame(ctx, timeSec, options)` which composes background → procedural world → characters → overlays/captions → transitions → hook/end cards. Re-exports the five `motionPhysics` helpers so callers have one import surface. |
| `motionPhysics.ts` (186 lines) | Closed-form physics, all pure time functions: `evalDampedSpring` (under/critically/over-damped branches, settles to 1, exact at `t ≥ 6`), `evalSquashStretch` (volume-preserving, anticipation → peak at 45% → spring settle, `scaleX * scaleY === 1`), `evalCameraTrauma` (0.5 s quadratic decay, sine/cosine jitter), `classifyWordViseme` (5 visemes), `getActiveSpeechState`. |
| `proceduralCharacters.ts` (1347 lines) | Offline character animation. `buildCharacterTraits(seed, id)` (deterministic palette/proportions, multi-arm/halo/crown/cape/aura variants), `inferCharacterActing(narration)` (keyword → action/emotion), `resolveSceneCharacters` (scene `characters`/`people` + `cast` merge), `drawProceduralCharacters` (poses, speech bubbles, viseme mouth shapes driven by the live word). |
| `proceduralWorld.ts` (1650 lines) | Settings and weather backdrops. `inferSceneSetting` / `inferSceneWeather` (from `setting`/`weather` or narration keywords), `drawProceduralWorld` (biome layers, parallax, weather particles, `WHITEBOARD_INK_REVEAL_SEC = 0.7` ink reveal), `drawForegroundParallax` (a third layer drawn *after* characters at 1.4× camera speed for 2.5D depth). |
| `puzzleRenderer.ts` (1209 lines) | Pure canvas renderer for quiz mode. Theme palettes, `FORMAT_LABELS`, `springPop` entry animation, backdrop, progress strip, `drawCountdownRing` (intro/thinking/revealed phases, colour shifts to amber ≤ 3 s then red, `✓` vs `💬` glyph by reveal mode), deterministic confetti, per-format layouts (equation stacks, odd-one-out grids up to 8×7, sequence slots, MCQ option cards, riddle text), `explain` footer, end card. Entry point `renderPuzzleFrame`. |
| `lyricRenderer.ts` (574 lines) | Pure canvas kinetic lyric tower. `LYRIC_RENDER_FPS = 30`, 5 theme palettes, animated backdrop + header + `drawEqualizer` (24-band mirrored bars with bass-reactive glow), and the tower itself: the active line is chosen by timestamp, the scroll position springs between line indices via `evalDampedSpring(sinceStart * 4.5, 180, 18)`, only ±3 lines are drawn as ghosts with distance-based opacity, and the active line gets a progress-clipped highlight sweep (`isHighlight` supported). Entry point `renderLyricFrame`. |
| `roughCanvas.ts` (79 lines) | Thin `roughjs` wrapper: `createRoughGenerator(seed)` and `drawRoughDrawable(ctx, opSet, maxOps)` so hand-drawn styles stay deterministic and bounded in op count. |
| `fonts.ts` (183 lines) | Bundled `.woff2` fonts (`@fontsource/bangers|creepster|montserrat|patrick-hand` via `?url`), `STUDIO_FONT_FAMILIES`, `ensureStudioFontsLoaded()` (memoized, retries after a transient failure, no-ops without `FontFace`), and per-context getters `getStyleHeadingFont` / `getStyleCaptionFont` / `getStyleSpeechBubbleFont` / `getPuzzleTextFont` / `getLyricFont`. |
| `exporter.ts` (462 lines) | Main-thread export orchestration: `isWebCodecsSupported`, `sanitizeSuggestedFilename`, `acquireExportFileHandle`, `triggerBlobDownload`, `executeWorkerMp4Export` (PCM slicing, silence padding, transfer list, progress relay, worker teardown), and the three mode entry points `startMp4Export` (story), `startPuzzleMp4Export`, `exportLyricMp4`. Clones `ImageBitmap`s for `ai_images` exports only. |
| `exportWorker.ts` (399 lines) | The Web Worker described in §1.4. Owns the message contract `WorkerInMessage` / `WorkerOutMessage` (`progress` with stage/frames/percent/fps/eta, `complete` with mode/buffer/elapsed, `canceled`, `error`), the mediabunny graph, and bitmap disposal. |
| `exportUtils.ts` (184 lines) | Pure, DOM-free export math: `EXPORT_FPS = 30`, `computeTotalFrameCount`, `computeFrameTimestampSec`, `computeExportMetrics` (fps + ETA, clamped), `sliceAudioBufferIntoPlanarChunks`, `sliceChannelsIntoPlanarChunks`, `createSilentPlanarChunks`. This is the module the export tests target. |

### 2.9 `src/visuals/`

| File | Responsibility |
|------|----------------|
| `imageFetcher.ts` (372 lines) | Cloudflare Workers AI scene visuals. `CLOUDFLARE_IMAGE_MODELS = ['@cf/black-forest-labs/flux-1-schnell', '@cf/black-forest-labs/flux-2-klein-4b']`; `buildStyledPrompt` appends a per-style art-direction suffix; `MODEL_DIMENSIONS` maps aspect → generation size (flux-2 takes multipart form data with `steps: 4`, flux-1 takes JSON `num_steps: 4`); `generateSingleSceneImage` URL = `https://api.cloudflare.com/client/v4/accounts/<id>/ai/run/<model>` via `/api/proxy` with `x-proxy-auth`, cache-first; `parseCloudflareImageResponse` handles both base64 JSON and raw binary; `blobToSceneVisualAsset` produces blob + `ImageBitmap` + preview URL; `generateSceneVisualsBatch` runs a `concurrency = 4` worker pool with per-scene success/failure isolation. |
| `imageCache.ts` (102 lines) | IndexedDB `zedking_visual_cache_v1` / store `images`. `computeImageCacheKey` is a deterministic 64-bit FNV-1a hex over `model::aspectRatio::prompt`, so identical prompts never re-bill the API. `getCachedImage` / `putCachedImage` / `clearImageCache`, all no-ops when `indexedDB` is unavailable. |

### 2.10 `src/store/settings.ts`

`BYOK_STORAGE_KEY = 'zedking_byok_settings_v1'`. `ByokSettings = { geminiApiKey, groqApiKey,
cloudflareAccountId, cloudflareApiToken }`. `loadByokSettings()` returns `{ settings, error }` and
never throws — a corrupt payload yields empty settings plus a message the UI toasts.
`saveByokSettings` trims before writing; `clearByokSettings` removes the key; `countConfiguredKeys`
reports `0–3` for the header badge (Cloudflare counts as one only when both id **and** token exist).

### 2.11 `src/components/`

| File | Responsibility |
|------|----------------|
| `Step1PromptBuilder.tsx` (592) | Brief + prompt compiler UI. Four workflow tabs (`one_shot`, `director_chat`, `puzzle_master`, `lyrical_tower`), topic, language (English / Hindi / Roman Urdu), aspect, the 8 core style grid plus backwards-compatible style chips, theme, BGM mood, target length, horror sub-format, puzzle controls (thinking seconds, reveal mode), copy-prompt, sample loaders. |
| `Step2ScriptWorkspace.tsx` (428) | Paste/parse workspace: tolerant JSON parsing with a Zod error list, voice script extraction with word count and duration estimate, `Append Next Part` multi-part merge, parsed scene cards (narration, visual prompt, voice direction), back/forward navigation. |
| `Step3VoiceAndSync.tsx` (861) | Voiceover + alignment. Tabs `upload` \| `gemini_tts`; drag-drop `.mp3`/`.wav`/`.m4a`, decode waveform, trim dead air (`trimDeadAir(buffer, 0.25, 0.015)` then re-export WAV), Gemini model/voice pickers, and the three sync buttons with per-mode status; keyboard `Space` capture drives Tap-to-Sync. |
| `Step4PreviewAndExport.tsx` (1480) | Visuals, mix and export. Visual mode `procedural` \| `ai_images`, batched generation with progress, per-scene regenerate and manual upload, image-cache clear, camera mode (`director_cuts` \| `slow_zoom`), acting mode, character seed reroll, end-screen CTA, custom BGM upload, mix rebuild via `mixProjectAudio` (auto-rebuilt when a mix is missing), scrubbable preview, 1080p/720p export with live fps/ETA and cancel. |
| `PuzzleStudioPanel.tsx` (1086) | Viral Puzzle / Quiz studio (§3.2). |
| `LyricStudioPanel.tsx` (1045) | Lyrical Tower studio (§3.3). |
| `SettingsModal.tsx` (225) | BYOK key entry (masked inputs), save/clear, per-key hints and links. |
| `AudioPackModal.tsx` (365) | Sound Pack manager: 8 slots, upload/preview/reset per slot, shows resolved source (`custom_upload` / `public_mp3` / `synth`), reports custom count to the header badge. |
| `ToastProvider.tsx` (127) | `useToast()` with `success` / `error` / `info`, auto-dismiss, used by every failure path. |

### 2.12 Root configuration

| File | Why it matters |
|------|----------------|
| `vite.config.ts` | Mounts `react()`, `tailwindcss()` (Tailwind v4 has no PostCSS config), sets `worker.format = 'es'`, and installs `localByokProxyPlugin` which converts Node `IncomingMessage` → Web `Request`, calls `handleProxyRequest`, and streams the `Response` back. Importing the *real* handler is what keeps dev and production behaviour identical. |
| `tsconfig.json` / `.node.json` / `.functions.json` | Three separate programs so DOM types cannot leak into `functions/` and Node types cannot leak into `src/`. `npm run typecheck` runs all three. |
| `wrangler.jsonc` | `name`, `compatibility_date: 2025-04-01`, `pages_build_output_dir: "./dist"`. No bindings, no KV, no D1 — proof of statelessness. |

---

## 3. The Three Studio Modes & Pipelines

`App.tsx` switches on `studioMode: 'story' | 'puzzle' | 'lyric'`. Only story mode uses the four-step
shell; puzzle and lyric are self-contained single-panel pipelines.

| | Story / Explainer | Viral Puzzle / Quiz | Lyrical Tower |
|---|---|---|---|
| API keys needed | Groq / Gemini / Cloudflare all optional | none | none |
| Input | LLM-generated JSON (pasted) | built-in generator or custom JSON | uploaded song + LRC/raw lyrics |
| Voiceover | required (upload or Gemini TTS) | optional | the song itself |
| Timing source | word-level alignment | generated timeline | LRC + tap-to-sync |
| Renderer | `renderFrame` | `renderPuzzleFrame` | `renderLyricFrame` |
| Mixer | `mixProjectAudio` | `mixPuzzleAudio` | song buffer as-is |
| Exporter | `startMp4Export` | `startPuzzleMp4Export` | `exportLyricMp4` |

### 3.1 Story / Explainer Studio

**Step 1 — `Step1PromptBuilder`.** Builds the prompt you paste into any LLM. It is a *prompt
compiler*, not a model caller. Four workflows:

- **One-Shot Instant JSON** (`buildViralMasterPrompt`) — single prompt, full Master Script JSON.
  Retention rules force a 3-second hook, 25–35 scenes, a visual reset every 4–6 s, word-anchored
  SFX, and `part`/`parts` splitting when output would hit token limits.
- **3-Step Director Chat** (`buildInteractiveDirectorPrompt`) — the model is told to advance **one
  step per turn and wait**: ① five anti-cliché angles (with language choice), ② 7-beat outline +
  cast lock, ③ production JSON part by part (scenes 1–15, then "Next Part").
- **Puzzle Master** and **Lyrical Tower** — the same builders used by the other two studios, offered
  here so one screen can emit every prompt the app understands.

The brief includes spoken language, aspect ratio, target length (`60–90 seconds`, `2–3 minutes`,
`4–5 minutes`), caption theme, BGM mood, and for horror an extra sub-format (`story` / `rules` /
`pov`). Roman Urdu additionally injects strict output rules: Latin script only, numbers spelled out,
`on` anchors must match the narration verbatim, `visualPrompt` stays English.

**Styles.** 8 core styles — `flat_vector`, `comic`, `paper_cutout`, `horror`, `chalkboard`,
`glow_sketch`, `pixel_art`, `mythology` — each with its own directive rules, schema extras and
canvas treatment. Backwards-compatible aliases still fully supported: `story_ai` (AI-image mode),
`whiteboard_sketch`, `stick_figure`, `neon_cyber`. All 12 have an image-prompt suffix in
`STYLE_PROMPT_SUFFIX`.

**Aspect ratios.** `9:16`, `16:9`, `4:5`, `1:1`. Export dimensions in `getCanvasDimensions`:
1080×1920 / 1920×1080 / 1080×1350 / 1080×1080 at 1080p, exactly ⅔ of that at 720p.

**Languages.** `en`, `hi`, `roman_urdu`, canonicalized by `ScriptLanguageSchema` (accepts `ur`,
`ur-Latn`, `urdu`, `english`, `hindi`, …).

**Step 2 — `Step2ScriptWorkspace`.** Paste the JSON. `stripJsonFencesAndNoise` recovers JSON from
markdown fences and surrounding prose; `parseMasterScript` validates against `MasterScriptSchema` and
renders Zod errors as a readable list. `Append Next Part` (`appendScriptPart`) merges part 2+ into
part 1: scenes are concatenated, renumbered, and `part`/`parts` reconciled — this is the only
supported multi-part path. The same screen extracts the clean voice script (`extractVoiceScript`),
with word count and an ~150 WPM duration estimate, for recording or TTS.

**Step 3 — `Step3VoiceAndSync`.** Two ingestion paths: upload `.mp3`/`.wav`/`.m4a` (optionally trim
dead air) or synthesize with Gemini TTS (`gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts`, voice
picker, voice direction taken from `script.voiceDirection`). Then pick a sync mode:

1. **Groq Whisper** (`whisper-large-v3-turbo`) — most accurate; needs a Groq key.
2. **Offline Smart Word-Ratio** — zero keys; punctuation-weighted proportional distribution.
3. **Interactive Tap-to-Sync** — zero keys; press `Space` as each scene starts; words are
   interpolated inside each tapped window. Best determinism guarantee when the voiceover is uneven.

Output is `SyncedScene[]` + `SyncMode`, stored in `App.tsx`.

**Step 4 — `Step4PreviewAndExport`.** Choose `procedural` (zero keys, canvas-animated characters and
worlds, lip-sync to timed words) or `ai_images` (Cloudflare Workers AI, batches of 4, cache-first,
manual upload/regenerate per scene). Pick camera mode, acting mode, character seed and end-screen CTA,
rebuild the mix (`mixProjectAudio`), scrub the preview, then export 1080p or 720p. Export duration is
`computeTotalExportDurationSec` = max(voice duration, last scene end) `+ 2.5 s` when the end screen is
enabled; missing audio is padded with silence, never truncated.

### 3.2 Viral Puzzle / Quiz Studio — `PuzzleStudioPanel.tsx`

**Zero-API by design:** the entire video can be produced with no keys, no voiceover and no LLM.

**Pipeline:** pick a variant (rotates the built-in banks) → built-in 5-round pack or paste custom
JSON (`parsePuzzlePackJson`, lenient about format aliases) → set title, aspect, theme, BGM mood,
per-round thinking time (3 s / 5 s / 10 s presets, clamped to 3–10 s), reveal mode → optional
voiceover upload → `mixPuzzleAudio` → preview → `startPuzzleMp4Export`.

**Five round formats** (`PUZZLE_FORMATS`):

| Format | Shape | Notable validation |
|---|---|---|
| `emoji_maths` (alias `emoji-math`, `emoji_math`) | 2–4 equations + `challenge` + `answer` + `explain` | Answers must respect **BODMAS/PEMDAS**; the prompt builder explicitly instructs the model to verify precedence traps. |
| `odd_one_out` (alias `odd-one-out`) | `normalSymbol`/`imposterSymbol` grid, `gridSize` 3–8, optional `cols` 3–8 / `rows` 3–7, zero-based `imposterIndex` | `superRefine` rejects `imposterIndex >= cols*rows`; grid can be up to **8×7 = 56 cells**. |
| `number_sequence` (alias `pattern`) | 4–8 `sequence` items with one `missingIndex` | `missingIndex` must be `< sequence.length`. |
| `trivia_mcq` (alias `mcq`) | Exactly 4 `options` (tuple) + `correctIndex` 0–3 | Tuple typing, so a 3- or 5-option MCQ is a parse error. |
| `riddle` | `riddle` text + `answer` (+ `explain`) | Minimum lengths enforced. |

**Reveal modes** (`PUZZLE_REVEAL_MODES`): `show_answer` reveals the answer with a `✓` and a ding;
`comment_answer` withholds it with a `💬` prompt ("Comment Your Answer") and a pop — the classic
engagement play. `explain` (or `explanation`) renders as a footer line in both modes.

**Timeline** (`computePuzzleTimeline`): each round is `introSec 0.8` → `thinkingStartSec` →
`thinkingSec` → `revealStartSec` → `revealSec 2.5`, followed by a `PUZZLE_END_CARD_SEC 2.8` end
card. Total is `max(naturalTotal, providedMin)` so an uploaded voiceover is never cut off.

**Audio** (`buildPuzzleSfxEvents` + `mixPuzzleAudio`): a pop on round 1 / whoosh on later rounds, one
`tick` per whole thinking second, `ding` on reveal (or `pop` in comment mode), and a final `ding` on
the end card. BGM is ducked only if a voiceover exists.

### 3.3 Lyrical Tower Studio — `LyricStudioPanel.tsx`

**Zero-API music video pipeline.**

1. **Song upload** — decode any browser-supported audio file → `AudioBuffer` + object URL for
   playback.
2. **Lyrics** — paste LRC (`[mm:ss.xx]line`) or plain text. `parseLyricText` handles `.xx`/`.xxx`/
   whole-second stamps, strips `(2x)` markers, and distributes un-timestamped lines proportionally
   across `songDurationSec`. `formatLyricsToLrc` exports back to LRC for reuse or for prompting an LLM
   to time a song.
3. **Space-bar Tap-to-Sync** — play the song and press `Space` (or "Tap Line") at each line start;
   `tapIndex` advances monotonically and can be reset.
4. **Spectrum** — `extractAudioBandsPerFrame(pcm, sampleRate, fps = 30, bandCount = 24)` produces one
   packed `Float32Array` at 30 FPS (§4.9).
5. **Preview** — `renderLyricFrame` on a canvas; the tower springs between lines and the equalizer
   responds to the bass bands.
6. **Export** — `exportLyricMp4` with the song buffer as the audio track.

`LyricProjectSchema` pins `fps` to the literal `30`, so preview and export can never disagree.

### 3.4 Cross-mode reuse

The three modes share the export engine, the mediabunny graph, the PCM chunking, the font loader, the
toast layer, the sound pack, and the settings store. Only the frame renderer and the audio graph input
differ. When adding a fourth mode, that is the seam to plug into: extend `studioMode`, add a
`renderXFrame`, and reuse `executeWorkerMp4Export`.

---

## 4. Core Technical Mechanics & Audio Resolution

### 4.1 Word-anchored beat scheduling — `resolveBeatTime`

Script JSON can place a mid-scene cue (overlay, SFX, number pop, list item) two ways: `on: "<word>"`
or `at: <seconds>`. `resolveBeatTime` (`src/render/director.ts`) resolves them in this order:

1. **`on` anchor.** Normalize the target (NFD, strip marks, lowercase, drop punctuation) and search
   the scene's `TimedWord[]` for an exact match.
2. **Stem match.** `matchesWordStem` accepts prefix matches on stems ≥ 3 chars, so `on: "jump"`
   still hits `jumped`/`jumping` and `on: "kick"` hits `kicking`/`kicked`.
3. **Partial containment.** Either token containing the other.
4. **`at` proportional scaling.** `sceneStartSec + at * (actualDur / estimatedDurSec)` — so cues
   authored against an *estimated* duration stay proportionate when the real voiceover is longer or
   shorter.
5. **Fallback.** `sceneStartSec + fallbackOffsetSec`.

Every branch is clamped to `[sceneStartSec, sceneEndSec]`, so a bad anchor can never throw a cue
outside its scene or reorder the timeline. This is why the same JSON survives re-recording the
voiceover.

### 4.2 Clamped safe-frame camera math

Zoom alone crops; zoom + pan can expose black edges. The safe pan limit is

```
getMaxCameraPanNormalized(zoom) = 0.5 * (1 - 1 / zoom)
clampCameraFocus(x, y, zoom)     = clamp(x|y, -maxPan, +maxPan)
```

At `zoom = 1` the limit is `0` (no pan possible), and it approaches `0.5` as `zoom → ∞`. Both axes use
the same bound, so `9:16`, `16:9`, `4:5` and `1:1` all stay edge-safe. Motion is eased with
`easeInOutCubic` (`x < 0.5 ? 4x³ : 1 - (-2x + 2)³ / 2`) for punch/slow zooms and pans, and
`easeOutCubic` for pops. Shot framing comes from `getShotCameraTransform` (`wide`, `medium`,
`closeup`, `split`).

### 4.3 Analytical springs — `evalDampedSpring`

```
omega0 = sqrt(stiffness)          zeta = damping / (2 * omega0)
underdamped   (zeta < 1):  1 - e^(-zeta*omega0*t) * (cos(omegaD*t) + (zeta/root) * sin(omegaD*t))
critical      (zeta = 1):  1 - e^(-omega0*t) * (1 + omega0*t)
overdamped    (zeta > 1):  closed-form two-root solution
```

Starts at `0`, settles to `1`, is exactly `1` for `t ≤ 0` and `t ≥ 6`, and returns exactly `1` once
`|1 - value| < 1e-5`. No state, no step size, no drift — frame 300 is identical whether you rendered
frames 0–299 or jumped straight there. Defaults `(stiffness 220, damping 16)`; typography uses
`(180, 18)`, the squash settle `(210, 12)`.

### 4.4 Squash and stretch — `evalSquashStretch`

Volume-preserving by construction: `scaleX = 1 / scaleY`, so `scaleX * scaleY === 1` always. Three
phases over normalized progress `p`:

| Phase | Range | Behaviour |
|---|---|---|
| Anticipation | `0 → 0.20` | smooth-step compression to `1 - intensity * 0.72` |
| Peak stretch | `0.20 → 0.45` | smooth-step up to `1 + intensity` |
| Settle | `0.45 → 1.00` | damped spring (`evalDampedSpring(u * 2.4, 210, 12)`) with a `1 - u⁴` taper |

`intensity` is clamped to `0–0.45` and `scaleY` floored at `0.45`, so extreme authoring cannot produce
inverted or invisible sprites. `p === 0 || p === 1` returns identity exactly.

### 4.5 Camera trauma shake — `evalCameraTrauma`

A short, decaying impact shake. For `elapsed = timeSec - triggerSec` outside `[0, 0.5] s` it returns
zeros. Inside, `trauma = (1 - elapsed / 0.5)² * intensityClamped`, then:

```
offsetX = sin(elapsed * 78) * 0.022 * trauma
offsetY = cos(elapsed * 64) * 0.018 * trauma
angleRad = sin(elapsed * 53) * 0.018 * trauma
```

Sub-`0.002` trauma short-circuits to zeros, so settled frames are bit-identical to no-shake frames.

### 4.6 Five-viseme lip-sync — `classifyWordViseme`

Deterministic, no ML, no phoneme dictionary. Letters are stripped to `[a-z\u0900-\u097f]`; the intra-word
progress selects a character index (`floor(p * length)`, clamped), which maps to one of five visemes:

| Viseme | Trigger letters |
|---|---|
| `closed_mbp` | `m`, `b`, `p` |
| `round_ou` | `o`, `u`, `w` |
| `wide_a` | `a` |
| `spread_ei` | `e`, `i`, `y` |
| `rest` | everything else (and any empty/non-finite input) |

`getActiveSpeechState(words, timeSec)` finds the containing `TimedWord`, derives `progress` over a
floor of 0.03 s, and returns `{ word, viseme, progress }` — which `drawProceduralCharacters` uses to
shape the mouth and which drives speech-bubble timing.

### 4.7 Retention captions

`getCaptionChunks(words, chunkSize = 3)` splits into 2–4 word chunks and specifically avoids a
1-word orphan tail: 4 remaining words with a target of 3 become `2 + 2`, not `3 + 1`.
`getActiveCaptionChunk` returns the chunk plus the active word index, so captions can highlight
karaoke-style without re-chunking per frame.

### 4.8 The 3-tier audio resolution chain — `audioPack.ts`

Every BGM/SFX request resolves through the same order, once, and is then cached:

```
1. IndexedDB  zedking_audio_pack_v1 / store "slots"   (user upload via Sound Pack modal)
        │ miss / unavailable
        ▼
2. public/audio/<slot>.mp3                            (optional CC0 pack, exact filenames)
        │ 404 / undecodable
        ▼
3. src/audio/sfxSynth.ts                              (procedural, always succeeds)
```

Slots are exactly 8: `bgm-suspense`, `bgm-upbeat`, `bgm-calm`, `sfx-deep_boom`, `sfx-whoosh`,
`sfx-pop`, `sfx-ding`, `sfx-tick`. `resolveSlotAudio` memoizes hits in `resolvedCache` and shares
in-flight promises via `inflightLoads`, so 30 scenes requesting the same boom cause **one** decode.
Tier 1 and 2 failures are caught and fall through by design (the MP3 is optional); tier 3 is the
guarantee. `playSfxWithFallback` and `preloadOptionalSfxMap` are the only call sites the mixer needs,
which is why swapping in real CC0 audio requires zero mixer changes.

`null` returns are meaningful and must be preserved: `loadOptionalBgmBuffer(ctx, 'none')` returns
`null` to mean "no BGM", which the mixer distinguishes from "synth it" via the `bgmMood` value.

### 4.9 PCM handoff and export math — `exportUtils.ts`

- `sliceAudioBufferIntoPlanarChunks(buffer, framesPerChunk = 48000, maxDurationSec?)` produces
  `PlanarPcmChunk { data: Float32Array, numberOfChannels, sampleRate, frameCount, timestampSec }`
  where `data` is **interleaved-by-plane** (`ch * frameCount` stride) matching WebCodecs
  `'f32-planar'`. One second per chunk at 48 kHz keeps messages small and transfer cheap.
- `sliceChannelsIntoPlanarChunks` does the same from raw channel arrays (worker-side fallback when
  only `audioPcm` is supplied).
- `createSilentPlanarChunks(durationSec, sampleRate, channels, startTimestampSec)` pads the tail with
  zeros at the correct absolute timestamps.
- `computeTotalFrameCount(durationSec, fps = 30) = max(1, ceil(max(1/fps, duration) * fps))` — never
  zero frames, never a fractional frame.
- `computeFrameTimestampSec(i, fps = 30) = i / fps` — the determinism anchor.
- `computeExportMetrics(rendered, total, elapsedMs)` clamps, guards `elapsedMs <= 20`, and returns
  `{ percent, fps, etaSec }` for the progress UI.

The lyric spectrum reuses the same idea at a higher level: `extractAudioBandsPerFrame` returns a
single packed `Float32Array` of `totalFrames * bandCount` (24 bands), transferred once and read per
frame with `getFrameBands`. 24 bands × 30 FPS × 3 min ≈ 129,600 floats (~0.5 MB) instead of 5,400
small arrays.

### 4.10 Determinism rules of thumb

If you add code that draws or schedules, keep these true:

1. **No `Math.random()`** — seed from explicit integers (`characterSeed`, `variantIndex`,
   `createRoughGenerator(seed)`, `hashString`).
2. **No accumulated state across frames** — compute from `timeSec` (or `frameIndex / 30`).
3. **No `performance.now()` inside a renderer** — it belongs to progress reporting only.
4. **No DOM reads** — no `getComputedStyle`, no `offsetWidth`, no hidden measurement canvases.
5. **No async inside `renderFrame`** — fonts are preloaded once before frame 0, images are already
   `ImageBitmap`s in a `Map`.
6. **Pure inputs, pure outputs** — this is exactly why the Vitest suite can render frames in Node.

---

## 5. Verification & Deployment

### 5.1 Commands

| Command | What it actually runs | Use it for |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit` (src) **and** `tsc -p tsconfig.node.json --noEmit` (vite config + proxy core) **and** `tsc -p tsconfig.functions.json --noEmit` (Cloudflare function, no DOM lib) | Any TypeScript change. Catches DOM leaks into `functions/` and Node leaks into `src/`. |
| `npm test` | `vitest run` (no watch) | Logic changes in parsers, physics, timeline, mixing, export math, schemas. |
| `npm run build` | `vite build` → `dist/` | Before deploying; also catches Tailwind/asset/worker bundling issues. |
| `npm run dev` | Vite dev server + `/api/proxy` middleware | Interactive testing of BYOK calls without CORS. |
| `npm run pages:dev` | `wrangler pages dev dist` | Verify the real Function routing after a build. |

**Required before marking any task complete (per `AGENTS.md`):** `npm run build`, and
`npx tsc --noEmit` (or the full `npm run typecheck`).

### 5.2 Test suite

13 Vitest files / **93 tests**, all DOM-free (no jsdom, no browser bridge):

| Suite | Covers |
|---|---|
| `src/utils/scriptParser.test.ts` (10) | fence stripping, error formatting, multi-part append, voice extraction |
| `src/utils/lyricParser.test.ts` (7) | `.xx`/`.xxx`/whole-second stamps, fallback distribution, LRC round-trip |
| `src/prompts/puzzleTemplates.test.ts` (6) | 5-format pack generation, timeline math, SFX events, lenient JSON parsing |
| `src/prompts/romanUrdu.test.ts` (3) | language canonicalization + Roman Urdu prompt rules |
| `src/render/director.test.ts` (10) | camera clamps, beat resolution, caption chunking, scene lookup, duration |
| `src/render/procedural.test.ts` (15) | springs/squash/trauma/visemes, trait determinism, prompt builders, export duration, shot transforms |
| `src/render/exportUtils.test.ts` (4) | planar chunking, frame math, metrics |
| `src/render/lyricRenderer.test.ts` (7) | band extraction and lyric frame rendering |
| `src/audio/aligner.test.ts` (5) | monotonic fuzzy alignment, offline ratio, tap sync |
| `src/audio/audio.test.ts` (11) | auto-SFX inference, spacing/cap limits, deterministic synthesis |
| `src/audio/audioPack.test.ts` (6) | 3-tier resolution with a fake IndexedDB factory |
| `src/audio/audioUtils.test.ts` (4) | WAV header/16 kHz mono encoding, PCM16 decode |
| `src/visuals/imageFetcher.test.ts` (5) | cache-key determinism, styled prompt, response parsing |

### 5.3 $0 Cloudflare Pages deployment

The app is a static bundle plus one Function. Nothing else.

```
npm run build                      # → dist/
npx wrangler pages deploy dist     # or connect the repo in the dashboard
```

| Artifact | Role |
|---|---|
| `dist/` | SPA + fonts + optional `audio/*.mp3` |
| `functions/api/proxy.ts` | compiled by Pages into the `/api/proxy` route |
| `public/_routes.json` | `include: ["/api/*"]` — everything else is served as a static asset, so Functions are invoked only for proxy calls (keeps the free tier comfortably clear) |
| `wrangler.jsonc` | `pages_build_output_dir: "./dist"` + compatibility date; no bindings |

Dashboard path: Workers & Pages → Create → Pages → Connect to Git → framework preset *Vite (or
None)*, build `npm run build`, output `dist`.

Because the function is stateless and the keys are user-supplied per request, there is nothing to
provision: no server env vars, no secrets to rotate, no database.

### 5.4 Browser requirements and failure modes

| Requirement | Consequence if missing |
|---|---|
| WebCodecs `VideoEncoder` H.264 (`avc`) | `startMp4Export` throws "WebCodecs (VideoEncoder / AudioEncoder) is not supported…"; the UI toasts it. |
| WebCodecs `AudioEncoder` (AAC, else Opus) | Export without audio still works; with audio the worker throws a specific message. |
| `OffscreenCanvas` + 2D in a worker | The worker throws "Failed to create OffscreenCanvas 2D context in worker." |
| `showSaveFilePicker` (Chromium) | Silently falls back to `BufferTarget` + blob download. Firefox/Safari produce a normal download. |
| `AudioContext` / `OfflineAudioContext` | Voiceover decoding and mixing fail with a surfaced error. |
| `indexedDB` | Image and audio-pack caching become no-ops; rendering still works. |

Known, intentional constraints: H.264 encoding without hardware support is slow (the UI shows live
fps and ETA so the user can judge); very long timelines in buffer-mode fallback must fit in memory;
and a cancelled streaming export leaves a partial file the user discards.

---

## Appendix A — Contributor change checklist

Before you finish any change:

1. **Did you touch a schema?** Update the Zod schema in `src/types/*` *and* every consumer
   (`masterPrompt` schema spec, style directives, sample scripts, `puzzleTemplates` banks, renderers).
   Type aliases come from `z.infer`; never redeclare them by hand.
2. **Did you add a style / theme / SFX?** Add it to the enum source of truth, `STYLE_DIRECTIVES` /
   `STYLE_PROMPT_SUFFIX` / palette maps, and — for SFX — `sfxSynth.synthesizeSfx` plus
   `AUDIO_PACK_SLOTS` if it should be overridable by MP3.
3. **Did you write drawing code?** Put it in a `src/render/*` renderer, take `timeSec` (or a frame
   index), use no DOM and no randomness, and verify with
   `grep -rn "window\.\|document\.\|HTMLElement\|SVGElement\|Math.random" src/render/`.
4. **Did you add audio?** Route it through `playSfxWithFallback` / the audio pack so the 3-tier
   chain still holds, and respect `MIN_SFX_SPACING_SEC` / `MAX_SFX_PER_SCENE`.
5. **Did you add a network call?** It must go through `/api/proxy` with `x-target-url`; if the host is
   new, add it to `ALLOWED_PROXY_HOSTS` deliberately. Never embed a key in the bundle.
6. **Did you touch the worker payload?** Update `ExportWorkerStartPayload` *and* the `Transferable[]`
   list, and make sure nothing you still need on the main thread was transferred.
7. **Run** `npm run typecheck`, `npm test`, `npm run build`.
8. **Update this document** if you changed a path, constant, storage key or invariant.

### Key constants quick reference

| Constant | Value | File |
|---|---|---|
| `EXPORT_FPS` | 30 | `src/render/exportUtils.ts` |
| `LYRIC_RENDER_FPS` | 30 | `src/render/lyricRenderer.ts` |
| `TRANSITION_DURATION_SEC` | 0.35 | `src/render/director.ts` |
| `HOOK_CARD_DURATION_SEC` | 2.5 | `src/render/director.ts` |
| `END_SCREEN_DURATION_SEC` | 2.5 | `src/render/director.ts` |
| `MIN_SFX_SPACING_SEC` | 0.35 | `src/audio/mixer.ts` |
| `MAX_SFX_PER_SCENE` | 3 | `src/audio/mixer.ts` |
| `SFX_PERCEPTUAL_LEAD_SEC` | 0.04 | `src/audio/mixer.ts` |
| `ROUND_INTRO_SEC` | 0.8 | `src/types/puzzle.ts` |
| `DEFAULT_REVEAL_SEC` | 2.5 | `src/types/puzzle.ts` |
| `PUZZLE_END_CARD_SEC` | 2.8 | `src/types/puzzle.ts` |
| `MIN/MAX_THINKING_SEC` | 3 / 10 | `src/types/puzzle.ts` |
| `WHITEBOARD_INK_REVEAL_SEC` | 0.7 | `src/render/proceduralWorld.ts` |
| default lyric bands | 24 | `src/audio/lyricAudio.ts` |
| video bitrate | 4.5 Mbps @1080p / 2.5 Mbps @720p | `src/render/exportWorker.ts` |
| audio bitrate | 128 kbps | `src/render/exportWorker.ts` |
| stream chunk size | 4 MiB | `src/render/exportWorker.ts` |
| image batch concurrency | 4 | `src/visuals/imageFetcher.ts` |
| TTS chunk size | ~1,800 chars | `src/audio/geminiTts.ts` |

### Persistence quick reference

| Key | Storage | Contents |
|---|---|---|
| `zedking_byok_settings_v1` | `localStorage` | `{ geminiApiKey, groqApiKey, cloudflareAccountId, cloudflareApiToken }` |
| `zedking_visual_cache_v1` / store `images` | IndexedDB | generated scene image blobs, keyed by FNV-1a of model+ratio+prompt |
| `zedking_audio_pack_v1` / store `slots` | IndexedDB | 8 custom BGM/SFX blobs (+ filename, updatedAt) |

### Appendix B — Glossary

- **Master Script JSON** — the validated `MasterScript` document that drives story mode.
- **SyncedScene** — a scene plus absolute `startSec`/`endSec` and word timestamps; the only shape the
  renderer and mixer consume.
- **`on` anchor** — a word-level timing cue (`"on": "crash"`) resolved by `resolveBeatTime`.
- **BYOK** — bring your own key; keys live in the user's browser and travel only via `/api/proxy`.
- **Procedural** — rendered from code (canvas shapes, synthesized audio) with no external asset.
- **Packed bands** — the single `Float32Array` holding `frames × 24` spectrum values at 30 FPS.
- **Safe frame** — the pan limit `0.5 * (1 - 1/zoom)` that keeps zoomed footage edge-clean.
