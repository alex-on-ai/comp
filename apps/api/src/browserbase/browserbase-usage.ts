import type { StagehandMetrics } from '@browserbasehq/stagehand';
import { getBrowserbaseStagehandModel } from './browserbase-model';

export const formatBrowserbaseUsage = (metrics: StagehandMetrics): string =>
  [
    `Browserbase Model Gateway usage (${getBrowserbaseStagehandModel()}):`,
    `${metrics.totalPromptTokens} prompt tokens,`,
    `${metrics.totalCompletionTokens} completion tokens,`,
    `${metrics.totalReasoningTokens} reasoning tokens,`,
    `${metrics.totalCachedInputTokens} cached input tokens,`,
    `${metrics.totalInferenceTimeMs} ms inference.`,
  ].join(' ');
