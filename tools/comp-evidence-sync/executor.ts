import type { DocumentAction, SyncPlan, TaskAction } from './types';

export interface CompSyncWriter {
  createTask(action: TaskAction): Promise<void>;
  updateTask(action: TaskAction): Promise<void>;
  uploadDocument(action: DocumentAction): Promise<void>;
  processDocument(action: DocumentAction): Promise<void>;
}

interface ApplyResult {
  created: number;
  updated: number;
  uploaded: number;
  processed: number;
  skipped: number;
}

async function runWithConcurrency<T>({
  items,
  concurrency,
  worker,
}: {
  items: T[];
  concurrency: number;
  worker: (item: T) => Promise<void>;
}): Promise<void> {
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), items.length) },
    async () => {
      while (nextIndex < items.length) {
        const item = items[nextIndex];
        nextIndex += 1;
        await worker(item);
      }
    },
  );
  await Promise.all(workers);
}

export async function applySyncPlan({
  plan,
  writer,
  documentConcurrency = 4,
  onDocumentProgress,
}: {
  plan: SyncPlan;
  writer: CompSyncWriter;
  documentConcurrency?: number;
  onDocumentProgress?: (progress: {
    completed: number;
    total: number;
    action: DocumentAction;
  }) => void;
}): Promise<ApplyResult> {
  const result: ApplyResult = {
    created: 0,
    updated: 0,
    uploaded: 0,
    processed: 0,
    skipped: 0,
  };

  for (const action of plan.taskActions) {
    if (action.kind === 'skip') {
      result.skipped += 1;
      continue;
    }
    if (action.kind === 'create') {
      await writer.createTask(action);
      result.created += 1;
      continue;
    }
    await writer.updateTask(action);
    result.updated += 1;
  }

  const documentMutations = plan.documentActions.filter((action) => {
    if (action.kind === 'skip') {
      result.skipped += 1;
      return false;
    }
    return true;
  });
  let completedDocuments = 0;

  await runWithConcurrency({
    items: documentMutations,
    concurrency: documentConcurrency,
    worker: async (action) => {
      if (action.kind === 'process') {
        await writer.processDocument(action);
        result.processed += 1;
      } else {
        await writer.uploadDocument(action);
        result.uploaded += 1;
      }
      completedDocuments += 1;
      onDocumentProgress?.({
        completed: completedDocuments,
        total: documentMutations.length,
        action,
      });
    },
  });

  return result;
}
