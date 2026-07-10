import { createAzure } from '@ai-sdk/azure';
import { openai } from '@ai-sdk/openai';

function azureBaseURL(endpoint: string): string {
  const normalized = endpoint.replace(/\/+$/, '');
  return normalized.endsWith('/openai') ? normalized : `${normalized}/openai`;
}

export function isAssistantAiConfigured(): boolean {
  const hasAzure = Boolean(
    process.env.AZURE_OPENAI_ENDPOINT?.trim() &&
    (process.env.AZURE_OPENAI_API_KEY?.trim() ??
      process.env.AZURE_API_KEY?.trim()),
  );

  return hasAzure || Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function assistantLanguageModel(requestedModel: string) {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT?.trim();
  const apiKey =
    process.env.AZURE_OPENAI_API_KEY?.trim() ??
    process.env.AZURE_API_KEY?.trim();

  if (endpoint && apiKey) {
    const azure = createAzure({
      baseURL: azureBaseURL(endpoint),
      apiKey,
      apiVersion: process.env.AZURE_OPENAI_API_VERSION?.trim() ?? '2024-10-21',
      useDeploymentBasedUrls: true,
    });

    return azure.chat(
      process.env.AZURE_OPENAI_CHAT_DEPLOYMENT?.trim() ?? requestedModel,
    );
  }

  return openai(requestedModel);
}
