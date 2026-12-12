import { z } from 'zod';

export const ASPECT_RATIOS = ['9:16', '16:9', '4:5', '1:1'] as const;

export const SCRIPT_LANGUAGES = ['en', 'hi', 'roman_urdu'] as const;

export const CAPTION_STYLES = [
  'hormozi_pop',
  'karaoke_pill',
  'neon_glow',
  'editorial_box',
  'comic_burst',
  'typewriter_mono',
  'minimal_sub',
] as const;

export const CAPTION_POSITIONS = ['bottom', 'center', 'top'] as const;

export const CAPTION_COLOR_PRESETS = [
  'theme',
  'ink_on_paper',
  'paper_on_ink',
  'vermilion_pop',
  'highlighter',
  'blueprint',
  'mono_white',
] as const;

export const DEFAULT_CAPTION_STYLE: CaptionStyle = 'hormozi_pop';
export const DEFAULT_CAPTION_POSITION: CaptionPosition = 'bottom';
export const DEFAULT_CAPTION_SCALE = 1;
export const DEFAULT_CAPTION_COLOR_PRESET: CaptionColorPreset = 'theme';

export interface CaptionSettings {
  style: CaptionStyle;
  position: CaptionPosition;
  scale: number;
  enabled: boolean;
  colorPreset: CaptionColorPreset;
}

export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  style: DEFAULT_CAPTION_STYLE,
  position: DEFAULT_CAPTION_POSITION,
  scale: DEFAULT_CAPTION_SCALE,
  enabled: true,
  colorPreset: DEFAULT_CAPTION_COLOR_PRESET,
};

export function clampCaptionScale(value: unknown, fallback = DEFAULT_CAPTION_SCALE): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(2, Math.max(0.5, numeric));
}

export function normalizeCaptionSettings(raw: unknown): CaptionSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_CAPTION_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const style = (CAPTION_STYLES as readonly string[]).includes(obj.style as string)
    ? (obj.style as CaptionStyle)
    : DEFAULT_CAPTION_STYLE;
  const position = (CAPTION_POSITIONS as readonly string[]).includes(
    obj.position as string,
  )
    ? (obj.position as CaptionPosition)
    : DEFAULT_CAPTION_POSITION;
  const colorPreset = (CAPTION_COLOR_PRESETS as readonly string[]).includes(
    obj.colorPreset as string,
  )
    ? (obj.colorPreset as CaptionColorPreset)
    : DEFAULT_CAPTION_COLOR_PRESET;
  return {
    style,
    position,
    scale: clampCaptionScale(obj.scale),
    enabled: obj.enabled !== false,
    colorPreset,
  };
}

/**
 * Resolves caption rendering settings from a (possibly legacy) Master Script,
 * falling back to `hormozi_pop` for backwards compatibility.
 */
export function resolveCaptionSettings(script: {
  captionStyle?: CaptionStyle;
  captionPosition?: CaptionPosition;
  captionScale?: number;
  captionEnabled?: boolean;
  captionColorPreset?: CaptionColorPreset;
} | null | undefined): CaptionSettings {
  if (!script) {
    return { ...DEFAULT_CAPTION_SETTINGS };
  }
  return normalizeCaptionSettings({
    style: script.captionStyle ?? DEFAULT_CAPTION_STYLE,
    position: script.captionPosition ?? DEFAULT_CAPTION_POSITION,
    scale: script.captionScale ?? DEFAULT_CAPTION_SCALE,
    enabled: script.captionEnabled ?? true,
    colorPreset: script.captionColorPreset ?? DEFAULT_CAPTION_COLOR_PRESET,
  });
}

/**
 * Canonicalizes script language values, tolerating legacy labels and
 * perso-Arabic/Latin Urdu aliases such as "ur" and "ur-Latn".
 */
export const ScriptLanguageSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (['ur', 'ur_latn', 'roman_urdu', 'urdu'].includes(normalized)) {
      return 'roman_urdu';
    }
    if (['hi', 'hindi', 'hin'].includes(normalized)) return 'hi';
    if (['en', 'english', 'eng'].includes(normalized)) return 'en';
    return normalized;
  },
  z.enum(SCRIPT_LANGUAGES, {
    errorMap: () => ({
      message: `language must be one of: ${SCRIPT_LANGUAGES.join(', ')}.`,
    }),
  }),
);

export const CORE_VISUAL_STYLES = [
  'flat_vector',
  'comic',
  'paper_cutout',
  'horror',
  'chalkboard',
  'glow_sketch',
  'pixel_art',
  'mythology',
] as const;

