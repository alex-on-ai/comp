import { describe, expect, test } from 'bun:test';
import { renderAzurePostureArtifact } from './azure';

describe('renderAzurePostureArtifact', () => {
  test('renders only the explicitly collected security metadata', () => {
    const artifact = renderAzurePostureArtifact({
      config: {
        subscription: 'iCareDx Prod Azure subscription',
        resourceGroup: 'RG-ICAREDX-PRD',
        artifactKey: 'azure-posture',
        title: 'Azure production posture',
      },
      resources: [
        {
          name: 'sql-icaredx-prd',
          type: 'Microsoft.Sql/servers',
          location: 'eastus',
        },
      ],
      details: [
        {
          name: 'sql-icaredx-prd',
          publicNetworkAccess: 'Disabled',
          minimumTlsVersion: '1.2',
        },
      ],
    });

    expect(artifact.content).toContain('publicNetworkAccess: Disabled');
    expect(artifact.content).toContain('No resource contents, logs, credentials');
    expect(artifact.content).not.toContain('password');
  });
});
