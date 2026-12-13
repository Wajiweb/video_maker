import {
  KIT_SCENE_SETTINGS,
  type SceneSetting,
  type Theme,
  type VisualStyle,
  type WeatherType,
} from '../types/script';
import type { SyncedScene } from '../types/timeline';
import { createRoughGenerator, drawRoughDrawable } from './roughCanvas';
import {
  drawKitInkProps,
  drawKitWorld,
  getKitPalette,
  isKitSceneSetting,
  type KitInk,
} from './environmentKit';
import { resolveGroundY } from './stageContract';

export const WHITEBOARD_INK_REVEAL_SEC = 0.7;

export type ProceduralCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export interface ProceduralWorldOptions {
  width: number;
  height: number;
  scale: number;
  scene: SyncedScene;
  style: VisualStyle;
  theme: Theme;
  timeSec: number;
  localTimeSec?: number;
  sceneProgress: number;
  cameraOffsetXFrac: number;
  /** Vertical camera travel, fraction of frame height. Closeups tilt down. */
  cameraOffsetYFrac?: number;
  cameraZoom: number;
}

const SETTING_KEYWORDS: Array<{ setting: SceneSetting; pattern: RegExp }> = [
  {
    setting: 'beach',
    pattern:
      /\b(beach|beachside|shore|seashore|seaside|coast|coastline|tropical|palm|palms|surf|surfboard|sandcastle|lighthouse|tide)\b/i,
  },
  {
    setting: 'night_rooftop',
    pattern:
      /\b(rooftop|rooftops|roof|terrace|balcony|parapet|penthouse|skyline view)\b/i,
  },
  {
    setting: 'market',
    pattern:
      /\b(market|bazaar|stall|stalls|vendor|vendors|merchant|merchants|street food|souk|bodega|shop|storefront)\b/i,
  },
  {
    setting: 'classroom',
    pattern:
      /\b(classroom|school|lecture hall|lecture|chalkboard|blackboard|teacher|desks|students|college|university)\b/i,
  },
  {
    setting: 'stadium',
    pattern:
      /\b(stadium|arena|pitch|ground|bleachers|floodlight|floodlights|athlete|athletes|match|tournament|scoreboard)\b/i,
  },
  {
    setting: 'hospital',
    pattern:
      /\b(hospital|clinic|ward|infirmary|emergency room|corridor|patient|patients|doctor|doctors|nurse|nurses|ecg|heart monitor|surgery)\b/i,
  },
  {
    setting: 'laboratory',
    pattern:
      /\b(laboratory|test tube|test tubes|beaker|beakers|microscope|flask|flasks|scientist|scientists|experiment|experiments|petri)\b/i,
  },
  {
    setting: 'library',
    pattern:
      /\b(library|bookshelf|bookshelves|bookshelves|archive|archives|reading room|stacks|librarian)\b/i,
  },
  {
    setting: 'kitchen',
    pattern:
      /\b(kitchen|cooking|stove|oven|chef|chefs|pantry|recipe|recipes|cookware|simmer)\b/i,
  },
  {
    setting: 'cafe',
    pattern:
      /\b(cafe|café|coffee shop|barista|espresso|latte|teahouse|chai stall)\b/i,
  },
  {
    setting: 'garage',
    pattern:
      /\b(garage|workshop|mechanic|mechanics|car repair|toolbox|welding|auto shop)\b/i,
  },
  {
    setting: 'factory',
    pattern:
      /\b(factory|assembly line|conveyor|smelter|foundry|industrial plant|production line|chimney|chimneys)\b/i,
  },
  {
    setting: 'courtroom',
    pattern:
      /\b(courtroom|court|judge|jury|verdict|lawyer|lawyers|prosecutor|defendant|witness stand|trial)\b/i,
  },
  {
    setting: 'temple',
    pattern:
      /\b(temple|mandir|mosque|gurudwara|shrine|ashram|altar|priest|priests|worship|aarti|bhajan)\b/i,
  },
  {
    setting: 'palace',
    pattern:
      /\b(palace|throne|throne room|kingdom|maharaja|sultan|empress|durbar)\b/i,
  },
  {
    setting: 'castle',
    pattern:
      /\b(castle|fortress|fort|citadel|rampart|battlement|keep|drawbridge|moat)\b/i,
  },
  {
    setting: 'dungeon',
    pattern:
      /\b(dungeon|prison|jail|cell|cells|lockup|chained|chains|torture|warden)\b/i,
  },
  {
    setting: 'graveyard',
    pattern:
      /\b(graveyard|cemetery|tombstone|tombstones|headstone|burial|crypt|mausoleum|grave|graves)\b/i,
  },
  {
    setting: 'ruins',
    pattern:
      /\b(ruins|ruined|collapsed temple|crumbling|derelict|abandoned city|overgrown)\b/i,
  },
  {
    setting: 'battlefield',
    pattern:
      /\b(battlefield|battle field|trench|war zone|soldier|soldiers|infantry|artillery|combat|frontline)\b/i,
  },
  {
    setting: 'pyramid',
    pattern:
      /\b(pyramid|pyramids|pharaoh|egyptian tomb|sphinx|giza|obelisk)\b/i,
  },
  {
    setting: 'volcano',
    pattern:
      /\b(volcano|volcanic|lava|magma|crater|eruption|erupting)\b/i,
  },
  {
    setting: 'cave',
    pattern:
      /\b(cave|cavern|stalactite|stalactites|stalagmite|grotto|underground cavern)\b/i,
  },
  {
    setting: 'waterfall',
    pattern: /\b(waterfall|waterfalls|cascade|falls)\b/i,
  },
  {
    setting: 'jungle',
    pattern: /\b(jungle|rainforest|canopy|vines|lianas|wild jungle)\b/i,
  },
  {
    setting: 'swamp',
    pattern: /\b(swamp|marsh|bog|mangrove|bayou|wetland|quicksand)\b/i,
  },
  {
    setting: 'farm',
    pattern:
      /\b(farm|farmland|barn|silo|windmill|crop|crops|harvest|tractor|paddy|field|fields)\b/i,
  },
  {
    setting: 'village',
    pattern: /\b(village|hamlet|gaon|small town|rural|rustic)\b/i,
  },
  {
    setting: 'tundra',
    pattern:
      /\b(tundra|arctic|antarctic|permafrost|igloo|aurora|glacier field|polar)\b/i,
  },
  {
    setting: 'canyon',
    pattern: /\b(canyon|gorge|ravine|mesa|butte)\b/i,
  },
  {
    setting: 'river',
    pattern: /\b(river|riverbank|stream|creek|brook)\b/i,
  },
  {
    setting: 'park',
    pattern: /\b(park|playground|picnic|garden|bench|benches|fountain)\b/i,
  },
  {
    setting: 'highway',
    pattern: /\b(highway|motorway|freeway|expressway|open road|road trip)\b/i,
  },
  {
    setting: 'airport',
    pattern:
      /\b(airport|runway|terminal gate|boarding pass|control tower|airplane|aircraft|hangar)\b/i,
  },
  {
    setting: 'train_station',
    pattern:
      /\b(train station|railway station|platform|locomotive|railway|rail track|freight train)\b/i,
  },
  {
    setting: 'subway',
    pattern: /\b(subway|metro station|underground train|tube station)\b/i,
  },
  {
    setting: 'bridge',
    pattern: /\b(suspension bridge|bridge|viaduct|overpass)\b/i,
  },
  {
    setting: 'harbor',
    pattern:
      /\b(harbor|harbour|port|dock|docks|pier|jetty|wharf|cargo ship|container ship)\b/i,
  },
  {
    setting: 'construction',
    pattern:
      /\b(construction site|crane|scaffolding|building site|wrecking|bulldozer)\b/i,
  },
  {
    setting: 'alley',
    pattern: /\b(alley|alleyway|back lane|backstreet|narrow lane|gali)\b/i,
  },
  {
    setting: 'cyber_city',
    pattern:
      /\b(cyberpunk|cyber city|hologram|holograms|flying car|flying cars|megacity|dystopian city)\b/i,
  },
  {
    setting: 'spaceship',
    pattern:
      /\b(spaceship|spacecraft|starship|space station|cockpit|bridge of the ship|airlock)\b/i,
  },
  {
    setting: 'moon_surface',
    pattern: /\b(moon surface|lunar surface|lunar lander|moon landing|regolith)\b/i,
  },
  {
    setting: 'vr_grid',
    pattern: /\b(virtual reality|simulation grid|wireframe world|holodeck|matrix grid)\b/i,
  },
  {
    setting: 'ocean',
    pattern:
      /\b(ocean|sea|water|wave|waves|submarine|hydrophone|whale|ship|boat|glacier|iceberg|abyss|river|underwater|sonar|marine)\b/i,
  },
  {
    setting: 'office',
    pattern:
      /\b(office|desk|cubicle|laptop|computer|boardroom|meeting|corporate|server|workplace|monitor|lab|control room)\b/i,
  },
  {
    setting: 'city',
    pattern:
      /\b(city|street|building|skyscraper|urban|downtown|traffic|alley|tower|metro|subway|bridge|skyline|town)\b/i,
  },
  {
    setting: 'forest',
    pattern:
      /\b(forest|tree|trees|woods|jungle|pine|pines|leaves|camp|trail|cabin|meadow|wilderness|park)\b/i,
  },
  {
    setting: 'room',
    pattern:
      /\b(room|bedroom|living room|kitchen|house|home|apartment|couch|sofa|bed|door|hallway|indoors)\b/i,
  },
  {
    setting: 'desert',
    pattern:
      /\b(desert|sand|dune|dunes|cactus|canyon|oasis|sahara|arid|pyramid|pyramids)\b/i,
  },
  {
    setting: 'stage',
    pattern:
      /\b(stage|spotlight|theater|concert|microphone|podium|curtain|crowd|audience)\b/i,
  },
  {
    setting: 'night_sky',
    pattern:
      /\b(night|moon|star|stars|galaxy|space|planet|cosmos|midnight|eclipse|constellation|comet|twilight)\b/i,
  },
  {
    setting: 'mountain',
    pattern:
      /\b(mountain|mountains|peak|peaks|mountainous|valley|valleys|hills|hillside|summit|alpine|ridge|ridges|snowfall|altitude|cliff)\b/i,
  },
];

export function inferSceneSetting(
  visualPrompt: string,
  narration: string,
): SceneSetting {
  const combined = `${visualPrompt} ${narration}`;
  for (const entry of SETTING_KEYWORDS) {
    if (entry.pattern.test(combined)) {
      return entry.setting;
    }
  }
  return 'abstract';
}

