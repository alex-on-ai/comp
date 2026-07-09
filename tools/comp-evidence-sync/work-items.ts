import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { SyncConfig } from './config';
import type { ApprovedWorkItem } from './types';

const WorkItemSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  state: z.string().min(1),
  workItemType: z.string().min(1),
  iterationPath: z.string().optional(),
  tags: z.array(z.string()).default([]),
  changedDate: z.string().optional(),
  url: z.string().url(),
});

const WorkItemFileSchema = z.array(WorkItemSchema);

const AzureDevOpsBatchSchema = z.object({
  value: z.array(
    z.object({
      id: z.number().int().positive(),
      fields: z.record(z.string(), z.unknown()),
    }),
  ),
});

function requireString(fields: Record<string, unknown>, name: string): string {
  const value = fields[name];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Azure DevOps work item is missing ${name}`);
  }
  return value;
}

function optionalString(fields: Record<string, unknown>, name: string): string | undefined {
  const value = fields[name];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function normalizeBatchWorkItem({
  item,
  organizationUrl,
  project,
}: {
  item: z.infer<typeof AzureDevOpsBatchSchema>['value'][number];
  organizationUrl: string;
  project: string;
}): ApprovedWorkItem {
  const tags = optionalString(item.fields, 'System.Tags');
  return {
    id: item.id,
    title: requireString(item.fields, 'System.Title'),
    state: requireString(item.fields, 'System.State'),
    workItemType: requireString(item.fields, 'System.WorkItemType'),
    ...(optionalString(item.fields, 'System.IterationPath') && {
      iterationPath: optionalString(item.fields, 'System.IterationPath'),
    }),
    tags: tags
      ? tags
          .split(';')
          .map((tag) => tag.trim().toLowerCase())
          .filter(Boolean)
      : [],
    ...(optionalString(item.fields, 'System.ChangedDate') && {
      changedDate: optionalString(item.fields, 'System.ChangedDate'),
    }),
    url: `${organizationUrl.replace(/\/$/, '')}/${encodeURIComponent(project)}/_workitems/edit/${item.id}`,
  };
}

async function fetchFromAzureDevOps(
  config: Extract<SyncConfig['workItems'], { source: 'azure-devops-rest' }>,
): Promise<ApprovedWorkItem[]> {
  const pat = process.env[config.patEnv];
  if (!pat) throw new Error(`${config.patEnv} is required for Azure DevOps sync`);
  const endpoint = `${config.organizationUrl.replace(/\/$/, '')}/${encodeURIComponent(config.project)}/_apis/wit/workitemsbatch?api-version=7.1`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`:${pat}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ids: config.approvedIds,
      fields: [
        'System.Id',
        'System.Title',
        'System.State',
        'System.Tags',
        'System.WorkItemType',
        'System.IterationPath',
        'System.ChangedDate',
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Azure DevOps batch request failed: HTTP ${response.status}`);
  }
  const payload = AzureDevOpsBatchSchema.parse(await response.json());
  return payload.value.map((item) =>
    normalizeBatchWorkItem({
      item,
      organizationUrl: config.organizationUrl,
      project: config.project,
    }),
  );
}

export async function loadApprovedWorkItems(
  config: SyncConfig['workItems'],
): Promise<ApprovedWorkItem[]> {
  if (config.source === 'azure-devops-rest') {
    return fetchFromAzureDevOps(config);
  }

  const parsed = WorkItemFileSchema.parse(
    JSON.parse(readFileSync(config.filePath, 'utf8')) as unknown,
  );
  const approvedIds = new Set(config.approvedIds);
  const workItems = parsed.filter((item) => approvedIds.has(item.id));
  const missingIds = config.approvedIds.filter((id) => !workItems.some((item) => item.id === id));
  if (missingIds.length > 0) {
    throw new Error(`Approved work item IDs missing from snapshot: ${missingIds.join(', ')}`);
  }
  return workItems;
}
