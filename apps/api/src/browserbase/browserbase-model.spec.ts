import {
  DEFAULT_BROWSERBASE_STAGEHAND_MODEL,
  getBrowserbaseAgentConfig,
  getBrowserbaseStagehandModel,
} from './browserbase-model';

describe('getBrowserbaseStagehandModel', () => {
  const originalModel = process.env.BROWSERBASE_STAGEHAND_MODEL;

  afterEach(() => {
    if (originalModel === undefined) {
      delete process.env.BROWSERBASE_STAGEHAND_MODEL;
    } else {
      process.env.BROWSERBASE_STAGEHAND_MODEL = originalModel;
    }
  });

  it('uses the cost-conscious Browserbase Model Gateway default', () => {
    delete process.env.BROWSERBASE_STAGEHAND_MODEL;

    expect(getBrowserbaseStagehandModel()).toBe(
      DEFAULT_BROWSERBASE_STAGEHAND_MODEL,
    );
  });

  it('supports an explicit Browserbase model override', () => {
    process.env.BROWSERBASE_STAGEHAND_MODEL = ' openai/gpt-5.4-mini ';

    expect(getBrowserbaseStagehandModel()).toBe('openai/gpt-5.4-mini');
  });

  it('uses the hosted DOM agent path instead of provider-direct CUA mode', () => {
    delete process.env.BROWSERBASE_STAGEHAND_MODEL;

    expect(getBrowserbaseAgentConfig()).toEqual({
      mode: 'dom',
      model: DEFAULT_BROWSERBASE_STAGEHAND_MODEL,
    });
  });
});
