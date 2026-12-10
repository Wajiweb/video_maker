# Architecture & Technical Handoff — OpenGen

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
│    ├── localStorage  opengen_byok_settings_v1   ← API keys (never leaves device  │
│    │                                               except as request headers)     │
│    ├── localStorage  opengen_project_draft_v1   ← wizard step, script, sync state,│
│    │                                               caption + audio-mix settings    │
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
| 7 | **Browser-local persistence.** API keys **only** in `localStorage`; binary assets in `IndexedDB`. Nothing is written server-side. | `src/store/settings.ts`, `src/visuals/imageCache.ts`, `src/audio/audioPack.ts` | Only two `indexedDB.open` sites and two `localStorage` keys exist (plus read-only legacy fallbacks) |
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
    ├── index.css                 # Tailwind v4 entry + @theme design tokens
    ├── theme/                    # tokens.test.ts — dark-token and contrast guards
    ├── types/                    # Zod schemas + inferred types
    ├── prompts/                  # prompt builders + built-in puzzle banks
    ├── utils/                    # tolerant parsers (script JSON, LRC)
    ├── lib/                      # utils.ts — the `cn` alias components.json points at
    ├── audio/                    # decode, align, mix, synth, TTS, spectrum, audio pack
    ├── render/                   # pure renderers, physics, worker, export orchestration
    ├── visuals/                  # Cloudflare Workers AI image fetch + IndexedDB cache
    ├── store/                    # localStorage BYOK settings
    └── components/               # React UI (steps, panels, modals, toasts)
        ├── shadcn/               # registry-vendored Radix primitives (button, badge, dialog, tabs)
        └── ui/                   # OpenGen wrappers over those primitives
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
| `script.ts` (935 lines) | The master schema. Enum sources of truth: `ASPECT_RATIOS` (`9:16`, `16:9`, `4:5`, `1:1`), `SCRIPT_LANGUAGES` (`en`, `hi`, `roman_urdu`), `CORE_VISUAL_STYLES` (8), `VISUAL_STYLES` (core + `story_ai`, `whiteboard_sketch`, `stick_figure`, `neon_cyber`), `THEMES`, `BGM_MOODS` (16: the 7 originals plus `dread`, `epic`, `trap`, `corporate`, `devotional`, `news`, `synthwave`, `folk`, and `none`), `BGM_MODES` (`auto`, `manual`), `SCENE_TYPES`, `CAMERA_MOVES`, `TRANSITIONS`, `SFX_OPTIONS` (45 values incl. `none`), `SCENE_LAYOUTS`, `SCENE_SETTINGS` (56 = the 16 originals plus `KIT_SCENE_SETTINGS` (40), with `SCENE_SETTING_ALIASES` + `KIT_SETTING_ALIASES` normalizing LLM spellings), `WEATHER_TYPES`, `CHARACTER_EMOTIONS/ACTIONS`, `SHOT_TYPES`, `HORROR_LIGHTS`, `SCRIPT_FORMATS`. Sub-schemas: `SceneSchema` (with `.passthrough()` and optional rich blocks `number`/`bars`/`list`/`quote`/`characters`/`lurk`/`scare`/`rule`/`message`/`shots`/`worldBiome`), `CharacterSlotSchema`, `CastMemberSchema`, `EndScreenSchema`, `MasterScriptSchema`. `ScriptLanguageSchema` is a `z.preprocess` canonicalizer so `ur`/`ur_latn`/`Urdu` all land on `roman_urdu`. |
| `timeline.ts` (15 lines) | Post-alignment shape: `SyncMode = 'groq_whisper' \| 'offline_ratio' \| 'tap_sync'`, `TimedWord { word, startSec, endSec }`, `SyncedScene extends Scene { startSec, endSec, words }`. This is what every renderer and the mixer actually consume. |
| `puzzle.ts` (215 lines) | `PUZZLE_FORMATS` (`emoji_maths`, `odd_one_out`, `number_sequence`, `trivia_mcq`, `riddle`), `PUZZLE_REVEAL_MODES` (`show_answer`, `comment_answer`), timing constants (`MIN_THINKING_SEC` 3, `MAX_THINKING_SEC` 10, `DEFAULT_REVEAL_SEC` 2.5, `ROUND_INTRO_SEC` 0.8, `PUZZLE_END_CARD_SEC` 2.8), per-format round schemas with `superRefine` bounds checks (`imposterIndex < cols*rows`, `missingIndex < sequence.length`), `PuzzlePackSchema`, and the timeline shapes `TimedPuzzleRound` / `PuzzleTimeline`. |
| `lyric.ts` (44 lines) | `LYRIC_THEMES` (`neon_night`, `golden_sunset`, `minimal_dark`, `cyber_pulse`, `warm_vinyl`), `LyricLineSchema`, `LyricProjectSchema` — note `fps: z.literal(30)`, so a project can never declare a non-30 FPS render. |

All type aliases in these files are `z.infer` results; do not hand-write parallel interfaces.

### 2.5 `src/prompts/`

