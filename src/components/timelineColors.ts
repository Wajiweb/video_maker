/**
 * Canvas colors for the Lyrical Tower timeline. Kept as literals so the UI
 * token layer (which never runs inside a canvas 2D context) stays separate.
 */
export const TIMELINE_COLORS = {
  background: '#0a0a09',
  breakBand: 'rgba(51, 50, 45, 0.5)',
  vocalWashTop: 'rgba(140, 168, 196, 0.3)',
  vocalWashBottom: 'rgba(140, 168, 196, 0.06)',
  vocalBars: 'rgba(140, 168, 196, 0.6)',
  lyricMarker: 'rgba(140, 168, 196, 0.55)',
  beatMarker: 'rgba(224, 130, 74, 0.8)',
  grid: 'rgba(236, 235, 230, 0.35)',
  playhead: '#ecebe6',
} as const;
