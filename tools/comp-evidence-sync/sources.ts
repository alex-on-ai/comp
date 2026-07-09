import { createHash } from 'node:crypto';
import type { EvidenceArtifact } from './types';

interface ApprovedGitFileInput {
  repositoryPath: string;
  ref: string;
  filePath: string;
  expectedSha256: string;
  artifactKey: string;
  title: string;
  sourceUrl?: string;
}

interface RepositoryManifestInput {
  artifactKey: string;
  title: string;
  repositoryPath: string;
  ref: string;
  includePathPatterns: string[];
  sourceUrl?: string;
}

function runGit({ repositoryPath, args }: { repositoryPath: string; args: string[] }): string {
  const result = Bun.spawnSync(['git', ...args], {
    cwd: repositoryPath,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    throw new Error(
      `git ${args[0] ?? 'command'} failed in ${repositoryPath}: ${result.stderr.toString().trim()}`,
    );
  }
  return result.stdout.toString();
}

export function readApprovedGitFile({
  repositoryPath,
  ref,
  filePath,
  expectedSha256,
  artifactKey,
  title,
  sourceUrl,
}: ApprovedGitFileInput): EvidenceArtifact {
  const content = runGit({
    repositoryPath,
    args: ['show', `${ref}:${filePath}`],
  });
  const actualSha256 = createHash('sha256').update(content).digest('hex');

  if (actualSha256 !== expectedSha256.toLowerCase()) {
    throw new Error(
      `${artifactKey} approval hash changed: expected ${expectedSha256}, got ${actualSha256}`,
    );
  }

  return {
    key: artifactKey,
    title,
    content,
    ...(sourceUrl && { sourceUrl }),
  };
}

function optionalGit({
  repositoryPath,
  args,
}: {
  repositoryPath: string;
  args: string[];
}): string | undefined {
  const result = Bun.spawnSync(['git', ...args], {
    cwd: repositoryPath,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) return undefined;
  return result.stdout.toString().trim();
}

export function buildRepositoryManifest({
  artifactKey,
  title,
  repositoryPath,
  ref,
  includePathPatterns,
  sourceUrl,
}: RepositoryManifestInput): EvidenceArtifact {
  const commit = runGit({
    repositoryPath,
    args: ['rev-parse', ref],
  }).trim();
  const remote = optionalGit({
    repositoryPath,
    args: ['remote', 'get-url', 'origin'],
  });
  const trackedFiles = runGit({
    repositoryPath,
    args: ['ls-tree', '-r', '--name-only', ref],
  })
    .split('\n')
    .filter(Boolean);
  const normalizedPatterns = includePathPatterns.map((pattern) => pattern.toLowerCase());
  const includedFiles = trackedFiles.filter((filePath) => {
    const normalizedPath = filePath.toLowerCase();
    return normalizedPatterns.some((pattern) => normalizedPath.includes(pattern));
  });

  const content = [
    `# ${title}`,
    '',
    'PHI-free repository metadata. File contents are not included.',
    '',
    `- Ref: ${ref}`,
    `- Commit: ${commit}`,
    `- Remote: ${remote ?? 'local repository'}`,
    `- Tracked files: ${trackedFiles.length}`,
    '',
    '## Security-relevant tracked paths',
    '',
    ...(includedFiles.length > 0
      ? includedFiles.map((filePath) => `- ${filePath}`)
      : ['- None matched the configured path allowlist.']),
    '',
  ].join('\n');

  return {
    key: artifactKey,
    title,
    content,
    ...(sourceUrl && { sourceUrl }),
  };
}