| File | Responsibility |
|------|----------------|
| `masterPrompt.ts` (722 lines) | The prompt compiler. `PROMPT_LANGUAGES` + aliasing, `ROMAN_URDU_OUTPUT_RULES` (Latin-script-only, spelled-out numbers, verbatim `on` anchors), `STYLE_DIRECTIVES` (per-style summary + rules + schema extras for all 12 styles), `BASE_RETENTION_RULES` (3-second hook, 25–35 scenes, part splitting, auto-foley), `BASE_SCHEMA_SPEC` (the exact JSON block the model must emit), and the four builders: `buildViralMasterPrompt` (one-shot), `buildInteractiveDirectorPrompt` (3-step chat), `buildPuzzleMasterPrompt` (5 formats, BODMAS verification, 8×7 grids, `explain` lines), `buildLyricalTowerPrompt`. Also ships `SAMPLE_3_SCENE_SCRIPT` and `SAMPLE_4_SCENE_ACTING_SCRIPT` (+ their JSON strings) used by the "load sample" buttons and by tests. |
| `styleCatalog.ts` | The single source of truth for style presentation: `STYLE_LABELS` + `THEME_LABELS` (now imported by `Step1PromptBrief.tsx` instead of declared there) and `STYLE_CATALOG` / `STYLE_GROUPS`, which give every `VisualStyle` a blurb, a "best for" line, and the theme it implies. `styleCatalog.test.ts` fails if a style is missing from the catalog or if the groups stop partitioning `VISUAL_STYLES`. |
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
| `mixer.ts` (704 lines) | The `OfflineAudioContext` mix. `computeSpeechEnvelope` (50 ms RMS windows, threshold 0.018) drives the ambience bus through `scheduleDuckedGain`; the BGM bus instead follows the loudness curve from `bgmDuck.computeBgmGainCurve` (ceiling via `resolveBgmCeiling`, written to the `AudioParam` by `applyBgmGainCurve` with the same 0.6 s tail fade). `inferSceneAutoSfx` turns scene `sfx`/`characters[].action`/`on` anchors into timed events under `MIN_SFX_SPACING_SEC = 0.35`, `MAX_SFX_PER_SCENE = 3`, `SFX_PERCEPTUAL_LEAD_SEC = 0.04`. Four buses into one limiter: voice → normalizer (peak ≤ 0.92); BGM → duck curve hard-capped at `BGM_VOICE_CEILING = 0.30` whenever a voice exists; SFX → gain mapped into the 0.60–0.75 band, per-event ducked −3 dB near speech; ambience → `AMBIENCE_BUS_GAIN = 0.6` with `AMBIENCE_SPEECH_DUCK_FACTOR = 0.4`. `mixProjectAudio` takes `bgmMode` — with `'auto'` it resolves the mood through `analyzeBgmForScript` and passes `buildBgmEnergyCurve` as the swell input (defaults `DEFAULT_BGM_VOLUME = 0.20` / sfx 0.65 / ambience `auto` 0.35) — and `mixPuzzleAudio` (bgm 0.20 with voice, 0.28 without; sfx 0.72, no ambience bus). |
| `sfxSynth.ts` (1296 lines) | Deterministic procedural foley. `synthesizeSfx` renders every non-`none` cue (whoosh/swoosh/whip, deep_boom/impact/explosion, pop/click/tick/ding/chime/coin/bell/temple_bell/gong, success/levelup/reveal, riser/heartbeat/sting/scream/glitch/laser/zap/thunder/roar, conch/damru/om/flute, applause, …) into a cached `Float32Array`, soft-clipped with `Math.tanh` and peak-normalized. `triggerSceneSfx` schedules any cue on an arbitrary Web Audio graph. Re-exports `scheduleProceduralBgm` / `scheduleProceduralAmbience` so the mixer keeps one import surface. |
| `bgmSynth.ts` (1495 lines) | Arrangement engine behind `scheduleProceduralBgm(ctx, destination, mood, durationSec)`. One `BgmBlueprint` per non-`none` mood in `BGM_BLUEPRINTS` — a real key, tempo and functional progression instead of a static drone: suspense A minor (tonic MIDI 45) i–v–VI–VII @56 BPM with a 16th-note ostinato and kick on beat 1 only, upbeat C major @118 four-on-the-floor, calm F major 7/9 pad @66 with no drums, lofi E♭ dorian ii7–V7–Imaj7 @82 with 0.16 swing, cinematic A minor i–VI–III–VII @72 with sub-boom and riser at section ends, comic G mixolydian I–IV–V–Isus2 @140 oom-pah walking bass, documentary C major @92 marimba plucks. Chords are `{pc, quality}` steps resolved through `CHORD_QUALITIES` and voiced by nearest-neighbour `voiceLead` (octave × inversion search inside a fixed register); every 8-bar section runs a `density[]` curve that gates layers, sets level (`0.72 + 0.28·density`), sweeps the lowpass and triggers fills, while melodies pick only chord tones from a seeded `hashString` so they stay consonant. Percussion noise layers reuse one seeded 1 s buffer per colour. |
| `bgmSelect.ts` (522 lines) | Deterministic script→mood analyzer (§4.8). `analyzeBgmForScript(scenes, { declaredMood, totalDurationSec, declaredPrior })` extracts 17 features in [0,1] from narration text and scene metadata: eleven lexicon rates (`LEXICON`, English + Devanagari + Roman-Urdu stems) passed through Michaelis–Menten saturation `sat(x, half) = x / (x + half)`, plus structural signals (words/sec pace, sentence brevity, long-form, question and exclamation density), scene-type shares and scripted `scare` beats. Mood = Σ `AFFINITIES[mood][feature] × feature` + type shares + `SETTING_AFFINITY` bias + a 0.26 prior for the mood the script already declared, `clamp01`-normalized and sorted with a fixed `MOOD_TIE_BREAK` order. Returns `{ mood, declared, changed, confidence, energy, features, scores, reasons }` — confidence is the margin over the runner-up, `reasons` name the top three contributing features. Also exports the arrangement input for the mix: `sceneEnergyAt(t, scenes, base)` (base + Σ `TYPE_WEIGHT · exp(-(t − start)/2.5)`) and `buildBgmEnergyCurve(scenes, totalDurationSec, base, rateHz = BGM_ENERGY_RATE_HZ = 20)`. |
| `bgmDuck.ts` (172 lines) | Pure loudness math for the music bus, no audio nodes. `computeBgmGainCurve({ voiceBuffer, totalDurationSec, ceilingGain, duckDb, windowSec, energy, swellDepth })` bins 50 ms voice RMS (`computeRmsWindows`), normalizes it by its own 95th percentile, smooths with a one-pole follower (attack `BGM_ATTACK_SEC = 0.045`, release `BGM_RELEASE_SEC = 0.4`) and emits `g = ceiling · 10^(−BGM_DUCK_DB·v/20) · (1 − depth + depth·energy)` clamped to `[BGM_MIN_GAIN = 0.012, ceiling]`; the curve always spans the full timeline, so music recovers after speech ends. `resolveBgmCeiling(bgmVolume, hasVoice)` applies `BGM_VOICE_CEILING = 0.3` the moment a voiceover exists, and `sampleCurve` is the binary-search lerp shared with `mixer.ts`. |
| `ambience.ts` (116 lines) | Scene-to-bed mapping (no audio nodes). `AMBIENCE_KINDS` (28), `SETTING_AMBIENCE` (every one of the 56 scene settings) and `WEATHER_AMBIENCE` tables — weather overrides setting — `inferSceneAmbience(scene, mode)` and `buildAmbienceSegments(scenes, totalDurationSec, mode)`, which clamps to `[0, total]`, merges adjacent identical kinds, drops sub-10 ms slivers and stretches the last bed to the mix end. |
| `ambienceSynth.ts` (313 lines) | `scheduleProceduralAmbience(ctx, destination, segments, totalDurationSec)`: one 2 s looped noise bed per segment (white/pink/brown per `RECIPES`), filtered, optionally LFO-wobbled, hummed, and punctuated by deterministic chirps spaced at `1 / rateHz`. Segment gains crossfade with `fadeSec = min(0.4, length / 2)`. |
| `noise.ts` (53 lines) | Deterministic noise: `hashString` (FNV-1a), `createNoise(seed)` (LCG), `createNoiseData(seed, length, color)` with pink (3-pole Kellet) and brown (leaky integrator) shaping. Never `Math.random` — that is what keeps a preview mix and an exported mix bit-identical. |
| `voiceEnvelope.ts` (65 lines) | `computeVoiceEnvelope(buffer, rateHz = 60)` → `{ data, rateHz, durationSec }`: per-window RMS across channels, normalized by the 95th-percentile RMS (floor 1e-4), then one symmetric 3-tap smoothing pass (order-independent by design). `sampleVoiceEnvelope(env, t)` linearly interpolates and clamps. Feeds mouth openness in `render/lipSync.ts`; always derived from `voiceBuffer`, never the mixed buffer. |
| `audioPack.ts` (670 lines) | The 3-tier resolver (§4.8). `AUDIO_PACK_SLOTS` = 8 descriptors (3 BGM + 5 SFX) with exact `filename`s; moods without a pack slot (`lofi`, `cinematic`, `comic`, `documentary`) fall through to procedural synth rather than widening the slot table. `resolveSlotAudio` caches hits in `resolvedCache` and de-dupes concurrent loads via `inflightLoads`. IndexedDB `zedking_audio_pack_v1` / store `slots`; MIME/extension validation on upload; `getAudioPackStatus`, `saveCustomAudioSlot`, `clearCustomAudioSlot`, `previewAudioSlot`, `invalidateAudioPackSlotCache`, `clearAudioPackCache`. |
| `lyricAudio.ts` (140 lines) | 30 FPS spectrum extraction. Hann-windowed **Goertzel** over 40 Hz–14 kHz, log-spaced bands (`bandCount = 24` default), window ≤ 1024 samples. Returns one packed `Float32Array` of `totalFrames * bandCount` values normalized to `[0, 1]` — a single transferable buffer instead of thousands of small arrays. `getFrameBands(packed, frameIndex, bandCount)` reads a frame, zero-filling out of range. |
| `geminiTts.ts` (238 lines) | Optional built-in voiceover. `GEMINI_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']`. Groups scene narration into ~1,800-character chunks, calls `generateContent` with `responseModalities: ['AUDIO']`, `speechConfig.prebuiltVoiceConfig.voiceName`, `systemInstruction` for voice direction, forwarded through `/api/proxy` with `x-goog-api-key`. Decodes base64 PCM16 (sample rate parsed from the MIME type), concatenates chunks, and returns an `AudioBuffer` plus a downloadable WAV blob. |
| `audioUtils.ts` (356 lines) | Environment-safe audio primitives: `decodeAudioFile`/`decodeAudioBytes`, `trimDeadAir(buffer, 0.25, 0.015)` (threshold + max-silence arguments), `mixAudioBufferToMono`, `encodePcm16WavBytes` / `encodeMono16kWav(Bytes)` (16 kHz mono, for Whisper), `encodeWavBlob`, `decodePcm16Samples`, `pcm16ToAudioBuffer`, `parseSampleRateFromMime`, `concatenateAudioBuffers`, and the structural `AudioBufferLike` type that lets tests and the worker slice buffers without a real `AudioContext`. |

