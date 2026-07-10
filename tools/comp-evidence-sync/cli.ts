#!/usr/bin/env bun

import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildAzurePostureArtifact } from './azure';
import { CompApiClient } from './comp-client';
import { loadConfig } from './config';
import { applySyncPlan } from './executor';
import { buildSyncPlan } from './planner';
import { assertApprovedContentIsSafe } from './safety';
import {
  buildRepositoryContentArtifacts,
  buildRepositoryManifest,
  readApprovedGitFile,
} from './sources';
import type { SyncPlan } from './types';
import { loadApprovedWorkItems } from './work-items';

function readArgument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function printPlan(plan: SyncPlan): void {
  console.log('Comp evidence sync plan');
  console.log('');
  for (const action of plan.taskActions) {
    console.log(`TASK ${action.kind.padEnd(6)} ${action.sourceKey} - ${action.title}`);
  }
  for (const action of plan.documentActions) {
    console.log(`DOC  ${action.kind.padEnd(7)} ${action.sourceKey} - ${action.fileName}`);
  }
  const mutationCount =
    plan.taskActions.filter((action) => action.kind !== 'skip').length +
    plan.documentActions.filter((action) => action.kind !== 'skip').length;
  console.log('');
  console.log(
    `${mutationCount} mutation(s), ${
      plan.taskActions.length + plan.documentActions.length - mutationCount
    } unchanged.`,
  );
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'plan';
  if (!['plan', 'apply'].includes(command)) {
    throw new Error('Usage: cli.ts <plan|apply> [--config path] [--yes]');
  }
  const configPath =
    readArgument('--config') ??
    process.env.COMP_SYNC_CONFIG ??
    join(homedir(), '.config/comp-ai/icaredx-comp-sync.json');
  const config = loadConfig(configPath);
  const apiKey = process.env[config.comp.apiKeyEnv];
  if (!apiKey) throw new Error(`${config.comp.apiKeyEnv} is required`);

  const client = new CompApiClient({
    baseUrl: config.comp.baseUrl,
    organizationId: config.comp.organizationId,
    apiKey,
  });
  const [workItems, snapshot] = await Promise.all([
    loadApprovedWorkItems(config.workItems),
    client.getSnapshot(),
  ]);
  const artifacts = [
    ...config.approvedGitFiles.map(readApprovedGitFile),
    ...config.repositories.flatMap((repository) => [
      buildRepositoryManifest(repository),
      ...(repository.contentSync?.enabled
        ? buildRepositoryContentArtifacts({
            ...repository.contentSync,
            repositoryPath: repository.repositoryPath,
            ref: repository.ref,
            allowedEmailDomains: config.safety.allowedEmailDomains,
            ...(repository.sourceUrl && { sourceUrl: repository.sourceUrl }),
          })
        : []),
    ]),
    ...(config.azure ? [buildAzurePostureArtifact(config.azure)] : []),
  ];

  for (const workItem of workItems) {
    assertApprovedContentIsSafe({
      label: `Azure DevOps work item ${workItem.id}`,
      content: JSON.stringify(workItem),
      allowedEmailDomains: config.safety.allowedEmailDomains,
    });
  }
  for (const artifact of artifacts) {
    assertApprovedContentIsSafe({
      label: artifact.key,
      content: artifact.content,
      allowedEmailDomains: config.safety.allowedEmailDomains,
    });
  }

  const plan = buildSyncPlan({
    workItems,
    artifacts,
    currentTasks: snapshot.currentTasks,
    currentDocuments: snapshot.currentDocuments,
  });
  printPlan(plan);

  if (command === 'plan') return;
  if (!process.argv.includes('--yes')) {
    throw new Error('Apply requires --yes after reviewing the plan');
  }
  const result = await applySyncPlan({
    plan,
    writer: client,
    documentConcurrency: 4,
    onDocumentProgress: ({ completed, total, action }) => {
      console.log(`[${completed}/${total}] ${action.kind} ${action.sourceKey}`);
    },
  });
  console.log('');
  console.log(`Applied: ${JSON.stringify(result)}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Comp evidence sync failed: ${message}`);
  process.exitCode = 1;
});
