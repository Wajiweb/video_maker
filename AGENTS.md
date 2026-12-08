# Project Rules: Browser AI Video Maker (Zed-King Clone)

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
  "bgmMood": "suspense" | "upbeat" | "calm" | "none",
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
      "overlayText": "string | null"
    }
  ]
}
```

## Verification Standards
- Always run `npm run build` and TypeScript type-checking (`npx tsc --noEmit`) before marking a task complete.
- Never silently swallow WebCodecs, AudioContext, or API errors; surface clear UI toasts.
- Follow the Gravitas engineering workflow (`.agents/skills/gravitas/SKILL.md`): ground before mutating, keep changes in scope, and verify with command evidence after final edits.