### 2.8 `src/render/` — the deterministic core

| File | Responsibility |
|------|----------------|
| `director.ts` (2059 lines) | The story renderer. Owns timing constants (`TRANSITION_DURATION_SEC` 0.35, `HOOK_CARD_DURATION_SEC` 2.5, `END_SCREEN_DURATION_SEC` 2.5), easing functions, safe-frame camera helpers, `getCanvasDimensions`, scene lookup (`findActiveSceneAtTime`), retention captions (`getCaptionChunks` / `getActiveCaptionChunk` / `drawStyledSceneCaptions`), per-shot camera transforms (`getShotCameraTransform`), and the entry point `renderFrame(ctx, timeSec, options)` which composes background → procedural world → characters → overlays/captions → transitions → hook/end cards. Palettes now live in `themePalettes.ts` and beat math in `beatTiming.ts`, both re-exported so callers keep one import surface; `RenderFrameOptions` additionally carries `captionEnabled`, `captionColorPreset`, `voiceEnvelope` and `voiceEnvelopeRateHz`. |
| `themePalettes.ts` (115 lines) | `THEME_PALETTES` (the three video-output themes) and `resolveCaptionColors(preset, theme)`, which maps the 7 caption colour presets onto `{ text, active, stroke, accent }`. `theme` reproduces the palette exactly, so the default render is byte-identical to the pre-preset behaviour; the other six are theme-independent. |
| `beatTiming.ts` (114 lines) | `resolveBeatTime` and the word-stem helpers, moved out of `director.ts` so `proceduralCharacters.ts` can anchor impacts to spoken words without importing the whole renderer (and without a cycle). Re-exported from `director.ts` for existing callers such as `audio/mixer.ts`. |
| `lipSync.ts` (121 lines) | `evalMouthShape(t, words, envelope?)` → `{ viseme, openness, isSpeaking }`: word timing picks the viseme, the loudness envelope sets openness, and a floor of 0.06 forces the `rest` shape so silence never leaves the mouth open. ±40 ms smoothstep blends across word boundaries. |
| `motionPhysics.ts` (430 lines) | Closed-form physics, all pure time functions: `evalDampedSpring` (under/critically/over-damped branches, settles to 1, exact at `t ≥ 6`), `evalSquashStretch` (volume-preserving, anticipation → peak at 45% → spring settle, `scaleX * scaleY === 1`), `evalCameraTrauma` (0.5 s quadratic decay, sine/cosine jitter), `classifyWordViseme` (7 visemes over a grapheme-cluster tokenizer), `getActiveSpeechState`, plus the impact primitives `evalBallisticArc`, `evalHitStop`, `evalTumble`, `evalFootPlant`, `evalMomentumLean`, `evalFollowThrough`, `evalAnticipation` and `evalMouthShape`. |
| `proceduralCharacters.ts` (2315 lines) | Offline character animation. `buildCharacterTraits(seed, id)` (deterministic palette/proportions, multi-arm/halo/crown/cape/aura variants), `inferCharacterActing(narration)` (keyword → action/emotion), `resolveSceneCharacters` (scene `characters`/`people` + `cast` merge), `drawProceduralCharacters` (poses, speech bubbles, viseme mouths driven by the live word **and** the loudness envelope). Each character gets one `CharacterMotionState` per frame — lift, lean, squash, tumble, hit-stop local clock, foot plant, secondary lag, elevation — computed from `action`, beat anchors and `timeSec`, passed as an optional trailing argument to the rigs and applied additively so tuning never cliffs. |
| `proceduralWorld.ts` (1650 lines) | Settings and weather backdrops. `inferSceneSetting` / `inferSceneWeather` (from `setting`/`weather` or narration keywords), `drawProceduralWorld` (biome layers, parallax, weather particles, `WHITEBOARD_INK_REVEAL_SEC = 0.7` ink reveal), `drawForegroundParallax` (a third layer drawn *after* characters at 1.4× camera speed for 2.5D depth). Delegates the 40 environment-kit locations to `environmentKit.ts`. |
| `environmentKit.ts` (1900 lines) | The 40 added story locations (kitchen → abyss). Owns `isKitSceneSetting`, `getKitPalette` (dark palettes plus `clean_light` variants derived through `mixHex`), `drawKitWorld` (flat/procedural backdrops built from shared primitives — `ridge`, `skyline`, `waveBand`, `columns`, `interiorShell`, `shelves`, `gridFloor`, `lightCone`, `fogBand`, `smokeColumn`, `stringLights`, `flame`) and `drawKitInkProps` (hand-drawn props for the whiteboard and stickman ink stages, driven by an injected `KitInk` closure so the kit never imports `proceduralWorld.ts`). Every world is a closed-form function of geometry, palette and `timeSec` — no accumulators, no `Math.random`. |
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