export const VISUAL_STYLES = [
  ...CORE_VISUAL_STYLES,
  // Backwards-compatible aliases & AI image mode
  'story_ai',
  'whiteboard_sketch',
  'stick_figure',
  'neon_cyber',
] as const;

const VISUAL_STYLE_ALIASES: Record<string, VisualStyle> = {
  stickman: 'stick_figure',
  stick_man: 'stick_figure',
  stick_men: 'stick_figure',
  stickman_animation: 'stick_figure',
  stick_figures: 'stick_figure',
  stickfigure: 'stick_figure',
  stick: 'stick_figure',
  whiteboard: 'whiteboard_sketch',
  whiteboard_sketch_marker: 'whiteboard_sketch',
  neon: 'neon_cyber',
  cyberpunk: 'neon_cyber',
};

export const VisualStyleSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!normalized) return normalized;
    if ((VISUAL_STYLES as readonly string[]).includes(normalized)) {
      return normalized;
    }
    return VISUAL_STYLE_ALIASES[normalized] ?? normalized;
  },
  z.enum(VISUAL_STYLES, {
    errorMap: () => ({
      message: `style must be one of: ${VISUAL_STYLES.join(', ')}.`,
    }),
  }),
);

export function normalizeVisualStyle(value: unknown): VisualStyle | undefined {
  const parsed = VisualStyleSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export const SHOT_TYPES = ['wide', 'medium', 'closeup', 'split'] as const;
export const THEMES = ['dark_gold', 'neon', 'clean_light'] as const;
export const BGM_MOODS = [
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
  'none',
] as const;
export const SCENE_TYPES = ['hook', 'story', 'stat', 'quote'] as const;
export const CAMERA_MOVES = [
  'punch_zoom_in',
  'slow_zoom_in',
  'pan_left',
  'pan_right',
  'shake',
] as const;
export const TRANSITIONS = ['flash_cut', 'whip_pan', 'cross_dissolve'] as const;
export const SFX_OPTIONS = [
  'deep_boom',
  'whoosh',
  'pop',
  'ding',
  'riser',
  'impact',
  'tick',
  'none',
  // Motion & transitions
  'swoosh',
  'whip',
  'wingflap',
  'arrow',
  'shutter',
  // Impacts
  'punch',
  'boom',
  'explosion',
  'thud',
  'slam',
  'stab',
  // UI, coins & positive cues
  'click',
  'chime',
  'coin',
  'cash',
  'bell',
  'temple_bell',
  'gong',
  'success',
  'levelup',
  'reveal',
  'jump',
  'ring',
  'applause',
  // Tension, horror & sci-fi
  'suspense',
  'heartbeat',
  'sting',
  'scream',
  'glitch',
  'laser',
  'zap',
  'thunder',
  'roar',
  'conch',
  'damru',
  'om',
  'flute',
  // Ambience & environment
  'wind',
  'rain',
  'fire_crackle',
  'engine',
  'footsteps',
  'door_creak',
  'siren',
  // Detail & reaction
  'typing',
  'sword',
  'glass_break',
  'crowd_gasp',
  'notification',
  // Cinematic accents
  'sub_drop',
  'braam',
] as const;

export const SCRIPT_FORMATS = ['story', 'rules', 'pov'] as const;
export const SCENE_LAYOUTS = [
  'hero',
  'duo',
  'flow',
  'grid',
  'orbit',
  'scene',
  'person',
  'number',
  'bars',
  'list',
  'quote',
] as const;
export const HORROR_LIGHTS = [
  'normal',
  'flicker',
  'off',
  'torch',
  'candle',
  'lantern',
  'lightning',
  'red',
] as const;

/**
 * Story locations added on top of the original set. Every one of these has a
 * full backdrop in `src/render/environmentKit.ts`, so the renderer treats them
 * exactly like the hand-written worlds.
 */
export const KIT_SCENE_SETTINGS = [
  // Interiors
  'kitchen',
  'library',
  'laboratory',
  'factory',
  'garage',
  'cafe',
  'courtroom',
  'temple',
  // Urban & transit
  'alley',
  'construction',
  'highway',
  'airport',
  'train_station',
  'subway',
  'bridge',
  'harbor',
  'cyber_city',
  // Nature
  'park',
  'jungle',
  'cave',
  'waterfall',
  'farm',
  'village',
  'river',
  'tundra',
  'volcano',
  'canyon',
  'swamp',
  // History & fantasy
  'palace',
  'battlefield',
  'castle',
  'ruins',
  'pyramid',
  'graveyard',
  'dungeon',
  // Sci-fi & abstract
  'spaceship',
  'space',
  'moon_surface',
  'vr_grid',
  'abyss',
] as const;

export const SCENE_SETTINGS = [
  'city',
  'forest',
  'room',
  'night_sky',
  'ocean',
  'desert',
  'office',
  'stage',
  'abstract',
  'beach',
  'mountain',
  'stadium',
  'market',
  'classroom',
  'night_rooftop',
  'hospital',
  ...KIT_SCENE_SETTINGS,
] as const;

/**
 * Tolerant aliases emitted by LLMs for the supported scene settings.
 * Canonical values always win, so existing scripts keep their exact meaning
 * (e.g. `ocean` stays the open-water setting rather than folding into `beach`).
 */
const SCENE_SETTING_ALIASES: Record<string, SceneSetting> = {
  rooftop: 'night_rooftop',
  roof: 'night_rooftop',
  rooftop_at_night: 'night_rooftop',
  night_roof: 'night_rooftop',
  night_rooftop: 'night_rooftop',
  terrace: 'night_rooftop',
  bazaar: 'market',
  marketplace: 'market',
  market_street: 'market',
  street_market: 'market',
  shop: 'market',
  store: 'market',
  school: 'classroom',
  lecture_hall: 'classroom',
  classroom: 'classroom',
  arena: 'stadium',
  ground: 'stadium',
  pitch: 'stadium',
  sports_ground: 'stadium',
  stadium: 'stadium',
  hills: 'mountain',
  hill: 'mountain',
  peak: 'mountain',
  peaks: 'mountain',
  valley: 'mountain',
  mountains: 'mountain',
  mountain_range: 'mountain',
  beach: 'beach',
  sea: 'beach',
  seashore: 'beach',
  seaside: 'beach',
  shore: 'beach',
  coast: 'beach',
  coastline: 'beach',
  ocean_shore: 'beach',
  clinic: 'hospital',
  ward: 'hospital',
  infirmary: 'hospital',
  hospital: 'hospital',
  sand: 'desert',
  dunes: 'desert',
  dune: 'desert',
  desert: 'desert',
};

/** Tolerant aliases for the environment-kit locations. */
const KIT_SETTING_ALIASES: Record<string, SceneSetting> = {
  kitchenette: 'kitchen',
  cooking: 'kitchen',
  kitchen_room: 'kitchen',
  study: 'library',
  reading_room: 'library',
  archive: 'library',
  lab: 'laboratory',
  science_lab: 'laboratory',
  research_lab: 'laboratory',
  plant: 'factory',
  warehouse: 'factory',
  industrial: 'factory',
  factory_floor: 'factory',
  workshop: 'garage',
  car_workshop: 'garage',
  parking_garage: 'garage',
  coffee_shop: 'cafe',
  coffeeshop: 'cafe',
  restaurant: 'cafe',
  diner: 'cafe',
  court: 'courtroom',
  tribunal: 'courtroom',
  hearing_room: 'courtroom',
  shrine: 'temple',
  mandir: 'temple',
  mosque: 'temple',
  gurudwara: 'temple',
  church: 'temple',
  ashram: 'temple',
  back_alley: 'alley',
  alleyway: 'alley',
  backstreet: 'alley',
  gali: 'alley',
  narrow_street: 'alley',
  construction_site: 'construction',
  building_site: 'construction',
  scaffolding: 'construction',
  road: 'highway',
  motorway: 'highway',
  expressway: 'highway',
  airport_terminal: 'airport',
  runway: 'airport',
  tarmac: 'airport',
  railway_station: 'train_station',
  station: 'train_station',
  platform: 'train_station',
  metro: 'subway',
  metro_station: 'subway',
  underground: 'subway',
  tube: 'subway',
  overpass: 'bridge',
  flyover: 'bridge',
  suspension_bridge: 'bridge',
  port: 'harbor',
  dock: 'harbor',
  docks: 'harbor',
  pier: 'harbor',
  jetty: 'harbor',
  wharf: 'harbor',
  futuristic_city: 'cyber_city',
  future_city: 'cyber_city',
  sci_fi_city: 'cyber_city',
  neon_city: 'cyber_city',
  megacity: 'cyber_city',
  garden: 'park',
  public_park: 'park',
  city_park: 'park',
  rainforest: 'jungle',
  tropical_forest: 'jungle',
  wild_forest: 'jungle',
  cavern: 'cave',
  grotto: 'cave',
  mine: 'cave',
  falls: 'waterfall',
  cascade: 'waterfall',
  farmland: 'farm',
  farmyard: 'farm',
  crop_field: 'farm',
  fields: 'farm',
  barn: 'farm',
  hamlet: 'village',
  countryside: 'village',
  rural: 'village',
  gaon: 'village',
  riverbank: 'river',
  river_bank: 'river',
  stream: 'river',
  lake: 'river',
  pond: 'river',
  canal: 'river',
  arctic: 'tundra',
  snowfield: 'tundra',
  ice_field: 'tundra',
  glacier: 'tundra',
  frozen_wasteland: 'tundra',
  crater: 'volcano',
  lava: 'volcano',
  volcano_peak: 'volcano',
  gorge: 'canyon',
  ravine: 'canyon',
  marsh: 'swamp',
  bog: 'swamp',
  wetlands: 'swamp',
  mangrove: 'swamp',
  throne_room: 'palace',
  royal_palace: 'palace',
  darbar: 'palace',
  war_zone: 'battlefield',
  warzone: 'battlefield',
  battle_ground: 'battlefield',
  front_line: 'battlefield',
  fort: 'castle',
  fortress: 'castle',
  citadel: 'castle',
  keep: 'castle',
  ruined_city: 'ruins',
  ancient_ruins: 'ruins',
  wreckage: 'ruins',
  rubble: 'ruins',
  pyramids: 'pyramid',
  giza: 'pyramid',
  egyptian_pyramid: 'pyramid',
  cemetery: 'graveyard',
  grave: 'graveyard',
  tombs: 'graveyard',
  burial_ground: 'graveyard',
  kabristan: 'graveyard',
  prison: 'dungeon',
  jail: 'dungeon',
  cell: 'dungeon',
  prison_cell: 'dungeon',
  space_ship: 'spaceship',
  starship: 'spaceship',
  spacecraft: 'spaceship',
  space_station: 'spaceship',
  cockpit: 'spaceship',
  outer_space: 'space',
  cosmos: 'space',
  galaxy: 'space',
  universe: 'space',
  moon: 'moon_surface',
  lunar: 'moon_surface',
  lunar_surface: 'moon_surface',
  virtual_grid: 'vr_grid',
  digital_grid: 'vr_grid',
  cyberspace: 'vr_grid',
  matrix: 'vr_grid',
  holodeck: 'vr_grid',
  void: 'abyss',
  chasm: 'abyss',
  bottomless_pit: 'abyss',
  dark_void: 'abyss',
};

/**
 * Normalizes tolerant scene-setting aliases (`'rooftop'`, `'Street Market'`,
 * `'lecture-hall'`, ...) onto the canonical SCENE_SETTINGS values.
 */
export const SceneSettingSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!normalized) return normalized;
    if ((SCENE_SETTINGS as readonly string[]).includes(normalized)) {
      return normalized;
    }
    return (
      SCENE_SETTING_ALIASES[normalized] ?? KIT_SETTING_ALIASES[normalized] ?? normalized
    );
  },
  z.enum(SCENE_SETTINGS, {
    errorMap: () => ({
      message: `setting must be one of: ${SCENE_SETTINGS.join(', ')}.`,
    }),
  }),
);

