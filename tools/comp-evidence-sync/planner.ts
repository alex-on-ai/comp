import { createHash } from 'node:crypto';
import type {
  ApprovedWorkItem,
  CompTaskStatus,
  DocumentAction,
  SyncInput,
  SyncPlan,
  TaskAction,
} from './types';

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

function documentActionFor(
  artifact: SyncInput['artifacts'][number],
  currentDocuments: SyncInput['currentDocuments'],
): DocumentAction {
  const hash = createHash('sha256').update(artifact.content).digest('hex');
  const fileName = `comp-sync-${slugify(artifact.key)}-${hash.slice(0, 12)}.md`;
  const existing = currentDocuments.find((document) => document.name === fileName);

  const shouldRetryProcessing =
    existing && ['pending', 'failed'].includes(existing.processingStatus ?? '');

  return {
    kind: !existing ? 'upload' : shouldRetryProcessing ? 'process' : 'skip',
    sourceKey: artifact.key,
    ...(existing && { documentId: existing.id }),
    fileName,
    content: artifact.content,
  };
}

function mapWorkItemState(state: string): CompTaskStatus {
  const normalized = state.trim().toLowerCase();
  if (['done', 'closed', 'resolved'].includes(normalized)) return 'done';
  if (['active', 'in progress', 'committed'].includes(normalized)) {
    return 'in_progress';
  }
  if (['removed', 'not relevant'].includes(normalized)) return 'not_relevant';
  return 'todo';
}

function markerFor(item: ApprovedWorkItem): string {
  return `<!-- comp-sync:azure-devops-work-item:${item.id} -->`;
}

function taskDescription(item: ApprovedWorkItem): string {
  return [
    'Mirrored from Azure DevOps. Azure DevOps remains the source of truth.',
    '',
    `- Type: ${item.workItemType}`,
    `- State: ${item.state}`,
    `- Iteration: ${item.iterationPath ?? 'Unassigned'}`,
    `- Tags: ${item.tags.length > 0 ? item.tags.join(', ') : 'None'}`,
    ...(item.changedDate ? [`- Last changed: ${item.changedDate}`] : []),
    `- Source: ${item.url}`,
    '',
    markerFor(item),
  ].join('\n');
}

function taskActionFor(
  item: ApprovedWorkItem,
  currentTasks: SyncInput['currentTasks'],
): TaskAction {
  const sourceKey = `azure-devops-work-item:${item.id}`;
  const marker = markerFor(item);
  const title = `AzDo #${item.id}: ${item.title}`;
  const description = taskDescription(item);
  const status = mapWorkItemState(item.state);
  const existing = currentTasks.find((task) => task.description.includes(marker));

  if (!existing) {
    return { kind: 'create', sourceKey, title, description, status };
  }

  const unchanged =
    existing.title === title && existing.description === description && existing.status === status;

  return {
    kind: unchanged ? 'skip' : 'update',
    sourceKey,
    taskId: existing.id,
    title,
    description,
    status,
  };
}

export function buildSyncPlan(input: SyncInput): SyncPlan {
  return {
    taskActions: input.workItems.map((item) => taskActionFor(item, input.currentTasks)),
    documentActions: input.artifacts.map((artifact) =>
      documentActionFor(artifact, input.currentDocuments),
    ),
  };
}