`BYOK_STORAGE_KEY = 'opengen_byok_settings_v1'`. `ByokSettings = { geminiApiKey, groqApiKey,
cloudflareAccountId, cloudflareApiToken }`. `loadByokSettings()` returns `{ settings, error }` and
never throws — a corrupt payload yields empty settings plus a message the UI toasts.
`saveByokSettings` trims before writing; `clearByokSettings` removes the key; `countConfiguredKeys`
reports `0–3` for the header badge (Cloudflare counts as one only when both id **and** token exist).

### 2.11 `src/components/`

| File | Responsibility |
|------|----------------|
| `HomeHero.tsx` (~175) | The landing band above the style grid: value headline, one-line pipeline description, flagship/resume CTAs, a `#opengen-looks` jump link, and a purely decorative studio monitor (9:16 frame, scene list, waveform, scrub bar) built from fixed literals so it renders identically on every load. Two columns only from `xl` — at `lg` the mock column is too narrow for the scene rows, so the hero stacks. |
| `HomeStudioPicker.tsx` (~128) | The entry screen (§3.0): `HomeHero` on top, then one card per `VisualStyle` from `styleCatalog.ts`, grouped into core styles and AI-image/legacy presets, each showing the label, what it suits, its implied theme, and a Flagship pill. Picking a card fills Step 1's style/theme and enters the wizard; an unfinished draft is resumed from the hero strip. Puzzle / Quiz and Lyrical Tower are buttons on the same screen. |
| `Step1PromptBrief.tsx` (445) | Step 1 — Understand the prompt. Plain-language explainer of what makes the script work, plus the inputs that shape it: topic, language (English / Hindi / Roman Urdu), aspect ratio, style, theme, BGM mood (`BGM_LABELS`), target length, workflow style. Style/theme labels come from `prompts/styleCatalog.ts`. Compiles nothing on its own; the CTA is "Continue". |
| `Step2PromptCopy.tsx` (145) | Step 2 — Copy the prompt. Renders the compiled Master Prompt with `Copy prompt` / `View prompt`, deep links to ChatGPT / Gemini / Claude, and the sample-script loaders. Clipboard state is intentionally never a gate — it is not observable after a reload. |
| `Step2ScriptWorkspace.tsx` (554) | Step 3 — Script. Paste/parse workspace: tolerant JSON parsing with a Zod error list, voice script extraction with word count and duration estimate, `Append Next Part` multi-part merge, parsed scene cards (narration, visual prompt, voice direction), back/forward navigation. Each card toggles the inline `SceneEditorPanel`; the header row edits `bgmMood` and the end-screen CTA. |
| `SceneEditorPanel.tsx` (~350) | Per-scene editor opened from a scene card in Step 3. Place (`setting` over all 56 `SCENE_SETTINGS`, grouped into originals + `KIT_SCENE_SETTINGS`, with a blank "Auto" that writes `undefined`), weather, shot, camera, transition, sfx, narration, `overlayText`, `bubble2`, and the character slots (id, emotion, action, `stickmanAccessory`, `speechBubble`, add/remove). Every patch writes through `handleScenePatch`, which updates the script **and** the raw JSON textarea together. |
| `Step3VoiceAndSync.tsx` (1014) | Step 4 — Voice. Tabs `upload` \| `gemini_tts`; drag-drop `.mp3`/`.wav`/`.m4a`, decode waveform, trim dead air (`trimDeadAir(buffer, 0.25, 0.015)` then re-export WAV), Gemini model/voice pickers, and the three sync buttons with per-mode status; keyboard `Space` capture drives Tap-to-Sync. Card 3C hosts `BgmModeControl` plus the BGM/SFX balance sliders. |
| `Step4PreviewAndExport.tsx` (1568) | Steps 5 and 6, rendered from **one** branch (`mode: 'look_and_sound' \| 'download'`) so React preserves the canvas, RAF loop, `AudioContext`, mixed buffer and export controller across the step change. Step 5: visual mode `procedural` \| `ai_images`, batched generation with progress, per-scene regenerate and manual upload, image-cache clear, camera mode (`director_cuts` \| `slow_zoom`), acting mode, character seed reroll, caption style/colour presets + on/off, `BgmModeControl` (Auto/Manual + detected-mood readout), ambience mode and volume, custom BGM upload, mix rebuild via `mixProjectAudio` (auto-rebuilt when a mix is missing). Step 6: 1080p/720p export with live fps/ETA and cancel. |
| `BgmModeControl.tsx` (122) | Shared BGM block used by Steps 4 and 5: the `bgmMode` select (Auto from the voice script / Manual), the declared mood select that Auto uses as its prior, and a readout of the mood actually mixed — confidence, whether it disagrees with the script, and the top contributing features from `analyzeBgmForScript`. |
| `StickyPreviewStage.tsx` (15) | Thin wrapper that keeps the 9:16 `PreviewPlayer` pinned beside the step-5 controls (`lg:sticky lg:top-24`); steps 1–4 render a placeholder frame so the layout never jumps. |
| `CaptionStylePicker.tsx` (348) | Caption style grid, on/off segmented control, and the 7 colour-preset chips (each previewing `resolveCaptionColors` against the active theme). |
| `bgmLabels.ts` (25) | `BGM_LABELS: Record<BgmMood, string>` and `BGM_USAGE_NOTES: Record<BgmMood, string>` — one display-name and "where this belongs" source for every BGM select in the app (story, prompt brief, voice, puzzle). |
| `ui/` (Button, Card, Field, Input, Segmented, Pill, SectionHeader + `index.ts`) | The OpenGen primitives the wizard is built from. Each one wraps the vendored shadcn primitive of the same job (`Button` → `shadcn/button`, `Pill` → `shadcn/badge`, `Segmented` → `shadcn/tabs`) and re-skins it with the OpenGen tokens, so call sites keep the same variant/size/`className` API they always had. `Card` is the `panel` glass utility; `Input` still exports `inputClass`/`inputClassSm`/`inputClassMono` so the hand-written field strings share one recipe. Keeps the single-primary-CTA rule honest in `StepActionBar`. |
| `shadcn/` (button, badge, dialog, tabs) | Registry-vendored Radix primitives from `components.json` (`radix-ui` unified package + `class-variance-authority` + `cn`), with `dark:` variants stripped because OpenGen is one fixed dark theme. Never hand-edited — re-run `npx shadcn@latest add <name> --overwrite` and strip `dark:` instead. Only the four components with a live call site are kept. |
| `StepWizardNav.tsx` (128) | Six-step stepper; `isLocked` reflects real prerequisites (including a re-upload reason once the decoded audio is gone) and renders a disabled button with `aria-disabled`, replacing the old "Finish Step 2 first" toasts. |
| `StepActionBar.tsx` (149) | Back / Continue bar with `nextDisabledReason` support. |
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
| `src/index.css` + `src/theme/tokens.test.ts` | **Design tokens.** One fixed dark theme lives in a single `@theme` block — warm-charcoal surfaces (`surface` → `surface-5`) separated by 1px `line`/`line-strong`, `matte` for the preview well, `fg` → `fg-4` text ramp, signal-orange `brand` (`#e0824a`) with `on-brand` for labels, `ok/warn/err/info` for state, and `cat-hook/story/stat/quote` for scene-type hue-as-data. Depth comes from three layers rather than lines alone: translucent `glass`/`glass-strong` surfaces, a `--shadow-card`/`--shadow-raised`/`--shadow-glow` ramp, and a restrained brand glow on primary actions. Radius ramp runs to 24px. A second `@theme inline` block maps shadcn's vocabulary (`background`, `primary`, `muted`, `accent`, `border`, `ring`, …) onto those same tokens, and `tw-animate-css` supplies the Dialog enter/exit keyframes. `@utility` recipes: `eyebrow` and `field` (colour-free, so call-site colours win), `panel` / `panel-solid` (the glass and opaque card surfaces), and `press` (150ms tactile scale on `:active`, collapsed under `prefers-reduced-motion`). A glass card nested inside another glass card drops its own `backdrop-filter` and goes opaque — two backdrop roots read as one flat smear and cost twice. `tokens.test.ts` walks `src/**` + `index.html` and enforces the token set, the glass/shadow/press foundation, the contrast contract (computed inline), and the bans (paper/ink classes, Tailwind palette families, pure white/black fills, v3 `bg-gradient-to`, `dark:`, suppressed focus outlines). `src/components/shadcn/**` is exempt from the class bans because it is registry-managed and speaks shadcn's own vocabulary. Video colours are separate — `src/render/themePalettes.ts` keeps its own hexes and none of the UI hexes may appear there. |
| `wrangler.jsonc` | `name`, `compatibility_date: 2025-04-01`, `pages_build_output_dir: "./dist"`. No bindings, no KV, no D1 — proof of statelessness. |