export function normalizeSceneSetting(value: unknown): SceneSetting | undefined {
  const parsed = SceneSettingSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
export const WEATHER_TYPES = [
  'none',
  'rain',
  'snow',
  'embers',
  'stars',
  'fog',
] as const;
export const CHARACTER_EMOTIONS = [
  'neutral',
  'happy',
  'sad',
  'angry',
  'surprised',
  'scared',
] as const;
export const CHARACTER_ACTIONS = [
  'idle',
  'talk',
  'walk',
  'run',
  'fight',
  'punch',
  'kick',
  'dodge',
  'dance',
  'fall',
  'shock',
  'cry',
  'hug',
  'think',
  'point',
  'facepalm',
  'shrug',
  'celebrate',
] as const;

export const STICKMAN_ACCESSORIES = [
  'none',
  'crown',
  'glasses',
  'tie',
  'headband',
  'cape',
  'pointer_stick',
  'horns',
] as const;

const ACTION_ALIASES: Record<string, CharacterAction> = {
  attack: 'fight',
  attacking: 'fight',
  battle: 'fight',
  fighting: 'fight',
  jump: 'celebrate',
  jumping: 'celebrate',
  leap: 'celebrate',
  confused: 'shrug',
  shrug: 'shrug',
  shrugging: 'shrug',
  face_palm: 'facepalm',
  facepalm_hand: 'facepalm',
  punch: 'punch',
  punching: 'punch',
  kick: 'kick',
  kicking: 'kick',
  dodge: 'dodge',
  dodging: 'dodge',
  wave: 'talk',
  waving: 'talk',
  walking: 'walk',
  sprint: 'run',
  sprinting: 'run',
  pointing: 'point',
  thinking: 'think',
  celebrating: 'celebrate',
  dancing: 'dance',
  falling: 'fall',
  crying: 'cry',
  hugging: 'hug',
};

export const CharacterActionSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!normalized) return normalized;
    if ((CHARACTER_ACTIONS as readonly string[]).includes(normalized)) {
      return normalized;
    }
    return ACTION_ALIASES[normalized] ?? normalized;
  },
  z.enum(CHARACTER_ACTIONS, {
    errorMap: () => ({
      message: `Character action must be one of: ${CHARACTER_ACTIONS.join(', ')}.`,
    }),
  }),
);

