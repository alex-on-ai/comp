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

export async function applySyncPlan({
  plan,
  writer,
}: {
  plan: SyncPlan;
  writer: CompSyncWriter;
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

  for (const action of plan.documentActions) {
    if (action.kind === 'skip') {
      result.skipped += 1;
      continue;
    }
    if (action.kind === 'process') {
      await writer.processDocument(action);
      result.processed += 1;
      continue;
    }
    await writer.uploadDocument(action);
    result.uploaded += 1;
  }

  return result;
}
