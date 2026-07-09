import { logger, tags, task } from '@trigger.dev/sdk';
import {
  processKnowledgeBaseDocument,
  type ProcessDocumentPayload,
} from '@/knowledge-base/process-knowledge-base-document';

export const processKnowledgeBaseDocumentTask = task({
  id: 'process-knowledge-base-document',
  retry: { maxAttempts: 3 },
  maxDuration: 1800,
  run: async (payload: ProcessDocumentPayload) => {
    await tags.add([`org:${payload.organizationId}`]);
    return processKnowledgeBaseDocument({ payload, logger });
  },
});