const STICKMAN_ACCESSORY_ALIASES: Record<string, StickmanAccessory> = {
  pointer: 'pointer_stick',
  stick: 'pointer_stick',
  pointerstick: 'pointer_stick',
  spec: 'glasses',
  specs: 'glasses',
  band: 'headband',
  superhero_cape: 'cape',
  evil: 'horns',
  demon: 'horns',
};

export const StickmanAccessorySchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!normalized) return undefined;
    if ((STICKMAN_ACCESSORIES as readonly string[]).includes(normalized)) {
      return normalized;
    }
    return STICKMAN_ACCESSORY_ALIASES[normalized] ?? normalized;
  },
  z.enum(STICKMAN_ACCESSORIES, {
    errorMap: () => ({
      message: `stickmanAccessory must be one of: ${STICKMAN_ACCESSORIES.join(', ')}.`,
    }),
  }),
);

const STICKMAN_ACCESSORY_ROLE_RULES: Array<{
  pattern: RegExp;
  accessory: StickmanAccessory;
}> = [
  { pattern: /\b(villain|enemy|demon|monster|devil|evil|nemesis)\b/i, accessory: 'horns' },
  { pattern: /\b(king|queen|royal|emperor|princess|prince)\b/i, accessory: 'crown' },
  { pattern: /\b(hero|champion|legend|savior|protagonist)\b/i, accessory: 'cape' },
  { pattern: /\b(boss|ceo|investor|manager|executive|founder|businessman)\b/i, accessory: 'tie' },
  {
    pattern: /\b(teacher|professor|mentor|narrator|coach|explainer|presenter|guide)\b/i,
    accessory: 'pointer_stick',
  },
  {
    pattern: /\b(fighter|warrior|boxer|ninja|soldier|athlete|player|challenger)\b/i,
    accessory: 'headband',
  },
  {
    pattern: /\b(nerd|geek|scientist|student|engineer|genius|researcher)\b/i,
    accessory: 'glasses',
  },
];

