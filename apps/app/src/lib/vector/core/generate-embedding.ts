import 'server-only';

import { aiEmbeddingModel, isAiConfigured } from '@/lib/ai/provider';
import { embed } from 'ai';

/**
 * Generates an embedding vector for the given text using OpenAI's embedding model
 * @param text - The text to generate an embedding for
 * @returns An array of numbers representing the embedding vector
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  if (!isAiConfigured()) {
    throw new Error('AI embedding provider is not configured');
  }

  try {
    const { embedding } = await embed({
      model: aiEmbeddingModel('text-embedding-3-small'),
      value: text,
    });

    return embedding;
  } catch (error) {
    throw new Error(
      `Failed to generate embedding: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
  }
}
