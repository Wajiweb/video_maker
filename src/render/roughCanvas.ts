import rough from 'roughjs';
import type { Drawable, OpSet } from 'roughjs/bin/core';

export type RoughCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export function createRoughGenerator(seed: number) {
  return rough.generator({ options: { seed } });
}

function traceOpSet(
  ctx: RoughCanvas2DContext,
  opSet: OpSet,
  maxOps: number,
): void {
  ctx.beginPath();
  const limit = Math.min(opSet.ops.length, Math.max(0, maxOps));
  for (let i = 0; i < limit; i += 1) {
    const item = opSet.ops[i];
    const d = item.data;
    switch (item.op) {
      case 'move':
        ctx.moveTo(d[0], d[1]);
        break;
      case 'lineTo':
        ctx.lineTo(d[0], d[1]);
        break;
      case 'bcurveTo':
        ctx.bezierCurveTo(d[0], d[1], d[2], d[3], d[4], d[5]);
        break;
    }
  }
}

/**
 * Replays a RoughJS Drawable onto Canvas2D or OffscreenCanvas2D with optional progressive ink draw-in [0..1].
 */
export function drawRoughDrawable(
  ctx: RoughCanvas2DContext,
  drawable: Drawable,
  progress = 1,
): void {
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped <= 0) return;

  const opts = drawable.options;

  for (const set of drawable.sets) {
    if (set.type === 'fillPath') {
      if (clamped < 0.72 || !opts.fill) continue;
      ctx.save();
      ctx.globalAlpha *= Math.min(1, (clamped - 0.72) / 0.28);
      ctx.fillStyle = opts.fill;
      traceOpSet(ctx, set, set.ops.length);
      ctx.fill('evenodd');
      ctx.restore();
      continue;
    }

    const totalOps = set.ops.length;
    const opsToDraw = clamped >= 1 ? totalOps : Math.max(1, Math.ceil(totalOps * clamped));
    if (opsToDraw <= 0) continue;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (set.type === 'fillSketch') {
      ctx.strokeStyle = opts.fill ?? opts.stroke;
      ctx.lineWidth = opts.fillWeight > 0 ? opts.fillWeight : opts.strokeWidth * 0.5;
    } else {
      ctx.strokeStyle = opts.stroke;
      ctx.lineWidth = opts.strokeWidth;
    }
    traceOpSet(ctx, set, opsToDraw);
    ctx.stroke();
    ctx.restore();
  }
}