/**
 * Resolves the stickman accessory for a character. An explicit value always
 * wins (including "none"); otherwise the role is inferred from keywords.
 */
export function resolveStickmanAccessory(
  role?: string | null,
  explicit?: StickmanAccessory | null,
): StickmanAccessory {
  if (explicit) return explicit;
  const normalizedRole = role?.trim() ?? '';
  if (!normalizedRole) return 'none';
  for (const rule of STICKMAN_ACCESSORY_ROLE_RULES) {
    if (rule.pattern.test(normalizedRole)) return rule.accessory;
  }
  return 'none';
}

export const CastMemberSchema = z
  .object({
    role: z.string().trim().optional(),
    species: z.string().trim().optional(),
    arms: z.union([z.literal(2), z.literal(4), z.literal(6), z.literal(8)]).optional(),
    halo: z.boolean().optional(),
    aura: z.string().trim().optional(),
    tilak: z.boolean().optional(),
    crown: z.boolean().optional(),
    float: z.boolean().optional(),
    cape: z.boolean().optional(),
    hold: z.string().trim().optional(),
    items: z.array(z.string().trim()).optional(),
    color: z.string().trim().optional(),
    stickmanAccessory: StickmanAccessorySchema.optional(),
  })
  .passthrough();

export const CharacterSlotSchema = z
  .object({
    id: z
      .string({
        required_error: 'Character id is required.',
        invalid_type_error: 'Character id must be a string.',
      })
      .trim()
      .min(1, 'Character id cannot be empty.'),
    role: z.string().trim().optional(),
    species: z.string().trim().optional(),
    emotion: z
      .enum(CHARACTER_EMOTIONS, {
        errorMap: () => ({
          message: `Character emotion must be one of: ${CHARACTER_EMOTIONS.join(', ')}.`,
        }),
      })
      .optional(),
    action: CharacterActionSchema.optional(),
    speechBubble: z
      .string({
        invalid_type_error: 'speechBubble must be a string or null.',
      })
      .trim()
      .nullable()
      .optional(),
    arms: z.union([z.literal(2), z.literal(4), z.literal(6), z.literal(8)]).optional(),
    halo: z.boolean().optional(),
    aura: z.string().trim().optional(),
    tilak: z.boolean().optional(),
    crown: z.boolean().optional(),
    float: z.boolean().optional(),
    cape: z.boolean().optional(),
    hold: z.string().trim().optional(),
    items: z.array(z.string().trim()).optional(),
    stickmanAccessory: StickmanAccessorySchema.optional(),
  })
  .passthrough();

