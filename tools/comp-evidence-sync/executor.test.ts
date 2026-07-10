import { describe, expect, test } from 'bun:test';
import { applySyncPlan, type CompSyncWriter } from './executor';
import type { SyncPlan } from './types';

describe('applySyncPlan', () => {
  test('executes mutations from the plan and leaves skipped items untouched', async () => {
    const calls: string[] = [];
    const writer: CompSyncWriter = {
      async createTask(action) {
        calls.push(`create:${action.sourceKey}`);
      },
      async updateTask(action) {
        calls.push(`update:${action.sourceKey}`);
      },
      async uploadDocument(action) {
        calls.push(`upload:${action.sourceKey}`);
      },
      async processDocument(action) {
        calls.push(`process:${action.sourceKey}`);
      },
    };
    const plan: SyncPlan = {
      taskActions: [
        {
          kind: 'create',
          sourceKey: 'work-item:1',
          title: 'Create me',
          description: 'Create',
          status: 'todo',
        },
        {
          kind: 'skip',
          sourceKey: 'work-item:2',
          taskId: 'tsk_2',
          title: 'Skip me',
          description: 'Skip',
          status: 'todo',
        },
      ],
      documentActions: [
        {
          kind: 'upload',
          sourceKey: 'azure-posture',
          fileName: 'azure-posture.md',
          content: 'safe',
        },
      ],
    };

    const result = await applySyncPlan({ plan, writer });

    expect(calls).toEqual(['create:work-item:1', 'upload:azure-posture']);
    expect(result).toEqual({
      created: 1,
      updated: 0,
      uploaded: 1,
      processed: 0,
      skipped: 1,
    });
  });

  test('bounds concurrent document mutations and reports progress', async () => {
    let active = 0;
    let maxActive = 0;
    const progress: number[] = [];
    const writer: CompSyncWriter = {
      async createTask() {},
      async updateTask() {},
      async processDocument() {},
      async uploadDocument() {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await Bun.sleep(10);
        active -= 1;
      },
    };
    const plan: SyncPlan = {
      taskActions: [],
      documentActions: Array.from({ length: 5 }, (_, index) => ({
        kind: 'upload' as const,
        sourceKey: `document-${index}`,
        fileName: `document-${index}.md`,
        content: 'safe',
      })),
    };

    const result = await applySyncPlan({
      plan,
      writer,
      documentConcurrency: 2,
      onDocumentProgress: ({ completed }) => progress.push(completed),
    });

    expect(maxActive).toBe(2);
    expect(progress).toEqual([1, 2, 3, 4, 5]);
    expect(result.uploaded).toBe(5);
  });
});
