const azureChat = jest.fn(() => ({ provider: 'azure' }));
const createAzure = jest.fn(() => ({ chat: azureChat }));
const openai = jest.fn(() => ({ provider: 'openai' }));

jest.mock('@ai-sdk/azure', () => ({ createAzure }));
jest.mock('@ai-sdk/openai', () => ({ openai }));

import {
  assistantLanguageModel,
  isAssistantAiConfigured,
} from './assistant-chat-model';

describe('assistant chat model', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.AZURE_OPENAI_ENDPOINT;
    delete process.env.AZURE_OPENAI_API_KEY;
    delete process.env.AZURE_API_KEY;
    delete process.env.AZURE_OPENAI_API_VERSION;
    delete process.env.AZURE_OPENAI_CHAT_DEPLOYMENT;
    delete process.env.OPENAI_API_KEY;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('uses the configured Azure deployment before the OpenAI fallback', () => {
    process.env.AZURE_OPENAI_ENDPOINT =
      'https://example.cognitiveservices.azure.com/';
    process.env.AZURE_OPENAI_API_KEY = 'azure-key';
    process.env.AZURE_OPENAI_API_VERSION = '2024-10-21';
    process.env.AZURE_OPENAI_CHAT_DEPLOYMENT = 'gpt-5.2';
    process.env.OPENAI_API_KEY = 'openai-key';

    expect(isAssistantAiConfigured()).toBe(true);
    expect(assistantLanguageModel('gpt-5')).toEqual({ provider: 'azure' });
    expect(createAzure).toHaveBeenCalledWith({
      baseURL: 'https://example.cognitiveservices.azure.com/openai',
      apiKey: 'azure-key',
      apiVersion: '2024-10-21',
      useDeploymentBasedUrls: true,
    });
    expect(azureChat).toHaveBeenCalledWith('gpt-5.2');
    expect(openai).not.toHaveBeenCalled();
  });

  it('keeps the standard OpenAI provider as a compatible fallback', () => {
    process.env.OPENAI_API_KEY = 'openai-key';

    expect(isAssistantAiConfigured()).toBe(true);
    expect(assistantLanguageModel('gpt-5')).toEqual({ provider: 'openai' });
    expect(openai).toHaveBeenCalledWith('gpt-5');
    expect(createAzure).not.toHaveBeenCalled();
  });

  it('reports that no assistant provider is configured', () => {
    expect(isAssistantAiConfigured()).toBe(false);
  });
});