export const NumberStatBlockSchema = z.object({
  value: z.number(),
  prefix: z.string().optional(),
  suffix: z.string().optional(),
  label: z.string().trim().optional(),
  accent: z.boolean().optional(),
  on: z.string().trim().optional(),
  at: z.number().optional(),
});

export const BarDatumSchema = z.object({
  label: z.string().trim().min(1),
  value: z.number(),
  accent: z.boolean().optional(),
  on: z.string().trim().optional(),
});

export const ListItemSchema = z.object({
  text: z.string().trim().min(1),
  accent: z.boolean().optional(),
  on: z.string().trim().optional(),
  at: z.number().optional(),
});

export const QuoteBlockSchema = z.union([
  z.string().trim().min(1),
  z.object({
    text: z.string().trim().min(1),
    author: z.string().trim().optional(),
    on: z.string().trim().optional(),
  }),
]);

export const LurkCueSchema = z.object({
  type: z.string().trim().optional(),
  at: z.number().optional(),
  on: z.string().trim().optional(),
  blink: z.boolean().optional(),
});

export const ScareCueSchema = z.object({
  type: z.string().trim().optional(),
  on: z.string().trim().optional(),
  at: z.number().optional(),
});

export const RuleCardCueSchema = z.object({
  n: z.union([z.number(), z.string()]),
  text: z.string().trim().min(1),
  on: z.string().trim().optional(),
  at: z.number().optional(),
});

export const PhoneMessageCueSchema = z.object({
  from: z.string().trim().min(1),
  text: z.string().trim().min(1),
  on: z.string().trim().optional(),
  at: z.number().optional(),
});

export const WeaponShotCueSchema = z.object({
  type: z.string().trim().min(1),
  from: z.union([z.string(), z.number()]).optional(),
  to: z.union([z.string(), z.number()]).optional(),
  on: z.string().trim().optional(),
  at: z.number().optional(),
});