---

## 3. The Three Studio Modes & Pipelines

`App.tsx` first switches on `view: 'home' | 'studio'`. Home (`HomeStudioPicker.tsx`, led by `HomeHero.tsx`)
is the pre-wizard entry: a value band with the flagship / resume CTAs, then every visual style as a card that
sets Step 1's style and theme and drops you into the wizard. Puzzle and Lyrical Tower are buttons on the same
screen. Inside the studio, `studioMode:
'story' | 'puzzle' | 'lyric'` decides the panel. Only story mode uses the six-step
shell; puzzle and lyric are self-contained single-panel pipelines that bypass the wizard entirely.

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

**Steps 1–2 — `Step1PromptBrief` + `Step2PromptCopy`.** Step 1 explains, in plain language, what the
prompt must contain and collects the few inputs that matter; step 2 renders the compiled prompt for
copying, with deep links into ChatGPT / Gemini / Claude. Splitting the two is deliberate: nobody should
be copying JSON while still deciding what the video is about. Together they are a *prompt compiler*,
not a model caller. Four workflows — step 1 keeps one-shot front and centre and tucks the other three
behind the "More prompt styles" disclosure:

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

**Step 3 — `Step2ScriptWorkspace`.** Paste the JSON. `stripJsonFencesAndNoise` recovers JSON from
markdown fences and surrounding prose; `parseMasterScript` validates against `MasterScriptSchema` and
renders Zod errors as a readable list. `Append Next Part` (`appendScriptPart`) merges part 2+ into
part 1: scenes are concatenated, renumbered, and `part`/`parts` reconciled — this is the only
supported multi-part path. The same screen extracts the clean voice script (`extractVoiceScript`),
with word count and an ~150 WPM duration estimate, for recording or TTS.

