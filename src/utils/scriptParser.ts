import { z } from 'zod';
import {
  MasterScriptSchema,
  SceneSchema,
  type MasterScript,
  type Scene,
} from '../types/script';

export type ParseScriptResult =
  | { ok: true; script: MasterScript }
  | { ok: false; errors: string[] };

export type AppendPartResult =
  | { ok: true; script: MasterScript; addedCount: number }
  | { ok: false; errors: string[] };

export interface VoiceScriptExtraction {
  text: string;
  wordCount: number;
  estimatedSeconds: number;
  formattedDuration: string;
}

const FENCE_REGEX = /```(?:json)?\s*([\s\S]*?)```/gi;

/**
 * Extracts balanced JSON ({...} or [...]) from a string while ignoring braces inside string literals.
 */
function extractBalancedJson(input: string): string | null {
  let startIndex = -1;
  let openChar: '{' | '[' | null = null;
  let closeChar: '}' | ']' | null = null;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '{' || ch === '[') {
      startIndex = i;
      openChar = ch;
      closeChar = ch === '{' ? '}' : ']';
      break;
    }
  }

  if (startIndex === -1 || !openChar || !closeChar) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIndex; i < input.length; i += 1) {
    const ch = input[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return input.slice(startIndex, i + 1);
      }
    }
  }

  return null;
}

/**
 * Strips ```json markdown fences and stray surrounding prose from pasted LLM output.
 */
export function stripJsonFencesAndNoise(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  const fenceMatches = Array.from(trimmed.matchAll(FENCE_REGEX));
  for (const match of fenceMatches) {
    const inner = match[1]?.trim() ?? '';
    const balanced = extractBalancedJson(inner);
    if (balanced) {
      return balanced;
    }
    if (inner) {
      return inner;
    }
  }

  const balanced = extractBalancedJson(trimmed);
  return balanced ?? trimmed;
}

function formatIssuePath(path: (string | number)[]): string {
  if (path.length === 0) {
    return 'root';
  }
  return path.reduce<string>((acc, segment) => {
    if (typeof segment === 'number') {
      return `${acc}[${segment}]`;
    }
    return acc ? `${acc}.${segment}` : segment;
  }, '');
}

export function formatZodErrors(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = formatIssuePath(issue.path);
    return `${path}: ${issue.message}`;
  });
}

function parseCleanedJson(
  raw: string,
): { ok: true; data: unknown } | { ok: false; errors: string[] } {
  const cleaned = stripJsonFencesAndNoise(raw);
  if (!cleaned) {
    return { ok: false, errors: ['Input is empty. Paste a Master Script JSON payload.'] };
  }

  try {
    return { ok: true, data: JSON.parse(cleaned) };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax.';
    return { ok: false, errors: [`JSON syntax error: ${message}`] };
  }
}

export function renumberScenes(scenes: Scene[]): Scene[] {
  return scenes.map((scene, index) => ({
    ...scene,
    id: index + 1,
  }));
}

/**
 * Parses and validates a Master Script JSON string using strict Zod schema rules.
 */
export function parseMasterScript(raw: string): ParseScriptResult {
  const jsonResult = parseCleanedJson(raw);
  if (!jsonResult.ok) {
    return jsonResult;
  }

  const validated = MasterScriptSchema.safeParse(jsonResult.data);
  if (!validated.success) {
    return { ok: false, errors: formatZodErrors(validated.error) };
  }

  return {
    ok: true,
    script: {
      ...validated.data,
      scenes: renumberScenes(validated.data.scenes),
    },
  };
}

const ScenesArraySchema = z
  .array(SceneSchema, {
    invalid_type_error: 'scenes must be an array.',
  })
  .min(1, 'Part must contain at least 1 scene.');

const PartialScenesContainerSchema = z.object({
  scenes: ScenesArraySchema,
});

/**
 * Appends Part 2 / Part 3 scenes (accepting full MasterScript, `{ scenes }`, or `[...scenes]`)
 * onto an existing script and renumbers scene IDs sequentially from 1.
 */
export function appendScriptPart(
  existing: MasterScript,
  rawPart: string,
): AppendPartResult {
  const jsonResult = parseCleanedJson(rawPart);
  if (!jsonResult.ok) {
    return jsonResult;
  }

  let incomingScenes: Scene[] | null = null;
  let validationError: z.ZodError | null = null;

  if (Array.isArray(jsonResult.data)) {
    const res = ScenesArraySchema.safeParse(jsonResult.data);
    if (res.success) {
      incomingScenes = res.data;
    } else {
      validationError = res.error;
    }
  } else if (
    typeof jsonResult.data === 'object' &&
    jsonResult.data !== null &&
    'scenes' in jsonResult.data
  ) {
    const res = PartialScenesContainerSchema.safeParse(jsonResult.data);
    if (res.success) {
      incomingScenes = res.data.scenes;
    } else {
      validationError = res.error;
    }
  } else {
    return {
      ok: false,
      errors: [
        'Part payload must be a JSON object containing a "scenes" array or a JSON array of scenes.',
      ],
    };
  }

  if (!incomingScenes) {
    return {
      ok: false,
      errors: validationError ? formatZodErrors(validationError) : ['Invalid scenes payload.'],
    };
  }

  const mergedScenes = renumberScenes([...existing.scenes, ...incomingScenes]);
  return {
    ok: true,
    addedCount: incomingScenes.length,
    script: {
      ...existing,
      scenes: mergedScenes,
    },
  };
}

export function formatDurationSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  if (mins === 0) {
    return `${secs}s`;
  }
  return `${mins}m ${secs}s`;
}

/**
 * Extracts clean spoken voice script lines separated by blank lines, with optional voiceDirection header
 * and word count / ~150 WPM duration estimate.
 */
export function extractVoiceScript(
  script: MasterScript,
  options: { includeVoiceDirection?: boolean } = {},
): VoiceScriptExtraction {
  const includeDirection = options.includeVoiceDirection ?? false;
  const narrations = script.scenes
    .map((scene) => scene.narration.trim())
    .filter((line) => line.length > 0);

  const spokenBody = narrations.join('\n\n');
  const words = spokenBody.trim() ? spokenBody.trim().split(/\s+/) : [];
  const wordCount = words.length;
  const estimatedSeconds = Math.round((wordCount / 150) * 60);

  const direction = script.voiceDirection.trim();
  const text =
    includeDirection && direction.length > 0
      ? `[Voice Direction: ${direction}]\n\n${spokenBody}`
      : spokenBody;

  return {
    text,
    wordCount,
    estimatedSeconds,
    formattedDuration: formatDurationSeconds(estimatedSeconds),
  };
}
