import {
  buildInteractiveDirectorPrompt,
  buildLyricalTowerPrompt,
  buildPuzzleMasterPrompt,
  buildViralMasterPrompt,
  DEFAULT_PROMPT_CONFIG,
  type MasterPromptConfig,
  type PromptWorkflowMode,
} from './masterPrompt';

export interface PromptState {
  workflowMode: PromptWorkflowMode;
  config: MasterPromptConfig;
  puzzleThinkingSec: number;
  puzzleRevealMode: 'show' | 'comment';
}

export const DEFAULT_PROMPT_STATE: PromptState = {
  workflowMode: 'one_shot',
  config: { ...DEFAULT_PROMPT_CONFIG },
  puzzleThinkingSec: 5,
  puzzleRevealMode: 'show',
};

const WORKFLOW_MODES: readonly PromptWorkflowMode[] = [
  'one_shot',
  'director_chat',
  'puzzle_master',
  'lyrical_tower',
];

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function normalizePromptState(raw: unknown): PromptState {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_PROMPT_STATE, config: { ...DEFAULT_PROMPT_CONFIG } };
  }

  const obj = raw as Record<string, unknown>;
  const configRaw =
    typeof obj.config === 'object' && obj.config !== null
      ? (obj.config as Record<string, unknown>)
      : {};

  const config: MasterPromptConfig = {
    topic: asString(configRaw.topic, DEFAULT_PROMPT_CONFIG.topic),
    language: asString(configRaw.language, DEFAULT_PROMPT_CONFIG.language),
    aspectRatio: asString(
      configRaw.aspectRatio,
      DEFAULT_PROMPT_CONFIG.aspectRatio,
    ) as MasterPromptConfig['aspectRatio'],
    style: asString(configRaw.style, DEFAULT_PROMPT_CONFIG.style) as MasterPromptConfig['style'],
    theme: asString(configRaw.theme, DEFAULT_PROMPT_CONFIG.theme) as MasterPromptConfig['theme'],
    bgmMood: asString(
      configRaw.bgmMood,
      DEFAULT_PROMPT_CONFIG.bgmMood,
    ) as MasterPromptConfig['bgmMood'],
    targetLength: asString(
      configRaw.targetLength,
      DEFAULT_PROMPT_CONFIG.targetLength,
    ) as MasterPromptConfig['targetLength'],
    horrorFormat: asString(
      configRaw.horrorFormat,
      DEFAULT_PROMPT_CONFIG.horrorFormat ?? 'story',
    ) as MasterPromptConfig['horrorFormat'],
  };

  const thinking = obj.puzzleThinkingSec;
  const reveal = obj.puzzleRevealMode;

  return {
    workflowMode: WORKFLOW_MODES.includes(obj.workflowMode as PromptWorkflowMode)
      ? (obj.workflowMode as PromptWorkflowMode)
      : DEFAULT_PROMPT_STATE.workflowMode,
    config,
    puzzleThinkingSec:
      typeof thinking === 'number' && Number.isFinite(thinking) && thinking > 0
        ? thinking
        : DEFAULT_PROMPT_STATE.puzzleThinkingSec,
    puzzleRevealMode: reveal === 'comment' ? 'comment' : 'show',
  };
}

export function buildPrompt(state: PromptState): string {
  switch (state.workflowMode) {
    case 'director_chat':
      return buildInteractiveDirectorPrompt(state.config);
    case 'puzzle_master':
      return buildPuzzleMasterPrompt({
        topic: state.config.topic,
        language: state.config.language,
        aspectRatio: state.config.aspectRatio,
        theme: state.config.theme,
        bgmMood: state.config.bgmMood,
        thinkingSec: state.puzzleThinkingSec,
        revealMode: state.puzzleRevealMode,
      });
    case 'lyrical_tower':
      return buildLyricalTowerPrompt({ language: state.config.language });
    default:
      return buildViralMasterPrompt(state.config);
  }
}