**Step 4 — `Step3VoiceAndSync`.** Two ingestion paths: upload `.mp3`/`.wav`/`.m4a` (optionally trim
dead air) or synthesize with Gemini TTS (`gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts`, voice
picker, voice direction taken from `script.voiceDirection`). Then pick a sync mode:

1. **Groq Whisper** (`whisper-large-v3-turbo`) — most accurate; needs a Groq key.
2. **Offline Smart Word-Ratio** — zero keys; punctuation-weighted proportional distribution.
3. **Interactive Tap-to-Sync** — zero keys; press `Space` as each scene starts; words are
   interpolated inside each tapped window. Best determinism guarantee when the voiceover is uneven.

Output is `SyncedScene[]` + `SyncMode`, stored in `App.tsx`. The decoded voice buffer is also the
source for `computeVoiceEnvelope`, which feeds mouth openness at render time.

**Steps 5–6 — `Step4PreviewAndExport` (`mode: 'look_and_sound' | 'download'`).** One component renders
both steps from a single branch, so React preserves the canvas, RAF loop, `AudioContext`, mixed buffer
and export controller when the step changes. Step 5: choose `procedural` (zero keys, canvas-animated
characters and worlds, lip sync from word timings plus the voice loudness envelope) or `ai_images`
(Cloudflare Workers AI, batches of 4, cache-first, manual upload/regenerate per scene); pick camera
mode, acting mode, character seed, caption style/colour preset and end-screen CTA; pick BGM
Auto/Manual and volumes (ambience, SFX); rebuild the mix (`mixProjectAudio`) and scrub the sticky 9:16 preview.
Step 6: export 1080p or 720p. Export duration is
`computeTotalExportDurationSec` = max(voice duration, last scene end) `+ 2.5 s` when the end screen is
enabled; missing audio is padded with silence, never truncated.

**Step ↔ file.** Component filenames kept their original numbering, so the mapping is
1 → `Step1PromptBrief`, 2 → `Step2PromptCopy`, 3 → `Step2ScriptWorkspace`, 4 → `Step3VoiceAndSync`,
5 and 6 → `Step4PreviewAndExport`.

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
the end card. Puzzle BGM stays a manual mood pick (there is no narration to analyze) and is ducked and
ceiling-capped only if a voiceover exists.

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
or `at: <seconds>`. `resolveBeatTime` (`src/render/beatTiming.ts`, re-exported from `director.ts`) resolves them in this order:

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

### 4.6 Lip sync — word timing plus a loudness envelope

Deterministic, no ML, no phoneme dictionary. Letters are stripped to `[a-z\u0900-\u097f]` (Devanagari
included); grapheme clusters are tokenized first (`sh`, `ch`, `th`, `ph`, `wh`, `ng`, `oo`, `ee`, `ou`,
`ea`, `ai`) so a two-letter sound does not flicker through two shapes. The intra-word progress selects
a character index (`floor(p * length)`, clamped), which maps to one of seven visemes:

| Viseme | Trigger |
|---|---|
| `closed_mbp` | `m`, `b`, `p` |
| `round_ou` | `o`, `u`, `w` |
| `wide_a` | `a` |
| `spread_ei` | `e`, `i`, `y` |
| `dental_fv` | `f`, `v` and the `th`/`ph` clusters |
| `alveolar_tdnl` | `t`, `d`, `n`, `l` and the `sh`/`ch`/`ng` clusters |
| `rest` | everything else (and any empty/non-finite input) |

`getActiveSpeechState(words, timeSec)` finds the containing `TimedWord`, derives `progress` over a
floor of 0.03 s, and returns `{ word, viseme, progress }` — which also drives speech-bubble timing.

Shape alone is not lip sync, so amplitude is layered on top. `computeVoiceEnvelope(voiceBuffer, 60)`
samples 60 Hz RMS windows, normalized by the 95th percentile and smoothed once with a **symmetric**
3-tap kernel (a one-pole attack/release filter would be order-dependent, and preview/export would
diverge). `evalMouthShape(t, words, envelope?)` combines them into `{ viseme, openness, isSpeaking }`:
`openness` is the clamped envelope, anything below `0.06` forces `rest` and stops speaking — so a
silence inside a held word closes the mouth instead of leaving it frozen mid-vowel. ±40 ms smoothstep
blends across word boundaries. `drawMouthByViseme` scales vertical radii by `0.35 + 0.65 * openness`
(default openness `1`, i.e. the pre-envelope behaviour). The envelope comes from `voiceBuffer`, never
from the mixed buffer, and is copied then transferred to the worker exactly like `packedBands`.

### 4.7 Retention captions

`getCaptionChunks(words, chunkSize = 3)` splits into 2–4 word chunks and specifically avoids a
1-word orphan tail: 4 remaining words with a target of 3 become `2 + 2`, not `3 + 1`.
`getActiveCaptionChunk` returns the chunk plus the active word index, so captions can highlight
karaoke-style without re-chunking per frame.

Colour is not baked into the style renderers. `drawStyledSceneCaptions` asks
`resolveCaptionColors(captionColorPreset, theme)` for `{ text, active, stroke, accent }` and every
literal in `captionRenderer.ts` reads from it, so the seven presets (`theme`, `ink_on_paper`,
`paper_on_ink`, `vermilion_pop`, `highlighter`, `blueprint`, `mono_white`) apply to all styles.
`theme` returns the palette's own caption colours — byte-identical to the pre-preset renderer — and the
comic burst maps badge to `text` and inactive words to `stroke` so no preset can produce light-on-light
text. `captionEnabled: false` returns before drawing anything; the `karaoke_pill` scrim stays black
because it is a legibility device, not a colour choice. Both settings travel with `RenderFrameOptions`
into the export payload, so a caption change cannot make preview and MP4 disagree.

### 4.8 The 3-tier audio chain and the four mix buses — `audioPack.ts` / `mixer.ts`

Every BGM/SFX request resolves through the same order, once, and is then cached:

```
1. IndexedDB  zedking_audio_pack_v1 / store "slots"   (user upload via Sound Pack modal)
        │ miss / unavailable
        ▼
2. public/audio/<slot>.mp3                            (optional CC0 pack, exact filenames)
        │ 404 / undecodable
        ▼
3. src/audio/{sfx,bgm,ambience}Synth.ts                  (procedural, always succeeds)
```