export function inferSceneWeather(
  visualPrompt: string,
  narration: string,
  style: VisualStyle,
  setting: SceneSetting,
): WeatherType {
  const combined = `${visualPrompt} ${narration}`;
  if (/\b(rain|storm|drizzle|thunder|downpour|monsoon)\b/i.test(combined)) {
    return 'rain';
  }
  if (/\b(snow|blizzard|frost|winter|ice|glacier|icequake|freezing)\b/i.test(combined)) {
    return 'snow';
  }
  if (/\b(fire|flame|ember|embers|spark|burn|inferno|volcano|explosion|ash)\b/i.test(combined)) {
    return 'embers';
  }
  if (/\b(fog|mist|haze|smoke|eerie|ghost|haunted)\b/i.test(combined) || style === 'horror') {
    return 'fog';
  }
  if (setting === 'night_sky' || /\b(star|stars|galaxy|cosmos|midnight)\b/i.test(combined)) {
    return 'stars';
  }
  return 'none';
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

interface WorldPalette {
  skyTop: string;
  skyBottom: string;
  farLayer: string;
  midLayer: string;
  nearLayer: string;
  accent: string;
  litWindow: string;
  outline: string;
}

const CLEAN_LIGHT_ENVIRONMENT_PALETTES: Partial<Record<SceneSetting, WorldPalette>> = {
  beach: {
    skyTop: '#7dd3fc',
    skyBottom: '#fde68a',
    farLayer: '#38bdf8',
    midLayer: '#0ea5e9',
    nearLayer: '#fde68a',
    accent: '#fef9c3',
    litWindow: '#fff7ed',
    outline: '#075985',
  },
  mountain: {
    skyTop: '#bae6fd',
    skyBottom: '#e2e8f0',
    farLayer: '#cbd5e1',
    midLayer: '#64748b',
    nearLayer: '#334155',
    accent: '#f8fafc',
    litWindow: '#f0f9ff',
    outline: '#1e293b',
  },
  stadium: {
    skyTop: '#c7d2fe',
    skyBottom: '#fbcfe8',
    farLayer: '#a5b4fc',
    midLayer: '#818cf8',
    nearLayer: '#22c55e',
    accent: '#fde047',
    litWindow: '#fef9c3',
    outline: '#1e1b4b',
  },
  market: {
    skyTop: '#fde68a',
    skyBottom: '#fdba74',
    farLayer: '#f59e0b',
    midLayer: '#b45309',
    nearLayer: '#78716c',
    accent: '#ef4444',
    litWindow: '#fef3c7',
    outline: '#292524',
  },
  classroom: {
    skyTop: '#fef3c7',
    skyBottom: '#fde68a',
    farLayer: '#fcd34d',
    midLayer: '#d6a245',
    nearLayer: '#a16207',
    accent: '#fde047',
    litWindow: '#fffbeb',
    outline: '#451a03',
  },
  night_rooftop: {
    skyTop: '#1e1b4b',
    skyBottom: '#4338ca',
    farLayer: '#312e81',
    midLayer: '#1e1b4b',
    nearLayer: '#475569',
    accent: '#fde047',
    litWindow: '#fde68a',
    outline: '#1e1b4b',
  },
  hospital: {
    skyTop: '#eff6ff',
    skyBottom: '#e0f2fe',
    farLayer: '#f8fafc',
    midLayer: '#cbd5e1',
    nearLayer: '#e2e8f0',
    accent: '#7dd3fc',
    litWindow: '#ffffff',
    outline: '#94a3b8',
  },
};

function getWorldPalette(
  setting: SceneSetting,
  style: VisualStyle,
  theme: Theme,
): WorldPalette {
  if (style === 'whiteboard_sketch') {
    return {
      skyTop: '#fbf7ee',
      skyBottom: '#f2ead9',
      farLayer: '#d6cbb8',
      midLayer: '#94a3b8',
      nearLayer: '#1e293b',
      accent: '#2563eb',
      litWindow: '#fde047',
      outline: '#18181b',
    };
  }

  if (style === 'stick_figure') {
    if (theme === 'clean_light') {
      return {
        skyTop: '#fafaf9',
        skyBottom: '#f5f5f4',
        farLayer: '#e7e5e4',
        midLayer: '#a8a29e',
        nearLayer: '#292524',
        accent: '#ef4444',
        litWindow: '#facc15',
        outline: '#111827',
      };
    }
    return {
      skyTop: '#0b0f19',
      skyBottom: '#0f172a',
      farLayer: '#1e293b',
      midLayer: '#334155',
      nearLayer: '#0b0f19',
      accent: theme === 'neon' ? '#22d3ee' : '#fbbf24',
      litWindow: theme === 'neon' ? '#f472b6' : '#fde68a',
      outline: '#f8fafc',
    };
  }

  if (style === 'neon_cyber') {
    return {
      skyTop: '#050314',
      skyBottom: '#230b42',
      farLayer: '#1b1145',
      midLayer: '#120a2e',
      nearLayer: '#070418',
      accent: '#22d3ee',
      litWindow: '#f472b6',
      outline: '#22d3ee',
    };
  }

  if (style === 'horror') {
    return {
      skyTop: '#040609',
      skyBottom: '#1c1014',
      farLayer: '#11131a',
      midLayer: '#1b1d26',
      nearLayer: '#09090d',
      accent: '#dc2626',
      litWindow: '#fca5a5',
      outline: '#000000',
    };
  }

  if (style === 'chalkboard') {
    return {
      skyTop: '#132a1e',
      skyBottom: '#0c1c14',
      farLayer: '#1a3b2a',
      midLayer: '#143022',
      nearLayer: '#0a1610',
      accent: '#fde047',
      litWindow: '#f8fafc',
      outline: '#e2e8f0',
    };
  }

  if (style === 'glow_sketch') {
    return {
      skyTop: '#04060b',
      skyBottom: '#0e1324',
      farLayer: '#151c33',
      midLayer: '#0f1426',
      nearLayer: '#060811',
      accent: '#fbbf24',
      litWindow: '#fde68a',
      outline: '#fbbf24',
    };
  }

  if (style === 'pixel_art') {
    return {
      skyTop: '#1e1b4b',
      skyBottom: '#312e81',
      farLayer: '#4338ca',
      midLayer: '#15803d',
      nearLayer: '#14532d',
      accent: '#facc15',
      litWindow: '#38bdf8',
      outline: '#09090b',
    };
  }

  if (style === 'mythology') {
    return {
      skyTop: '#2a0800',
      skyBottom: '#7c2d12',
      farLayer: '#9a3412',
      midLayer: '#451a03',
      nearLayer: '#270e02',
      accent: '#fbbf24',
      litWindow: '#fef08a',
      outline: '#fbbf24',
    };
  }

  const kitPalette = getKitPalette(setting, theme);
  if (kitPalette) {
    return kitPalette;
  }

  if (theme === 'clean_light' && style !== 'comic') {
    const envPalette = CLEAN_LIGHT_ENVIRONMENT_PALETTES[setting];
    if (envPalette) return envPalette;
    return {
      skyTop: setting === 'desert' ? '#fde68a' : '#bae6fd',
      skyBottom: setting === 'desert' ? '#fdba74' : '#e0f2fe',
      farLayer: '#94a3b8',
      midLayer: '#64748b',
      nearLayer: '#334155',
      accent: '#2563eb',
      litWindow: '#fef08a',
      outline: '#0f172a',
    };
  }

  switch (setting) {
    case 'desert':
      return {
        skyTop: '#451a03',
        skyBottom: '#d97706',
        farLayer: '#b45309',
        midLayer: '#92400e',
        nearLayer: '#451a03',
        accent: '#fbbf24',
        litWindow: '#fef3c7',
        outline: '#1c0a00',
      };
    case 'forest':
      return {
        skyTop: '#06202a',
        skyBottom: '#134e4a',
        farLayer: '#115e59',
        midLayer: '#064e3b',
        nearLayer: '#022c22',
        accent: theme === 'neon' ? '#22d3ee' : '#34d399',
        litWindow: '#fde68a',
        outline: '#03130f',
      };
    case 'ocean':
      return {
        skyTop: '#082f49',
        skyBottom: '#0369a1',
        farLayer: '#0c4a6e',
        midLayer: '#075985',
        nearLayer: '#042f4b',
        accent: theme === 'neon' ? '#38bdf8' : '#fbbf24',
        litWindow: '#e0f2fe',
        outline: '#020617',
      };
    case 'room':
    case 'office':
      return {
        skyTop: '#0f172a',
        skyBottom: '#1e293b',
        farLayer: '#334155',
        midLayer: '#1e293b',
        nearLayer: '#0f172a',
        accent: theme === 'neon' ? '#22d3ee' : '#f59e0b',
        litWindow: '#fde68a',
        outline: '#020617',
      };
    case 'stage':
      return {
        skyTop: '#09090b',
        skyBottom: '#27123a',
        farLayer: '#3b0764',
        midLayer: '#1e1b4b',
        nearLayer: '#09090b',
        accent: theme === 'neon' ? '#f472b6' : '#fbbf24',
        litWindow: '#fef08a',
        outline: '#000000',
      };
    case 'beach':
      return {
        skyTop: '#1d4ed8',
        skyBottom: '#fcd34d',
        farLayer: '#0e7490',
        midLayer: '#0891b2',
        nearLayer: '#fbbf24',
        accent: '#fef9c3',
        litWindow: '#fff7ed',
        outline: '#0c4a6e',
      };
    case 'mountain':
      return {
        skyTop: '#1e3a8a',
        skyBottom: '#bae6fd',
        farLayer: '#93c5fd',
        midLayer: '#475569',
        nearLayer: '#1e293b',
        accent: '#f8fafc',
        litWindow: '#e0f2fe',
        outline: '#0f172a',
      };
    case 'stadium':
      return {
        skyTop: '#1e1b4b',
        skyBottom: '#7c3aed',
        farLayer: '#312e81',
        midLayer: '#1e1b4b',
        nearLayer: '#15803d',
        accent: theme === 'neon' ? '#a3e635' : '#fde047',
        litWindow: '#fef9c3',
        outline: '#09090b',
      };
    case 'market':
      return {
        skyTop: '#1c1917',
        skyBottom: '#b45309',
        farLayer: '#78350f',
        midLayer: '#451a03',
        nearLayer: '#292524',
        accent: '#fbbf24',
        litWindow: '#fde68a',
        outline: '#0c0a09',
      };
    case 'classroom':
      return {
        skyTop: '#fde68a',
        skyBottom: '#fcd34d',
        farLayer: '#fbbf24',
        midLayer: '#b45309',
        nearLayer: '#78350f',
        accent: '#fde047',
        litWindow: '#fffbeb',
        outline: '#451a03',
      };
    case 'night_rooftop':
      return {
        skyTop: '#050816',
        skyBottom: '#312e81',
        farLayer: '#1e1b4b',
        midLayer: '#0f172a',
        nearLayer: '#1c1917',
        accent: theme === 'neon' ? '#22d3ee' : '#fde047',
        litWindow: '#fde68a',
        outline: '#020617',
      };
    case 'hospital':
      return {
        skyTop: '#eff6ff',
        skyBottom: '#e0f2fe',
        farLayer: '#f1f5f9',
        midLayer: '#cbd5e1',
        nearLayer: '#e2e8f0',
        accent: '#7dd3fc',
        litWindow: '#f8fafc',
        outline: '#94a3b8',
      };
    default:
      return {
        skyTop: theme === 'neon' ? '#050816' : '#0b1021',
        skyBottom: theme === 'neon' ? '#1e1b4b' : '#1e293b',
        farLayer: '#1e293b',
        midLayer: '#111827',
        nearLayer: '#09090b',
        accent: theme === 'neon' ? '#22d3ee' : '#f59e0b',
        litWindow: '#fde047',
        outline: '#020617',
      };
  }
}

function applyLayerStyle(
  ctx: ProceduralCanvas2DContext,
  style: VisualStyle,
  scale: number,
  outlineColor: string,
  withFill = true,
  withStroke = true,
): void {
  if (style === 'paper_cutout') {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 18 * scale;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8 * scale;
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }

  if (withFill) {
    ctx.fill();
  }

  if (withStroke && (style === 'comic' || style === 'paper_cutout')) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineJoin = 'round';
    ctx.lineWidth = (style === 'comic' ? 4.5 : 1.5) * scale;
    ctx.strokeStyle =
      style === 'paper_cutout' ? 'rgba(255, 255, 255, 0.14)' : outlineColor;
    ctx.stroke();
  }
}

