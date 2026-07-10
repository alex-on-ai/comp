import { readFileSync } from 'node:fs';
import { z } from 'zod';

const WorkItemsSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('file'),
    filePath: z.string().min(1),
    approvedIds: z.array(z.number().int().positive()).min(1),
  }),
  z.object({
    source: z.literal('azure-devops-rest'),
    organizationUrl: z.string().url(),
    project: z.string().min(1),
    patEnv: z.string().min(1).default('AZURE_DEVOPS_PAT'),
    approvedIds: z.array(z.number().int().positive()).min(1),
  }),
]);

const ApprovedGitFileSchema = z.object({
  repositoryPath: z.string().min(1),
  ref: z.string().min(1),
  filePath: z.string().min(1),
  expectedSha256: z.string().regex(/^[a-f0-9]{64}$/i),
  artifactKey: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string().min(1),
  sourceUrl: z.string().url().optional(),
});

const RepositorySchema = z.object({
  artifactKey: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string().min(1),
  repositoryPath: z.string().min(1),
  ref: z.string().min(1),
  includePathPatterns: z.array(z.string().min(1)).min(1),
  sourceUrl: z.string().url().optional(),
  contentSync: z
    .object({
      enabled: z.boolean().default(false),
      artifactKey: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
      title: z.string().min(1),
      includePathSuffixes: z.array(z.string().min(1)).min(1),
      excludePathPatterns: z.array(z.string().min(1)).default([]),
      maxFileBytes: z.number().int().positive().default(262_144),
      maxArtifactBytes: z.number().int().positive().default(500_000),
      maxTotalBytes: z.number().int().positive().default(20_000_000),
      secretScan: z.enum(['gitleaks', 'patterns']).default('gitleaks'),
    })
    .optional(),
});

const ConfigSchema = z.object({
  schemaVersion: z.literal(1),
  comp: z.object({
    baseUrl: z.string().url(),
    organizationId: z.string().min(1),
    apiKeyEnv: z.string().min(1).default('COMP_SYNC_API_KEY'),
  }),
  safety: z.object({
    allowedEmailDomains: z.array(z.string().min(1)).default([]),
  }),
  workItems: WorkItemsSchema,
  approvedGitFiles: z.array(ApprovedGitFileSchema).default([]),
  repositories: z.array(RepositorySchema).default([]),
  azure: z
    .object({
      subscription: z.string().min(1),
      resourceGroup: z.string().min(1),
      artifactKey: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
      title: z.string().min(1),
    })
    .optional(),
});

export type SyncConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(configPath: string): SyncConfig {
  const raw: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
  return ConfigSchema.parse(raw);
}