Slots are exactly 8: `bgm-suspense`, `bgm-upbeat`, `bgm-calm`, `sfx-deep_boom`, `sfx-whoosh`,
`sfx-pop`, `sfx-ding`, `sfx-tick`. `resolveSlotAudio` memoizes hits in `resolvedCache` and shares
in-flight promises via `inflightLoads`, so 30 scenes requesting the same boom cause **one** decode.
Tier 1 and 2 failures are caught and fall through by design (the MP3 is optional); tier 3 is the
guarantee. `playSfxWithFallback` and `preloadOptionalSfxMap` are the only call sites the mixer needs,
which is why swapping in real CC0 audio requires zero mixer changes.

`null` returns are meaningful and must be preserved: `loadOptionalBgmBuffer(ctx, 'none')` returns
`null` to mean "no BGM", which the mixer distinguishes from "synth it" via the `bgmMood` value. Moods
with no pack slot (`lofi`, `cinematic`, `comic`, `documentary`) are skipped by name before the lookup,
so the slot table stays at exactly 8 and the Sound Pack badge keeps meaning what it says.

Beside the pack chain, the mix itself is four buses into one limiter:

- **Voice** — normalized, never ducked.
- **BGM** — `scheduleProceduralBgm` runs an arrangement, not a beep loop: one `BgmBlueprint`
  per mood fixes key, BPM, a functional progression, an 8-bar density curve, drum pattern and
  register, with voice-led chord voicings and chord-tone-only melodies. Which mood plays is
  decided by `bgmSelect.analyzeBgmForScript` when the mix setting is `bgmMode: 'auto'`.
- **SFX** — beat-snapped foley events.
- **Ambience** — `buildAmbienceSegments` turns scenes into merged, gapless beds (16 kinds; weather
  overrides setting), and `scheduleProceduralAmbience` crossfades them at 0.4 s boundaries.

Music and ambience are ducked differently. Ambience still uses `scheduleDuckedGain` on the binary
speech envelope (bus gain 0.6 × default 0.35, duck factor 0.4). BGM uses `bgmDuck.computeBgmGainCurve`:
the voice's own 50 ms RMS, normalized by its 95th percentile and smoothed with a fast-attack /
slow-release follower, attenuates the music by up to `BGM_DUCK_DB = 9.5` dB in proportion to how loud
the narrator actually is, and the bus ceiling is capped at 0.30 the moment a voiceover exists — so music
is a bed under speech by construction, not by whoever last moved a slider. Swelling between words comes
from the `bgmSelect` energy curve rather than a second scheduler. Four buses pumping one limiter is the
fastest way to make a mix sound broken, which is why none of them ramps exponentially to zero. All noise beds
come from `createNoiseData(hashString(kind), …)`; `Math.random()` in an audio scheduler would make the
preview mix and the exported mix differ.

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

29 Vitest files / **293 tests**, all DOM-free (no jsdom, no browser bridge):

| Suite | Covers |
|---|---|
| `src/utils/scriptParser.test.ts` (10) | fence stripping, error formatting, multi-part append, voice extraction |
| `src/utils/projectStorage.test.ts` (15) | draft v1→v2 step remap, clamp 1–6, tolerant normalizers, legacy key fallback |
| `src/utils/lyricParser.test.ts` (25) | `.xx`/`.xxx`/whole-second stamps, fallback distribution, LRC round-trip |
| `src/store/settings.test.ts` (4) | `opengen_*` read/write, legacy migration, corrupt-entry recovery, clear |
| `src/prompts/puzzleTemplates.test.ts` (6) | 5-format pack generation, timeline math, SFX events, lenient JSON parsing |
| `src/prompts/romanUrdu.test.ts` (3) | language canonicalization + Roman Urdu prompt rules |
| `src/prompts/styleCatalog.test.ts` (4) | every style has card copy + a valid theme, every theme is labelled, groups partition the styles with no repeats or omissions, one flagship |
| `src/render/goldenFrames.test.ts` (5) | **determinism contract**: identical op logs, seek invariance, export-order invariance |
| `src/render/director.test.ts` (10) | camera clamps, beat resolution, caption chunking, scene lookup, duration |
| `src/render/procedural.test.ts` (15) | springs/squash/trauma/visemes, trait determinism, prompt builders, DOM purity of every render module |
| `src/render/proceduralEnvironments.test.ts` (10) | all 56 canonical settings and the kit aliases, settings/weather inference, every expanded backdrop across 8 styles × 4 ratios, determinism, DOM purity, prompt coverage |
| `src/render/stickman.test.ts` (7) | emotion × action × theme × aspect coverage, accessories, settings, source purity incl. comments |
| `src/render/motionPhysics.test.ts` (15) | ballistic arcs, hit stop, tumble restitution, foot plant, momentum lean, follow-through, anticipation |
| `src/render/lipSync.test.ts` (10) | amplitude gating inside word windows, boundary continuity, seek invariance, viseme table |
| `src/render/captionRenderer.test.ts` (5) | style layouts, active-word highlight, colour routing |
| `src/render/themePalettes.test.ts` (9) | `theme` preset palette parity, 4 valid colours per preset, caption/audio-mix normalizers |
| `src/render/lyricRenderer.test.ts` (11) | band extraction and lyric frame rendering |
| `src/render/exportUtils.test.ts` (4) | planar chunking, frame math, metrics |
| `src/audio/aligner.test.ts` (5) | monotonic fuzzy alignment, offline ratio, tap sync |
| `src/audio/audio.test.ts` (11) | auto-SFX inference, spacing/cap limits, deterministic synthesis |
| `src/audio/audioPack.test.ts` (6) | 3-tier resolution with a fake IndexedDB factory; exactly 8 slots |
| `src/audio/audioUtils.test.ts` (4) | WAV header/16 kHz mono encoding, PCM16 decode |
| `src/audio/bgmSynth.test.ts` (15) | every mood schedules in-bounds against a stub context, determinism, distinct pattern per mood, harmony motion (≥4 pitch classes) and register bounds, ambience crossfades |
| `src/audio/bgmSelect.test.ts` (31) | per-mood script detection cases (including the 8 added moods), feature bounds, deterministic reruns, tie-break order, declared-prior behaviour, energy curve sampling, every environment-kit setting biases |
| `src/audio/bgmDuck.test.ts` (14) | dB duck math, voice ceiling cap, silence stays at ceiling, fast attack vs slow release, full-timeline coverage, empty-ceiling edge |
| `src/audio/ambience.test.ts` (14) | setting/weather coverage (including the 40 kit locations), mode behaviour, segment merge and gapless coverage, recipe scheduling bounds |
| `src/audio/voiceEnvelope.test.ts` (6) | silence → zeros, full-scale sine → ~1, determinism, interpolation, order-independent smoothing |
| `src/visuals/imageFetcher.test.ts` (5) | cache-key determinism, styled prompt, response parsing |
| `src/theme/tokens.test.ts` (14) | semantic token set (hex-only) with exactly one `@theme` + one `@theme inline` block, glass surfaces still alpha, the radius ramp (≥8 steps, ≤24px, small end ≤8px), no paper/ink classes, no Tailwind palette families / pure white-black fills / v3 `bg-gradient-to`, one fixed dark theme with no `dark:`/`prefers-color-scheme`, no suppressed focus outlines, the `press` + `prefers-reduced-motion` + `tw-animate-css` motion foundation, the computed contrast contract, UI hexes kept out of `src/render/**`, every `grid` carrying an explicit base `grid-cols-*`, the phone touch-target floors (`@media (width < 640px)` + `max-sm:min-h-*`), the `aria-hidden` home-hero mock, and the rail gutter staying conditional on `railShown`. Class bans skip `src/components/shadcn/**` |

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
7. **Did you touch UI styling?** Use the semantic tokens only (`surface*`, `line*`, `fg*`, `brand`,
   `ok/warn/err/info`, `cat-*`) — no Tailwind palette families, no `dark:` variants, no
   `text-white`/`bg-black` fills. Depth comes from the shared recipes, not from one-off classes:
   `panel` for a page surface, `panel-solid` for a dense tool surface, `press` on anything clickable,
   `bg-linear-to-*` (never the v3 `bg-gradient-to`) for the few gradient fills, and the
   `--shadow-card/raised/glow` ramp through `shadow-card|raised|glow`. Labels on brand/err fills use
   `text-on-brand`, `rounded-full` is reserved for real circles, and colours for the *video* stay in
   `src/render/themePalettes.ts`. `src/theme/tokens.test.ts` fails the build if you drift.
