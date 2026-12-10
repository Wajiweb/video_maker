import {
  SCENE_SETTINGS,
  SFX_OPTIONS,
  type AspectRatio,
  type BgmMood,
  type MasterScript,
  type ScriptFormat,
  type Theme,
  type VisualStyle,
} from '../types/script';

export const PROMPT_LANGUAGES = ['en', 'hi', 'roman_urdu'] as const;
export type PromptLanguage = (typeof PROMPT_LANGUAGES)[number];

export function normalizePromptLanguage(raw: string | undefined): PromptLanguage {
  const normalized = (raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (
    normalized === 'roman_urdu' ||
    normalized === 'ur' ||
    normalized === 'ur_latn' ||
    normalized === 'urdu'
  ) {
    return 'roman_urdu';
  }
  if (normalized === 'hi' || normalized === 'hindi' || normalized === 'hin') {
    return 'hi';
  }
  return 'en';
}

export function promptLanguageLabel(language: PromptLanguage): string {
  switch (language) {
    case 'hi':
      return 'Hindi';
    case 'roman_urdu':
      return 'Roman Urdu';
    default:
      return 'English';
  }
}

export const ROMAN_URDU_OUTPUT_RULES = [
  'ROMAN URDU OUTPUT RULES (STRICT):',
  '- The top-level JSON MUST include "language": "roman_urdu".',
  '- Write every spoken line ("narration", and any "say" or "voice" field), plus "overlayText", "speechBubble", "heading", "label", "bubble", "bubble2", "list" items, and "quote" text in natural, conversational Roman Urdu.',
  '- Use Latin (a-z) script ONLY. Strictly NO Arabic/Nastaliq Urdu script and NO Devanagari characters.',
  '- Write numbers as spoken Roman Urdu words (for example "das hazaar", "paanch", "bees") instead of digits inside spoken lines.',
  '- Use clear phonetic spelling for TTS (for example "uss", "iss", "ham", "aap", "nahin") and keep spelling consistent across the script.',
  '- Keep every "on": "<word>" trigger matched verbatim to a Roman Urdu word that appears in the same "narration" / "say" / "voice" line.',
  '- Keep "visualPrompt" in English for image generation unless explicitly asked otherwise.',
].join('\n');

export type TargetLength = '60–90 seconds' | '2–3 minutes' | '4–5 minutes';
export type PromptWorkflowMode =
  | 'one_shot'
  | 'director_chat'
  | 'puzzle_master'
  | 'lyrical_tower';

export interface MasterPromptConfig {
  topic: string;
  language: string;
  aspectRatio: AspectRatio;
  style: VisualStyle;
  theme: Theme;
  bgmMood: BgmMood;
  targetLength: TargetLength;
  horrorFormat?: ScriptFormat;
}

export const DEFAULT_PROMPT_CONFIG: MasterPromptConfig = {
  topic: '',
  language: 'en',
  aspectRatio: '9:16',
  style: 'flat_vector',
  theme: 'dark_gold',
  bgmMood: 'suspense',
  targetLength: '2–3 minutes',
  horrorFormat: 'story',
};

interface StyleDirective {
  summary: string;
  rules: string[];
  schemaExtras: string;
}

export const STYLE_DIRECTIVES: Record<VisualStyle, StyleDirective> = {
  flat_vector: {
    summary:
      'clean product/money/tech explainer with bold solid-color vector scenes and animated charts',
    rules: [
      'Use crisp explainer layouts ("flow", "duo", "number", "bars", "list") across bold color fields.',
      'Only enable scenic backgrounds ("setting") on human story beats; keep data/explainer beats uncluttered.',
      'Populate structured "number" ({ value, prefix, suffix, label }), "bars" ([{ label, value, accent }]), or "list" ([{ text, accent, on }]) fields on stat/explainer scenes.',
    ],
    schemaExtras: `,
      "layout": "hero" | "duo" | "flow" | "number" | "bars" | "list" | "quote",
      "number": { "value": 84, "prefix": "$", "suffix": "%", "label": "metric label", "on": "keyword" },
      "bars": [{ "label": "Jan", "value": 42 }, { "label": "Peak", "value": 95, "accent": true }],
      "list": [{ "text": "Step 1", "accent": true, "on": "first" }]`,
  },
  comic: {
    summary:
      '2-character twist storytelling with comic halftone/speed lines, punchy bubbles, and SFX pops',
    rules: [
      'Drive scenes with 2 contrasting characters whenever possible, using punchy <=5-word "speechBubble" and "bubble2" lines.',
      'Use bold comic SFX pop words inside "overlayText" or "bubble2" ("BOOM!", "OH NO!", "WAIT WHAT?").',
      'Use "camera": "shake" and "transition": "flash_cut" on shock twists and comedic reveals.',
    ],
    schemaExtras: `,
      "layout": "duo" | "hero" | "split" | "scene",
      "bubble2": "BOOM! | OH NO! | <=5-word reply"`,
  },
  paper_cutout: {
    summary:
      'tactile layered diorama with 7-beat "Hidden Truth / Other Side of the Story" arc and cast species',
    rules: [
      'Structure the video using the 7-beat Hidden Truth arc: 1) Hook -> 2) Quick Recap -> 3) Flash Turn -> 4) Cause-and-Effect Chain -> 5) Modern Mirror -> 6) Memorable Quote -> 7) Closing CTA.',
      'Anti-cliché rule: challenge the mainstream surface myth with a documented reversal or overlooked perspective.',
      'Define a top-level "cast" dictionary including human roles and expressive animal "species" (e.g., "wolf", "owl", "crow", "fox", "lion", "bird").',
    ],
    schemaExtras: `,
      "layout": "scene" | "flow" | "duo" | "quote",
      "highlight": ["keyword1", "keyword2"]`,
  },
  horror: {
    summary:
      'monetization-safe psychological/supernatural thriller supporting story, rules, and POV formats',
    rules: [
      'Support 3 sub-formats via top-level "format": "story" (urban legend), "rules" (creepy survival checklist), or "pov" (late-night phone/camcorder perspective).',
      'Anti-cliché rule: set horror inside relatable everyday spaces ("room", "office", "city" night shift, convenience store) rather than generic haunted castles.',
      'Max 1 jump "scare" every 4–5 scenes so tension builds organically; keep violence ZERO-gore for full ad monetization safety.',
      'Use "lights" ("flicker" | "off" | "torch" | "candle" | "lantern" | "lightning" | "red"), "lurk", "rule", "message", "clock", "rec": true, and word-anchored "scare": { "type": "shadow", "on": "<spoken word>" }.',
    ],
    schemaExtras: `,
      "lights": "normal" | "flicker" | "off" | "torch" | "candle" | "lantern" | "lightning" | "red",
      "lurk": { "type": "window_figure", "at": 1.6, "blink": true },
      "scare": { "type": "shadow_flash", "on": "behind" },
      "rule": { "n": 1, "text": "Never answer the 3:14 AM knock.", "on": "knock" },
      "message": { "from": "Unknown", "text": "Don't look outside.", "on": "phone" },
      "clock": "03:17 AM",
      "rec": true`,
  },
  chalkboard: {
    summary:
      'dark greenboard/slate teacher explainer with white chalk drawings and yellow chalk accent circles',
    rules: [
      'Frame concepts like a master teacher at a dark slate chalkboard using "flow", "duo", "list", and "bars" layouts.',
      'Mark key takeaways with "accent": true on scenes, bars, or list items so they render inside bright yellow-chalk highlight circles.',
      'Keep labels short (1–4 words) and pair spoken analogies with clear step-by-step cause/effect cues.',
    ],
    schemaExtras: `,
      "layout": "flow" | "duo" | "list" | "bars" | "number",
      "accent": true,
      "list": [{ "text": "Core Principle", "accent": true, "on": "principle" }]`,
  },
  glow_sketch: {
    summary:
      'dark obsidian atmospheric sketches with generous negative space, golden neon glow, and cinematic impact audio',
    rules: [
      'Favor clean single-subject "hero" or "duo" framing surrounded by generous negative space for dramatic focus.',
      'Highlight breakthrough phrases and numbers with "accent": true (golden neon aura) and bold "quote" reveals.',
      'Use "sfx": "riser" leading into turning points and "sfx": "impact" on major visual reveals.',
    ],
    schemaExtras: `,
      "layout": "hero" | "duo" | "quote" | "number",
      "accent": true,
      "quote": { "text": "Key philosophical takeaway", "author": "Speaker", "on": "word" }`,
  },
  pixel_art: {
    summary:
      'retro 8-bit/16-bit RPG adventure explainer with biome progression and arcade HUD badges',
    rules: [
      'Advance across distinct retro game biomes via "worldBiome": "forest" -> "desert" -> "snow" -> "cave" -> "cyber" -> "space".',
      'Add punchy arcade HUD badges via "hudBadge" ("LEVEL UP!", "+1 XP", "COMBO!", "BOSS WAVE") synced to milestones.',
      'Keep "overlayText" and labels super crisp (1–2 words max) in classic retro RPG style.',
    ],
    schemaExtras: `,
      "worldBiome": "forest" | "desert" | "snow" | "cave" | "cyber" | "space",
      "hudBadge": "LEVEL UP! | +1 XP | COMBO! | null"`,
  },
  mythology: {
    summary:
      'scripture-faithful Puranic/Ramayan/Mahabharat epic director with multi-arm deities, divine astras, and cliffhangers',
    rules: [
      'Honor scripture authenticity (Puranas, Ramayan, Mahabharat) with respectful, vivid epic narration and Sanskrit/Hindi terms explained clearly.',
      'Design characters richly in top-level "cast" and scene "characters" using "arms": 2 | 4 | 6 | 8, "halo": true, "aura": "#fbbf24", "tilak": true, "crown": true.',
      'Choreograph celestial weapon clashes with "shots" ("agni-baan", "chakra", "trishul", "brahmastra", "vajra", "arrow") fired on exact spoken words ("on").',
      'Include sacred "props" ("sheshnaag", "lotus", "havan", "throne", "kalash", "mountain") and end multi-part epics with "जानिए अगले भाग में" cliffhanger CTA.',
    ],
    schemaExtras: `,
      "shots": [{ "type": "agni-baan" | "chakra" | "trishul" | "brahmastra" | "vajra" | "arrow", "from": "hero", "to": "rival", "on": "word" }],
      "props": ["sheshnaag", "lotus", "havan", "throne"]`,
  },
  story_ai: {
    summary:
      'cinematic high-contrast AI image storytelling with chiaroscuro lighting and rich depth',
    rules: [
      'Write vivid, concrete photographic/cinematic descriptions in "visualPrompt" tailored to framing without embedded text.',
      'Optionally include "layout", "setting", "weather", "shot", "characters", and "endScreen" for fallback or hybrid rendering.',
    ],
    schemaExtras: '',
  },
  whiteboard_sketch: {
    summary:
      'warm paper whiteboard marker sketch with progressive hand-drawn ink outlines and annotations',
    rules: [
      'Always include "setting", "weather", "shot", and 1–2 "characters" with concise <=4-word "speechBubble" callouts.',
      'Pair narration steps clearly with explainer visuals ("flow", "list", "number").',
    ],
    schemaExtras: `,
      "layout": "flow" | "list" | "hero"`,
  },
  stick_figure: {
    summary:
      'flagship viral Stickman Animation: expressive stick-figure acting, punchy visual gags, and clean ink-outline staging',
    rules: [
      'Direct 1–3 stick-figure actors with clear blocking; give each a distinct "role" and "stickmanAccessory" ("crown", "glasses", "tie", "headband", "cape", "pointer_stick", "horns").',
      'Choreograph expressive reactions with "action": "shrug" | "facepalm" | "fight" | "punch" | "kick" | "dodge" | "point" | "celebrate" so every beat reads as a visual gag, not a talking head.',
      'Pair emotions with reactions (surprised + dodge, angry + fight, embarrassed + facepalm, smug + shrug) and keep "speechBubble" to <=4 punchy words.',
      'Default captions to "captionStyle": "comic_burst" (or "hormozi_pop") with high-contrast theme so kinetic ink characters stay the hero of the frame.',
    ],
    schemaExtras: `,
      "layout": "duo" | "hero" | "flow"`,
  },
  neon_cyber: {
    summary:
      'dark synthwave cyberpunk perspective grid, glowing cyan/magenta horizon, and futuristic HUD framing',
    rules: [
      'Lean into futuristic, tech, and high-stakes themes with crisp stat callouts and HUD overlays.',
    ],
    schemaExtras: `,
      "layout": "hero" | "number" | "bars"`,
  },
};

export function BASE_RETENTION_RULES(config: MasterPromptConfig): string {
  const languageCode = normalizePromptLanguage(config.language);
  const language = promptLanguageLabel(languageCode);
  const directive = STYLE_DIRECTIVES[config.style];
  const styleSpecific = directive.rules
    .map((rule, idx) => `   - ${String.fromCharCode(97 + idx)}) ${rule}`)
    .join('\n');

  const formatLine =
    config.style === 'horror' && config.horrorFormat
      ? `\n- Horror Sub-Format: "${config.horrorFormat}" (include top-level "format": "${config.horrorFormat}")`
      : '';

  return `- Topic / Idea: ${config.topic.trim() || '[INSERT YOUR VIDEO TOPIC OR IDEA HERE]'}
- Spoken Language: ${language}
- Target Duration: ${config.targetLength}
- Aspect Ratio: "${config.aspectRatio}"
- Visual Style: "${config.style}" (${directive.summary})
- Caption/UI Theme: "${config.theme}"
- Background Music Mood: "${config.bgmMood}"${formatLine}

STRICT CREATIVE & STRUCTURAL RULES:
1. Scene 1 MUST be a pattern-interrupting 3-second Hook (type: "hook", camera: "punch_zoom_in", sfx: "deep_boom" or "whoosh") that creates an immediate curiosity gap.
2. Pace the full video into 25 to 35 tightly edited scenes (visual reset every 4–6 seconds) so viewer retention never drops.
3. If output risks hitting token limits, output Part 1 cleanly as valid JSON ("part": 1, "parts": 2, scenes 1–15) and wait for "Part 2" using the exact same JSON schema.
4. Write "narration" as natural, rhythmic spoken dialogue in ${language}—no stage directions, no hashtags, no markdown, and no bracketed cues inside "narration".
5. Write vivid, concrete "visualPrompt" descriptions matching "${config.style}" and "${config.aspectRatio}" framing (no watermarks).
6. Use crisp "overlayText" callouts (1–5 words, or null when clean), plus word-anchored "on": "<exact_word_in_narration>" beats for key mid-scene pops.
7. STYLE DIRECTIVES FOR "${config.style.toUpperCase()}":
${styleSpecific}
8. AUTO-FOLEY: Give every action, reveal, transition, or emotion beat 1–3 well-placed SFX cues; anchor action/reveal/emotion cues to exact spoken words via their "on": "<word>" field, use scene-level "sfx" for the cut, and keep cues sparse (never more than 3 per scene).
9. Output ONLY valid JSON matching the exact schema below—no prose before or after.
10. MATCH STORY LOCATIONS EXACTLY: pick the "setting" that fits each beat's real location—use "beach" for shores/tropical coast, "mountain" for peaks/hills/valleys, "stadium" for arenas/pitches, "market" for bazaars/street stalls, "classroom" for schools/lectures, "night_rooftop" for terraces/rooftops, "hospital" for clinics/wards, "desert" for dunes/oasis, "kitchen"/"library"/"laboratory"/"factory"/"garage"/"cafe"/"courtroom"/"temple" for interiors, "alley"/"construction"/"highway"/"airport"/"train_station"/"subway"/"bridge"/"harbor"/"cyber_city" for urban and transit, "park"/"jungle"/"cave"/"waterfall"/"farm"/"village"/"river"/"tundra"/"volcano"/"canyon"/"swamp" for nature, "palace"/"battlefield"/"castle"/"ruins"/"pyramid"/"graveyard"/"dungeon" for history and fantasy, and "spaceship"/"space"/"moon_surface"/"vr_grid"/"abyss" for sci-fi and abstract—instead of defaulting every scene to "city" or "abstract".${languageCode === 'roman_urdu' ? `\n\n${ROMAN_URDU_OUTPUT_RULES}` : ''}`;
}

export function BASE_SCHEMA_SPEC(config: MasterPromptConfig): string {
  const directive = STYLE_DIRECTIVES[config.style];
  const languageCode = normalizePromptLanguage(config.language);
  const sfxEnum = SFX_OPTIONS.map((value) => `"${value}"`).join(' | ');
  const settingEnum = SCENE_SETTINGS.map((value) => `"${value}"`).join(' | ');
  const castBlock =
    config.style === 'paper_cutout' ||
    config.style === 'mythology' ||
    config.style === 'comic'
      ? `
  "cast": {
    "hero": { "role": "protagonist", "species": "human"${
      config.style === 'mythology'
        ? ', "arms": 4, "halo": true, "aura": "#fbbf24", "tilak": true, "crown": true'
        : ''
    } }
  },`
      : '';
  const horrorFormatBlock =
    config.style === 'horror'
      ? `\n  "format": "${config.horrorFormat ?? 'story'}",`
      : '';
  const stickmanCaptionBlock =
    config.style === 'stick_figure'
      ? `\n  "captionStyle": "comic_burst" | "hormozi_pop",`
      : '';
  const stickmanAccessoryLine =
    config.style === 'stick_figure'
      ? `,
          "stickmanAccessory": "none" | "crown" | "glasses" | "tie" | "headband" | "cape" | "pointer_stick" | "horns"`
      : '';

  return `EXACT JSON SCHEMA (use ONLY allowed enum values):
{
  "title": "string",
  "language": "${languageCode}",
  "aspectRatio": "${config.aspectRatio}",
  "style": "${config.style}",
  "theme": "${config.theme}",
  "bgmMood": "${config.bgmMood}",${horrorFormatBlock}${stickmanCaptionBlock}${castBlock}
  "voiceDirection": "string (tone, pacing, and delivery guidance)",
  "part": 1,
  "parts": 1,
  "scenes": [
    {
      "id": 1,
      "type": "hook" | "story" | "stat" | "quote",
      "narration": "string",
      "visualPrompt": "string",
      "camera": "punch_zoom_in" | "slow_zoom_in" | "pan_left" | "pan_right" | "shake",
      "transition": "flash_cut" | "whip_pan" | "cross_dissolve",
      "sfx": ${sfxEnum},
      "overlayText": "string | null",
      "setting": ${settingEnum},
      "weather": "none" | "rain" | "snow" | "embers" | "stars" | "fog",
      "shot": "wide" | "medium" | "closeup" | "split",
      "characters": [
        {
          "id": "hero",
          "role": "storyteller",
          "emotion": "neutral" | "happy" | "sad" | "angry" | "surprised" | "scared",
          "action": "idle" | "talk" | "walk" | "run" | "fight" | "punch" | "kick" | "dodge" | "dance" | "fall" | "shock" | "cry" | "hug" | "think" | "point" | "facepalm" | "shrug" | "celebrate",
          "speechBubble": "string | null"${stickmanAccessoryLine}
        }
      ]${directive.schemaExtras}
    }
  ],
  "endScreen": {
    "enabled": true,
    "ctaText": "${
      config.style === 'mythology'
        ? 'जानिए अगले भाग में — Follow for Part 2!'
        : 'Follow for Part 2!'
    }"
  }
}`;
}

export function buildViralMasterPrompt(config: MasterPromptConfig): string {
  return [
    'You are a viral short/mid-form video scriptwriter and visual director.',
    'Create a complete, production-ready Master Script JSON for the brief below:',
    '',
    BASE_RETENTION_RULES(config),
    '',
    BASE_SCHEMA_SPEC(config),
  ].join('\n');
}

export function buildInteractiveDirectorPrompt(
  config: MasterPromptConfig,
): string {
  const topic = config.topic.trim() || '[INSERT YOUR VIDEO TOPIC OR IDEA HERE]';
  const language = promptLanguageLabel(normalizePromptLanguage(config.language));

  return [
    `You are my Interactive 3-Step Viral Video Director (Style: "${config.style}", Language: ${language}, Length: ${config.targetLength}).`,
    `Topic Seed: ${topic}`,
    '',
    'WORKFLOW — FOLLOW ONE STEP PER TURN (WAIT FOR MY REPLY BEFORE ADVANCING):',
    '',
    'STEP 1 — IDEAS & ANGLE BRAINSTORMING:',
    '- If I reply "IDEAS" (or start now), pitch 5 distinct, anti-cliché viral angles with:',
    '  1) Should the video be in English, Hindi, or Roman Urdu?',
    '  2) 3-Second Hook Line',
    '  3) Hidden Twist / Emotional Core',
    '  4) Why viewers stay till the end.',
    '- Wait for me to pick an option (e.g., "Option 3").',
    '',
    'STEP 2 — BEAT OUTLINE & CAST LOCK:',
    '- Present a concise 7-beat story outline, top-level "cast" characters, and key visual props/twists.',
    '- Wait for me to approve or tweak before generating JSON.',
    '',
    'STEP 3 — STREAMLINE PRODUCTION JSON (PART BY PART):',
    '- Output strictly valid JSON (Part 1: scenes 1–15, then Part 2 when I ask "Next Part") using ONLY the schema and style directives below:',
    '',
    BASE_RETENTION_RULES(config),
    '',
    BASE_SCHEMA_SPEC(config),
  ].join('\n');
}

export interface PuzzleMasterPromptOptions {
  topic?: string;
  language?: string;
  aspectRatio?: AspectRatio;
  theme?: Theme;
  bgmMood?: BgmMood;
  thinkingSec?: number;
  revealMode?: 'show' | 'comment';
  roundCount?: number;
}

/**
 * Standalone 3-step Viral Puzzle Director prompt supporting all 5 formats
 * (`emoji-math`, `odd-one-out` up to 8x7, `pattern`, `mcq`, `riddle`), BODMAS verification,
 * `explain` reveal lines, and 40/40/20 difficulty balance.
 */
export function buildPuzzleMasterPrompt(
  options: PuzzleMasterPromptOptions = {},
): string {
  const topic = options.topic?.trim() || 'Mind-Bending Brain Teasers & Mixed Logic';
  const aspectRatio = options.aspectRatio ?? '9:16';
  const theme = options.theme ?? 'neon';
  const bgmMood = options.bgmMood ?? 'upbeat';
  const thinkingSec = Math.min(10, Math.max(3, Math.round(options.thinkingSec ?? 5)));
  const reveal = options.revealMode ?? 'show';
  const roundCount = Math.min(12, Math.max(3, Math.round(options.roundCount ?? 5)));
  const languageCode = normalizePromptLanguage(options.language);
  const languageLabel = promptLanguageLabel(languageCode);
  const romanUrduBlock =
    languageCode === 'roman_urdu'
      ? [
          'ROMAN URDU PUZZLE RULES (STRICT):',
          '- The top-level JSON MUST include "language": "roman_urdu".',
          '- Write "title", "endCardText", puzzle "prompt" / "question", "options", "answer", "explain" / "explanation", "category", and "riddle" in natural, conversational Roman Urdu.',
          '- Use Latin (a-z) script ONLY. Strictly NO Arabic/Nastaliq Urdu script and NO Devanagari characters, and do not translate into English.',
          '- Write numbers as spoken Roman Urdu words inside text fields (for example "paanch", "das hazaar"); keep emoji equations, sequences, and numeric JSON values unchanged.',
          '- Use clear phonetic spelling for TTS and keep all symbols/emoji unchanged.',
        ].join('\n')
      : '';

  return [
    `You are a Viral Short-Form Puzzle & Quiz Video Director (${roundCount}-Round Pack, Language: ${languageLabel}).`,
    `Topic: "${topic}" | Aspect Ratio: "${aspectRatio}" | Theme: "${theme}"`,
    '',
    '3-STEP EXECUTION WORKFLOW:',
    'Step 1 (Design): Balance difficulty at 40% Easy (instant confidence hook), 40% Medium (scroll-stopper), 20% Hard (comment-bait finale).',
    'Step 2 (BODMAS & Index Audit): Verify EVERY arithmetic expression strictly with BODMAS/PEMDAS (brackets, orders, division/multiplication before addition/subtraction) and verify every 0-based grid/sequence index.',
    'Step 3 (JSON Output): Emit ONLY valid JSON matching the schema below.',
    '',
    'SUPPORTED PUZZLE TYPES:',
    '1. "emoji-math": 3 clean visual equations + final challenge equation (? at end). Verify BODMAS carefully.',
    '2. "odd-one-out": dense symbol grid up to 8x7 ("cols": 3..8, "rows": 3..7, 0-based "imposterIndex"). Keep imposter subtle!',
    '3. "pattern": number/symbol sequence array with "?" at exact 0-based "missingIndex".',
    '4. "mcq": crisp trivia question (< 110 chars) with 4 concise options and 0-based "correctIndex".',
    '5. "riddle": short, clever 1–2 line lateral-thinking riddle + concise answer.',
    '- Include a crisp 1-line "explain" string on every round.',
    '',
    ...(romanUrduBlock ? [romanUrduBlock, ''] : []),
    'EXACT JSON SCHEMA:',
    '{',
    `  "title": "97% Fail Round ${roundCount} — Brain Check",`,
    `  "language": "${languageCode}",`,
    `  "aspectRatio": "${aspectRatio}",`,
    `  "theme": "${theme}",`,
    `  "bgmMood": "${bgmMood}",`,
    `  "thinkingSec": ${thinkingSec},`,
    `  "reveal": "${reveal}",`,
    '  "endCardText": "Drop your score in the comments!",',
    '  "rounds": [',
    '    {',
    '      "id": 1,',
    '      "type": "odd-one-out",',
    '      "prompt": "Find the Unlocked Lock!",',
    '      "cols": 8,',
    '      "rows": 7,',
    '      "normalSymbol": "🔒",',
    '      "imposterSymbol": "🔓",',
    '      "imposterIndex": 27,',
    '      "explain": "Look closely at Row 4, Col 4!"',
    '    },',
    '    {',
    '      "id": 2,',
    '      "type": "emoji-math",',
    '      "prompt": "Solve Using BODMAS!",',
    '      "equations": ["🍎 + 🍎 + 🍎 = 30", "🍎 + 🍌 + 🍌 = 18", "🍌 - 🥥 = 2"],',
    '      "challenge": "🍎 + 🍌 × 🥥 = ?",',
    '      "answer": "18",',
    '      "explain": "10 + (4 × 2) = 18 — multiply first!"',
    '    },',
    '    {',
    '      "id": 3,',
    '      "type": "pattern",',
    '      "prompt": "What Replaces ?",',
    '      "sequence": [2, 6, 12, 20, 30, "?"],',
    '      "missingIndex": 5,',
    '      "answer": "42",',
    '      "explain": "Add consecutive even numbers: +4, +6, +8, +10, +12."',
    '    },',
    '    {',
    '      "id": 4,',
    '      "type": "mcq",',
    '      "category": "SCIENCE",',
    '      "question": "Which planet has the most moons?",',
    '      "options": ["Jupiter", "Saturn", "Uranus", "Neptune"],',
    '      "correctIndex": 1,',
    '      "explain": "Saturn leads with over 140 confirmed moons."',
    '    },',
    '    {',
    '      "id": 5,',
    '      "type": "riddle",',
    '      "prompt": "Can You Crack This?",',
    '      "riddle": "I have cities with no houses, mountains with no trees, and water with no fish. What am I?",',
    '      "answer": "A MAP",',
    '      "explain": "Maps depict geography flat on paper."',
    '    }',
    '  ]',
    '}',
  ].join('\n');
}

/**
 * Standalone Lyrical Tower line-splitter prompt preserving original script & LRC timestamps.
 */
export function buildLyricalTowerPrompt(
  options: { language?: string } = {},
): string {
  const languageCode = normalizePromptLanguage(options.language);
  const romanUrduBlock =
    languageCode === 'roman_urdu'
      ? [
          '6. Language Mode — Roman Urdu (STRICT):',
          '   - Keep every lyric row in Roman Urdu using Latin (a-z) letters only.',
          '   - Never convert to Arabic/Nastaliq Urdu or Devanagari, and do not translate into English.',
          '   - Preserve the original Roman Urdu wording; write any required numbers as spoken words (for example "paanch", "das hazaar").',
          '   - Output cleaned [mm:ss.xx] lyric rows only — no JSON wrapper.',
        ].join('\n')
      : '';

  return [
    'You are a Lyrical Tower Typography Formatter for short/mid-form music videos.',
    'Reformat the pasted LRC or plain lyrics below according to these STRICT rules:',
    '',
    'FORMATTING RULES:',
    '1. Row Length: Split every lyric line cleanly into balanced display rows of 2 to 5 words per row (never orphan 1-word dangling tails unless a dramatic solo exclamation).',
    '2. Script Fidelity: Preserve the EXACT original writing script and spelling (English, Devanagari Hindi, Nastaliq/Perso-Arabic Urdu, or Romanized Hinglish/Urdu) — NEVER transliterate or translate unless explicitly asked.',
    '3. Strip Headers: Remove all structural metadata/section headers such as [Verse 1], [Chorus], [Bridge], [Outro], (x2), [Instrumental], or empty timestamp tags.',
    '4. Timestamp Splitting (+1.5s Rule):',
    '   - When a timestamped line `[mm:ss.xx] <long line>` splits into 2 rows, keep `[mm:ss.xx]` on Row 1 and assign `[mm:ss.xx + 1.5s]` cleanly on Row 2 (clamped before the next lyric timestamp if closer than 1.5s).',
    '   - Maintain strict ascending chronological order for all `[mm:ss.xx]` timestamps.',
    '5. Output ONLY the cleaned `[mm:ss.xx] row` lines inside a clean code block with zero commentary.',
    ...(romanUrduBlock ? ['', romanUrduBlock] : []),
    '',
    'PASTE YOUR RAW LYRICS / .LRC BELOW THIS LINE:',
    '---',
    '[PASTE LYRICS OR LRC FILE HERE]',
  ].join('\n');
}

export const SAMPLE_3_SCENE_SCRIPT: MasterScript = {
  title: 'The 17-Second Submarine Signal Nobody Could Explain',
  aspectRatio: '9:16',
  style: 'story_ai',
  theme: 'dark_gold',
  bgmMood: 'suspense',
  voiceDirection:
    'Low, measured documentary cadence. Crisp pause after the hook question; lean slightly faster on the stat reveal.',
  scenes: [
    {
      id: 1,
      type: 'hook',
      narration:
        'In 1997, deep-ocean hydrophones recorded a sound louder than a blue whale—and it was never heard again.',
      visualPrompt:
        'Deep abyssal ocean trench illuminated by a single submarine spotlight cutting through suspended particles, dramatic golden-amber rim light, cinematic thriller photography',
      camera: 'punch_zoom_in',
      transition: 'flash_cut',
      sfx: 'deep_boom',
      overlayText: '1997: THE BLOOP',
    },
    {
      id: 2,
      type: 'stat',
      narration:
        'Acoustic sensors stationed three thousand miles apart picked up the exact same low-frequency spike within seconds.',
      visualPrompt:
        'Vintage Cold War naval sonar control room at night, glowing amber waveform spikes on dark glass monitors, dramatic moody chiaroscuro lighting',
      camera: 'pan_left',
      transition: 'whip_pan',
      sfx: 'whoosh',
      overlayText: '3,000 MILES APART',
    },
    {
      id: 3,
      type: 'quote',
      narration:
        'Years later, scientists finally traced the echo to a fracturing Antarctic ice shelf—proving even empty oceans still hide giants.',
      visualPrompt:
        'Colossal Antarctic glacier calving beneath a bruised twilight sky, towering ice wall plunging into dark sapphire water, golden horizon glow, cinematic wide shot',
      camera: 'slow_zoom_in',
      transition: 'cross_dissolve',
      sfx: 'ding',
      overlayText: 'ICEQUAKE DISCOVERY',
    },
  ],
};

export const SAMPLE_3_SCENE_JSON = JSON.stringify(
  SAMPLE_3_SCENE_SCRIPT,
  null,
  2,
);

export const SAMPLE_4_SCENE_ACTING_SCRIPT: MasterScript = {
  title: 'How One Sticky Note Saved a Failing Startup',
  aspectRatio: '9:16',
  style: 'comic',
  theme: 'dark_gold',
  bgmMood: 'upbeat',
  voiceDirection:
    'Punchy storytelling cadence. Urgent whisper on the crisis hook, upbeat energy on the pivot and win.',
  endScreen: {
    enabled: true,
    ctaText: 'Follow for Part 2!',
  },
  scenes: [
    {
      id: 1,
      type: 'hook',
      narration:
        'With forty-eight hours of cash left, our lead engineer slammed a single yellow sticky note onto the glass wall.',
      visualPrompt:
        'Late night startup office with rain streaking down glass windows, dramatic overhead lamp, urgent expression',
      camera: 'punch_zoom_in',
      transition: 'flash_cut',
      sfx: 'deep_boom',
      overlayText: '48 HOURS LEFT',
      setting: 'office',
      weather: 'rain',
      shot: 'closeup',
      characters: [
        {
          id: 'alex',
          role: 'founder',
          emotion: 'surprised',
          action: 'point',
          speechBubble: 'CHECK THIS!',
        },
      ],
    },
    {
      id: 2,
      type: 'story',
      narration:
        'We ran across the city in pouring rain to pitch the simplest version of our app—just one button.',
      visualPrompt:
        'Two founders sprinting through downtown city streets under neon lights in heavy rain',
      camera: 'pan_right',
      transition: 'whip_pan',
      sfx: 'whoosh',
      overlayText: null,
      setting: 'city',
      weather: 'rain',
      shot: 'wide',
      characters: [
        {
          id: 'alex',
          role: 'founder',
          emotion: 'scared',
          action: 'run',
          speechBubble: 'HURRY UP!',
        },
        {
          id: 'sam',
          role: 'engineer',
          emotion: 'neutral',
          action: 'run',
          speechBubble: null,
        },
      ],
    },
    {
      id: 3,
      type: 'stat',
      narration:
        'The investor stared silently for ten agonizing seconds—then asked how fast we could ship to one hundred thousand users.',
      visualPrompt:
        'Modern office boardroom split focus between nervous founder and thoughtful investor',
      camera: 'slow_zoom_in',
      transition: 'cross_dissolve',
      sfx: 'pop',
      overlayText: '100,000 USERS',
      setting: 'office',
      weather: 'none',
      shot: 'split',
      characters: [
        {
          id: 'alex',
          role: 'founder',
          emotion: 'neutral',
          action: 'think',
          speechBubble: 'ONE BUTTON?',
        },
        {
          id: 'investor',
          role: 'vc',
          emotion: 'happy',
          action: 'talk',
          speechBubble: 'SHIP IT!',
        },
      ],
    },
    {
      id: 4,
      type: 'quote',
      narration:
        'That night we celebrated our first million-dollar term sheet—proving clarity always beats complexity.',
      visualPrompt:
        'Founders celebrating under golden stage spotlights with confetti sparkles',
      camera: 'slow_zoom_in',
      transition: 'flash_cut',
      sfx: 'ding',
      overlayText: '$1M TERM SHEET',
      setting: 'stage',
      weather: 'stars',
      shot: 'medium',
      characters: [
        {
          id: 'alex',
          role: 'founder',
          emotion: 'happy',
          action: 'celebrate',
          speechBubble: 'WE DID IT!',
        },
      ],
    },
  ],
};

export const SAMPLE_4_SCENE_ACTING_JSON = JSON.stringify(
  SAMPLE_4_SCENE_ACTING_SCRIPT,
  null,
  2,
);

export const SAMPLE_STICKMAN_SCRIPT: MasterScript = {
  title: 'Your Brain vs The Procrastination Boss',
  aspectRatio: '9:16',
  style: 'stick_figure',
  theme: 'dark_gold',
  bgmMood: 'upbeat',
  captionStyle: 'comic_burst',
  voiceDirection:
    'Fast, punchy storyteller. Snap the hook like a boss-fight intro, bounce with comic energy through the battle, land the final line with triumphant confidence.',
  endScreen: {
    enabled: true,
    ctaText: 'Follow for Part 2!',
  },
  scenes: [
    {
      id: 1,
      type: 'hook',
      narration:
        'Every deadline secretly spawns a boss fight inside your brain, and the boss is you.',
      visualPrompt:
        'Minimalist ink stickman stage, lone narrator pointing at a floating deadline clock, stark white lines on deep navy, comic energy',
      camera: 'punch_zoom_in',
      transition: 'flash_cut',
      sfx: 'deep_boom',
      overlayText: 'BRAIN BOSS FIGHT',
      setting: 'office',
      weather: 'none',
      shot: 'closeup',
      characters: [
        {
          id: 'hero',
          role: 'narrator',
          emotion: 'surprised',
          action: 'point',
          stickmanAccessory: 'pointer_stick',
          speechBubble: 'IT IS ME!',
        },
      ],
    },
    {
      id: 2,
      type: 'story',
      narration:
        'You dodge the first wave of tabs, but the boss counters with a three-hour highlight reel.',
      visualPrompt:
        'Two ink stickmen dueling on a glowing wireframe classroom stage, punch arcs and speed lines, readable silhouettes',
      camera: 'pan_right',
      transition: 'whip_pan',
      sfx: 'punch',
      overlayText: 'ROUND 1',
      setting: 'classroom',
      weather: 'none',
      shot: 'wide',
      characters: [
        {
          id: 'hero',
          role: 'fighter',
          emotion: 'angry',
          action: 'fight',
          stickmanAccessory: 'headband',
          speechBubble: 'FOCUS!',
        },
        {
          id: 'boss',
          role: 'villain',
          emotion: 'happy',
          action: 'dodge',
          stickmanAccessory: 'horns',
          speechBubble: 'NOPE!',
        },
      ],
    },
    {
      id: 3,
      type: 'stat',
      narration:
        'So you shake your head, shrug at the clock, and promise to start again tomorrow.',
      visualPrompt:
        'Ink stickman facepalming next to a shrugging friend in a wireframe office, floating question marks, comic staging',
      camera: 'slow_zoom_in',
      transition: 'cross_dissolve',
      sfx: 'pop',
      overlayText: 'PROCRASTINATION 1 — YOU 0',
      setting: 'office',
      weather: 'none',
      shot: 'split',
      characters: [
        {
          id: 'hero',
          role: 'founder',
          emotion: 'sad',
          action: 'facepalm',
          stickmanAccessory: 'tie',
          speechBubble: 'TOMORROW...',
        },
        {
          id: 'friend',
          role: 'student',
          emotion: 'neutral',
          action: 'shrug',
          stickmanAccessory: 'glasses',
          speechBubble: 'MAYBE?',
        },
      ],
    },
    {
      id: 4,
      type: 'quote',
      narration:
        'The only cheat code is one tiny start, so punch the first line and celebrate the win.',
      visualPrompt:
        'Triumphant ink stickman celebrating under glowing gold stage lights, confetti arcs, clean negative space',
      camera: 'slow_zoom_in',
      transition: 'flash_cut',
      sfx: 'levelup',
      overlayText: 'ONE TINY START',
      setting: 'stage',
      weather: 'embers',
      shot: 'medium',
      characters: [
        {
          id: 'hero',
          role: 'hero',
          emotion: 'happy',
          action: 'celebrate',
          stickmanAccessory: 'crown',
          speechBubble: 'LET US GO!',
        },
      ],
    },
  ],
};

export const SAMPLE_STICKMAN_JSON = JSON.stringify(
  SAMPLE_STICKMAN_SCRIPT,
  null,
  2,
);
