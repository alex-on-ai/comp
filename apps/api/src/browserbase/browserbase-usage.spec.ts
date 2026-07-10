import type { StagehandMetrics } from '@browserbasehq/stagehand';
import { formatBrowserbaseUsage } from './browserbase-usage';

describe('formatBrowserbaseUsage', () => {
  it('creates a model-attributed per-run usage record', () => {
    const metrics = {
      totalPromptTokens: 1200,
      totalCompletionTokens: 240,
      totalReasoningTokens: 12,
      totalCachedInputTokens: 300,
      totalInferenceTimeMs: 4200,
    } as StagehandMetrics;

    expect(formatBrowserbaseUsage(metrics)).toBe(
      'Browserbase Model Gateway usage (google/gemini-3-flash-preview): 1200 prompt tokens, 240 completion tokens, 12 reasoning tokens, 300 cached input tokens, 4200 ms inference.',
    );
  });
});
