/**
 * Canvas colors for the Lyrical Tower timeline. Kept as literals so the UI
 * token layer (which never runs inside a canvas 2D context) stays separate.
 */
export const TIMELINE_COLORS = {
  background: '#ffffff',
  breakBand: 'rgba(109, 40, 217, 0.08)',
  vocalWashTop: 'rgba(37, 99, 235, 0.22)',
  vocalWashBottom: 'rgba(37, 99, 235, 0.04)',
  vocalBars: 'rgba(37, 99, 235, 0.55)',
  lyricMarker: 'rgba(37, 99, 235, 0.5)',
  beatMarker: 'rgba(194, 65, 12, 0.85)',
  grid: 'rgba(29, 24, 54, 0.14)',
  playhead: '#1d1836',
} as const;