export const SceneSchema = z
  .object({
    id: z
      .number({
        required_error: 'Scene id is required.',
        invalid_type_error: 'Scene id must be a number.',
      })
      .int('Scene id must be an integer.')
      .positive('Scene id must be a positive integer.'),
    type: z.enum(SCENE_TYPES, {
      errorMap: () => ({
        message: `Scene type must be one of: ${SCENE_TYPES.join(', ')}.`,
      }),
    }),
    narration: z
      .string({
        required_error: 'Scene narration is required.',
        invalid_type_error: 'Scene narration must be a string.',
      })
      .trim()
      .min(1, 'Scene narration cannot be empty.'),
    visualPrompt: z
      .string({
        required_error: 'Scene visualPrompt is required.',
        invalid_type_error: 'Scene visualPrompt must be a string.',
      })
      .trim()
      .min(1, 'Scene visualPrompt cannot be empty.'),
    camera: z.enum(CAMERA_MOVES, {
      errorMap: () => ({
        message: `Camera must be one of: ${CAMERA_MOVES.join(', ')}.`,
      }),
    }),
    transition: z.enum(TRANSITIONS, {
      errorMap: () => ({
        message: `Transition must be one of: ${TRANSITIONS.join(', ')}.`,
      }),
    }),
    sfx: z.enum(SFX_OPTIONS, {
      errorMap: () => ({
        message: `SFX must be one of: ${SFX_OPTIONS.join(', ')}.`,
      }),
    }),
    overlayText: z
      .string({
        invalid_type_error: 'overlayText must be a string or null.',
      })
      .nullable(),
    setting: SceneSettingSchema.optional(),
    weather: z
      .enum(WEATHER_TYPES, {
        errorMap: () => ({
          message: `weather must be one of: ${WEATHER_TYPES.join(', ')}.`,
        }),
      })
      .optional(),
    shot: z
      .enum(SHOT_TYPES, {
        errorMap: () => ({
          message: `shot must be one of: ${SHOT_TYPES.join(', ')}.`,
        }),
      })
      .optional(),
    characters: z.array(CharacterSlotSchema).optional(),
    people: z.array(CharacterSlotSchema).optional(),
    layout: z.enum(SCENE_LAYOUTS).optional(),
    accent: z.boolean().optional(),
    number: NumberStatBlockSchema.optional(),
    bars: z.array(BarDatumSchema).optional(),
    list: z.array(ListItemSchema).optional(),
    quote: QuoteBlockSchema.optional(),
    highlight: z.array(z.string().trim().min(1)).optional(),
    bubble2: z.string().trim().nullable().optional(),
    lights: z.enum(HORROR_LIGHTS).optional(),
    lurk: LurkCueSchema.optional(),
    scare: ScareCueSchema.optional(),
    rule: RuleCardCueSchema.optional(),
    message: PhoneMessageCueSchema.optional(),
    clock: z.string().trim().optional(),
    rec: z.boolean().optional(),
    shots: z.array(WeaponShotCueSchema).optional(),
    props: z.array(z.string().trim().min(1)).optional(),
    hudBadge: z.string().trim().nullable().optional(),
    worldBiome: z
      .enum(['forest', 'desert', 'snow', 'cave', 'cyber', 'space'])
      .optional(),
  })
  .passthrough();

export const EndScreenSchema = z.object({
  enabled: z.boolean({
    required_error: 'endScreen.enabled is required.',
    invalid_type_error: 'endScreen.enabled must be a boolean.',
  }),
  ctaText: z
    .string({
      required_error: 'endScreen.ctaText is required.',
      invalid_type_error: 'endScreen.ctaText must be a string.',
    })
    .trim(),
});

export const MasterScriptSchema = z
  .object({
    language: ScriptLanguageSchema.optional(),
    title: z
      .string({
        required_error: 'Script title is required.',
        invalid_type_error: 'Script title must be a string.',
      })
      .trim()
      .min(1, 'Script title cannot be empty.'),
    aspectRatio: z.enum(ASPECT_RATIOS, {
      errorMap: () => ({
        message: `aspectRatio must be one of: ${ASPECT_RATIOS.join(', ')}.`,
      }),
    }),
    style: VisualStyleSchema,
    theme: z.enum(THEMES, {
      errorMap: () => ({
        message: `theme must be one of: ${THEMES.join(', ')}.`,
      }),
    }),
    bgmMood: z.enum(BGM_MOODS, {
      errorMap: () => ({
        message: `bgmMood must be one of: ${BGM_MOODS.join(', ')}.`,
      }),
    }),
    voiceDirection: z
      .string({
        required_error: 'voiceDirection is required.',
        invalid_type_error: 'voiceDirection must be a string.',
      })
      .trim(),
    scenes: z
      .array(SceneSchema, {
        required_error: 'scenes array is required.',
        invalid_type_error: 'scenes must be an array.',
      })
      .min(1, 'Script must include at least 1 scene.'),
    cast: z.record(CastMemberSchema).optional(),
    format: z.enum(SCRIPT_FORMATS).optional(),
    part: z.number().int().positive().optional(),
    parts: z.number().int().positive().optional(),
    endScreen: EndScreenSchema.optional(),
    captionStyle: z
      .enum(CAPTION_STYLES, {
        errorMap: () => ({
          message: `captionStyle must be one of: ${CAPTION_STYLES.join(', ')}.`,
        }),
      })
      .optional(),
    captionPosition: z
      .enum(CAPTION_POSITIONS, {
        errorMap: () => ({
          message: `captionPosition must be one of: ${CAPTION_POSITIONS.join(', ')}.`,
        }),
      })
      .optional(),
    captionScale: z.number().min(0.5).max(2).optional(),
    captionEnabled: z.boolean().optional(),
    captionColorPreset: z
      .enum(CAPTION_COLOR_PRESETS, {
        errorMap: () => ({
          message: `captionColorPreset must be one of: ${CAPTION_COLOR_PRESETS.join(', ')}.`,
        }),
      })
      .optional(),
  })
  .passthrough();