8. **Did you add layout?** Mobile-first: every `grid` gets an explicit `grid-cols-1` base (an implicit
   track sizes to `min-width: auto` and pushes the document sideways), header rows wrap instead of
   forcing a wide parent, and phone-only sizing goes through `max-sm:` utilities or the
   `@media (width < 640px)` floor in `src/index.css` (40px text/select controls, 24px slider strip).
   The rail is `lg:block`; below `lg` the same steps render as the scrollable bar in the chrome header.
   Only the story studio renders the rail, so only that view gives it room: `main` takes
   `lg:ml-[232px]` behind the fixed `aside`, and an inner `mx-auto max-w-[1100px]` column centres itself in
   whatever width is left. Home, puzzle and lyric skip the margin entirely, so no phantom gutter appears.
   Icon-only controls must keep an `aria-label`.
9. **Did you touch the chrome header?** It is a sticky `h-14` glass bar (`bg-glass backdrop-blur-xl`)
   holding the logo, a Radix `Tabs` studio switcher, and the New Project / Sound Pack / API Keys
   actions; the fixed rail hangs off it at `top-14`, so changing the header height means changing the
   rail offset with it. On the home view the switcher carries `value=""`, which is why no tab reads as
   active there.
10. **Run** `npm run typecheck`, `npm test`, `npm run build`.
11. **Update this document** if you changed a path, constant, storage key or invariant.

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
| `opengen_byok_settings_v1` | `localStorage` | `{ geminiApiKey, groqApiKey, cloudflareAccountId, cloudflareApiToken }` |
| `zedking_byok_settings_v1` | `localStorage` | read-only legacy fallback; on a hit the value is rewritten under the `opengen_` key and the legacy key is removed on clear |
| `opengen_project_draft_v1` | `localStorage` | `PROJECT_DRAFT_VERSION` 2: `{ version, savedAt, activeStep (1–6), rawJson, script, promptState, captionSettings, audioMix, syncedScenes, syncMode, audioFileName }` |
| `zedking_project_draft_v1` | `localStorage` | legacy v1 draft; `migrateDraft` remaps `activeStep` 1→1, 2→3, 3→4, 4→5 and seeds the caption/ambience defaults |
| `zedking_visual_cache_v1` / store `images` | IndexedDB | generated scene image blobs, keyed by FNV-1a of model+ratio+prompt — name kept deliberately; renaming would orphan every cached image |
| `zedking_audio_pack_v1` / store `slots` | IndexedDB | 8 custom BGM/SFX blobs (+ filename, updatedAt) — same reason; migrate by copy only, never by rename |

`syncedScenes` are plain numbers and therefore persist, while a decoded `AudioBuffer` cannot be put in
`localStorage`. Boot therefore clamps to Voice (`syncedScenes ? 4 : 3` when a script exists), and
`resolveStepAdvance` refuses to leave Step 4 when timings are present but `audioDurationSec` is not, so
the user is asked to re-attach the voiceover instead of landing on the audio-less Look & sound panel.
`StepWizardNav` gets the same fact as `hasVoice` (from `audioBuffer` in `App.tsx`), so Steps 5–6 stay
locked with a re-upload reason until the track is back.

### Appendix B — Glossary

- **Master Script JSON** — the validated `MasterScript` document that drives story mode.
- **SyncedScene** — a scene plus absolute `startSec`/`endSec` and word timestamps; the only shape the
  renderer and mixer consume.
- **`on` anchor** — a word-level timing cue (`"on": "crash"`) resolved by `resolveBeatTime`.
- **BYOK** — bring your own key; keys live in the user's browser and travel only via `/api/proxy`.
- **Procedural** — rendered from code (canvas shapes, synthesized audio) with no external asset.
- **Packed bands** — the single `Float32Array` holding `frames × 24` spectrum values at 30 FPS.
- **Safe frame** — the pan limit `0.5 * (1 - 1/zoom)` that keeps zoomed footage edge-clean.
