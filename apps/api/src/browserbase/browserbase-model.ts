export const DEFAULT_BROWSERBASE_STAGEHAND_MODEL =
  'google/gemini-3-flash-preview';

export const getBrowserbaseStagehandModel = (): string =>
  process.env.BROWSERBASE_STAGEHAND_MODEL?.trim() ||
  DEFAULT_BROWSERBASE_STAGEHAND_MODEL;

export const getBrowserbaseAgentConfig = () => ({
  mode: 'dom' as const,
  model: getBrowserbaseStagehandModel(),
});
