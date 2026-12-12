/**
 * Windowed rendering for scheduled audio graphs.
 *
 * Chrome processes every scheduled source node in every render quantum, so one
 * OfflineAudioContext that holds a whole timeline's worth of notes costs
 * O(nodes²) — a three minute bed takes minutes. Rendering the timeline in short
 * windows keeps each context small and makes the cost linear in duration.
 */

export interface ScheduleWindow {
  /** Timeline second that maps to context time 0. */
  originSec: number;
  /** Timeline second at which the rendered context ends. */
  endSec: number;
}

export type WindowedScheduler = (
  ctx: OfflineAudioContext,
  destination: AudioNode,
  window: ScheduleWindow,
) => void;

const DEFAULT_CHUNK_SEC = 4;

/**
 * Chrome applies AudioParam automation at render-quantum boundaries, so a node
 * behaves differently depending on where its start frame falls inside a
 * quantum. Keeping every window offset a whole number of quanta makes each node
 * land on the same frame within its quantum as it would in a full render.
 */
const RENDER_QUANTUM_FRAMES = 128;

function toQuantumFrames(frames: number): number {
  return Math.ceil(frames / RENDER_QUANTUM_FRAMES) * RENDER_QUANTUM_FRAMES;
}

/**
 * Maps a timeline second to context time, or `null` when the node falls
 * outside the window. Callers skip `null`, so `preRollSec` must cover the
 * longest node the scheduler creates: anything starting before `originSec` is
 * dropped, and its tail would otherwise be missing from the kept region.
 */
export function toContextTime(
  window: ScheduleWindow | undefined,
  startSec: number,
): number | null {
  if (!window) {
    return startSec;
  }
  if (startSec < window.originSec || startSec >= window.endSec) {
    return null;
  }
  return startSec - window.originSec;
}

export async function renderWindowedBed(params: {
  sampleRate: number;
  durationSec: number;
  preRollSec: number;
  chunkSec?: number;
  schedule: WindowedScheduler;
}): Promise<Float32Array> {
  const { sampleRate, durationSec, preRollSec, schedule } = params;
  const totalFrames = Math.max(1, Math.ceil(durationSec * sampleRate));
  const chunkFrames = Math.max(
    RENDER_QUANTUM_FRAMES,
    toQuantumFrames((params.chunkSec ?? DEFAULT_CHUNK_SEC) * sampleRate),
  );
  const preRollFrames = Math.max(
    0,
    toQuantumFrames(Math.max(0, preRollSec) * sampleRate),
  );
  const output = new Float32Array(totalFrames);

  for (let startFrame = 0; startFrame < totalFrames; startFrame += chunkFrames) {
    const endFrame = Math.min(totalFrames, startFrame + chunkFrames);
    const ctx = new OfflineAudioContext(
      1,
      preRollFrames + (endFrame - startFrame),
      sampleRate,
    );
    schedule(ctx, ctx.destination, {
      originSec: (startFrame - preRollFrames) / sampleRate,
      endSec: endFrame / sampleRate,
    });
    const rendered = (await ctx.startRendering()).getChannelData(0);
    output.set(
      rendered.subarray(preRollFrames, preRollFrames + (endFrame - startFrame)),
      startFrame,
    );
  }

  return output;
}
