import { z } from 'zod';
import type { SyncConfig } from './config';
import type { EvidenceArtifact } from './types';

const AzureResourceSchema = z.object({
  name: z.string(),
  type: z.string(),
  location: z.string().nullable().optional(),
});

const AzureResourcesSchema = z.array(AzureResourceSchema);
const AzureDetailSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

type AzureResource = z.infer<typeof AzureResourceSchema>;
type AzureDetail = z.infer<typeof AzureDetailSchema>;

function runAzJson({ args, label }: { args: string[]; label: string }): unknown {
  const result = Bun.spawnSync(['az', ...args, '--output', 'json'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    throw new Error(`${label} failed: ${result.stderr.toString().trim()}`);
  }
  return JSON.parse(result.stdout.toString()) as unknown;
}

function detailCommand({
  resource,
  subscription,
  resourceGroup,
}: {
  resource: AzureResource;
  subscription: string;
  resourceGroup: string;
}): string[] | undefined {
  const common = [
    '--name',
    resource.name,
    '--resource-group',
    resourceGroup,
    '--subscription',
    subscription,
  ];
  switch (resource.type.toLowerCase()) {
    case 'microsoft.storage/storageaccounts':
      return [
        'storage',
        'account',
        'show',
        ...common,
        '--query',
        '{name:name,httpsOnly:enableHttpsTrafficOnly,minimumTlsVersion:minimumTlsVersion,publicNetworkAccess:publicNetworkAccess,allowBlobPublicAccess:allowBlobPublicAccess,allowSharedKeyAccess:allowSharedKeyAccess,networkDefaultAction:networkRuleSet.defaultAction,sku:sku.name}',
      ];
    case 'microsoft.sql/servers':
      return [
        'sql',
        'server',
        'show',
        ...common,
        '--query',
        '{name:name,publicNetworkAccess:publicNetworkAccess,minimumTlsVersion:minimalTlsVersion,administratorType:administrators.administratorType}',
      ];
    case 'microsoft.keyvault/vaults':
      return [
        'keyvault',
        'show',
        ...common,
        '--query',
        '{name:name,publicNetworkAccess:properties.publicNetworkAccess,purgeProtection:properties.enablePurgeProtection,softDelete:properties.enableSoftDelete,softDeleteRetentionDays:properties.softDeleteRetentionInDays,rbacAuthorization:properties.enableRbacAuthorization,networkDefaultAction:properties.networkAcls.defaultAction}',
      ];
    case 'microsoft.web/sites':
      return [
        'webapp',
        'show',
        ...common,
        '--query',
        '{name:name,httpsOnly:httpsOnly,publicNetworkAccess:publicNetworkAccess,minimumTlsVersion:siteConfig.minTlsVersion,ftpsState:siteConfig.ftpsState,clientCertEnabled:clientCertEnabled}',
      ];
    default:
      return undefined;
  }
}

function formatValue(value: AzureDetail[string]): string {
  if (value === null || value === '') return 'Not reported';
  return String(value).replaceAll('|', '\\|');
}

function renderDetail(detail: AzureDetail): string[] {
  const name = typeof detail.name === 'string' ? detail.name : 'Unnamed resource';
  return [
    `### ${name}`,
    '',
    ...Object.entries(detail)
      .filter(([key]) => key !== 'name')
      .map(([key, value]) => `- ${key}: ${formatValue(value)}`),
    '',
  ];
}

export function renderAzurePostureArtifact({
  config,
  resources,
  details,
}: {
  config: NonNullable<SyncConfig['azure']>;
  resources: AzureResource[];
  details: AzureDetail[];
}): EvidenceArtifact {
  const content = [
    `# ${config.title}`,
    '',
    'PHI-free Azure configuration metadata. No resource contents, logs, credentials, or patient data are included.',
    '',
    `- Subscription: ${config.subscription}`,
    `- Resource group: ${config.resourceGroup}`,
    `- Resource count: ${resources.length}`,
    '',
    '## Resource inventory',
    '',
    '| Name | Type | Location |',
    '|---|---|---|',
    ...resources.map(
      (resource) =>
        `| ${resource.name.replaceAll('|', '\\|')} | ${resource.type.replaceAll('|', '\\|')} | ${resource.location ?? 'Not reported'} |`,
    ),
    '',
    '## Security settings',
    '',
    ...(details.length > 0
      ? details.flatMap(renderDetail)
      : ['No supported security-detail resources were found.', '']),
  ].join('\n');

  return {
    key: config.artifactKey,
    title: config.title,
    content,
  };
}

export function buildAzurePostureArtifact(
  config: NonNullable<SyncConfig['azure']>,
): EvidenceArtifact {
  const resources = AzureResourcesSchema.parse(
    runAzJson({
      label: 'Azure resource inventory',
      args: [
        'resource',
        'list',
        '--subscription',
        config.subscription,
        '--resource-group',
        config.resourceGroup,
        '--query',
        '[].{name:name,type:type,location:location}',
      ],
    }),
  );
  const details = resources.flatMap((resource) => {
    const command = detailCommand({
      resource,
      subscription: config.subscription,
      resourceGroup: config.resourceGroup,
    });
    if (!command) return [];
    return [
      AzureDetailSchema.parse(
        runAzJson({ args: command, label: `Azure ${resource.name} posture` }),
      ),
    ];
  });

  return renderAzurePostureArtifact({ config, resources, details });
}
