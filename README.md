# OpenGen — Browser AI Video Maker

A 100% browser-based AI video creator built with **Vite + React + TypeScript + Tailwind CSS**, **Cloudflare Pages Functions** (stateless BYOK CORS proxy), and **Mediabunny WebCodecs** (`OffscreenCanvas` Web Worker MP4 export with disk streaming).

## Features

1. **Viral Master Prompt Builder** — Generates schema-locked prompts enforcing a 3-second hook, 25–35 scenes, and clean spoken narration.
2. **Tolerant Script Parser & Voice Script Extractor** — Strips markdown fences/prose, merges multi-part JSON (`Append Next Part`), and extracts clean voiceover scripts with word count and ~150 WPM duration estimates.
3. **Voiceover Ingestion & 3-Mode Alignment** — Upload `.mp3`/`.wav`/`.m4a` (with optional dead-air trimming) or synthesize via Gemini TTS (`gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts`), then align via **Groq Whisper** (`whisper-large-v3-turbo`), **Offline Word-Ratio**, or **Interactive Space-bar Tap-to-Sync**.
4. **Parallel Scene Visuals, Procedural Animation & OfflineAudioContext Mix** — Generates visuals via Cloudflare Workers AI or runs 100% offline with 8 procedural styles (`whiteboard_sketch`, `stick_figure`, `neon_cyber`, `comic`, `horror`, `flat_vector`, `paper_cutout`, `story_ai`), speech bubbles, Director Camera framing, closed-form character physics, word-timing + loudness-envelope lip sync, and a four-bus mix (voice, script-detected arranged BGM, beat-snapped SFX, scene-derived ambience beds) with loudness-following ducking through the limiter.
5. **100% Zero-API Viral Puzzle / Quiz Studio** — Built-in 5-round generator for `emoji_maths`, `odd_one_out`, `number_sequence`, and `trivia_mcq` with configurable 3s–10s countdown ring, Answer Reveal vs Comment-Answer CTA modes, deterministic confetti, and tick-tock/ding audio mix (zero voiceover required).
6. **Hardware-Accelerated Web Worker MP4 Export** — Renders 30 FPS frames on `OffscreenCanvas`, encodes H.264 + AAC/Opus via `mediabunny` (`CanvasSource` + `AudioSampleSource`), and streams directly to disk via `showSaveFilePicker()` + `StreamTarget` (with `BufferTarget` download fallback).

---

## Architecture & Technical Handoff

For the internal design — the pieces you need before changing code — see **[ARCHITECTURE.md](./ARCHITECTURE.md)**. It is written for both new developers and LLM assistants, and covers:

- **System architecture & key invariants** — the 100% client-side React + TypeScript + Vite studio, the deterministic 30 FPS `OffscreenCanvas` + WebCodecs export graph (`mediabunny` `CanvasSource`, `AudioSampleSource`, `StreamTarget` / `BufferTarget`) inside `src/render/exportWorker.ts`, the zero-DOM rendering rule, Zod-first schemas, closed-form physics, browser-local persistence, and the stateless allowlisted proxy.
- **Repository & module map** — a file-by-file responsibility table for `functions/api/`, `public/`, `src/types/`, `src/prompts/`, `src/utils/`, `src/audio/`, `src/render/`, `src/visuals/`, `src/store/`, `src/components/`, and the root build config.
- **The three studio pipelines** — Story / Explainer (6 steps, 8 core styles + presets, 4 aspect ratios, 3 languages, one-shot vs. 3-step director chat, multi-part merge), Viral Puzzle / Quiz (zero-API 5-round generator, reveal modes, `explain` footers), and Lyrical Tower (LRC parsing, Space-bar tap-to-sync, 24-band Goertzel spectrum, kinetic towers).
- **Core mechanics & audio resolution** — word-anchored beat scheduling, safe-frame camera math, analytical springs and squash/stretch, camera trauma, viseme lip-sync, and the 3-tier audio chain (`IndexedDB` → `public/audio/*.mp3` → procedural synth).
- **Verification & deployment** — `npm run typecheck`, `npm test`, `npm run build`, and the $0 Cloudflare Pages setup.

---

## Story Studio Workflow

The wizard is deliberately linear — one job per step, and a step stays locked until its prerequisite
exists (the reason shows on the disabled stepper button instead of a toast):

OpenGen opens on a **style picker** first: every visual type is its own card — what it looks like, what
it suits best, and the output theme it implies. Picking one fills Step 1's style and theme and starts the
wizard in that look (Puzzle / Quiz and Lyrical Tower are one click away on the same screen). If a draft is
already in progress, the picker shows a Resume card and asks before clearing anything.

| Step | What you do | Gate to continue |
| --- | --- | --- |
| 1. Understand the prompt | Pick topic, language, aspect ratio, style and length; read what makes a viral script. | none |
| 2. Copy the prompt | Copy the generated Master Prompt, or open ChatGPT / Gemini / Claude with it. | none |
| 3. Script | Paste the JSON (or `Load example` / upload `.json`), review scene cards and the voice script. | valid `MasterScript` |
| 4. Voice | Upload or synthesize the voiceover, then word-sync (Groq Whisper, Offline Word-Ratio, or Tap-to-Sync). | audio decoded |
| 5. Look & sound | Visual style, characters, acting, camera, captions, BGM, ambience — with a sticky 9:16 preview. | none |
| 6. Download | Quality, mix rebuild, MP4 export progress and result. | none |

