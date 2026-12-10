import { type BgmMood, type Scene, type SceneType } from '../types/script';

/**
 * Every feature is a bounded value in [0, 1] computed from the voice script,
 * so a mood score is a weighted sum that cannot be dominated by one long
 * narration. `sat()` is a Michaelis–Menten curve: hits per 100 words saturate
 * instead of growing without limit.
 */
function sat(x: number, half: number): number {
  if (!(x > 0)) {
    return 0;
  }
  return x / (x + half);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

type Feature =
  | 'threat'
  | 'mystery'
  | 'reveal'
  | 'wonder'
  | 'reflect'
  | 'nostalgia'
  | 'humor'
  | 'motion'
  | 'facts'
  | 'explain'
  | 'nature'
  | 'scare'
  | 'punchy'
  | 'longForm'
  | 'pace'
  | 'exclaim'
  | 'question'
  // One dedicated signal per newer genre. Each of these vocabularies is
  // genuinely absent from the original lexicon, so reusing an existing
  // feature would only make the new mood shadow the mood that already owns it.
  | 'occult'
  | 'heroic'
  | 'hustle'
  | 'business'
  | 'devotion'
  | 'headline'
  | 'retro'
  | 'roots';

const LEXICON: Partial<Record<Feature, ReadonlyArray<string>>> = {
  threat: [
    'kill', 'murder', 'dead', 'death', 'die', 'died', 'danger', 'blood', 'gun',
    'attack', 'violent', 'crime', 'criminal', 'police', 'arrest', 'stolen',
    'disappear', 'vanish', 'miss', 'accident', 'trap', 'chase', 'runaway',
    'dark', 'haunt', 'ghost', 'demon', 'monster', 'killer', 'threat', 'warning',
    'मौत', 'खून', 'डर', 'रात',
  ],
  mystery: [
    'secret', 'hidden', 'unknown', 'mystery', 'strange', 'weird', 'why', 'never',
    'nobody', 'no one', 'until', 'someone', 'something', 'question', 'rule',
    'forbidden', 'untold', 'conspiracy', 'clue', 'puzzle', 'रहस्य',
  ],
  reveal: [
    'reveal', 'truth', 'actually', 'finally', 'turns out', 'discovered', 'proof',
    'real reason', 'exposed', 'found', 'answer', 'inside', 'behind', 'sach', 'सच',
  ],
  wonder: [
    'universe', 'space', 'galaxy', 'planet', 'god', 'ancient', 'million',
    'billion', 'science', 'energy', 'future', 'technology', 'power', 'powerful',
    'record', 'biggest', 'deepest', 'fastest', 'imagine', 'what if', 'brain',
    'body', 'evolution', 'quantum',
  ],
  reflect: [
    'remember', 'forget', 'peace', 'quiet', 'alone', 'lonely', 'loss', 'lost',
    'grief', 'sad', 'cry', 'heal', 'breath', 'choose', 'time', 'life', 'love',
    'family', 'mother', 'father', 'friend', 'regret', 'lesson', 'meaning',
    'pyar', 'ज़िंदगी', 'दिल',
  ],
  nostalgia: [
    'childhood', 'school', 'college', 'hostel', 'street', 'monsoon', 'summer',
    'grandma', 'grandpa', 'dost', 'padosi', 'purana', 'old', '90s', '2000s',
    'tiffin', 'cricket', 'rain', 'chai', 'ad',
  ],
  humor: [
    'lol', 'lmao', 'funny', 'joke', 'prank', 'fail', 'failed', 'oops', 'haha',
    'crazy', 'insane', 'wild', 'bro', 'dude', 'omg', 'wow', 'noob', 'cringe',
    'savage', ' epic', 'meme', 'wasted', 'bhoot', 'hansi', 'mazak', 'मज़ा', 'हास्य',
  ],
  motion: [
    'run', 'ran', 'jump', 'leap', 'fight', 'fist', 'kick', 'punch', 'chase',
    'fast', 'quick', 'rush', 'race', 'boom', 'crash', 'slam', 'throw', 'catch',
    'win', 'winning', 'escape', 'dodged', 'speed', 'tears',
  ],
  facts: [
    'study', 'research', 'data', 'report', 'statistic', 'percent', 'survey',
    'evidence', 'according', 'number', 'facts', 'fact', 'ranking', 'recorded',
    'measured', 'increase', 'decrease', 'crore', 'lakh', 'rupees', 'dollar',
    'अनुसंधान', 'आंकड़े',
  ],
  explain: [
    'how', 'why', 'what', 'step', 'first', 'second', 'then', 'because', 'means',
    'example', 'difference', 'instead', 'works', 'work', 'used', 'use', 'method',
    'process', 'reason', 'kaise', 'kyu', 'tarika', 'कैसे', 'क्यों',
  ],
  nature: [
    'forest', 'river', 'mountain', 'ocean', 'sea', 'sky', 'rain', 'morning',
    'sunset', 'sunrise', 'beach', 'tree', 'bird', 'field', 'garden', 'wind',
    'cloud', 'storm', 'प्रकृति', 'कुदरत',
  ],
  // Deliberately excludes "dark"/"blood"/"night": those already belong to
  // `threat`, so `dread` can only win on genuinely occult wording.
  occult: [
    'curse', 'cursed', 'demon', 'devil', 'ghost', 'haunt', 'ritual', 'witch',
    'spirit', 'possess', 'occult', 'phantom', 'jinn', 'bhoot', 'nightmare',
    'creep', 'whisper', 'grave', 'exorcis', 'satan', 'evil', 'voodoo',
    'apparition', 'poltergeist', 'shaman', 'tantrik', 'chudail', 'witchcraft',
    'black magic', 'pret', 'भूत', 'चुड़ैल',
  ],
  // No "win"/"fight"/"race": those belong to `motion`, so `epic` needs its own
  // war-and-legend vocabulary instead of shadowing the action listicles.
  heroic: [
    'war', 'battle', 'hero', 'legend', 'empire', 'army', 'soldier', 'victory',
    'conquer', 'kingdom', 'throne', 'sword', 'warrior', 'sacrifice', 'freedom',
    'glory', 'champion', 'defend', 'crown', 'dynasty', 'rebellion', 'वीर',
    'युद्ध', 'राजा',
  ],
  // No "bro"/"dude"/"wild": those already sit in `humor`, which would let a
  // prank script drift onto the trap bed.
  hustle: [
    'gang', 'money', 'cash', 'hustle', 'flex', 'lit', 'drip', 'rap', 'beat',
    'crew', 'grind', 'swag', 'mixtape', 'bars', 'hood', 'rich', 'stack',
    'hype', 'bling', 'playlist', 'पैसा', 'गैंग',
  ],
  business: [
    'business', 'company', 'startup', 'market', 'revenue', 'growth', 'strategy',
    'client', 'team', 'product', 'brand', 'sales', 'profit', 'investor',
    'customer', 'career', 'salary', 'deal', 'pitch', 'launch', 'scale',
    'बिज़नेस', 'कंपनी',
  ],
  devotion: [
    'god', 'prayer', 'pray', 'temple', 'bhagwan', 'puja', 'soul', 'faith',
    'mantra', 'devotion', 'blessing', 'shrine', 'spiritual', 'worship', 'aarti',
    'guru', 'dharma', 'bhajan', 'divine', 'grace', 'saint', 'heaven', 'ram',
    'krishna', 'allah', 'waheguru', 'भगवान', 'प्रार्थना', 'आत्मा',
  ],
  // No "report": `facts` already owns it and the documentary explainer leans
  // on it heavily.
  headline: [
    'breaking', 'news', 'update', 'alert', 'urgent', 'live', 'announced',
    'confirm', 'headline', 'official', 'statement', 'press', 'latest',
    'bulletin', 'correspondent', 'anchor', 'developing', 'exclusive',
    'खबर', 'समाचार',
  ],
  // No "future"/"technology": `wonder` owns those and the scale-and-science
  // narration depends on them.
  retro: [
    'neon', 'retro', '80s', 'cyber', 'synth', 'arcade', 'pixel', 'robot',
    'glitch', 'laser', 'vaporwave', 'hologram', 'matrix', 'outrun', 'disco',
    'digital', 'grid', 'synthwave',
  ],
  // No "old"/"village"-adjacent nostalgia words: `nostalgia` owns them.
  roots: [
    'village', 'folk', 'acoustic', 'guitar', 'harvest', 'hometown', 'grandmother',
    'ballad', 'soil', 'crop', 'tradition', 'ancestor', 'kisan', 'song', 'singer',
    'melody', 'tune', 'fiddle', 'banjo', 'homestead', 'barn', 'खेत', 'गाँव',
  ],
};

/**
 * Mood = Σ coefficient × feature. Positive coefficients per mood sum to 1;
 * penalties subtract. Tuned so a horror hook cannot score as "comic" and a
 * stat-heavy explainer cannot score as "calm".
 */
const AFFINITIES: Record<Exclude<BgmMood, 'none'>, Partial<Record<Feature, number>>> = {
  suspense: {
    threat: 0.30,
    mystery: 0.22,
    scare: 0.18,
    reveal: 0.08,
    longForm: 0.07,
    question: 0.05,
    humor: -0.22,
    facts: -0.10,
  },
  upbeat: {
    pace: 0.26,
    motion: 0.22,
    exclaim: 0.16,
    reveal: 0.08,
    humor: 0.08,
    facts: 0.06,
    threat: -0.16,
    reflect: -0.10,
  },
  calm: {
    reflect: 0.30,
    nature: 0.20,
    longForm: 0.16,
    question: 0.10,
    reveal: 0.06,
    pace: 0.04,
    humor: -0.14,
    motion: -0.12,
  },
  lofi: {
    nostalgia: 0.32,
    reflect: 0.20,
    longForm: 0.14,
    nature: 0.08,
    explain: 0.06,
    facts: -0.12,
    threat: -0.10,
  },
  cinematic: {
    wonder: 0.26,
    reveal: 0.18,
    threat: 0.12,
    longForm: 0.14,
    reflect: 0.10,
    mystery: 0.08,
    facts: 0.06,
    humor: -0.18,
  },
  comic: {
    humor: 0.34,
    exclaim: 0.16,
    punchy: 0.16,
    motion: 0.14,
    reveal: 0.06,
    nature: 0.04,
    threat: -0.24,
    longForm: -0.08,
  },
  documentary: {
    facts: 0.30,
    explain: 0.24,
    wonder: 0.12,
    reveal: 0.10,
    longForm: 0.08,
    nature: 0.06,
    humor: -0.12,
    threat: -0.08,
  },
  // Each newer genre leads with its own feature and only borrows the shared
  // ones at low weight, so the seven original fixtures keep resolving to the
  // seven original moods.
  dread: {
    occult: 0.40,
    threat: 0.20,
    mystery: 0.16,
    scare: 0.14,
    longForm: 0.10,
    humor: -0.20,
    facts: -0.10,
  },
  epic: {
    heroic: 0.40,
    motion: 0.18,
    wonder: 0.14,
    reveal: 0.12,
    exclaim: 0.10,
    longForm: 0.06,
    humor: -0.18,
    facts: -0.10,
  },
  trap: {
    hustle: 0.40,
    punchy: 0.16,
    pace: 0.16,
    humor: 0.14,
    exclaim: 0.14,
    threat: -0.14,
    reflect: -0.12,
  },
  corporate: {
    business: 0.42,
    explain: 0.18,
    facts: 0.14,
    longForm: 0.10,
    reveal: 0.10,
    pace: 0.06,
    humor: -0.14,
    threat: -0.14,
  },
  devotional: {
    devotion: 0.44,
    reflect: 0.18,
    nature: 0.12,
    longForm: 0.12,
    wonder: 0.08,
    pace: 0.06,
    humor: -0.16,
    motion: -0.12,
  },
  news: {
    headline: 0.40,
    facts: 0.18,
    pace: 0.16,
    explain: 0.12,
    question: 0.08,
    punchy: 0.06,
    humor: -0.14,
    reflect: -0.12,
  },
  synthwave: {
    retro: 0.42,
    wonder: 0.16,
    motion: 0.14,
    pace: 0.12,
    mystery: 0.10,
    exclaim: 0.06,
    reflect: -0.14,
    facts: -0.10,
  },
  folk: {
    roots: 0.42,
    nature: 0.18,
    nostalgia: 0.16,
    reflect: 0.12,
    longForm: 0.12,
    humor: -0.12,
    motion: -0.10,
  },
};

/** Order used only to break exact score ties, so results stay deterministic. */
const MOOD_TIE_BREAK: ReadonlyArray<Exclude<BgmMood, 'none'>> = [
  'suspense',
  'upbeat',
  'calm',
  'lofi',
  'cinematic',
  'comic',
  'documentary',
  'dread',
  'epic',
  'trap',
  'corporate',
  'devotional',
  'news',
  'synthwave',
  'folk',
];

const TIE_BREAK_INDEX = new Map<string, number>(
  MOOD_TIE_BREAK.map((mood, index) => [mood, index]),
);

const SETTING_AFFINITY: Partial<
  Record<NonNullable<Scene['setting']>, Partial<Record<Exclude<BgmMood, 'none'>, number>>>
> = {
  night_rooftop: { suspense: 0.10, lofi: 0.05 },
  hospital: { suspense: 0.08, calm: 0.06 },
  forest: { calm: 0.08 },
  beach: { calm: 0.06, lofi: 0.04 },
  mountain: { cinematic: 0.06, calm: 0.04 },
  ocean: { cinematic: 0.06 },
  night_sky: { cinematic: 0.08, lofi: 0.04 },
  stadium: { upbeat: 0.08, comic: 0.04 },
  market: { upbeat: 0.06, documentary: 0.04 },
  city: { upbeat: 0.05, documentary: 0.05 },
  office: { documentary: 0.06 },
  classroom: { documentary: 0.06, lofi: 0.04 },
  stage: { upbeat: 0.06, cinematic: 0.04 },
  desert: { cinematic: 0.05, calm: 0.04 },
  abstract: { cinematic: 0.05 },
  room: { calm: 0.04, lofi: 0.04 },
  // Environment-kit locations. Small biases only — they nudge a scene's
  // setting, they never override the narration evidence.
  // Interiors
  kitchen: { folk: 0.06, calm: 0.04 },
  library: { lofi: 0.06, documentary: 0.05 },
  laboratory: { documentary: 0.06, news: 0.04 },
  factory: { documentary: 0.05, epic: 0.04 },
  garage: { trap: 0.05, comic: 0.04 },
  cafe: { lofi: 0.06, folk: 0.04 },
  courtroom: { news: 0.07, suspense: 0.05 },
  temple: { devotional: 0.10 },
  // Urban & transit
  alley: { trap: 0.07, suspense: 0.05 },
  construction: { documentary: 0.05, epic: 0.04 },
  highway: { synthwave: 0.06, upbeat: 0.05 },
  airport: { news: 0.05, corporate: 0.04 },
  train_station: { lofi: 0.05, folk: 0.04 },
  subway: { trap: 0.05, synthwave: 0.05 },
  bridge: { cinematic: 0.05, epic: 0.04 },
  harbor: { folk: 0.05, calm: 0.04 },
  cyber_city: { synthwave: 0.10 },
  // Nature
  park: { calm: 0.06, folk: 0.04 },
  jungle: { cinematic: 0.05, dread: 0.05 },
  cave: { dread: 0.08, suspense: 0.04 },
  waterfall: { calm: 0.07, cinematic: 0.04 },
  farm: { folk: 0.09 },
  village: { folk: 0.09, devotional: 0.04 },
  river: { calm: 0.06, folk: 0.04 },
  tundra: { dread: 0.05, cinematic: 0.05 },
  volcano: { epic: 0.06, dread: 0.04 },
  canyon: { cinematic: 0.06, epic: 0.04 },
  swamp: { dread: 0.07, suspense: 0.04 },
  // History & fantasy
  palace: { epic: 0.07, devotional: 0.04 },
  battlefield: { epic: 0.10 },
  castle: { epic: 0.07, cinematic: 0.04 },
  ruins: { dread: 0.06, cinematic: 0.05 },
  pyramid: { cinematic: 0.06, dread: 0.05 },
  graveyard: { dread: 0.10 },
  dungeon: { dread: 0.09, suspense: 0.04 },
  // Sci-fi & abstract
  spaceship: { cinematic: 0.06, synthwave: 0.05 },
  space: { cinematic: 0.07, synthwave: 0.04 },
  moon_surface: { cinematic: 0.06, dread: 0.04 },
  vr_grid: { synthwave: 0.09 },
  abyss: { dread: 0.09, cinematic: 0.04 },
};

const TYPE_WEIGHT: Record<SceneType, number> = {
  hook: 0.3,
  stat: 0.12,
  quote: -0.12,
  story: 0.02,
};

const FEATURE_LABEL: Record<Feature, string> = {
  threat: 'danger / crime words',
  mystery: 'unanswered questions',
  reveal: 'revelation wording',
  wonder: 'scale / science words',
  reflect: 'emotional reflection',
  nostalgia: 'memory / childhood words',
  humor: 'jokes & reactions',
  motion: 'action verbs',
  facts: 'numbers & sources',
  explain: 'how-it-works wording',
  nature: 'place & weather words',
  scare: 'scripted scare beats',
  punchy: 'very short sentences',
  longForm: 'long sentences',
  pace: 'narration speed',
  exclaim: 'exclamation density',
  question: 'questions per scene',
  occult: 'occult / paranormal words',
  heroic: 'war, hero & legend words',
  hustle: 'hip-hop & street words',
  business: 'business & product words',
  devotion: 'prayer & spiritual words',
  headline: 'breaking-news wording',
  retro: 'retro / neon / cyber words',
  roots: 'folk, harvest & tradition words',
};

export interface BgmSceneInput {
  narration?: string;
  type?: SceneType;
  setting?: Scene['setting'];
  weather?: Scene['weather'];
  scare?: unknown;
  startSec?: number;
  endSec?: number;
}

export interface BgmAnalysisOptions {
  declaredMood?: BgmMood;
  totalDurationSec?: number;
  /** Weight of the script's own `bgmMood` on top of the text evidence. */
  declaredPrior?: number;
}

export interface BgmAnalysis {
  mood: BgmMood;
  declared: BgmMood;
  changed: boolean;
  confidence: number;
  energy: number;
  features: Record<Feature, number>;
  scores: Array<{ mood: Exclude<BgmMood, 'none'>; score: number }>;
  reasons: string[];
}

function countStems(
  text: string,
  tokens: ReadonlyArray<string>,
  stems: ReadonlyArray<string>,
): number {
  let hits = 0;
  for (const stem of stems) {
    if (stem.includes(' ')) {
      if (text.includes(stem)) {
        hits += 1;
      }
      continue;
    }
    for (const token of tokens) {
      if (token.startsWith(stem)) {
        hits += 1;
      }
    }
  }
  return hits;
}

function extractFeatures(
  scenes: ReadonlyArray<BgmSceneInput>,
  totalDurationSec: number,
): Record<Feature, number> {
  const narration = scenes
    .map((scene) => (typeof scene.narration === 'string' ? scene.narration : ''))
    .join(' ');
  const lower = narration.toLowerCase();
  const tokens = lower.split(/[^0-9a-zà-ÿ₹%$']+/).filter(Boolean);
  const wordCount = Math.max(1, tokens.length);

  const sentences = narration
    .split(/[.!?]+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const sentenceCount = Math.max(1, sentences.length);
  const sentenceWords = sentences.map(
    (sentence) => sentence.split(/\s+/).filter(Boolean).length,
  );
  const avgSentenceWords =
    sentenceWords.reduce((sum, count) => sum + count, 0) / sentenceCount;
  const shortShare =
    sentenceWords.filter((count) => count <= 6).length / sentenceCount;

  const questions = (narration.match(/\?/g) ?? []).length;
  const exclamations = (narration.match(/!/g) ?? []).length;
  const numericTokens = tokens.filter((token) => /[0-9]/.test(token)).length;
  const upperShouty = scenes.some((scene) =>
    typeof scene.narration === 'string' && scene.narration.length > 12
      ? scene.narration.replace(/[^A-Z]/g, '').length /
          Math.max(1, scene.narration.replace(/[^A-Za-z]/g, '').length) >
        0.4
      : false,
  );
  const emoji = (narration.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) ?? []).length;

  const rate = (hits: number): number => (hits / wordCount) * 100;
  const durationSec = Math.max(
    1,
    totalDurationSec ||
      scenes.reduce(
        (max, scene) => Math.max(max, Number.isFinite(scene.endSec) ? (scene.endSec as number) : 0),
        0,
      ) ||
      wordCount / 2.5,
  );
  const wordsPerSec = wordCount / durationSec;

  const scareCues = scenes.filter((scene) => Boolean(scene.scare)).length;
  const features: Record<Feature, number> = {
    threat: sat(rate(countStems(lower, tokens, LEXICON.threat ?? [])), 2.2),
    mystery: sat(rate(countStems(lower, tokens, LEXICON.mystery ?? [])), 3),
    reveal: sat(rate(countStems(lower, tokens, LEXICON.reveal ?? [])), 1.6),
    wonder: sat(rate(countStems(lower, tokens, LEXICON.wonder ?? [])), 2),
    reflect: sat(rate(countStems(lower, tokens, LEXICON.reflect ?? [])), 3.2),
    nostalgia: sat(rate(countStems(lower, tokens, LEXICON.nostalgia ?? [])), 2.2),
    humor: clamp01(
      sat(rate(countStems(lower, tokens, LEXICON.humor ?? [])), 2) +
        (emoji / wordCount) * 12 +
        (upperShouty ? 0.2 : 0),
    ),
    motion: sat(rate(countStems(lower, tokens, LEXICON.motion ?? [])), 3),
    facts: clamp01(
      sat(rate(countStems(lower, tokens, LEXICON.facts ?? [])), 1.8) +
        sat(rate(numericTokens), 4),
    ),
    explain: sat(rate(countStems(lower, tokens, LEXICON.explain ?? [])), 4),
    nature: sat(rate(countStems(lower, tokens, LEXICON.nature ?? [])), 2),
    scare: sat((scareCues / Math.max(1, scenes.length)) * 100, 45),
    punchy: shortShare,
    longForm: sat(avgSentenceWords, 24),
    pace: clamp01((wordsPerSec - 2.1) / 2.1),
    exclaim: sat((exclamations / sentenceCount) * 100, 45),
    question: sat((questions / sentenceCount) * 100, 40),
    occult: sat(rate(countStems(lower, tokens, LEXICON.occult ?? [])), 2.4),
    heroic: sat(rate(countStems(lower, tokens, LEXICON.heroic ?? [])), 2.4),
    hustle: sat(rate(countStems(lower, tokens, LEXICON.hustle ?? [])), 2.2),
    business: sat(rate(countStems(lower, tokens, LEXICON.business ?? [])), 2.6),
    devotion: sat(rate(countStems(lower, tokens, LEXICON.devotion ?? [])), 2.6),
    headline: sat(rate(countStems(lower, tokens, LEXICON.headline ?? [])), 2.4),
    retro: sat(rate(countStems(lower, tokens, LEXICON.retro ?? [])), 2.4),
    roots: sat(rate(countStems(lower, tokens, LEXICON.roots ?? [])), 2.4),
  };
  return features;
}

function typeShares(
  scenes: ReadonlyArray<BgmSceneInput>,
): Record<SceneType, number> {
  const shares: Record<SceneType, number> = {
    hook: 0,
    story: 0,
    stat: 0,
    quote: 0,
  };
  if (scenes.length === 0) {
    return shares;
  }
  for (const scene of scenes) {
    const type = scene.type ?? 'story';
    shares[type] += 1;
  }
  (Object.keys(shares) as SceneType[]).forEach((type) => {
    shares[type] /= scenes.length;
  });
  return shares;
}

/**
 * Deterministic mood detection from the voice script. `declaredMood` (the
 * script's own `bgmMood`) enters as a prior, so auto mode confirms the author's
 * intent instead of overriding it on thin evidence.
 */
export function analyzeBgmForScript(
  scenes: ReadonlyArray<BgmSceneInput>,
  options: BgmAnalysisOptions = {},
): BgmAnalysis {
  const declared = options.declaredMood ?? 'none';
  const priorWeight = options.declaredPrior ?? 0.26;
  const features = extractFeatures(scenes, options.totalDurationSec ?? 0);
  const shares = typeShares(scenes);

  const scored = MOOD_TIE_BREAK.map((mood) => {
    const affinity = AFFINITIES[mood];
    let score = 0;
    for (const [feature, weight] of Object.entries(affinity)) {
      score += (weight as number) * features[feature as Feature];
    }

    // Structural evidence: stats pull to documentary, scare beats to suspense.
    score += shares.stat * 0.3 * features.facts;
    score += shares.quote * (mood === 'cinematic' || mood === 'calm' ? 0.12 : 0);
    score += shares.hook * (mood === 'suspense' ? features.question * 0.14 : features.pace * 0.1);

    for (const scene of scenes) {
      const bias = scene.setting ? SETTING_AFFINITY[scene.setting] : undefined;
      const biasValue = bias?.[mood];
      if (biasValue) {
        score += biasValue / Math.max(1, scenes.length);
      }
    }

    if (declared === mood) {
      score += priorWeight;
    }
    return { mood, score: clamp01(score) };
  }).sort(
    (a, b) =>
      b.score - a.score ||
      (TIE_BREAK_INDEX.get(a.mood) ?? 0) - (TIE_BREAK_INDEX.get(b.mood) ?? 0),
  );

  const best = scored[0];
  const runnerUp = scored[1] ?? { score: 0 };
  const margin = best.score > 0 ? (best.score - runnerUp.score) / best.score : 0;
  const changed = declared !== 'none' && declared !== best.mood;

  const reasons: string[] = [];
  const affinity = AFFINITIES[best.mood];
  const contributions = (Object.keys(affinity) as Feature[])
    .filter((feature) => (affinity[feature] ?? 0) > 0 && features[feature] > 0.02)
    .map((feature) => ({
      feature,
      value: (affinity[feature] ?? 0) * features[feature],
    }))
    .sort((a, b) => b.value - a.value || a.feature.localeCompare(b.feature))
    .slice(0, 3);
  for (const entry of contributions) {
    reasons.push(
      `${FEATURE_LABEL[entry.feature]} ${Math.round(features[entry.feature] * 100)}%`,
    );
  }
  if (changed) {
    reasons.unshift(`declared "${declared}" had weaker evidence`);
  }

  const energy = clamp01(
    0.32 +
      0.28 * features.pace +
      0.18 * features.exclaim +
      0.16 * (1 - features.longForm) +
      0.1 * shares.hook,
  );

  return {
    mood: best.mood,
    declared,
    changed,
    confidence: clamp01(margin),
    energy,
    features,
    scores: scored,
    reasons,
  };
}

/**
 * Arrangement intensity over the timeline: base energy from the analysis plus a
 * decaying bump at every scene start, scaled by scene type. Pure function of
 * (time, scenes, base), so preview and export see the same curve.
 */
export function sceneEnergyAt(
  timeSec: number,
  scenes: ReadonlyArray<BgmSceneInput>,
  base: number,
): number {
  let value = clamp01(base);
  for (const scene of scenes) {
    const start = Number.isFinite(scene.startSec) ? (scene.startSec as number) : 0;
    const end = Number.isFinite(scene.endSec) ? (scene.endSec as number) : start;
    if (timeSec < start || timeSec > end + 3) {
      continue;
    }
    const weight = TYPE_WEIGHT[scene.type ?? 'story'];
    const sinceStart = timeSec - start;
    const bump = weight * Math.exp(-sinceStart / 2.5);
    value += bump;
  }
  return clamp01(value);
}

export const BGM_ENERGY_RATE_HZ = 20;

export function buildBgmEnergyCurve(
  scenes: ReadonlyArray<BgmSceneInput>,
  totalDurationSec: number,
  base: number,
  rateHz = BGM_ENERGY_RATE_HZ,
): { times: number[]; values: number[] } {
  const safeRate = Number.isFinite(rateHz) && rateHz > 0 ? rateHz : BGM_ENERGY_RATE_HZ;
  const stepSec = 1 / safeRate;
  const total = Math.max(0, totalDurationSec);
  const times: number[] = [];
  const values: number[] = [];
  for (let t = 0; t <= total + 1e-6; t += stepSec) {
    times.push(t);
    values.push(sceneEnergyAt(t, scenes, base));
  }
  return { times, values };
}
