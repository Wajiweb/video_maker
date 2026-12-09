# Project Rules: Browser AI Video Maker (OpenGen)

## Core Architecture
- Stack: Vite + React + TypeScript (5.7+) + Tailwind CSS.
- Deployment target: Cloudflare Pages with Cloudflare Pages Functions (`functions/api/proxy.ts`) for CORS-free BYOK API calls.
- Privacy/BYOK: Store all user API keys exclusively in browser `localStorage`. Never persist keys or media on a server.
- Video Encoding: MUST use `mediabunny` (`Output`, `Mp4OutputFormat`, `CanvasSource`, `AudioSampleSource` / `AudioBufferSource`, `StreamTarget` / `BufferTarget`) backed by browser WebCodecs. Inside the export Web Worker, build `AudioSample` frames from transferred PCM `Float32Array` chunks mixed via `OfflineAudioContext` on the main thread and feed them to `AudioSampleSource`. NEVER install or use `ffmpeg.wasm` or `MediaRecorder`.
- Performance: Render frames on `OffscreenCanvas` inside a Web Worker (30 FPS, 1080p/720p) and stream MP4 chunks to disk via `showSaveFilePicker()` + `StreamTarget` with `BufferTarget` fallback.

## External AI APIs (BYOK)
- Voiceover (Primary): User uploads `.mp3`, `.wav`, or `.m4a` recorded/generated from the extracted Voice Script.
- Voiceover (Optional Built-in): Gemini API `gemini-3.8-flash-tts` or `gemini-3.8-flash-lite-tts`.
- Word-Level Alignment: Groq API `whisper-large-v3-turbo` (with 100% offline word-ratio fallback and manual Space-bar tap-to-sync).
- Scene Visuals: Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell` or `@cf/black-forest-labs/flux-2-klein-4b`), generated in parallel batches of 4-5.

## Master Script JSON Schema
```json
{
  "title": "string",
  "aspectRatio": "9:16" | "16:9" | "1:1",
  "style": "story_ai" | "flat_vector" | "comic" | "horror",
  "theme": "dark_gold" | "neon" | "clean_light",
  "bgmMood": "suspense" | "upbeat" | "calm" | "lofi" | "cinematic" | "comic" | "documentary" | "none",
  "captionEnabled": "boolean (optional)",
  "captionColorPreset": "theme | ink_on_paper | paper_on_ink | vermilion_pop | highlighter | blueprint | mono_white",
  "voiceDirection": "string",
  "scenes": [
    {
      "id": 1,
      "type": "hook" | "story" | "stat" | "quote",
      "narration": "string",
      "visualPrompt": "string",
      "camera": "punch_zoom_in" | "slow_zoom_in" | "pan_left" | "pan_right",
      "transition": "flash_cut" | "whip_pan" | "cross_dissolve",
      "sfx": "deep_boom" | "whoosh" | "pop" | "ding" | "none",
      "setting": "optional scene setting (drives inferred ambience)",
      "weather": "optional weather (overrides setting for ambience)",
      "overlayText": "string | null"
    }
  ]
}
```

Ambience mode (`off` / `on` / `auto`) and its volume live in the audio mix settings, not in the script JSON.

## Invariants
- DOM purity: the frame-rendering modules (`director.ts`, `beatTiming.ts`, `lipSync.ts`, `motionPhysics.ts`, `proceduralCharacters.ts`, `proceduralWorld.ts`, `puzzleRenderer.ts`, `roughCanvas.ts`, `themePalettes.ts`) must contain no `window` / `document` / `HTMLElement` / `SVGElement` token in their code — `src/render/procedural.test.ts` strips comments before checking, but `src/render/stickman.test.ts` greps `proceduralCharacters.ts` and `proceduralWorld.ts` raw, so no comment in those two files may contain those words either. Register every new `src/render/**` drawing module in the purity list. `fonts.ts` and `exporter.ts` are the documented DOM exceptions (font registration and the save-picker).
- Stateless rendering: every `renderFrame` input must be a precomputed array or scalar passed in; never a stateful filter, accumulator, or per-character memory. Physics and lip sync must be closed-form functions of `timeSec` so preview seeks and sequential export produce identical pixels (`src/render/goldenFrames.test.ts`).
- Audio: derive the lip-sync loudness envelope from `voiceBuffer`, never from the mixed buffer; never target `exponentialRampToValueAtTime(0)`; keep all Web Audio randomness seeded (`src/audio/noise.ts`), never `Math.random`, so preview and export mixes match.
- Storage: never rename an IndexedDB database (`zedking_visual_cache_v1`, `zedking_audio_pack_v1`) — migrate by copy only. The audio pack stays at exactly 8 slots.

## Verification Standards
- Always run `npm run build` and TypeScript type-checking (`npx tsc --noEmit`) before marking a task complete.
- Never silently swallow WebCodecs, AudioContext, or API errors; surface clear UI toasts.
- Follow the Gravitas engineering workflow (`.agents/skills/gravitas/SKILL.md`): ground before mutating, keep changes in scope, and verify with command evidence after final edits.