Step 5 carries the sound and subtitle controls: caption style plus an On/Off switch and seven colour
presets (`theme`, `ink_on_paper`, `paper_on_ink`, `vermilion_pop`, `highlighter`, `blueprint`,
`mono_white`), 7 BGM moods (`suspense`, `upbeat`, `calm`, `lofi`, `cinematic`, `comic`, `documentary`,
plus `none`), and scene ambience in `off` / `on` / `auto`, where `auto` infers one of 16 beds (`rain`,
`city`, `forest_birds`, `market`, …) from each scene's setting and weather.

BGM defaults to **Auto**. `src/audio/bgmSelect.ts` reads the voice script — lexicon rates pushed
through a saturating curve, plus narration pace, sentence length, questions, scene types and settings —
scores all seven moods and picks one, using the mood written into the script only as a prior and showing
its confidence and evidence in the panel; **Manual** pins a mood yourself. Each mood is a real
arrangement (key, tempo, functional chord progression, 8-bar density curve, genre-correct drums) rather
than a looping drone (`src/audio/bgmSynth.ts`). The music is a bed by construction:
`src/audio/bgmDuck.ts` measures the voiceover's own loudness in 50 ms windows and pulls the music down by
up to 9.5 dB with a fast attack and a slow release, and any voiceover caps the music bus at 0.30 no matter
what the slider says.

Everything is stateless per frame: the same `renderFrame` inputs drive the preview and the export
worker, so a scrubbed frame and the corresponding MP4 frame are pixel-identical
(`src/render/goldenFrames.test.ts` enforces seek- and order-invariance).

### Where your data lives

| Data | Location |
| --- | --- |
| API keys | `localStorage` `opengen_byok_settings_v1` |
| Draft (script, sync state, step, captions, audio mix) | `localStorage` `opengen_project_draft_v1` (v2 shape; v1 drafts migrate on load) |
| Generated scene images | IndexedDB `zedking_visual_cache_v1` |
| Custom BGM/SFX slots | IndexedDB `zedking_audio_pack_v1` |
| Exported MP4 | Your disk, via `showSaveFilePicker()` (falls back to a normal browser download) |

The IndexedDB names keep the legacy `zedking_` prefix on purpose — renaming a database would drop
cached images and uploaded sound packs, so they migrate by copy instead. Nothing is uploaded to a
server; the Cloudflare Pages Function only forwards your key to the provider you chose.

Scene timings are plain numbers so they survive a reload; a decoded voiceover is not, so the studio
resumes on the **Voice** step and asks you to re-attach the audio before preview and export.

---

## Local Development

```bash
npm install
npm run dev
```

`vite.config.ts` mounts a local `/api/proxy` dev middleware mirroring `functions/api/proxy.ts`, so BYOK API requests work out of the box without CORS errors.

### Verification Commands

```bash
npx tsc --noEmit
npm run typecheck
npm test
npm run build
```

---

## Deploying to Cloudflare Pages

The repository includes `wrangler.jsonc` (`pages_build_output_dir: "./dist"`), `public/_routes.json` (`include: ["/api/*"]` so static assets are served free without invoking Functions), and `functions/api/proxy.ts`.

### Option A: GitHub Integration (Recommended)
1. Push this repository to GitHub.
2. In the **Cloudflare Dashboard**, go to **Workers & Pages → Create → Pages → Connect to Git**.
3. Configure build settings:
   - **Framework preset**: `Vite` (or `None`)
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Deploy. Cloudflare Pages automatically compiles `functions/api/proxy.ts` and routes `/api/proxy` to it.

### Option B: Wrangler CLI
```bash
npm run build
npx wrangler pages deploy dist
```

---

## Free BYOK API Key Setup

All API keys are stored **exclusively in browser `localStorage`** inside the app's **API Keys** modal and forwarded per-request through `/api/proxy` only to allowlisted hosts (`api.groq.com`, `generativelanguage.googleapis.com`, `api.cloudflare.com`).

- **Gemini API Key (Optional Built-in TTS)**: Create a key in [Google AI Studio](https://aistudio.google.com/) for `gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts` (not needed if uploading your own recorded/external `.mp3`/`.wav`/`.m4a`).
- **Groq API Key (Optional Auto Word-Sync)**: Create a free key in the [Groq Console](https://console.groq.com/) for `whisper-large-v3-turbo` word timestamps (Offline Word-Ratio and Tap-to-Sync work with zero keys).
- **Cloudflare Workers AI (Optional Image Generation)**: Copy your **Account ID** and create a **Workers AI API Token** in the [Cloudflare Dashboard](https://dash.cloudflare.com/) for `@cf/black-forest-labs/flux-1-schnell` / `flux-2-klein-4b` (manual uploads and procedural canvas backdrops work with zero keys).

---

## Optional Real CC0 MP3 Audio Pack (`public/audio/`)

By default, all BGM, ambience and SFX are synthesized 100% offline in the browser via Web Audio (`src/audio/bgmSynth.ts`, `src/audio/ambienceSynth.ts`, `src/audio/sfxSynth.ts`) with zero external downloads. To override any track with real royalty-free (CC0) MP3 files, place files in `public/audio/` using these exact filenames:

- Background Music (looped):
  - `public/audio/bgm-suspense.mp3`
  - `public/audio/bgm-upbeat.mp3`
  - `public/audio/bgm-calm.mp3`
- Sound Effects:
  - `public/audio/sfx-deep_boom.mp3`
  - `public/audio/sfx-whoosh.mp3`
  - `public/audio/sfx-pop.mp3`
  - `public/audio/sfx-ding.mp3`
  - `public/audio/sfx-tick.mp3`

Missing files silently fall back to the built-in Web Audio synthesizer with zero errors.