export type ScriptLanguage = (typeof SCRIPT_LANGUAGES)[number];
export type AspectRatio = (typeof ASPECT_RATIOS)[number];
export type CaptionStyle = (typeof CAPTION_STYLES)[number];
export type CaptionPosition = (typeof CAPTION_POSITIONS)[number];
export type CaptionColorPreset = (typeof CAPTION_COLOR_PRESETS)[number];
export type CoreVisualStyle = (typeof CORE_VISUAL_STYLES)[number];
export type VisualStyle = (typeof VISUAL_STYLES)[number];
export type ShotType = (typeof SHOT_TYPES)[number];
export type Theme = (typeof THEMES)[number];
export type BgmMood = (typeof BGM_MOODS)[number];
export type SceneType = (typeof SCENE_TYPES)[number];
export type CameraMove = (typeof CAMERA_MOVES)[number];
export type TransitionType = (typeof TRANSITIONS)[number];
export type SfxType = (typeof SFX_OPTIONS)[number];
export type SceneSetting = (typeof SCENE_SETTINGS)[number];
export type KitSceneSetting = (typeof KIT_SCENE_SETTINGS)[number];
export type ExpandedSceneSetting =
  | 'beach'
  | 'mountain'
  | 'stadium'
  | 'market'
  | 'classroom'
  | 'night_rooftop'
  | 'hospital'
  | 'desert'
  | KitSceneSetting;
export type WeatherType = (typeof WEATHER_TYPES)[number];
export type CharacterEmotion = (typeof CHARACTER_EMOTIONS)[number];
export type CharacterAction = (typeof CHARACTER_ACTIONS)[number];
export type StickmanAccessory = (typeof STICKMAN_ACCESSORIES)[number];
export type ScriptFormat = (typeof SCRIPT_FORMATS)[number];
export type SceneLayout = (typeof SCENE_LAYOUTS)[number];
export type HorrorLights = (typeof HORROR_LIGHTS)[number];

export type CastMember = z.infer<typeof CastMemberSchema>;
export type CharacterSlot = z.infer<typeof CharacterSlotSchema>;
export type Scene = z.infer<typeof SceneSchema>;
export type MasterScript = z.infer<typeof MasterScriptSchema>;
export type SceneData = Scene;
export type ScriptData = MasterScript;

export const AMBIENCE_MODES = ['off', 'on', 'auto'] as const;
export type AmbienceMode = (typeof AMBIENCE_MODES)[number];

/** `auto` picks the mood from the voice script; `manual` uses `bgmMood` as-is. */
export const BGM_MODES = ['auto', 'manual'] as const;
export type BgmMode = (typeof BGM_MODES)[number];

export interface AudioMixSettings {
  bgmMode: BgmMode;
  bgmMood: BgmMood;
  bgmVolume: number;
  sfxVolume: number;
  ambience: AmbienceMode;
  ambienceVolume: number;
}

export const DEFAULT_AUDIO_MIX: AudioMixSettings = {
  bgmMode: 'auto',
  bgmMood: 'suspense',
  bgmVolume: 0.2,
  sfxVolume: 0.65,
  ambience: 'auto',
  ambienceVolume: 0.35,
};

export function normalizeAudioMix(raw: unknown): AudioMixSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_AUDIO_MIX };
  }
  const obj = raw as Record<string, unknown>;
  const bgmMode = (BGM_MODES as readonly string[]).includes(obj.bgmMode as string)
    ? (obj.bgmMode as BgmMode)
    : DEFAULT_AUDIO_MIX.bgmMode;
  const bgmMood = (BGM_MOODS as readonly string[]).includes(obj.bgmMood as string)
    ? (obj.bgmMood as BgmMood)
    : DEFAULT_AUDIO_MIX.bgmMood;
  const ambience = (AMBIENCE_MODES as readonly string[]).includes(
    obj.ambience as string,
  )
    ? (obj.ambience as AmbienceMode)
    : DEFAULT_AUDIO_MIX.ambience;
  const clampUnit = (value: unknown, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.min(1, Math.max(0, value));
  };
  return {
    bgmMode,
    bgmMood,
    bgmVolume: clampUnit(obj.bgmVolume, DEFAULT_AUDIO_MIX.bgmVolume),
    sfxVolume: clampUnit(obj.sfxVolume, DEFAULT_AUDIO_MIX.sfxVolume),
    ambience,
    ambienceVolume: clampUnit(obj.ambienceVolume, DEFAULT_AUDIO_MIX.ambienceVolume),
  };
}
