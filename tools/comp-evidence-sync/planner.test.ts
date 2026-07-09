import { describe, expect, test } from 'bun:test';
import { buildSyncPlan } from './planner';
import type { SyncInput } from './types';

const baseInput: SyncInput = {
  workItems: [
    {
      id: 1808,
      title: '[BE][Ops] Azure diagnostic-settings baseline',
      state: 'Backlog',
      workItemType: 'Product Backlog Item',
      iterationPath: 'iCareDx\\Iteration 26',
      tags: ['azure', 'hipaa', 'security'],
      changedDate: '2026-07-09T17:52:38.017Z',
      url: 'https://dev.azure.com/highcraft-io/iCareDx/_workitems/edit/1808',
    },
  ],
  currentTasks: [],
  artifacts: [],
  currentDocuments: [],
};

describe('buildSyncPlan', () => {
  test('plans one traceable Comp task for an approved Azure DevOps work item', () => {
    const plan = buildSyncPlan(baseInput);

    expect(plan.taskActions).toHaveLength(1);
    expect(plan.taskActions[0]).toMatchObject({
      kind: 'create',
      sourceKey: 'azure-devops-work-item:1808',
      status: 'todo',
    });
    expect(plan.taskActions[0]?.description).toContain(
      '<!-- comp-sync:azure-devops-work-item:1808 -->',
    );
    expect(plan.taskActions[0]?.description).toContain('Azure DevOps remains the source of truth.');
  });

  test('skips a work item whose mirrored Comp task is already current', () => {
    const firstPlan = buildSyncPlan(baseInput);
    const created = firstPlan.taskActions[0];
    if (!created) throw new Error('Expected a task action');

    const secondPlan = buildSyncPlan({
      ...baseInput,
      currentTasks: [
        {
          id: 'tsk_existing',
          title: created.title,
          description: created.description,
          status: created.status,
        },
      ],
    });

    expect(secondPlan.taskActions[0]).toMatchObject({
      kind: 'skip',
      taskId: 'tsk_existing',
    });
  });

  test('plans content-addressed evidence uploads and skips an existing hash', () => {
    const artifactInput: SyncInput = {
      ...baseInput,
      workItems: [],
      artifacts: [
        {
          key: 'azure-posture',
          title: 'Azure production posture',
          content: '# Azure posture\n\nNo PHI.\n',
        },
      ],
    };

    const firstPlan = buildSyncPlan(artifactInput);
    const upload = firstPlan.documentActions[0];
    expect(upload).toMatchObject({
      kind: 'upload',
      sourceKey: 'azure-posture',
    });
    expect(upload?.fileName).toMatch(/^comp-sync-azure-posture-[a-f0-9]{12}\.md$/);

    const secondPlan = buildSyncPlan({
      ...artifactInput,
      currentDocuments: [{ id: 'kbd_existing', name: upload?.fileName ?? '' }],
    });
    expect(secondPlan.documentActions[0]).toMatchObject({
      kind: 'skip',
      documentId: 'kbd_existing',
    });
  });

  test('retries vector processing for an existing pending document', () => {
    const artifactInput: SyncInput = {
      ...baseInput,
      workItems: [],
      artifacts: [
        {
          key: 'azure-posture',
          title: 'Azure production posture',
          content: '# Azure posture\n',
        },
      ],
    };
    const firstPlan = buildSyncPlan(artifactInput);
    const fileName = firstPlan.documentActions[0]?.fileName ?? '';

    const retryPlan = buildSyncPlan({
      ...artifactInput,
      currentDocuments: [{ id: 'kbd_pending', name: fileName, processingStatus: 'pending' }],
    });

    expect(retryPlan.documentActions[0]).toMatchObject({
      kind: 'process',
      documentId: 'kbd_pending',
    });
  });
});
