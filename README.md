# Zed-King Studio — Browser AI Video Maker

A 100% browser-based AI video creator built with **Vite + React + TypeScript + Tailwind CSS**, **Cloudflare Pages Functions** (stateless BYOK CORS proxy), and **Mediabunny WebCodecs** (`OffscreenCanvas` Web Worker MP4 export with disk streaming).

## Features

1. **Viral Master Prompt Builder** — Generates schema-locked prompts enforcing a 3-second hook, 25–35 scenes, and clean spoken narration.
2. **Tolerant Script Parser & Voice Script Extractor** — Strips markdown fences/prose, merges multi-part JSON (`Append Next Part`), and extracts clean voiceover scripts with word count and ~150 WPM duration estimates.
3. **Voiceover Ingestion & 3-Mode Alignment** — Upload `.mp3`/`.wav`/`.m4a` (with optional dead-air trimming) or synthesize via Gemini TTS (`gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts`), then align via **Groq Whisper** (`whisper-large-v3-turbo`), **Offline Word-Ratio**, or **Interactive Space-bar Tap-to-Sync**.
4. **Parallel Scene Visuals, Procedural Animation & OfflineAudioContext Mix** — Generates visuals via Cloudflare Workers AI or runs 100% offline with 8 procedural styles (`whiteboard_sketch`, `stick_figure`, `neon_cyber`, `comic`, `horror`, `flat_vector`, `paper_cutout`, `story_ai`), speech bubbles, Director Camera framing, and speech-ducked BGM + SFX (`deep_boom`, `whoosh`, `pop`, `ding`, `tick`).
5. **100% Zero-API Viral Puzzle / Quiz Studio** — Built-in 5-round generator for `emoji_maths`, `odd_one_out`, `number_sequence`, and `trivia_mcq` with configurable 3s–10s countdown ring, Answer Reveal vs Comment-Answer CTA modes, deterministic confetti, and tick-tock/ding audio mix (zero voiceover required).
6. **Hardware-Accelerated Web Worker MP4 Export** — Renders 30 FPS frames on `OffscreenCanvas`, encodes H.264 + AAC/Opus via `mediabunny` (`CanvasSource` + `AudioSampleSource`), and streams directly to disk via `showSaveFilePicker()` + `StreamTarget` (with `BufferTarget` download fallback).

---

## Architecture & Technical Handoff

For the internal design — the pieces you need before changing code — see **[ARCHITECTURE.md](./ARCHITECTURE.md)**. It is written for both new developers and LLM assistants, and covers:

- **System architecture & key invariants** — the 100% client-side React + TypeScript + Vite studio, the deterministic 30 FPS `OffscreenCanvas` + WebCodecs export graph (`mediabunny` `CanvasSource`, `AudioSampleSource`, `StreamTarget` / `BufferTarget`) inside `src/render/exportWorker.ts`, the zero-DOM rendering rule, Zod-first schemas, closed-form physics, browser-local persistence, and the stateless allowlisted proxy.
- **Repository & module map** — a file-by-file responsibility table for `functions/api/`, `public/`, `src/types/`, `src/prompts/`, `src/utils/`, `src/audio/`, `src/render/`, `src/visuals/`, `src/store/`, `src/components/`, and the root build config.
- **The three studio pipelines** — Story / Explainer (4 steps, 8 core styles + presets, 4 aspect ratios, 3 languages, one-shot vs. 3-step director chat, multi-part merge), Viral Puzzle / Quiz (zero-API 5-round generator, reveal modes, `explain` footers), and Lyrical Tower (LRC parsing, Space-bar tap-to-sync, 24-band Goertzel spectrum, kinetic towers).
- **Core mechanics & audio resolution** — word-anchored beat scheduling, safe-frame camera math, analytical springs and squash/stretch, camera trauma, viseme lip-sync, and the 3-tier audio chain (`IndexedDB` → `public/audio/*.mp3` → procedural synth).
- **Verification & deployment** — `npm run typecheck`, `npm test`, `npm run build`, and the $0 Cloudflare Pages setup.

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

By default, all BGM and SFX are synthesized 100% offline in the browser via Web Audio (`src/audio/sfxSynth.ts`) with zero external downloads. To override any track with real royalty-free (CC0) MP3 files, place files in `public/audio/` using these exact filenames:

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
