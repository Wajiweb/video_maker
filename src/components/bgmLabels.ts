import type { BgmMood } from '../types/script';

export const BGM_LABELS: Record<BgmMood, string> = {
  suspense: 'Suspense',
  upbeat: 'Upbeat',
  calm: 'Calm',
  lofi: 'Lo-fi',
  cinematic: 'Cinematic',
  comic: 'Comic',
  documentary: 'Documentary',
  dread: 'Dread',
  epic: 'Epic',
  trap: 'Trap',
  corporate: 'Corporate',
  devotional: 'Devotional',
  news: 'News',
  synthwave: 'Synthwave',
  folk: 'Folk',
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
  dread: 'Occult, hauntings, slow-burn horror and cult stories',
  epic: 'Battles, heroes, legends and trailer-style builds',
  trap: 'Hip-hop, street stories, hustle and flex scripts',
  corporate: 'Business explainers, product pitches and startup stories',
  devotional: 'Bhajans, prayers, spiritual and faith narration',
  news: 'Breaking news, urgent updates and live-style reports',
  synthwave: 'Retro 80s, neon, cyber and sci-fi cityscapes',
  folk: 'Villages, harvests, acoustic roots and family tradition',
  none: 'Voice only — no music bed',
};