function drawComicHalftoneCorners(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.16;
  const step = Math.max(14, Math.round(24 * scale));
  const maxY = height * 0.28;
  for (let y = step; y < maxY; y += step) {
    const t = 1 - y / maxY;
    const radius = Math.max(1.5, 4.5 * scale * t);
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Where the shot currently is, so weather sits inside the frame rather than on top of it. */
interface WeatherCamera {
  panPx: number;
  panYPx: number;
  zoom: number;
}

function drawWeatherParticles(
  ctx: ProceduralCanvas2DContext,
  weather: WeatherType,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
  accent: string,
  cam: WeatherCamera,
): void {
  if (weather === 'none') return;

  const zoomK = 1 + (cam.zoom - 1) * 0.5;
  /**
   * Each flake, drop and ember owns a depth: nearer ones are bigger, faster and
   * swing further when the camera travels, which is what turns a flat curtain of
   * streaks into volume you can read.
   */
  const depthX = (x: number, z: number): number =>
    width / 2 + (x - width / 2 + cam.panPx * z) * (1 + (cam.zoom - 1) * z);
  const depthY = (y: number, z: number): number =>
    height / 2 + (y - height / 2 + cam.panYPx * z) * (1 + (cam.zoom - 1) * z);

  ctx.save();

  if (weather === 'stars') {
    const count = 48;
    for (let i = 0; i < count; i += 1) {
      const z = 0.12 + hash01(i * 3.3) * 0.1;
      const x = depthX(hash01(i * 11.3) * width, z);
      const y = depthY(hash01(i * 23.7) * height * 0.65, z);
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(timeSec * (1.5 + hash01(i) * 2) + i));
      const r = (1.5 + hash01(i * 5.1) * 2.5) * scale * zoomK;
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = i % 5 === 0 ? accent : '#f8fafc';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (weather === 'rain') {
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
    const count = 64;
    for (let i = 0; i < count; i += 1) {
      const z = 0.35 + hash01(i * 13.1) * 0.65;
      ctx.lineWidth = Math.max(1, 2.2 * scale * z);
      ctx.globalAlpha = 0.3 + z * 0.5;
      const speed = (780 + hash01(i * 3.7) * 360) * (0.55 + z * 0.45);
      const xBase = hash01(i * 17.9) * width;
      const y = ((hash01(i * 29.1) * height + timeSec * speed) % (height + 80)) - 40;
      const x = (xBase - timeSec * 110 * z) % width;
      const wrappedX = x < 0 ? x + width : x;
      const len = (20 + hash01(i * 7.3) * 18) * scale * (0.6 + z * 0.6);
      ctx.beginPath();
      ctx.moveTo(depthX(wrappedX, z), depthY(y, z));
      ctx.lineTo(depthX(wrappedX, z) - 6 * scale * z, depthY(y + len, z));
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (weather === 'snow') {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
    const count = 45;
    for (let i = 0; i < count; i += 1) {
      const z = 0.35 + hash01(i * 7.9) * 0.65;
      const speed = (60 + hash01(i * 4.3) * 75) * (0.5 + z * 0.5);
      const y = ((hash01(i * 13.7) * height + timeSec * speed) % (height + 20)) - 10;
      const drift = Math.sin(timeSec * 1.4 + i) * 24 * scale * z;
      const x = (hash01(i * 31.1) * width + drift + width) % width;
      const r = (2.5 + hash01(i * 8.9) * 3.5) * scale * (0.55 + z * 0.6);
      ctx.globalAlpha = 0.35 + z * 0.55;
      ctx.beginPath();
      ctx.arc(depthX(x, z), depthY(y, z), r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (weather === 'embers') {
    const count = 36;
    for (let i = 0; i < count; i += 1) {
      const z = 0.4 + hash01(i * 11.7) * 0.6;
      const speed = (95 + hash01(i * 6.1) * 110) * (0.55 + z * 0.45);
      const yProgress = (hash01(i * 19.3) * height + timeSec * speed) % (height + 40);
      const y = height + 20 - yProgress;
      const sway = Math.sin(timeSec * 3 + i * 1.7) * 28 * scale * z;
      const x = (hash01(i * 41.3) * width + sway + width) % width;
      const r = (2 + hash01(i * 2.9) * 3.2) * scale * (0.6 + z * 0.6);
      ctx.globalAlpha = (0.65 + 0.35 * Math.sin(timeSec * 6 + i)) * (0.5 + z * 0.5);
      ctx.fillStyle = i % 2 === 0 ? '#fb923c' : '#fde047';
      ctx.beginPath();
      ctx.arc(depthX(x, z), depthY(y, z), r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // fog
  for (let i = 0; i < 4; i += 1) {
    const z = 0.4 + i * 0.16;
    const driftX = Math.sin(timeSec * 0.35 + i * 1.5) * width * 0.12;
    const cx = depthX(width * (0.2 + i * 0.22) + driftX, z);
    const cy = depthY(height * (0.58 + (i % 2) * 0.15), z);
    const rad = Math.max(width, height) * 0.42 * zoomK;
    const fogGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    fogGrad.addColorStop(0, 'rgba(203, 213, 225, 0.16)');
    fogGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

function drawCityWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, cameraOffsetXFrac, timeSec } = opts;
  const px = cameraOffsetXFrac * width;

  // Moon / glowing orb
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(width * 0.78 + px * 0.15, height * 0.18, 58 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const layers = [
    { count: 9, baseH: 0.46, color: pal.farLayer, parallax: 0.25, windows: false },
    { count: 7, baseH: 0.34, color: pal.midLayer, parallax: 0.55, windows: true },
    { count: 5, baseH: 0.22, color: pal.nearLayer, parallax: 0.85, windows: true },
  ];

  layers.forEach((layer, layerIdx) => {
    const stepW = (width * 1.3) / layer.count;
    const startX = -width * 0.15 + px * layer.parallax;
    for (let i = 0; i < layer.count; i += 1) {
      const bH = height * (layer.baseH + hash01(i * 9 + layerIdx * 31) * 0.16);
      const bx = startX + i * stepW;
      const bw = stepW * 0.94;
      const by = height - bH;

      ctx.save();
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.rect(bx, by, bw, bH);
      applyLayerStyle(ctx, style, scale, pal.outline);

      if (layer.windows) {
        const cols = 3;
        const rows = Math.max(3, Math.floor(bH / (48 * scale)));
        const winW = bw * 0.16;
        const winH = 14 * scale;
        ctx.fillStyle = pal.litWindow;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const seed = hash01(i * 13 + r * 7 + c * 3 + layerIdx);
            /**
             * Windows in the switch-on band flip slowly, so a skyline breathes
             * like a living block instead of a printed still.
             */
            const uncertain = seed > 0.36 && seed <= 0.45;
            const lit =
              seed > 0.45 ||
              (uncertain && Math.sin(timeSec * (0.4 + seed) + seed * 41) > 0);
            if (lit) {
              const breath = uncertain
                ? 0.55 + 0.45 * Math.abs(Math.sin(timeSec * 1.7 + seed * 31))
                : 1;
              ctx.globalAlpha = (layerIdx === 1 ? 0.35 : 0.7) * breath;
              ctx.fillRect(
                bx + bw * (0.16 + c * 0.26),
                by + 24 * scale + r * 34 * scale,
                winW,
                winH,
              );
            }
          }
        }
      }
      ctx.restore();
    }
  });

  // Low haze sliding along the skyline gives the depth layers something to move through.
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = pal.accent;
  const hazeX = ((timeSec * 14 * scale) % (width * 1.7)) - width * 0.35 + px * 0.3;
  ctx.beginPath();
  ctx.ellipse(hazeX, height * 0.63, width * 0.32, 46 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawForestWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, cameraOffsetXFrac, timeSec } = opts;
  const px = cameraOffsetXFrac * width;

  // Distant hills
  ctx.save();
  ctx.fillStyle = pal.farLayer;
  ctx.beginPath();
  ctx.moveTo(-width * 0.2, height);
  ctx.lineTo(-width * 0.2, height * 0.56);
  ctx.quadraticCurveTo(width * 0.25 + px * 0.2, height * 0.4, width * 0.55 + px * 0.2, height * 0.55);
  ctx.quadraticCurveTo(width * 0.85 + px * 0.2, height * 0.42, width * 1.2, height * 0.58);
  ctx.lineTo(width * 1.2, height);
  ctx.closePath();
  applyLayerStyle(ctx, style, scale, pal.outline);
  ctx.restore();

  // Two parallax tree tiers
  [
    { count: 10, baseY: 0.72, h: 0.26, color: pal.midLayer, parallax: 0.45 },
    { count: 7, baseY: 0.85, h: 0.32, color: pal.nearLayer, parallax: 0.8 },
  ].forEach((tier, tIdx) => {
    const step = (width * 1.3) / tier.count;
    for (let i = 0; i < tier.count; i += 1) {
      const cx = -width * 0.15 + i * step + px * tier.parallax;
      const treeH = height * (tier.h + hash01(i * 5 + tIdx * 19) * 0.08);
      const baseLine = height * tier.baseY;
      const halfW = step * 0.52;
      /** Rooted at the base, leaning at the crown: a steady wind, not a wobble. */
      const gust = hash01(i * 3 + tIdx * 29);
      const lean =
        Math.sin(timeSec * (0.5 + gust * 0.4) + gust * 6.283) *
        (tIdx === 1 ? 11 : 6) *
        scale;

      ctx.save();
      ctx.fillStyle = tier.color;
      ctx.beginPath();
      ctx.moveTo(cx + lean, baseLine - treeH);
      ctx.lineTo(cx + halfW, baseLine);
      ctx.lineTo(cx - halfW, baseLine);
      ctx.closePath();
      applyLayerStyle(ctx, style, scale, pal.outline);
      ctx.restore();
    }
  });

  // Ground
  ctx.save();
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, resolveGroundY(height, 'forest'), width, height);
  ctx.restore();
}

function drawOceanWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  // Horizon moon/sun
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(width * 0.5 + px * 0.2, height * 0.42, 74 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Animated wave layers
  const waveTiers = [
    { yFrac: 0.52, amp: 14, freq: 0.008, speed: 1.4, color: pal.farLayer },
    { yFrac: 0.62, amp: 20, freq: 0.011, speed: -2.0, color: pal.midLayer },
    { yFrac: 0.74, amp: 26, freq: 0.013, speed: 2.6, color: pal.nearLayer },
  ];

  waveTiers.forEach((tier, idx) => {
    ctx.save();
    ctx.fillStyle = tier.color;
    ctx.beginPath();
    ctx.moveTo(-20, height + 20);
    const baseY = height * tier.yFrac;
    for (let x = -20; x <= width + 20; x += 24) {
      const y =
        baseY +
        Math.sin(x * tier.freq + timeSec * tier.speed + idx) * tier.amp * scale;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width + 20, height + 20);
    ctx.closePath();
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();
  });
}

function drawRoomOrOfficeWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
  isOffice: boolean,
): void {
  const { width, height, scale, style, cameraOffsetXFrac, timeSec } = opts;
  const px = cameraOffsetXFrac * width * 0.35;
  const roomFloorY = resolveGroundY(height, isOffice ? 'office' : 'room');

  // Back wall & floor
  ctx.save();
  ctx.fillStyle = pal.midLayer;
  ctx.fillRect(0, 0, width, roomFloorY);
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, roomFloorY, width, height - roomFloorY);

  // Window showing outside sky
  const winW = width * 0.36;
  const winH = height * 0.26;
  const winX = width * 0.5 - winW / 2 + px;
  const winY = height * 0.16;

  ctx.fillStyle = pal.skyTop;
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  applyLayerStyle(ctx, style, scale, pal.outline);

  // Clouds passing behind the glass: an interior with a fixed view reads as a photo.
  ctx.save();
  ctx.beginPath();
  ctx.rect(winX, winY, winW, winH);
  ctx.clip();
  ctx.fillStyle = pal.litWindow;
  for (let cloud = 0; cloud < 3; cloud += 1) {
    const drift =
      (((timeSec * (7 + cloud * 3) * scale + hash01(cloud * 7.7) * winW * 2) %
        (winW * 1.6)) -
        winW * 0.3) +
      winX;
    const cy = winY + winH * (0.18 + hash01(cloud * 3.1) * 0.42);
    ctx.globalAlpha = 0.35 + hash01(cloud * 5.3) * 0.25;
    ctx.beginPath();
    ctx.ellipse(drift, cy, winW * 0.16, winH * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(
      drift + winW * 0.1,
      cy + winH * 0.03,
      winW * 0.11,
      winH * 0.07,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();

  // Window frame crossbars
  ctx.strokeStyle = pal.farLayer;
  ctx.lineWidth = 6 * scale;
  ctx.strokeRect(winX, winY, winW, winH);
  ctx.beginPath();
  ctx.moveTo(winX + winW / 2, winY);
  ctx.lineTo(winX + winW / 2, winY + winH);
  ctx.moveTo(winX, winY + winH / 2);
  ctx.lineTo(winX + winW, winY + winH / 2);
  ctx.stroke();

  // Desk / couch silhouette
  ctx.fillStyle = pal.farLayer;
  const propW = width * (isOffice ? 0.52 : 0.6);
  const propH = height * (isOffice ? 0.14 : 0.16);
  const propX = width * 0.5 - propW / 2 + px * 1.4;
  const propY = height * 0.64;
  ctx.beginPath();
  ctx.rect(propX, propY, propW, propH);
  applyLayerStyle(ctx, style, scale, pal.outline);

  if (isOffice) {
    // Glowing monitor on desk, bright enough to read as lit screen content.
    ctx.fillStyle = pal.accent;
    ctx.globalAlpha = 0.72 + 0.16 * Math.abs(Math.sin(timeSec * 1.1));
    ctx.fillRect(
      propX + propW * 0.35,
      propY - 58 * scale,
      propW * 0.3,
      48 * scale,
    );
  }
  ctx.restore();
}

/**
 * Shared style treatment for environment geometry so new settings honor every
 * visual style: chalk outlines on slate, neon wireframes, ink outlines for
 * comic, layered drop-shadows for paper_cutout, and flat fills otherwise.
 */
function applyEnvironmentLayerStyle(
  ctx: ProceduralCanvas2DContext,
  style: VisualStyle,
  scale: number,
  pal: WorldPalette,
): void {
  if (style === 'chalkboard') {
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.stroke();
    return;
  }
  if (style === 'glow_sketch') {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = Math.max(1.2, 1.6 * scale);
    ctx.stroke();
    return;
  }
  applyLayerStyle(ctx, style, scale, pal.outline);
}

/** Recursive palm silhouette used by the beach and desert oasis backdrops. */
function drawPalmSilhouette(
  ctx: ProceduralCanvas2DContext,
  x: number,
  baseY: number,
  palmHeight: number,
  scale: number,
  color: string,
  lean: number,
): void {
  const crownX = x + lean * palmHeight * 0.3;
  const crownY = baseY - palmHeight;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(3, 9 * scale);
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.quadraticCurveTo(x + lean * palmHeight * 0.1, baseY - palmHeight * 0.55, crownX, crownY);
  ctx.stroke();

  for (let f = 0; f < 6; f += 1) {
    const spread = (f / 5 - 0.5) * 2;
    const frondLen = palmHeight * (0.34 + hash01(f * 7.3 + x) * 0.1);
    const tipX = crownX + spread * frondLen;
    const tipY = crownY + Math.abs(spread) * frondLen * 0.42 - 8 * scale;
    ctx.lineWidth = Math.max(2, 5 * scale);
    ctx.beginPath();
    ctx.moveTo(crownX, crownY);
    ctx.quadraticCurveTo(
      crownX + spread * frondLen * 0.55,
      crownY - frondLen * 0.34,
      tipX,
      tipY,
    );
    ctx.stroke();
  }
  ctx.restore();
}

function drawBeachWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;
  const groundY = resolveGroundY(height, 'beach');
  const foam = 'rgba(248, 250, 252, 0.55)';

  // Warm low sun over the horizon
  ctx.save();
  const sunGrad = ctx.createLinearGradient(0, height * 0.3, 0, height * 0.52);
  sunGrad.addColorStop(0, pal.accent);
  sunGrad.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(width * 0.52 + px * 0.12, height * 0.4, 92 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Rolling ocean bands with time-driven wave phase, ending at the shoreline
  const waveTiers = [
    { yFrac: 0.45, amp: 7, freq: 0.014, speed: 1.1, color: pal.farLayer },
    { yFrac: 0.5, amp: 11, freq: 0.017, speed: -1.6, color: pal.midLayer },
    { yFrac: 0.57, amp: 14, freq: 0.02, speed: 2.1, color: pal.farLayer },
  ];

  waveTiers.forEach((tier, idx) => {
    ctx.save();
    ctx.fillStyle = tier.color;
    ctx.beginPath();
    ctx.moveTo(-20, groundY + 14 * scale);
    const baseY = height * tier.yFrac;
    for (let x = -20; x <= width + 20; x += 22 * scale) {
      const y =
        baseY +
        Math.sin(x * tier.freq + timeSec * tier.speed + idx * 1.7) * tier.amp * scale;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width + 20, groundY + 14 * scale);
    ctx.closePath();
    applyEnvironmentLayerStyle(ctx, style, scale, pal);
    ctx.restore();
  });

  // Foam crests along the shoreline
  ctx.save();
  ctx.strokeStyle = foam;
  ctx.lineWidth = Math.max(1.5, 3 * scale);
  for (let band = 0; band < 3; band += 1) {
    ctx.beginPath();
    const bandY = groundY - (6 - band * 4) * scale;
    for (let x = -20; x <= width + 20; x += 26 * scale) {
      const y = bandY + Math.sin(x * 0.02 + timeSec * 1.9 + band) * 5 * scale;
      if (x === -20) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Golden sand shoreline from the character ground plane down
  ctx.save();
  ctx.fillStyle = pal.nearLayer;
  ctx.beginPath();
  ctx.moveTo(-20, groundY);
  ctx.quadraticCurveTo(width * 0.5 + px * 0.2, groundY - 12 * scale, width + 20, groundY + 4 * scale);
  ctx.lineTo(width + 20, height + 20);
  ctx.lineTo(-20, height + 20);
  ctx.closePath();
  applyEnvironmentLayerStyle(ctx, style, scale, pal);
  ctx.restore();

  // Wet-sand reflection band
  ctx.save();
  ctx.fillStyle = 'rgba(12, 74, 110, 0.22)';
  ctx.fillRect(0, groundY + 2 * scale, width, 14 * scale);
  ctx.restore();

  // Curved palm silhouettes framing both edges
  drawPalmSilhouette(ctx, width * 0.1 + px * 0.9, groundY + 60 * scale, 330 * scale, scale, 'rgba(4, 47, 46, 0.88)', 0.9);
  drawPalmSilhouette(ctx, width * 0.9 + px * 0.9, groundY + 74 * scale, 290 * scale, scale, 'rgba(4, 47, 46, 0.78)', -0.8);

  // Scattered shells on the sand
  for (let i = 0; i < 9; i += 1) {
    const sx = hash01(i * 13.7) * width;
    const sy = groundY + (30 + hash01(i * 5.1) * (height - groundY - 40));
    ctx.save();
    ctx.fillStyle = 'rgba(255, 251, 235, 0.7)';
    ctx.beginPath();
    ctx.ellipse(sx, sy, (7 + hash01(i * 3.3) * 6) * scale, 3.5 * scale, i * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawMountainWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;
  const groundY = resolveGroundY(height, 'mountain');

  // Glowing high-altitude sun
  ctx.save();
  ctx.fillStyle = pal.litWindow;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.arc(width * 0.72 + px * 0.1, height * 0.2, 62 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Multi-layered snow-capped peaks, far to near, with atmospheric haze
  const ranges = [
    { baseY: 0.62, peakH: 0.4, color: pal.farLayer, parallax: 0.18, snow: true, seed: 3 },
    { baseY: 0.68, peakH: 0.34, color: pal.midLayer, parallax: 0.42, snow: true, seed: 17 },
    { baseY: 0.74, peakH: 0.26, color: pal.nearLayer, parallax: 0.72, snow: false, seed: 31 },
  ];

  ranges.forEach((range) => {
    const peaks = 5;
    const stepW = (width * 1.2) / peaks;
    const startX = -width * 0.1 + px * range.parallax;
    const baseLine = height * range.baseY;

    ctx.save();
    ctx.fillStyle = range.color;
    ctx.beginPath();
    ctx.moveTo(startX - stepW * 0.5, baseLine);
    for (let i = 0; i < peaks; i += 1) {
      const peakX = startX + i * stepW + stepW * 0.5;
      const peakY =
        baseLine - height * range.peakH * (0.6 + hash01(i * 7.1 + range.seed) * 0.55);
      ctx.lineTo(peakX - stepW * 0.5, baseLine);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(peakX + stepW * 0.5, baseLine);
    }
    ctx.lineTo(startX + peaks * stepW + stepW * 0.5, height + 20);
    ctx.lineTo(startX - stepW * 0.5, height + 20);
    ctx.closePath();
    applyEnvironmentLayerStyle(ctx, style, scale, pal);
    ctx.restore();

    if (range.snow) {
      ctx.save();
      ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
      for (let i = 0; i < peaks; i += 1) {
        const peakX = startX + i * stepW + stepW * 0.5;
        const peakY = baseLine - height * range.peakH * (0.6 + hash01(i * 7.1 + range.seed) * 0.55);
        const capH = height * 0.055;
        ctx.beginPath();
        ctx.moveTo(peakX, peakY);
        ctx.lineTo(peakX + stepW * 0.17, peakY + capH);
        ctx.lineTo(peakX + stepW * 0.05, peakY + capH * 0.68);
        ctx.lineTo(peakX - stepW * 0.06, peakY + capH);
        ctx.lineTo(peakX - stepW * 0.18, peakY + capH * 0.9);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  });

  // Atmospheric depth haze between ranges
  ctx.save();
  const haze = ctx.createLinearGradient(0, height * 0.42, 0, height * 0.72);
  haze.addColorStop(0, 'rgba(186, 230, 253, 0.05)');
  haze.addColorStop(0.55, 'rgba(186, 230, 253, 0.22)');
  haze.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, height * 0.42, width, height * 0.32);
  ctx.restore();

  // Slowly drifting valley clouds
  for (let i = 0; i < 4; i += 1) {
    const span = width * 1.4;
    const drift = (timeSec * (9 + i * 4) * scale) % span;
    const u = drift / span;
    /** Fading at both ends of the lap keeps a wrap from showing as a hard jump. */
    const seam = Math.min(1, Math.min(u, 1 - u) / 0.12);
    const cx = width * 0.05 + i * width * 0.28 + drift - width * 0.2;
    const cy = height * (0.56 + (i % 2) * 0.05);
    ctx.save();
    ctx.fillStyle = `rgba(248, 250, 252, ${(0.22 * seam).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, width * 0.16, 20 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + width * 0.1, cy + 6 * scale, width * 0.12, 15 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Pine treeline silhouette hugging the ground plane
  ctx.save();
  ctx.fillStyle = pal.nearLayer;
  ctx.beginPath();
  ctx.moveTo(-20, groundY + 30 * scale);
  for (let i = 0; i <= 18; i += 1) {
    const tx = (i / 18) * (width + 40) - 20 + px * 0.2;
    const th = (44 + hash01(i * 11.3) * 46) * scale;
    ctx.lineTo(tx - 18 * scale, groundY + 30 * scale);
    ctx.lineTo(tx, groundY + 30 * scale - th);
    ctx.lineTo(tx + 18 * scale, groundY + 30 * scale);
  }
  ctx.lineTo(width + 20, height + 20);
  ctx.lineTo(-20, height + 20);
  ctx.closePath();
  applyEnvironmentLayerStyle(ctx, style, scale, pal);
  ctx.restore();

  // Rocky path across the ground plane
  ctx.save();
  ctx.fillStyle = pal.midLayer;
  ctx.beginPath();
  ctx.moveTo(width * 0.36 + px * 0.15, groundY);
  ctx.lineTo(width * 0.64 + px * 0.15, groundY);
  ctx.lineTo(width * 0.82 + px * 0.15, height + 20);
  ctx.lineTo(width * 0.18 + px * 0.15, height + 20);
  ctx.closePath();
  applyEnvironmentLayerStyle(ctx, style, scale, pal);
  ctx.restore();

  for (let i = 0; i < 7; i += 1) {
    const rx = width * (0.24 + hash01(i * 9.1) * 0.5);
    const ry = groundY + (16 + hash01(i * 4.7) * (height - groundY - 30));
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.beginPath();
    ctx.ellipse(rx, ry, (12 + hash01(i * 2.3) * 12) * scale, 6 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawStadiumWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;
  const fieldTop = height * 0.55;
  const groundY = resolveGroundY(height, 'stadium');

  // Tiered bleachers behind the field
  const tiers = [
    { y: 0.34, h: 0.1, color: pal.farLayer, parallax: 0.25 },
    { y: 0.42, h: 0.1, color: pal.midLayer, parallax: 0.45 },
  ];
  tiers.forEach((tier, tierIdx) => {
    ctx.save();
    ctx.fillStyle = tier.color;
    ctx.beginPath();
    ctx.rect(-width * 0.1 + px * tier.parallax, height * tier.y, width * 1.2, height * tier.h);
    applyEnvironmentLayerStyle(ctx, style, scale, pal);
    ctx.restore();

    // Spectator dots with subtle camera-flash twinkles
    for (let i = 0; i < 44; i += 1) {
      const sx = hash01(i * 13.1 + tierIdx * 29) * width;
      const sy = height * tier.y + 6 * scale + hash01(i * 7.9) * (height * tier.h - 12 * scale);
      const flash = Math.sin(timeSec * (2.2 + hash01(i * 3.7) * 3) + i) > 0.94;
      ctx.save();
      ctx.fillStyle = flash ? '#fefce8' : 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(sx, sy, (flash ? 4.5 : 2.6) * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // Glowing angled floodlight towers with volumetric cones
  [0.14, 0.86].forEach((xPos, towerIdx) => {
    const towerX = width * xPos + px * 0.35;
    const lampY = height * 0.24;
    const towerTop = height * 0.16;

    ctx.save();
    ctx.fillStyle = pal.midLayer;
    ctx.fillRect(towerX - 5 * scale, towerTop, 10 * scale, height * 0.36);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(towerX - 38 * scale, towerTop - 22 * scale, 76 * scale, 24 * scale);
    ctx.restore();

    ctx.save();
    const aimX = width * (towerIdx === 0 ? 0.5 : 0.5) + Math.sin(timeSec * 0.7 + towerIdx) * 18 * scale;
    const coneGrad = ctx.createLinearGradient(towerX, towerTop, aimX, height * 0.68);
    coneGrad.addColorStop(0, 'rgba(253, 224, 71, 0.34)');
    coneGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(towerX - 30 * scale, towerTop);
    ctx.lineTo(towerX + 30 * scale, towerTop);
    ctx.lineTo(aimX + width * 0.3, height * 0.68);
    ctx.lineTo(aimX - width * 0.3, height * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    const glow = ctx.createRadialGradient(towerX, lampY - 8 * scale, 0, towerX, lampY - 8 * scale, 120 * scale);
    glow.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
    glow.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(towerX - 140 * scale, lampY - 140 * scale, 280 * scale, 280 * scale);
    ctx.restore();
  });

  // Manicured turf from the field line to the bottom edge
  ctx.save();
  const turfGrad = ctx.createLinearGradient(0, fieldTop, 0, height);
  turfGrad.addColorStop(0, pal.nearLayer);
  turfGrad.addColorStop(1, '#14532d');
  ctx.fillStyle = turfGrad;
  ctx.fillRect(0, fieldTop, width, height - fieldTop);
  ctx.restore();

  // Mowed stripe bands
  for (let i = 0; i < 6; i += 1) {
    ctx.save();
    ctx.fillStyle = 'rgba(240, 253, 244, 0.06)';
    ctx.fillRect(0, fieldTop + i * ((height - fieldTop) / 6), width, (height - fieldTop) / 12);
    ctx.restore();
  }

  // White boundary lines, halfway line, and center circle
  ctx.save();
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.88)';
  ctx.lineWidth = Math.max(2, 4 * scale);
  ctx.strokeRect(width * 0.06, fieldTop + 14 * scale, width * 0.88, height - fieldTop - 30 * scale);
  ctx.beginPath();
  ctx.moveTo(width * 0.06, groundY);
  ctx.lineTo(width * 0.94, groundY);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(width * 0.5, groundY, width * 0.12, 26 * scale, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawMarketWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;
  const groundY = resolveGroundY(height, 'market');
  const awningColors = ['#dc2626', '#f59e0b', '#16a34a', '#7c3aed'];

  // Distant warm bazaar haze glow
  ctx.save();
  const haze = ctx.createRadialGradient(width * 0.5 + px * 0.2, height * 0.45, 20 * scale, width * 0.5 + px * 0.2, height * 0.45, width * 0.8);
  haze.addColorStop(0, 'rgba(251, 191, 36, 0.24)');
  haze.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Striped fabric awnings over the stalls
  const stalls = 4;
  for (let s = 0; s < stalls; s += 1) {
    const stallW = (width * 1.25) / stalls;
    const cx = -width * 0.12 + s * stallW + px * (0.3 + s * 0.1);
    const awningY = height * (0.3 + (s % 2) * 0.03);
    const awningH = height * 0.09;
    const color = awningColors[s % awningColors.length];

    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, awningY);
    ctx.lineTo(cx + stallW * 0.94, awningY);
    ctx.lineTo(cx + stallW * 0.86, awningY + awningH);
    ctx.lineTo(cx + stallW * 0.08, awningY + awningH);
    ctx.closePath();
    applyEnvironmentLayerStyle(ctx, style, scale, pal);
    ctx.restore();

    // Cream stripes on the awning
    ctx.save();
    ctx.fillStyle = 'rgba(255, 251, 235, 0.6)';
    for (let stripe = 0; stripe < 4; stripe += 1) {
      const sx = cx + stallW * (0.12 + stripe * 0.2);
      ctx.beginPath();
      ctx.moveTo(sx, awningY);
      ctx.lineTo(sx + stallW * 0.08, awningY);
      ctx.lineTo(sx + stallW * 0.06, awningY + awningH);
      ctx.lineTo(sx - stallW * 0.01, awningY + awningH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Wooden stall frame and crates
    ctx.save();
    ctx.fillStyle = '#78350f';
    ctx.fillRect(cx + stallW * 0.1, awningY + awningH, stallW * 0.76, groundY - awningY - awningH + 8 * scale);
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = 'rgba(69, 26, 3, 0.85)';
    ctx.fillRect(cx + stallW * 0.16, groundY - 46 * scale, stallW * 0.28, 46 * scale);
    ctx.fillRect(cx + stallW * 0.52, groundY - 34 * scale, stallW * 0.24, 34 * scale);
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.5)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.strokeRect(cx + stallW * 0.16, groundY - 46 * scale, stallW * 0.28, 46 * scale);
    ctx.strokeRect(cx + stallW * 0.52, groundY - 34 * scale, stallW * 0.24, 34 * scale);
    ctx.restore();
  }

  // Warm string lanterns sagging between stalls
  ctx.save();
  ctx.strokeStyle = 'rgba(68, 64, 60, 0.9)';
  ctx.lineWidth = Math.max(1, 1.6 * scale);
  ctx.beginPath();
  ctx.moveTo(-20, height * 0.24);
  for (let x = 0; x <= width + 20; x += 20 * scale) {
    ctx.lineTo(x, height * 0.24 + Math.sin((x / width) * Math.PI * 4) * 16 * scale);
  }
  ctx.stroke();
  ctx.restore();

  for (let i = 0; i < 11; i += 1) {
    const lx = (i / 10) * width;
    const ly = height * 0.24 + Math.sin((lx / width) * Math.PI * 4) * 16 * scale + 12 * scale;
    const flicker = 0.75 + Math.abs(Math.sin(timeSec * 2.4 + i * 1.3)) * 0.25;
    ctx.save();
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 34 * scale);
    glow.addColorStop(0, `rgba(253, 230, 138, ${0.5 * flicker})`);
    glow.addColorStop(1, 'rgba(253, 230, 138, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 40 * scale, ly - 40 * scale, 80 * scale, 80 * scale);
    ctx.fillStyle = i % 3 === 0 ? '#dc2626' : pal.litWindow;
    ctx.beginPath();
    ctx.ellipse(lx, ly, 7 * scale, 10 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Textured stone ground
  ctx.save();
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, groundY, width, height - groundY);
  ctx.strokeStyle = 'rgba(120, 113, 108, 0.45)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  for (let row = 0; row < 5; row += 1) {
    const y = groundY + (row / 5) * (height - groundY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    const offset = row % 2 === 0 ? 0 : width * 0.06;
    for (let col = 0; col < 8; col += 1) {
      const x = offset + (col / 8) * width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + (height - groundY) / 5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawClassroomWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, cameraOffsetXFrac, timeSec } = opts;
  const px = cameraOffsetXFrac * width * 0.35;
  const floorY = resolveGroundY(height, 'classroom');

  // Warm interior walls and wooden floor
  ctx.save();
  ctx.fillStyle = pal.midLayer;
  ctx.fillRect(0, 0, width, floorY);
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, floorY, width, height - floorY);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = 'rgba(69, 26, 3, 0.28)';
  for (let plank = 0; plank < 9; plank += 1) {
    ctx.fillRect(0, floorY + (plank / 9) * (height - floorY), width, 2 * scale);
  }
  ctx.restore();

  // Sunlit side windows casting soft diagonal beams
  const winW = width * 0.2;
  const winH = height * 0.26;
  [-1, 1].forEach((side) => {
    const winX = side < 0 ? width * 0.03 + px * 0.15 : width * 0.77 + px * 0.15;
    ctx.save();
    ctx.fillStyle = pal.litWindow;
    ctx.beginPath();
    ctx.rect(winX, height * 0.12, winW, winH);
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(69, 26, 3, 0.7)';
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.strokeRect(winX, height * 0.12, winW, winH);
    ctx.beginPath();
    ctx.moveTo(winX + winW / 2, height * 0.12);
    ctx.lineTo(winX + winW / 2, height * 0.12 + winH);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    const breath = 0.82 + 0.18 * Math.sin(timeSec * 0.55 + (side + 1) * 2.1);
    const beamGrad = ctx.createLinearGradient(winX, height * 0.15, winX + side * width * 0.32, height * 0.9);
    beamGrad.addColorStop(0, `rgba(254, 249, 195, ${(0.34 * breath).toFixed(3)})`);
    beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(winX, height * 0.12);
    ctx.lineTo(winX + winW, height * 0.12);
    ctx.lineTo(winX + winW + side * width * 0.26, height * 0.92);
    ctx.lineTo(winX + side * width * 0.12, height * 0.92);
    ctx.closePath();
    ctx.fill();

    // Motes carried down the shaft, fading in and out so nothing pops into being.
    ctx.fillStyle = '#fef9c3';
    for (let mote = 0; mote < 9; mote += 1) {
      const seed = hash01(mote * 9.1 + (side + 1) * 17);
      const life = (timeSec * (0.05 + seed * 0.05) + seed) % 1;
      const mx =
        winX +
        winW * 0.5 +
        side * width * 0.15 * life +
        Math.sin(timeSec * 0.8 + mote * 1.7) * 11 * scale;
      const my = height * (0.14 + life * 0.74);
      ctx.globalAlpha = 0.42 * Math.sin(life * Math.PI) * breath;
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(1.2, (1.4 + seed * 1.8) * scale), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });

  // Centered green chalkboard with frame and chalk tray
  const boardW = width * 0.56;
  const boardH = height * 0.28;
  const boardX = width * 0.5 - boardW / 2 + px * 0.15;
  const boardY = height * 0.2;

  ctx.save();
  ctx.fillStyle = '#451a03';
  ctx.beginPath();
  ctx.rect(boardX - 10 * scale, boardY - 10 * scale, boardW + 20 * scale, boardH + 20 * scale);
  applyLayerStyle(ctx, style, scale, pal.outline);
  ctx.restore();

  ctx.save();
  const boardGrad = ctx.createLinearGradient(0, boardY, 0, boardY + boardH);
  boardGrad.addColorStop(0, '#14532d');
  boardGrad.addColorStop(1, '#0f3d24');
  ctx.fillStyle = boardGrad;
  ctx.fillRect(boardX, boardY, boardW, boardH);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.12)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  for (let line = 1; line < 4; line += 1) {
    ctx.beginPath();
    ctx.moveTo(boardX + 20 * scale, boardY + (line / 4) * boardH);
    ctx.lineTo(boardX + boardW - 20 * scale, boardY + (line / 4) * boardH);
    ctx.stroke();
  }
  ctx.fillStyle = pal.litWindow;
  ctx.fillRect(boardX, boardY + boardH, boardW, 7 * scale);
  ctx.restore();

  // Rows of student desks receding toward the board
  const deskRows = [
    { y: 0.72, w: 0.16, h: 0.05 },
    { y: 0.79, w: 0.2, h: 0.06 },
    { y: 0.87, w: 0.24, h: 0.07 },
  ];
  deskRows.forEach((row, rowIdx) => {
    const count = 4;
    for (let i = 0; i < count; i += 1) {
      const dW = width * row.w;
      const dH = height * row.h;
      const dX = width * ((i + 0.5) / count) - dW / 2 + px * (0.1 + rowIdx * 0.1);
      const dY = height * row.y;
      ctx.save();
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.rect(dX, dY, dW, dH);
      applyLayerStyle(ctx, style, scale, pal.outline);
      ctx.restore();
      ctx.save();
      ctx.fillStyle = 'rgba(69, 26, 3, 0.9)';
      ctx.fillRect(dX + dW * 0.08, dY + dH, dW * 0.06, height * 0.05);
      ctx.fillRect(dX + dW * 0.86, dY + dH, dW * 0.06, height * 0.05);
      ctx.restore();
    }
  });
}

function drawNightRooftopWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;
  const groundY = resolveGroundY(height, 'night_rooftop');

  // Deep indigo star field
  for (let i = 0; i < 70; i += 1) {
    const sx = hash01(i * 9.3) * width;
    const sy = hash01(i * 17.7) * height * 0.58;
    const twinkle = 0.3 + 0.7 * Math.abs(Math.sin(timeSec * (1.2 + hash01(i) * 2.4) + i));
    ctx.save();
    ctx.globalAlpha = twinkle;
    ctx.fillStyle = i % 9 === 0 ? pal.accent : '#f8fafc';
    ctx.beginPath();
    ctx.arc(sx, sy, (1.2 + hash01(i * 5.7) * 2.2) * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Crescent moon
  ctx.save();
  const moonX = width * 0.74 + px * 0.15;
  const moonY = height * 0.18;
  const moonR = 54 * scale;
  ctx.fillStyle = '#fef9c3';
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.skyTop;
  ctx.beginPath();
  ctx.arc(moonX - moonR * 0.5, moonY - moonR * 0.22, moonR * 0.92, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Multi-depth illuminated city skyline
  const skyline = [
    { count: 11, baseH: 0.34, color: pal.farLayer, parallax: 0.2, windows: false },
    { count: 8, baseH: 0.26, color: pal.midLayer, parallax: 0.5, windows: true },
  ];
  skyline.forEach((layer, layerIdx) => {
    const stepW = (width * 1.3) / layer.count;
    const startX = -width * 0.15 + px * layer.parallax;
    for (let i = 0; i < layer.count; i += 1) {
      const bH = height * (layer.baseH + hash01(i * 6.1 + layerIdx * 23) * 0.14);
      const bx = startX + i * stepW;
      const bw = stepW * 0.9;
      const by = groundY - bH;

      ctx.save();
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.rect(bx, by, bw, bH + 4 * scale);
      applyEnvironmentLayerStyle(ctx, style, scale, pal);
      ctx.restore();

      if (layer.windows) {
        ctx.save();
        ctx.fillStyle = pal.litWindow;
        const rows = Math.max(2, Math.floor(bH / (42 * scale)));
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < 3; c += 1) {
            if (hash01(i * 11 + r * 5 + c * 7) > 0.42) {
              ctx.globalAlpha = 0.65;
              ctx.fillRect(bx + bw * (0.16 + c * 0.26), by + 18 * scale + r * 30 * scale, bw * 0.14, 10 * scale);
            }
          }
        }
        ctx.restore();
      }
    }
  });

  // Concrete rooftop parapet and railing
  ctx.save();
  ctx.fillStyle = pal.nearLayer;
  ctx.fillRect(0, groundY - 6 * scale, width, height - groundY + 6 * scale);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.12)';
  ctx.fillRect(0, groundY - 6 * scale, width, 4 * scale);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.lineWidth = Math.max(2, 3.5 * scale);
  ctx.beginPath();
  ctx.moveTo(0, groundY - 46 * scale);
  ctx.lineTo(width, groundY - 46 * scale);
  ctx.stroke();
  for (let i = 0; i <= 12; i += 1) {
    const rx = (i / 12) * width;
    ctx.beginPath();
    ctx.moveTo(rx, groundY - 46 * scale);
    ctx.lineTo(rx, groundY + 2 * scale);
    ctx.stroke();
  }
  ctx.restore();

  // Warm overhead fairy string lights
  ctx.save();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.beginPath();
  ctx.moveTo(-20, height * 0.06);
  for (let x = -20; x <= width + 20; x += 18 * scale) {
    ctx.lineTo(x, height * 0.06 + Math.sin((x / width) * Math.PI * 3 + 0.6) * 26 * scale);
  }
  ctx.stroke();
  ctx.restore();

  for (let i = 0; i < 13; i += 1) {
    const lx = (i / 12) * width;
    const ly = height * 0.06 + Math.sin((lx / width) * Math.PI * 3 + 0.6) * 26 * scale + 10 * scale;
    const pulse = 0.7 + Math.abs(Math.sin(timeSec * 2 + i * 0.9)) * 0.3;
    ctx.save();
    const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 26 * scale);
    glow.addColorStop(0, `rgba(253, 224, 71, ${0.55 * pulse})`);
    glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 30 * scale, ly - 30 * scale, 60 * scale, 60 * scale);
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(lx, ly, 4.2 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawHospitalWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width * 0.3;
  const floorY = resolveGroundY(height, 'hospital');

  // Clean clinical walls and reflective floor
  ctx.save();
  const wallGrad = ctx.createLinearGradient(0, 0, 0, floorY);
  wallGrad.addColorStop(0, pal.farLayer);
  wallGrad.addColorStop(1, pal.midLayer);
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, width, floorY);
  ctx.restore();

  ctx.save();
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, height);
  floorGrad.addColorStop(0, pal.nearLayer);
  floorGrad.addColorStop(1, pal.midLayer);
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, width, height - floorY);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
  ctx.lineWidth = Math.max(1, 1.6 * scale);
  for (let i = 0; i <= 8; i += 1) {
    const x = (i / 8) * width;
    ctx.beginPath();
    ctx.moveTo(width * 0.5 + (x - width * 0.5) * 0.45, floorY);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let row = 1; row <= 4; row += 1) {
    const t = (row / 4) ** 2;
    const y = floorY + t * (height - floorY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();

  // Wall base trim and soft floor reflection
  ctx.save();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.fillRect(0, floorY - 8 * scale, width, 8 * scale);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, floorY, width, height * 0.06);
  ctx.restore();

  // Glass double doors at the corridor end
  const doorW = width * 0.4;
  const doorH = height * 0.36;
  const doorX = width * 0.5 - doorW / 2 + px;
  const doorY = floorY - doorH;
  ctx.save();
  ctx.fillStyle = 'rgba(186, 230, 253, 0.7)';
  ctx.beginPath();
  ctx.rect(doorX, doorY, doorW, doorH);
  applyLayerStyle(ctx, style, scale, pal.outline);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.75)';
  ctx.lineWidth = Math.max(2, 4 * scale);
  ctx.strokeRect(doorX, doorY, doorW, doorH);
  ctx.beginPath();
  ctx.moveTo(doorX + doorW / 2, doorY);
  ctx.lineTo(doorX + doorW / 2, doorY + doorH);
  ctx.stroke();
  ctx.fillStyle = 'rgba(51, 65, 85, 0.8)';
  ctx.fillRect(doorX + doorW / 2 - 14 * scale, doorY + doorH * 0.48, 4 * scale, 26 * scale);
  ctx.fillRect(doorX + doorW / 2 + 10 * scale, doorY + doorH * 0.48, 4 * scale, 26 * scale);
  ctx.restore();

  // Ceiling light panels
  for (let i = 0; i < 3; i += 1) {
    const panelX = width * (0.28 + i * 0.22) - 52 * scale + px * 0.6;
    ctx.save();
    const panelGrad = ctx.createLinearGradient(0, 0, 0, height * 0.08);
    panelGrad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    panelGrad.addColorStop(1, 'rgba(224, 242, 254, 0.55)');
    ctx.fillStyle = panelGrad;
    ctx.fillRect(panelX, height * 0.02, 104 * scale, height * 0.05);
    ctx.restore();
  }

  // Wall-mounted heart-rate monitor with animated ECG trace
  const monW = width * 0.24;
  const monH = height * 0.14;
  const monX = width * 0.13 + px * 0.4;
  const monY = height * 0.2;
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.rect(monX, monY, monW, monH);
  applyLayerStyle(ctx, style, scale, pal.outline);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = Math.max(1.5, 2.2 * scale);
  ctx.beginPath();
  const phase = (timeSec * 0.55) % 1;
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40;
    const wrapped = (t + phase) % 1;
    const beat =
      wrapped < 0.08
        ? 0
        : wrapped < 0.16
          ? (wrapped - 0.08) / 0.08
          : wrapped < 0.22
            ? 1 - (wrapped - 0.16) / 0.06 * 2
            : wrapped < 0.28
              ? 0.35
              : 0;
    const y = monY + monH * 0.62 - beat * monH * 0.4;
    const x = monX + 10 * scale + t * (monW - 20 * scale);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(34, 197, 94, 0.9)';
  ctx.fillRect(monX + monW * 0.08, monY + monH * 0.16, monW * 0.24, 5 * scale);
  ctx.restore();
}

function drawDesertWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;
  const groundY = resolveGroundY(height, 'desert');

  // Glowing low desert sun with warm halo
  ctx.save();
  const sunGlow = ctx.createRadialGradient(
    width * 0.5 + px * 0.15,
    height * 0.34,
    0,
    width * 0.5 + px * 0.15,
    height * 0.34,
    250 * scale,
  );
  sunGlow.addColorStop(0, 'rgba(253, 230, 138, 0.55)');
  sunGlow.addColorStop(1, 'rgba(253, 230, 138, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(width * 0.5 + px * 0.15, height * 0.32, 92 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Layered sunlit dunes with warm shadow ridges
  [
    { y: 0.54, peak: 0.44, color: pal.farLayer, parallax: 0.25 },
    { y: 0.68, peak: 0.57, color: pal.midLayer, parallax: 0.55 },
    { y: 0.8, peak: 0.72, color: pal.nearLayer, parallax: 0.85 },
  ].forEach((dune, idx) => {
    ctx.save();
    ctx.fillStyle = dune.color;
    ctx.beginPath();
    ctx.moveTo(-40, height + 20);
    ctx.lineTo(-40, height * dune.y);
    ctx.quadraticCurveTo(
      width * (idx % 2 === 0 ? 0.35 : 0.68) + px * dune.parallax,
      height * dune.peak,
      width + 40,
      height * dune.y,
    );
    ctx.lineTo(width + 40, height + 20);
    ctx.closePath();
    applyEnvironmentLayerStyle(ctx, style, scale, pal);
    ctx.restore();

    // Shadow ridge along the dune's lee side
    ctx.save();
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.35)';
    ctx.lineWidth = Math.max(2, 7 * scale);
    ctx.beginPath();
    ctx.moveTo(width * (idx % 2 === 0 ? 0.3 : 0.62) + px * dune.parallax, height * (dune.peak + 0.03));
    ctx.quadraticCurveTo(
      width * (idx % 2 === 0 ? 0.55 : 0.82) + px * dune.parallax,
      height * (dune.peak + 0.08),
      width + 40,
      height * dune.y,
    );
    ctx.stroke();
    ctx.restore();
  });

  // Distant oasis palms on the far dune line
  drawPalmSilhouette(ctx, width * 0.24 + px * 0.3, height * 0.6, 90 * scale, scale, 'rgba(69, 26, 3, 0.9)', 0.5);
  drawPalmSilhouette(ctx, width * 0.3 + px * 0.3, height * 0.605, 70 * scale, scale, 'rgba(69, 26, 3, 0.8)', -0.6);
  drawPalmSilhouette(ctx, width * 0.78 + px * 0.4, height * 0.62, 78 * scale, scale, 'rgba(69, 26, 3, 0.85)', 0.4);

  // Wind-blown sand shimmer drifting across the dunes
  for (let i = 0; i < 26; i += 1) {
    const speed = 40 + hash01(i * 5.3) * 60;
    const sx =
      ((hash01(i * 17.1) * width + timeSec * speed * scale) % (width + 40)) - 20;
    const sy =
      groundY + hash01(i * 3.9) * (height - groundY) * 0.85 + Math.sin(timeSec * 2 + i) * 4 * scale;
    ctx.save();
    ctx.fillStyle = `rgba(254, 243, 199, ${0.18 + hash01(i * 9.7) * 0.28})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy, (10 + hash01(i * 7.7) * 22) * scale, 1.6 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawStageWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
): void {
  const { width, height, scale, style, timeSec } = opts;

  ctx.save();
  // Stage floor
  ctx.fillStyle = pal.nearLayer;
  ctx.beginPath();
  ctx.rect(0, resolveGroundY(height, 'stage'), width, height);
  applyLayerStyle(ctx, style, scale, pal.outline);

  // Sweeping spotlights
  [-1, 1].forEach((dir, idx) => {
    const sway = Math.sin(timeSec * 1.2 + idx * 1.4) * width * 0.1;
    const topX = width * (dir < 0 ? 0.22 : 0.78);
    const botX = width * 0.5 + sway;
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.moveTo(topX, 0);
    ctx.lineTo(botX - width * 0.22, height * 0.82);
    ctx.lineTo(botX + width * 0.22, height * 0.82);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();
}

function drawNightSkyOrAbstractWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  pal: WorldPalette,
  isNightSky: boolean,
): void {
  const { width, height, scale, style, sceneProgress, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width;

  if (isNightSky) {
    ctx.save();
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(width * 0.74 + px * 0.2, height * 0.2, 54 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Rolling hills
    ctx.fillStyle = pal.nearLayer;
    ctx.beginPath();
    ctx.moveTo(-20, height);
    ctx.lineTo(-20, height * 0.72);
    ctx.quadraticCurveTo(width * 0.5 + px * 0.5, height * 0.62, width + 20, height * 0.74);
    ctx.lineTo(width + 20, height);
    ctx.closePath();
    applyLayerStyle(ctx, style, scale, pal.outline);
    ctx.restore();
    return;
  }

  // Abstract layered geometric stage
  ctx.save();
  ctx.globalAlpha = 0.24;
  const cx = width * 0.5 + Math.sin(sceneProgress * Math.PI) * 35 * scale + px * 0.4;
  const cy = height * 0.42;
  const rad = Math.max(width, height) * 0.44;
  const orb = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
  orb.addColorStop(0, pal.accent);
  orb.addColorStop(1, 'transparent');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, width, height);

  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 2 * scale;
  for (let i = 1; i <= 3; i += 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, i * 130 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawComicSpeedLines(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.22;
  const cx = width / 2;
  const cy = height * 0.48;
  const outer = Math.hypot(width, height) * 0.65;
  const inner = Math.min(width, height) * 0.34;
  const count = 26;
  const rotOffset = Math.sin(timeSec * 8) * 0.04;

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + rotOffset;
    const lenJitter = 0.85 + hash01(i * 19.3) * 0.25;
    ctx.lineWidth = (2 + hash01(i * 7.1) * 4) * scale;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner * lenJitter, cy + Math.sin(angle) * inner * lenJitter);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }
  ctx.restore();
}

function drawNeonCyberBackdrop(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
): void {
  const horizonY = height * 0.56;

  // Retro synthwave sun with scanline stripes
  ctx.save();
  const sunR = Math.min(width, height) * 0.17;
  const sunGrad = ctx.createLinearGradient(0, horizonY - sunR, 0, horizonY + sunR * 0.2);
  sunGrad.addColorStop(0, '#fde047');
  sunGrad.addColorStop(0.5, '#f472b6');
  sunGrad.addColorStop(1, '#7c3aed');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(width / 2, horizonY - sunR * 0.15, sunR, Math.PI, Math.PI * 2);
  ctx.fill();

  // Horizontal grid floor receding into horizon
  ctx.fillStyle = '#070418';
  ctx.fillRect(0, horizonY, width, height - horizonY);

  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.globalAlpha = 0.55;

  // Perspective rays
  const rayCount = 12;
  for (let i = -rayCount; i <= rayCount; i += 1) {
    const xBottom = width / 2 + i * (width * 0.11);
    ctx.beginPath();
    ctx.moveTo(width / 2, horizonY);
    ctx.lineTo(xBottom, height);
    ctx.stroke();
  }

  // Animated scrolling horizontal grid bars
  const scroll = (timeSec * 0.65) % 1;
  ctx.strokeStyle = '#f472b6';
  for (let i = 0; i < 10; i += 1) {
    const t = ((i + scroll) / 10) ** 2;
    const y = horizonY + t * (height - horizonY);
    ctx.globalAlpha = 0.2 + t * 0.65;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // HUD corner brackets
  const pad = 28 * scale;
  const arm = 42 * scale;
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3 * scale;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(pad, pad + arm);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + arm, pad);
  // Top-right
  ctx.moveTo(width - pad - arm, pad);
  ctx.lineTo(width - pad, pad);
  ctx.lineTo(width - pad, pad + arm);
  // Bottom-left
  ctx.moveTo(pad, height - pad - arm);
  ctx.lineTo(pad, height - pad);
  ctx.lineTo(pad + arm, height - pad);
  // Bottom-right
  ctx.moveTo(width - pad - arm, height - pad);
  ctx.lineTo(width - pad, height - pad);
  ctx.lineTo(width - pad, height - pad - arm);
  ctx.stroke();
  ctx.restore();
}

function drawChalkboardBackdrop(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
  sceneId: number,
): void {
  ctx.save();
  const boardGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    40 * scale,
    width * 0.5,
    height * 0.45,
    Math.max(width, height) * 0.72,
  );
  boardGrad.addColorStop(0, '#193828');
  boardGrad.addColorStop(1, '#0b1a12');
  ctx.fillStyle = boardGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle chalk smudges & grid hairlines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let i = 0; i < 18; i += 1) {
    const cx = hash01(i * 19 + sceneId) * width;
    const cy = hash01(i * 37 + 3) * height * 0.85;
    const r = (24 + hash01(i * 11) * 54) * scale;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Faint geometric chalk doodles in upper corners
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2 * scale;
  ctx.beginPath();
  ctx.arc(width * 0.14, height * 0.18 + Math.sin(timeSec) * 2 * scale, 26 * scale, 0, Math.PI * 2);
  ctx.stroke();

  // Bottom wooden chalk tray ledge
  const trayY = height * 0.76;
  ctx.fillStyle = '#451a03';
  ctx.fillRect(0, trayY, width, 16 * scale);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(width * 0.18, trayY - 5 * scale, 34 * scale, 6 * scale);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(width * 0.24, trayY - 5 * scale, 42 * scale, 6 * scale);
  ctx.restore();
}

function drawGlowSketchBackdrop(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  timeSec: number,
): void {
  ctx.save();
  const radial = ctx.createRadialGradient(
    width * 0.5,
    height * 0.44,
    20 * scale,
    width * 0.5,
    height * 0.44,
    Math.max(width, height) * 0.68,
  );
  radial.addColorStop(0, 'rgba(251, 191, 36, 0.12)');
  radial.addColorStop(0.55, 'rgba(15, 23, 42, 0.45)');
  radial.addColorStop(1, 'rgba(4, 6, 11, 0.96)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  // Subtle orbiting golden dust motes
  for (let i = 0; i < 20; i += 1) {
    const x = hash01(i * 41 + 5) * width;
    const y =
      ((hash01(i * 13 + 7) * height - timeSec * 16 * scale) % height + height) %
      height;
    const rad = (1.5 + hash01(i * 23) * 2.5) * scale;
    ctx.fillStyle = 'rgba(251, 191, 36, 0.38)';
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPixelArtWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, timeSec } = opts;
  const biome = scene.worldBiome ?? 'forest';
  const block = Math.max(8, Math.round(16 * scale));
  const horizonY = Math.round((height * 0.68) / block) * block;

  const biomePalettes = {
    forest: { sky1: '#1d4ed8', sky2: '#38bdf8', ground: '#15803d', top: '#22c55e', accent: '#fde047' },
    desert: { sky1: '#9a3412', sky2: '#fb923c', ground: '#b45309', top: '#f59e0b', accent: '#fef08a' },
    snow: { sky1: '#0f172a', sky2: '#334155', ground: '#cbd5e1', top: '#f8fafc', accent: '#7dd3fc' },
    cave: { sky1: '#09090b', sky2: '#1f2937', ground: '#374151', top: '#4b5563', accent: '#a855f7' },
    cyber: { sky1: '#090418', sky2: '#3b0764', ground: '#0f172a', top: '#22d3ee', accent: '#f472b6' },
    space: { sky1: '#020617', sky2: '#0f172a', ground: '#1e293b', top: '#6366f1', accent: '#facc15' },
  };
  const bp = biomePalettes[biome];

  ctx.save();
  ctx.fillStyle = bp.sky1;
  ctx.fillRect(0, 0, width, horizonY * 0.55);
  ctx.fillStyle = bp.sky2;
  ctx.fillRect(0, horizonY * 0.55, width, horizonY * 0.45);

  // Pixel stars / clouds
  for (let i = 0; i < 14; i += 1) {
    const px =
      Math.round(((hash01(i * 29) * width + timeSec * 14 * scale) % width) / block) *
      block;
    const py = Math.round((hash01(i * 17) * horizonY * 0.55) / block) * block;
    ctx.fillStyle = i % 3 === 0 ? bp.accent : 'rgba(255,255,255,0.65)';
    ctx.fillRect(px, py, block * (biome === 'forest' ? 3 : 1), block);
  }

  // Pixel terrain blocks
  ctx.fillStyle = bp.ground;
  ctx.fillRect(0, horizonY, width, height - horizonY);
  ctx.fillStyle = bp.top;
  ctx.fillRect(0, horizonY, width, block * 2);

  // Stepped pixel hills / pillars
  for (let i = 0; i < 6; i += 1) {
    const x = Math.round(((i * width) / 5) / block) * block;
    const h = (2 + (i % 3)) * block * 2;
    ctx.fillStyle = bp.ground;
    ctx.fillRect(x, horizonY - h, block * 4, h);
    ctx.fillStyle = bp.top;
    ctx.fillRect(x, horizonY - h, block * 4, block);
  }
  ctx.restore();
}

function drawMythologyWorldAndProps(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, timeSec } = opts;
  const cx = width * 0.5;
  const stageY = height * 0.64;

  ctx.save();
  // Celestial temple arch & spinning mandala rays
  const rayCx = cx;
  const rayCy = height * 0.34;
  ctx.save();
  ctx.translate(rayCx, rayCy);
  ctx.rotate(timeSec * 0.12);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.18)';
  ctx.lineWidth = 3 * scale;
  for (let r = 0; r < 12; r += 1) {
    const a = (r * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 60 * scale, Math.sin(a) * 60 * scale);
    ctx.lineTo(Math.cos(a) * 320 * scale, Math.sin(a) * 320 * scale);
    ctx.stroke();
  }
  ctx.restore();

  const props = scene.props ?? [];

  if (props.includes('mountain')) {
    ctx.fillStyle = '#431407';
    ctx.beginPath();
    ctx.moveTo(0, stageY);
    ctx.lineTo(width * 0.25, height * 0.36);
    ctx.lineTo(width * 0.52, stageY);
    ctx.lineTo(width * 0.78, height * 0.4);
    ctx.lineTo(width, stageY);
    ctx.closePath();
    ctx.fill();
  }

  if (props.includes('sheshnaag')) {
    // Stylized 5-hood golden-navy serpent canopy behind central deity
    ctx.fillStyle = '#1e1b4b';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.5 * scale;
    for (let h = -2; h <= 2; h += 1) {
      const hx = cx + h * 46 * scale;
      const hy = stageY - 220 * scale + Math.abs(h) * 16 * scale;
      ctx.beginPath();
      ctx.ellipse(hx, hy, 22 * scale, 34 * scale, h * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (props.includes('throne')) {
    ctx.fillStyle = '#78350f';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3 * scale;
    ctx.fillRect(cx - 110 * scale, stageY - 175 * scale, 220 * scale, 185 * scale);
    ctx.strokeRect(cx - 110 * scale, stageY - 175 * scale, 220 * scale, 185 * scale);
  }

  // Stone/gold temple floor
  ctx.fillStyle = '#270e02';
  ctx.fillRect(0, stageY, width, height - stageY);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(0, stageY, width, 4 * scale);

  if (props.includes('lotus')) {
    // Sacred lotus pedestal
    for (let p = -3; p <= 3; p += 1) {
      ctx.fillStyle = p % 2 === 0 ? '#f472b6' : '#fb7185';
      ctx.beginPath();
      ctx.ellipse(
        cx + p * 26 * scale,
        stageY + 12 * scale,
        24 * scale,
        14 * scale,
        p * 0.22,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  if (props.includes('havan')) {
    // Sacred fire altar
    const fx = width * 0.22;
    const fy = stageY + 12 * scale;
    ctx.fillStyle = '#78350f';
    ctx.fillRect(fx - 46 * scale, fy, 92 * scale, 28 * scale);
    const flicker = 1 + Math.sin(timeSec * 14) * 0.14;
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.ellipse(fx, fy - 18 * scale * flicker, 26 * scale, 34 * scale * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.ellipse(fx, fy - 12 * scale, 13 * scale, 18 * scale * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (props.includes('kalash')) {
    const kx = width * 0.78;
    const ky = stageY + 4 * scale;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(kx, ky, 22 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.arc(kx, ky - 24 * scale, 12 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawRoughSketchWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  setting: SceneSetting,
  pal: WorldPalette,
  inkProgress: number,
): void {
  const { width, height, scale, style, cameraOffsetXFrac } = opts;
  const px = cameraOffsetXFrac * width * 0.4;
  const seed = opts.scene.id * 97 + (style === 'whiteboard_sketch' ? 13 : 29);
  const gen = createRoughGenerator(seed);
  const stroke = pal.outline;
  const sw = Math.max(2, 3.2 * scale);

  // Subtle ruled notebook lines on whiteboard
  if (style === 'whiteboard_sketch') {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = Math.max(1, scale);
    const step = 48 * scale;
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Horizon / ground line
  const horizonY = resolveGroundY(height, setting, 'whiteboard_sketch');
  const horizonLine = gen.line(-20, horizonY, width + 20, horizonY, {
    stroke,
    strokeWidth: sw,
    roughness: 1.6,
  });
  drawRoughDrawable(ctx, horizonLine, inkProgress);

  // Setting-specific RoughJS props
  if (setting === 'city') {
    const count = 6;
    const stepW = width / count;
    for (let i = 0; i < count; i += 1) {
      const bH = height * (0.18 + hash01(i * 11 + opts.scene.id) * 0.18);
      const bx = i * stepW + 8 * scale + px * 0.5;
      const bw = stepW - 16 * scale;
      const building = gen.rectangle(bx, horizonY - bH, bw, bH, {
        stroke,
        strokeWidth: sw * 0.9,
        fill: pal.farLayer,
        fillStyle: 'hachure',
        hachureGap: 14 * scale,
        roughness: 1.8,
      });
      drawRoughDrawable(ctx, building, inkProgress);
    }
  } else if (setting === 'forest') {
    for (let i = 0; i < 5; i += 1) {
      const tx = width * (0.12 + i * 0.19) + px * 0.5;
      const th = height * (0.18 + hash01(i * 7) * 0.08);
      const trunk = gen.line(tx, horizonY, tx, horizonY - th * 0.35, {
        stroke,
        strokeWidth: sw * 1.4,
      });
      const canopy = gen.circle(tx, horizonY - th * 0.65, th * 0.65, {
        stroke,
        strokeWidth: sw,
        fill: '#86efac',
        fillStyle: 'hachure',
        hachureGap: 12 * scale,
      });
      drawRoughDrawable(ctx, trunk, inkProgress);
      drawRoughDrawable(ctx, canopy, inkProgress);
    }
  } else if (setting === 'ocean') {
    for (let w = 0; w < 3; w += 1) {
      const y = horizonY + w * 42 * scale;
      const wave = gen.curve(
        [
          [0, y],
          [width * 0.25, y - 16 * scale],
          [width * 0.5, y + 14 * scale],
          [width * 0.75, y - 16 * scale],
          [width, y],
        ],
        { stroke: pal.accent, strokeWidth: sw, roughness: 1.2 },
      );
      drawRoughDrawable(ctx, wave, inkProgress);
    }
  } else if (setting === 'office' || setting === 'room') {
    const win = gen.rectangle(width * 0.32 + px * 0.3, height * 0.15, width * 0.36, height * 0.22, {
      stroke,
      strokeWidth: sw,
      fill: '#bae6fd',
      fillStyle: 'hachure',
      hachureGap: 16 * scale,
    });
    const desk = gen.rectangle(width * 0.22 + px * 0.6, horizonY - 68 * scale, width * 0.56, 68 * scale, {
      stroke,
      strokeWidth: sw,
      fill: pal.farLayer,
      fillStyle: 'cross-hatch',
      hachureGap: 14 * scale,
    });
    drawRoughDrawable(ctx, win, inkProgress);
    drawRoughDrawable(ctx, desk, inkProgress);
  } else if (setting === 'desert') {
    const sun = gen.circle(width * 0.74 + px * 0.2, height * 0.2, 110 * scale, {
      stroke: '#ea580c',
      strokeWidth: sw,
      fill: '#fde047',
      fillStyle: 'hachure',
      hachureGap: 10 * scale,
    });
    const dune = gen.curve(
      [
        [0, horizonY],
        [width * 0.32, horizonY - 85 * scale],
        [width * 0.68, horizonY - 35 * scale],
        [width, horizonY - 70 * scale],
      ],
      { stroke: '#9a3412', strokeWidth: sw },
    );
    drawRoughDrawable(ctx, sun, inkProgress);
    drawRoughDrawable(ctx, dune, inkProgress);
  } else if (isKitSceneSetting(setting)) {
    const kitInk: KitInk = {
      line: (x1, y1, x2, y2, options = {}) => {
        drawRoughDrawable(
          ctx,
          gen.line(x1, y1, x2, y2, {
            stroke: options.color ?? stroke,
            strokeWidth: options.width ?? sw,
            roughness: 1.4,
          }),
          inkProgress,
        );
      },
      rect: (x, y, w, h, options = {}) => {
        drawRoughDrawable(
          ctx,
          gen.rectangle(x, y, w, h, {
            stroke: options.color ?? stroke,
            strokeWidth: options.width ?? sw,
            fill: options.fill,
            fillStyle: 'hachure',
            hachureGap: 16 * scale,
            roughness: 1.7,
          }),
          inkProgress,
        );
      },
      circle: (x, y, diameter, options = {}) => {
        drawRoughDrawable(
          ctx,
          gen.circle(x, y, diameter, {
            stroke: options.color ?? stroke,
            strokeWidth: options.width ?? sw,
            fill: options.fill,
            fillStyle: 'hachure',
            hachureGap: 14 * scale,
            roughness: 1.5,
          }),
          inkProgress,
        );
      },
      curve: (points, options = {}) => {
        drawRoughDrawable(
          ctx,
          gen.curve(points, {
            stroke: options.color ?? stroke,
            strokeWidth: options.width ?? sw,
            roughness: 1.3,
          }),
          inkProgress,
        );
      },
      moon: (x, y, radius) => {
        drawRoughDrawable(
          ctx,
          gen.circle(x, y, radius * 2, {
            stroke: pal.accent,
            strokeWidth: sw,
            fill: pal.litWindow,
            fillStyle: 'hachure',
            hachureGap: 11 * scale,
          }),
          inkProgress,
        );
      },
    };
    drawKitInkProps(opts, setting, pal, kitInk);
  } else {
    const sunOrOrb = gen.circle(width * 0.76 + px * 0.2, height * 0.2, 96 * scale, {
      stroke: pal.accent,
      strokeWidth: sw,
      fill: pal.litWindow,
      fillStyle: 'hachure',
      hachureGap: 11 * scale,
    });
    drawRoughDrawable(ctx, sunOrOrb, inkProgress);
  }
}

/**
 * Stickman stage: light themes get a warm sketchbook dot-grid with bold ink
 * architecture; dark themes get a deep #0b0f19 stage with glowing wireframes
 * so the characters and captions always dominate the frame.
 */
function drawStickmanInkStage(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  setting: SceneSetting,
  pal: WorldPalette,
): void {
  const { width, height, scale, theme, timeSec, cameraOffsetXFrac } = opts;
  const dark = theme !== 'clean_light';
  const px = cameraOffsetXFrac * width * 0.35;
  const seed = opts.scene.id * 131 + 71;
  const gen = createRoughGenerator(seed);
  const ink = pal.outline;
  const sw = Math.max(2, 3.4 * scale);
  const groundY = resolveGroundY(height, setting, 'stick_figure');

  // Sketchbook dot grid (light) / faint starfield dust (dark).
  ctx.save();
  const dotStep = 42 * scale;
  ctx.fillStyle = dark ? 'rgba(226,232,240,0.10)' : 'rgba(17,24,39,0.10)';
  for (let row = 0; row * dotStep < height; row += 1) {
    const y = row * dotStep + dotStep * 0.5;
    const offset = row % 2 === 0 ? 0 : dotStep * 0.5;
    for (let x = offset; x < width; x += dotStep) {
      ctx.beginPath();
      ctx.arc(x + px * 0.2, y, Math.max(0.8, 1.1 * scale), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (dark) {
    const glowGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.34,
      Math.min(width, height) * 0.05,
      width * 0.5,
      height * 0.34,
      Math.max(width, height) * 0.62,
    );
    glowGrad.addColorStop(0, 'rgba(148,163,184,0.12)');
    glowGrad.addColorStop(1, 'rgba(11,15,25,0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();

  const drawInk = (drawable: Parameters<typeof drawRoughDrawable>[1], glow = false): void => {
    ctx.save();
    if (glow && dark) {
      ctx.shadowColor = pal.accent;
      ctx.shadowBlur = 10 * scale;
    } else if (dark) {
      ctx.shadowColor = 'rgba(248,250,252,0.45)';
      ctx.shadowBlur = 4 * scale;
    }
    drawRoughDrawable(ctx, drawable, 1);
    ctx.restore();
  };
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    options: { color?: string; width?: number; glow?: boolean } = {},
  ): void => {
    drawInk(
      gen.line(x1, y1, x2, y2, {
        stroke: options.color ?? ink,
        strokeWidth: options.width ?? sw,
        roughness: 1.4,
      }),
      options.glow ?? false,
    );
  };
  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    options: { color?: string; width?: number; glow?: boolean; fill?: string } = {},
  ): void => {
    drawInk(
      gen.rectangle(x, y, w, h, {
        stroke: options.color ?? ink,
        strokeWidth: options.width ?? sw,
        fill: options.fill,
        fillStyle: 'hachure',
        hachureGap: 16 * scale,
        roughness: 1.7,
      }),
      options.glow ?? false,
    );
  };
  const circle = (
    x: number,
    y: number,
    diameter: number,
    options: { color?: string; width?: number; glow?: boolean; fill?: string } = {},
  ): void => {
    drawInk(
      gen.circle(x, y, diameter, {
        stroke: options.color ?? ink,
        strokeWidth: options.width ?? sw,
        fill: options.fill,
        fillStyle: 'hachure',
        hachureGap: 14 * scale,
        roughness: 1.5,
      }),
      options.glow ?? false,
    );
  };
  const curve = (
    points: Array<[number, number]>,
    options: { color?: string; width?: number; glow?: boolean } = {},
  ): void => {
    drawInk(
      gen.curve(points, {
        stroke: options.color ?? ink,
        strokeWidth: options.width ?? sw,
        roughness: 1.3,
      }),
      options.glow ?? false,
    );
  };
  const moon = (x: number, y: number, r: number): void => {
    ctx.save();
    if (dark) {
      ctx.shadowColor = pal.accent;
      ctx.shadowBlur = 16 * scale;
    }
    ctx.fillStyle = dark ? pal.accent : '#fde68a';
    ctx.strokeStyle = ink;
    ctx.lineWidth = sw * 0.7;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  // Bold hand-drawn horizon that the stickman feet land on.
  line(-20, groundY, width + 20, groundY, { width: sw * 1.3 });
  line(width * 0.08, groundY + 12 * scale, width * 0.38, groundY + 8 * scale, {
    width: sw * 0.6,
  });
  line(width * 0.62, groundY + 13 * scale, width * 0.94, groundY + 9 * scale, {
    width: sw * 0.6,
  });

  if (setting === 'city') {
    const count = 5;
    const stepW = width / count;
    for (let i = 0; i < count; i += 1) {
      const bH = height * (0.14 + hash01(i * 13 + opts.scene.id) * 0.2);
      const bx = i * stepW + 10 * scale + px * 0.5;
      const bw = stepW - 22 * scale;
      rect(bx, groundY - bH, bw, bH, { fill: dark ? undefined : pal.farLayer });
      for (let w = 0; w < 3; w += 1) {
        const wy = groundY - bH + (28 + w * 34) * scale;
        if (wy > groundY - 20 * scale) break;
        circle(bx + bw * 0.28, wy, 7 * scale, {
          color: w === 1 ? pal.litWindow : ink,
          width: sw * 0.55,
          glow: w === 1,
        });
        circle(bx + bw * 0.7, wy, 7 * scale, {
          color: w === 2 ? pal.litWindow : ink,
          width: sw * 0.55,
          glow: w === 2,
        });
      }
    }
  } else if (setting === 'room' || setting === 'office' || setting === 'classroom') {
    rect(width * 0.3 + px * 0.4, height * 0.12, width * 0.4, height * 0.24, {
      fill: dark ? undefined : '#e0f2fe',
    });
    line(width * 0.5 + px * 0.4, height * 0.12, width * 0.5 + px * 0.4, height * 0.36, {
      width: sw * 0.7,
    });
    line(width * 0.3 + px * 0.4, height * 0.24, width * 0.7 + px * 0.4, height * 0.24, {
      width: sw * 0.7,
    });
    rect(width * 0.2 + px * 0.7, groundY - 70 * scale, width * 0.6, 70 * scale, {
      fill: dark ? undefined : pal.farLayer,
      width: sw * 0.85,
    });
    if (setting === 'classroom') {
      rect(width * 0.08, height * 0.16, width * 0.26, height * 0.2, {
        width: sw * 0.9,
      });
      line(width * 0.1, height * 0.22, width * 0.32, height * 0.22, {
        color: pal.accent,
        width: sw * 0.7,
        glow: true,
      });
      line(width * 0.1, height * 0.27, width * 0.27, height * 0.27, {
        width: sw * 0.6,
      });
    }
    if (setting === 'office') {
      rect(width * 0.62 + px * 0.7, groundY - 130 * scale, width * 0.22, 60 * scale, {
        width: sw * 0.8,
      });
    }
  } else if (setting === 'night_rooftop') {
    line(0, groundY - 54 * scale, width, groundY - 54 * scale, { width: sw });
    for (let i = 0; i < 9; i += 1) {
      const rx = (i / 8) * width;
      line(rx, groundY - 54 * scale, rx, groundY - 10 * scale, { width: sw * 0.6 });
    }
    rect(width * 0.72 + px * 0.3, groundY - 130 * scale, 74 * scale, 76 * scale, {
      width: sw * 0.9,
    });
    line(
      width * 0.72 + px * 0.3 + 10 * scale,
      groundY - 130 * scale,
      width * 0.72 + px * 0.3 + 64 * scale,
      groundY - 130 * scale,
      { width: sw * 0.7 },
    );
    moon(width * 0.82 + px * 0.2, height * 0.18, 42 * scale);
  } else if (setting === 'forest') {
    for (let i = 0; i < 4; i += 1) {
      const tx = width * (0.12 + i * 0.24) + px * 0.5;
      const th = height * (0.16 + hash01(i * 9) * 0.08);
      line(tx, groundY, tx, groundY - th * 0.45, { width: sw * 1.4 });
      circle(tx, groundY - th * 0.7, th * 0.8, {
        fill: dark ? undefined : '#dcfce7',
        width: sw * 0.9,
      });
      line(tx - th * 0.18, groundY - th * 0.1, tx - th * 0.34, groundY - th * 0.28, {
        width: sw * 0.6,
      });
      line(tx + th * 0.18, groundY - th * 0.1, tx + th * 0.34, groundY - th * 0.28, {
        width: sw * 0.6,
      });
    }
  } else if (setting === 'mountain') {
    curve(
      [
        [0, groundY - 40 * scale],
        [width * 0.22, height * 0.28],
        [width * 0.4, groundY - 90 * scale],
        [width * 0.58, height * 0.22],
        [width * 0.78, groundY - 70 * scale],
        [width, height * 0.34],
      ],
      { width: sw * 1.2 },
    );
    curve(
      [
        [width * 0.58, height * 0.22],
        [width * 0.66, height * 0.3],
        [width * 0.6, height * 0.34],
        [width * 0.69, height * 0.38],
      ],
      { width: sw * 0.7 },
    );
    moon(width * 0.8 + px * 0.2, height * 0.16, 38 * scale);
  } else if (setting === 'beach' || setting === 'ocean') {
    for (let w = 0; w < 3; w += 1) {
      const y = groundY + (w - 1) * 34 * scale;
      curve(
        [
          [0, y],
          [width * 0.24, y - 14 * scale],
          [width * 0.5, y + 12 * scale],
          [width * 0.76, y - 14 * scale],
          [width, y],
        ],
        { color: pal.accent, width: sw * 0.8, glow: w === 0 },
      );
    }
    if (setting === 'beach') {
      const px0 = width * 0.2 + px * 0.4;
      curve(
        [
          [px0, groundY - 10 * scale],
          [px0 - 22 * scale, groundY - 110 * scale],
          [px0 + 26 * scale, groundY - 140 * scale],
        ],
        { width: sw * 1.3 },
      );
      for (let f = 0; f < 5; f += 1) {
        const angle = -Math.PI * 0.85 + f * 0.34;
        line(
          px0 + 18 * scale,
          groundY - 138 * scale,
          px0 + 18 * scale + Math.cos(angle) * 52 * scale,
          groundY - 138 * scale + Math.sin(angle) * 40 * scale,
          { width: sw * 0.8 },
        );
      }
      moon(width * 0.76 + px * 0.2, height * 0.18, 34 * scale);
    }
  } else if (setting === 'desert') {
    moon(width * 0.76 + px * 0.2, height * 0.2, 52 * scale);
    curve(
      [
        [0, groundY],
        [width * 0.3, groundY - 76 * scale],
        [width * 0.62, groundY - 30 * scale],
        [width, groundY - 62 * scale],
      ],
      { width: sw * 1.1 },
    );
    curve(
      [
        [0, groundY + 26 * scale],
        [width * 0.42, groundY - 12 * scale],
        [width, groundY + 18 * scale],
      ],
      { width: sw * 0.8 },
    );
  } else if (setting === 'stadium') {
    curve(
      [
        [width * 0.12, groundY - 8 * scale],
        [width * 0.5, groundY - 46 * scale],
        [width * 0.88, groundY - 8 * scale],
      ],
      { width: sw * 1.2, glow: true },
    );
    line(width * 0.5, groundY - 40 * scale, width * 0.5, groundY + 10 * scale, {
      width: sw * 0.7,
    });
    [-1, 1].forEach((side) => {
      const gx = width / 2 + side * width * 0.24;
      line(gx, groundY - 8 * scale, gx, groundY - 116 * scale, { width: sw });
      line(
        gx - 34 * scale,
        groundY - 96 * scale,
        gx + 34 * scale,
        groundY - 96 * scale,
        { width: sw },
      );
    });
    for (let i = 0; i < 4; i += 1) {
      const lx = width * (0.08 + i * 0.28);
      line(lx, 0, lx, height * 0.16, { width: sw * 0.7, color: pal.accent, glow: true });
      circle(lx, height * 0.17, 22 * scale, {
        color: pal.accent,
        width: sw * 0.6,
        glow: true,
      });
    }
  } else if (setting === 'market') {
    for (let i = 0; i < 3; i += 1) {
      const sx = width * (0.08 + i * 0.32) + px * 0.4;
      const sy = groundY - 120 * scale;
      line(sx, sy, sx, groundY, { width: sw * 0.9 });
      line(sx + 120 * scale, sy, sx + 120 * scale, groundY, { width: sw * 0.9 });
      curve(
        [
          [sx - 12 * scale, sy],
          [sx + 60 * scale, sy - 46 * scale],
          [sx + 132 * scale, sy],
        ],
        { color: i % 2 === 0 ? pal.accent : ink, width: sw, glow: true },
      );
      line(sx, sy + 46 * scale, sx + 120 * scale, sy + 46 * scale, {
        width: sw * 0.7,
      });
      rect(sx + 22 * scale, groundY - 34 * scale, 36 * scale, 34 * scale, {
        width: sw * 0.7,
      });
      rect(sx + 66 * scale, groundY - 26 * scale, 30 * scale, 26 * scale, {
        width: sw * 0.7,
      });
    }
  } else if (setting === 'hospital') {
    rect(width * 0.6 + px * 0.4, height * 0.1, width * 0.3, groundY - height * 0.2, {
      fill: dark ? undefined : pal.farLayer,
    });
    rect(width * 0.68 + px * 0.4, height * 0.16, width * 0.14, height * 0.1, {
      color: pal.accent,
      width: sw * 0.8,
      glow: true,
    });
    line(width * 0.75 + px * 0.4, height * 0.18, width * 0.75 + px * 0.4, height * 0.24, {
      color: pal.accent,
      width: sw * 0.8,
      glow: true,
    });
    line(width * 0.7 + px * 0.4, height * 0.21, width * 0.8 + px * 0.4, height * 0.21, {
      color: pal.accent,
      width: sw * 0.8,
      glow: true,
    });
    rect(width * 0.14, groundY - 86 * scale, width * 0.3, 30 * scale, {
      width: sw * 0.85,
    });
    circle(width * 0.16, groundY - 40 * scale, 44 * scale, { width: sw * 0.7 });
  } else if (setting === 'stage') {
    curve(
      [
        [width * 0.06, 0],
        [width * 0.18, height * 0.36],
        [width * 0.08, height * 0.52],
      ],
      { color: pal.accent, width: sw * 0.9, glow: true },
    );
    curve(
      [
        [width * 0.94, 0],
        [width * 0.82, height * 0.36],
        [width * 0.92, height * 0.52],
      ],
      { color: pal.accent, width: sw * 0.9, glow: true },
    );
    for (let i = 0; i < 3; i += 1) {
      const bx = width * (0.2 + i * 0.3);
      line(bx, 0, bx + width * 0.08, groundY, {
        color: pal.litWindow,
        width: sw * 0.55,
        glow: true,
      });
    }
  } else if (setting === 'night_sky') {
    for (let i = 0; i < 26; i += 1) {
      const sx = hash01(i * 3 + 1) * width;
      const sy = hash01(i * 7 + 2) * height * 0.55;
      const r = (1 + hash01(i * 11 + 3) * 2.2) * scale;
      ctx.fillStyle = i % 4 === 0 ? pal.accent : ink;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    moon(width * 0.74 + px * 0.2, height * 0.2, 54 * scale);
  } else if (setting === 'abstract') {
    circle(width * 0.24 + px * 0.3, height * 0.28, 110 * scale, {
      width: sw * 0.9,
      glow: true,
    });
    circle(width * 0.78 + px * 0.4, height * 0.36, 74 * scale, {
      color: pal.accent,
      width: sw * 0.8,
      glow: true,
    });
    curve(
      [
        [width * 0.1, groundY - 20 * scale],
        [width * 0.38, groundY - 120 * scale],
        [width * 0.64, groundY - 30 * scale],
        [width * 0.92, groundY - 140 * scale],
      ],
      { width: sw * 0.8 },
    );
  } else if (isKitSceneSetting(setting)) {
    drawKitInkProps(opts, setting, pal, { line, rect, circle, curve, moon });
  } else {
    circle(width * 0.76 + px * 0.2, height * 0.2, 96 * scale, {
      color: pal.accent,
      fill: dark ? undefined : pal.litWindow,
      width: sw * 0.9,
      glow: true,
    });
  }

  // Sparse sketch tufts along the ground line for hand-drawn texture.
  for (let i = 0; i < 7; i += 1) {
    const gx = width * (0.08 + i * 0.13) + Math.sin(timeSec * 0.6 + i) * 3 * scale;
    line(gx, groundY + 2 * scale, gx - 6 * scale, groundY + 14 * scale, {
      width: sw * 0.5,
    });
    line(gx, groundY + 2 * scale, gx + 2 * scale, groundY + 16 * scale, {
      width: sw * 0.5,
    });
  }
}

const EXPANDED_SCENE_SETTINGS: ReadonlySet<SceneSetting> = new Set<SceneSetting>([
  'beach',
  'mountain',
  'stadium',
  'market',
  'classroom',
  'night_rooftop',
  'hospital',
  ...KIT_SCENE_SETTINGS,
]);

/** True for the added story locations that draw their own full backdrop. */
export function isExpandedSceneSetting(setting: SceneSetting): boolean {
  return EXPANDED_SCENE_SETTINGS.has(setting);
}

function drawSettingWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
  setting: SceneSetting,
  pal: WorldPalette,
): void {
  switch (setting) {
    case 'city':
      drawCityWorld(ctx, opts, pal);
      break;
    case 'forest':
      drawForestWorld(ctx, opts, pal);
      break;
    case 'ocean':
      drawOceanWorld(ctx, opts, pal);
      break;
    case 'room':
      drawRoomOrOfficeWorld(ctx, opts, pal, false);
      break;
    case 'office':
      drawRoomOrOfficeWorld(ctx, opts, pal, true);
      break;
    case 'desert':
      drawDesertWorld(ctx, opts, pal);
      break;
    case 'stage':
      drawStageWorld(ctx, opts, pal);
      break;
    case 'night_sky':
      drawNightSkyOrAbstractWorld(ctx, opts, pal, true);
      break;
    case 'beach':
      drawBeachWorld(ctx, opts, pal);
      break;
    case 'mountain':
      drawMountainWorld(ctx, opts, pal);
      break;
    case 'stadium':
      drawStadiumWorld(ctx, opts, pal);
      break;
    case 'market':
      drawMarketWorld(ctx, opts, pal);
      break;
    case 'classroom':
      drawClassroomWorld(ctx, opts, pal);
      break;
    case 'night_rooftop':
      drawNightRooftopWorld(ctx, opts, pal);
      break;
    case 'hospital':
      drawHospitalWorld(ctx, opts, pal);
      break;
    case 'abstract':
      drawNightSkyOrAbstractWorld(ctx, opts, pal, false);
      break;
    default:
      drawKitWorld(ctx, opts, setting, pal);
      break;
  }
}

/**
 * The world half of the shot camera: zoom about screen center, then tilt with
 * the camera. Horizontal travel stays per-layer because each depth here carries
 * its own parallax factor, while no layer tilts at all on its own.
 */
function applyWorldCamera(ctx: ProceduralCanvas2DContext, opts: ProceduralWorldOptions): void {
  const { width, height, cameraZoom } = opts;
  const tiltY = (opts.cameraOffsetYFrac ?? 0) * height;
  ctx.translate(width / 2, height / 2);
  ctx.scale(cameraZoom, cameraZoom);
  ctx.translate(-width / 2, -height / 2 + tiltY);
}

/**
 * Pure Canvas 2D multi-layered parallax world + weather particle renderer (zero DOM).
 */
export function drawProceduralWorld(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, style, theme, timeSec } = opts;
  const setting =
    scene.setting ?? inferSceneSetting(scene.visualPrompt, scene.narration);
  const weather =
    scene.weather ??
    inferSceneWeather(scene.visualPrompt, scene.narration, style, setting);
  const pal = getWorldPalette(setting, style, theme);
  const weatherCam: WeatherCamera = {
    panPx: opts.cameraOffsetXFrac * width,
    panYPx: (opts.cameraOffsetYFrac ?? 0) * height,
    zoom: opts.cameraZoom,
  };

  // Sky gradient fill
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, pal.skyTop);
  skyGrad.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  if (style === 'whiteboard_sketch' || style === 'stick_figure') {
    const localTime = opts.localTimeSec ?? WHITEBOARD_INK_REVEAL_SEC;
    const inkProgress =
      style === 'whiteboard_sketch'
        ? Math.max(0.08, Math.min(1, localTime / WHITEBOARD_INK_REVEAL_SEC))
        : 1;
    ctx.save();
    applyWorldCamera(ctx, opts);
    if (style === 'stick_figure') {
      drawStickmanInkStage(ctx, opts, setting, pal);
    } else {
      drawRoughSketchWorld(ctx, opts, setting, pal, inkProgress);
    }
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);
    return;
  }

  if (style === 'neon_cyber') {
    ctx.save();
    applyWorldCamera(ctx, opts);
    drawNeonCyberBackdrop(ctx, width, height, scale, timeSec);
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);
    return;
  }

  if (style === 'chalkboard') {
    drawChalkboardBackdrop(ctx, width, height, scale, timeSec, scene.id);
    if (isExpandedSceneSetting(setting)) {
      ctx.save();
      applyWorldCamera(ctx, opts);
      drawSettingWorld(ctx, opts, setting, pal);
      ctx.restore();
    }
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);
    return;
  }

  if (style === 'glow_sketch') {
    drawGlowSketchBackdrop(ctx, width, height, scale, timeSec);
    if (isExpandedSceneSetting(setting)) {
      ctx.save();
      applyWorldCamera(ctx, opts);
      drawSettingWorld(ctx, opts, setting, pal);
      ctx.restore();
    }
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);
    return;
  }

  if (style === 'pixel_art') {
    ctx.save();
    applyWorldCamera(ctx, opts);
    drawPixelArtWorld(ctx, opts);
    if (isExpandedSceneSetting(setting)) {
      ctx.globalAlpha = 0.92;
      drawSettingWorld(ctx, opts, setting, pal);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);
    return;
  }

  if (style === 'mythology') {
    ctx.save();
    applyWorldCamera(ctx, opts);
    if (isExpandedSceneSetting(setting)) {
      drawSettingWorld(ctx, opts, setting, pal);
    }
    drawMythologyWorldAndProps(ctx, opts);
    ctx.restore();
    drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);
    return;
  }

  if (style === 'comic') {
    drawComicHalftoneCorners(ctx, width, height, scale, pal.accent);
    if (scene.type === 'hook' || scene.camera === 'punch_zoom_in') {
      drawComicSpeedLines(ctx, width, height, scale, timeSec, pal.accent);
    }
  }

  // Apply subtle camera zoom around screen center for world geometry
  ctx.save();
  applyWorldCamera(ctx, opts);

  drawSettingWorld(ctx, opts, setting, pal);

  ctx.restore();

  // Weather & atmospheric particles in screen space
  drawWeatherParticles(ctx, weather, width, height, scale, timeSec, pal.accent, weatherCam);

  // Volumetric god-rays & time-of-day rim light
  drawVolumetricGodRaysAndRimLight(
    ctx,
    width,
    height,
    scale,
    style,
    setting,
    timeSec,
  );

  // Subtle horror flicker
  if (style === 'horror') {
    const flicker =
      Math.max(0, Math.sin(timeSec * 19.3) * Math.cos(timeSec * 7.1)) * 0.12;
    if (flicker > 0.02) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 1)';
      ctx.globalAlpha = flicker;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

function drawVolumetricGodRaysAndRimLight(
  ctx: ProceduralCanvas2DContext,
  width: number,
  height: number,
  scale: number,
  style: VisualStyle,
  setting: SceneSetting,
  timeSec: number,
): void {
  if (
    style === 'whiteboard_sketch' ||
    style === 'stick_figure' ||
    style === 'chalkboard' ||
    style === 'pixel_art'
  ) {
    return;
  }

  const isHorror = style === 'horror';
  const isNightOrGlow =
    setting === 'night_sky' || style === 'glow_sketch' || style === 'neon_cyber';
  const rayColor = isHorror
    ? 'rgba(220, 38, 38, 0.07)'
    : isNightOrGlow
      ? 'rgba(34, 211, 238, 0.08)'
      : 'rgba(253, 224, 71, 0.09)';

  ctx.save();
  // Diagonal volumetric light shafts drifting subtly
  for (let i = 0; i < 3; i += 1) {
    const sway = Math.sin(timeSec * 0.55 + i * 1.9) * 38 * scale;
    const xTop = width * (0.18 + i * 0.28) + sway;
    const beamW = (110 + i * 35) * scale;
    const grad = ctx.createLinearGradient(xTop, 0, xTop + beamW * 1.4, height * 0.78);
    grad.addColorStop(0, rayColor);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xTop, 0);
    ctx.lineTo(xTop + beamW, 0);
    ctx.lineTo(xTop + beamW * 2.2, height * 0.85);
    ctx.lineTo(xTop + beamW * 0.5, height * 0.85);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle rim-light atmospheric glow from side/horizon
  const rimGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.22,
    width * 0.5,
    height * 0.48,
    Math.max(width, height) * 0.72,
  );
  rimGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rimGrad.addColorStop(
    1,
    isHorror
      ? 'rgba(185, 28, 28, 0.14)'
      : isNightOrGlow
        ? 'rgba(56, 189, 248, 0.10)'
        : 'rgba(245, 158, 11, 0.10)',
  );
  ctx.fillStyle = rimGrad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * 3rd Parallax Layer rendered AFTER characters (1.4x camera pan speed):
 * subtle outer-edge silhouettes + close-up drifting particles for 2.5D depth.
 */
export function drawForegroundParallax(
  ctx: ProceduralCanvas2DContext,
  opts: ProceduralWorldOptions,
): void {
  const { width, height, scale, scene, style, timeSec, cameraOffsetXFrac } = opts;
  if (
    style === 'whiteboard_sketch' ||
    style === 'stick_figure' ||
    style === 'chalkboard'
  ) {
    return;
  }

  const setting =
    scene.setting ?? inferSceneSetting(scene.visualPrompt, scene.narration);
  const weather =
    scene.weather ??
    inferSceneWeather(scene.visualPrompt, scene.narration, style, setting);
  const shiftX = cameraOffsetXFrac * 1.4 * width;

  ctx.save();
  // Framing silhouettes strictly along outer edges so center stage stays clean
  if (setting === 'forest') {
    ctx.fillStyle = 'rgba(2, 24, 14, 0.65)';
    for (let side = 0; side < 2; side += 1) {
      const baseX = side === 0 ? -18 * scale + shiftX : width + 18 * scale + shiftX;
      const dir = side === 0 ? 1 : -1;
      for (let leaf = 0; leaf < 3; leaf += 1) {
        const y = height * (0.64 + leaf * 0.11);
        ctx.beginPath();
        ctx.ellipse(
          baseX + dir * 36 * scale,
          y,
          66 * scale,
          20 * scale,
          dir * (0.32 - leaf * 0.12),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  } else if (setting === 'beach') {
    // 1.4x parallax tropical leaves framing the top corners
    ctx.fillStyle = 'rgba(4, 47, 46, 0.72)';
    for (let side = 0; side < 2; side += 1) {
      const baseX = side === 0 ? -24 * scale + shiftX : width + 24 * scale + shiftX;
      const dir = side === 0 ? 1 : -1;
      for (let leaf = 0; leaf < 4; leaf += 1) {
        const y = height * (0.04 + leaf * 0.075);
        const sway = Math.sin(timeSec * 0.9 + leaf + side) * 6 * scale;
        ctx.beginPath();
        ctx.ellipse(
          baseX + dir * (26 + leaf * 12) * scale,
          y + sway,
          (96 - leaf * 12) * scale,
          (26 - leaf * 3) * scale,
          dir * (0.5 - leaf * 0.16),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  } else if (style === 'mythology') {
    ctx.fillStyle = 'rgba(39, 14, 2, 0.72)';
    const pillarW = 46 * scale;
    ctx.fillRect(-12 * scale + shiftX, 0, pillarW, height);
    ctx.fillRect(width - pillarW + 12 * scale + shiftX, 0, pillarW, height);
  } else if (style === 'horror') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.beginPath();
    ctx.moveTo(0 + shiftX * 0.4, 0);
    ctx.lineTo(width * 0.14 + shiftX * 0.4, 0);
    ctx.quadraticCurveTo(width * 0.05 + shiftX * 0.4, height * 0.4, 0, height);
    ctx.closePath();
    ctx.fill();
  }

  // Close-up 1.4x parallax foreground bokeh dust / embers / rain streaks
  const particleCount = 12;
  for (let i = 0; i < particleCount; i += 1) {
    const px =
      (((hash01(i * 43 + 11) * width + shiftX + timeSec * (weather === 'rain' ? 120 : 28) * scale) %
        width) +
        width) %
      width;
    const py =
      (((hash01(i * 29 + 7) * height + timeSec * (weather === 'rain' ? 680 : -34) * scale) %
        height) +
        height) %
      height;

    if (weather === 'rain') {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.28)';
      ctx.lineWidth = 2.5 * scale;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - 8 * scale, py + 34 * scale);
      ctx.stroke();
    } else if (weather === 'embers' || style === 'mythology') {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.42)';
      ctx.beginPath();
      ctx.arc(px, py, (4 + (i % 3) * 2) * scale, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.arc(px, py, (5 + (i % 4) * 2) * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
