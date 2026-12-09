import type { BgmMood } from '../types/script';

export const BGM_LABELS: Record<BgmMood, string> = {
  suspense: 'Suspense',
  upbeat: 'Upbeat',
  calm: 'Calm',
  lofi: 'Lo-fi',
  cinematic: 'Cinematic',
  comic: 'Comic',
  documentary: 'Documentary',
  none: 'None',
};

/** Where each bed actually belongs, shown next to the picker in Auto mode. */
export const BGM_USAGE_NOTES: Record<BgmMood, string> = {
  suspense: 'Hooks, reveals, danger, horror beats',
  upbeat: 'Fast listicles, motivations, product intros',
  calm: 'Guides, reflections, slow nature or wellness shots',
  lofi: 'Study, work, late-night or nostalgic narration',
  cinematic: 'Origin stories, journeys, big emotional payoffs',
  comic: 'Fails, memes, light prank and cartoon scripts',
  documentary: 'Stats, explainers, news and how-it-works',
  none: 'Voice only — no music bed',
};

