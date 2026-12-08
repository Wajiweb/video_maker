import type { MasterScript } from '../types/script';
import {
  concatenateAudioBuffers,
  decodeAudioBytes,
  encodeWavBlob,
  parseSampleRateFromMime,
  pcm16ToAudioBuffer,
} from './audioUtils';

export const GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
] as const;

export type GeminiTtsModel = (typeof GEMINI_TTS_MODELS)[number];

export const GEMINI_PREBUILT_VOICES = [
  'Kore',
  'Puck',
  'Charon',
  'Fenrir',
  'Aoede',
  'Zephyr',
  'Leda',
  'Orus',
] as const;

export type GeminiPrebuiltVoice = (typeof GEMINI_PREBUILT_VOICES)[number];

export interface GeminiTtsOptions {
  apiKey: string;
  model: GeminiTtsModel;
  voiceName: GeminiPrebuiltVoice;
  script: MasterScript;
  onProgress?: (completedChunks: number, totalChunks: number) => void;
}

export interface GeminiTtsResult {
  audioBuffer: AudioBuffer;
  wavBlob: Blob;
  chunksGenerated: number;
}

interface GeminiInlineDataPart {
  inlineData?: {
    mimeType?: string;
    data?: string;
  };
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: GeminiInlineDataPart[];
    };
  }>;
  error?: {
    message?: string;
    code?: number;
  };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hasRiffHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46
  );
}

/**
 * Groups scene narrations into safe TTS request chunks (~1,800 chars max per request).
 */
export function chunkNarrationForTts(
  script: MasterScript,
  maxCharsPerChunk = 1800,
): string[] {
  const paragraphs = script.scenes
    .map((s) => s.narration.trim())
    .filter((line) => line.length > 0);

  if (paragraphs.length === 0) {
    return [];
  }

  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (!current) {
      current = para;
      continue;
    }
    if (current.length + 2 + para.length <= maxCharsPerChunk) {
      current = `${current}\n\n${para}`;
    } else {
      chunks.push(current);
      current = para;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

async function generateChunkAudio(
  text: string,
  voiceDirection: string,
  model: GeminiTtsModel,
  voiceName: GeminiPrebuiltVoice,
  apiKey: string,
): Promise<AudioBuffer> {
  const targetUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName,
          },
        },
      },
    },
  };

  if (voiceDirection.trim()) {
    body.systemInstruction = {
      parts: [{ text: `Voice acting direction: ${voiceDirection.trim()}` }],
    };
  }

  const response = await fetch('/api/proxy', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-target-url': targetUrl,
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });

  const responseText = await response.text();
  let parsed: GeminiResponsePayload;
  try {
    parsed = JSON.parse(responseText) as GeminiResponsePayload;
  } catch {
    throw new Error(
      `Gemini TTS returned non-JSON response (HTTP ${response.status}): ${responseText.slice(0, 200)}`,
    );
  }

  if (!response.ok) {
    const errMsg =
      parsed.error?.message ?? `Gemini TTS HTTP ${response.status} error.`;
    throw new Error(errMsg);
  }

  const parts = parsed.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const inlineData = audioPart?.inlineData;
  if (!inlineData?.data) {
    throw new Error('Gemini TTS response did not include audio inlineData.');
  }

  const bytes = base64ToUint8Array(inlineData.data);
  const mimeType = (inlineData.mimeType ?? '').toLowerCase();

  if (
    mimeType.includes('audio/l16') ||
    mimeType.includes('audio/pcm') ||
    (!mimeType.includes('wav') &&
      !mimeType.includes('mpeg') &&
      !mimeType.includes('mp3') &&
      !mimeType.includes('ogg') &&
      !hasRiffHeader(bytes))
  ) {
    const sampleRate = parseSampleRateFromMime(mimeType, 24000);
    return pcm16ToAudioBuffer(bytes, sampleRate, 1);
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return decodeAudioBytes(copy.buffer);
}

export async function generateGeminiVoiceover(
  options: GeminiTtsOptions,
): Promise<GeminiTtsResult> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) {
    throw new Error(
      'Missing Gemini API Key. Open Settings (API Keys) to add your Gemini key.',
    );
  }

  const chunks = chunkNarrationForTts(options.script);
  if (chunks.length === 0) {
    throw new Error('Script contains no narration text to synthesize.');
  }

  const buffers: AudioBuffer[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const chunkBuffer = await generateChunkAudio(
      chunks[i],
      options.script.voiceDirection,
      options.model,
      options.voiceName,
      apiKey,
    );
    buffers.push(chunkBuffer);
    options.onProgress?.(i + 1, chunks.length);
  }

  const audioBuffer = concatenateAudioBuffers(buffers);
  const wavBlob = encodeWavBlob(audioBuffer);
  return {
    audioBuffer,
    wavBlob,
    chunksGenerated: chunks.length,
  };
}
