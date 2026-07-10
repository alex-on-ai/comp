import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findContentSafetyIssue } from './safety';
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

export interface RepositoryContentInput {
  artifactKey: string;
  title: string;
  repositoryPath: string;
  ref: string;
  includePathSuffixes: string[];
  excludePathPatterns: string[];
  maxFileBytes: number;
  maxArtifactBytes: number;
  maxTotalBytes: number;
  secretScan: 'gitleaks' | 'patterns';
  allowedEmailDomains: string[];
  sourceUrl?: string;
}

interface TrackedBlob {
  mode: string;
  path: string;
  size: number;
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

function runCommand({
  command,
  args,
  cwd,
}: {
  command: string;
  args: string[];
  cwd: string;
}): void {
  const result = Bun.spawnSync([command, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    throw new Error(`${command} failed in ${cwd}: ${result.stderr.toString().trim()}`);
  }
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

function listTrackedBlobs(repositoryPath: string, ref: string): TrackedBlob[] {
  return runGit({
    repositoryPath,
    args: ['ls-tree', '-r', '-l', ref],
  })
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      const tab = line.indexOf('\t');
      if (tab < 0) return [];
      const metadata = line.slice(0, tab).trim().split(/\s+/);
      const path = line.slice(tab + 1);
      if (metadata[1] !== 'blob') return [];
      const size = Number(metadata[3]);
      if (!Number.isFinite(size)) return [];
      return [{ mode: metadata[0], path, size }];
    })
    .sort((left, right) => left.path.localeCompare(right.path));
}

function normalizeReportPath(filePath: string, treePath: string): string {
  const normalized = filePath.replaceAll('\\', '/');
  const normalizedTree = treePath.replaceAll('\\', '/').replace(/\/$/, '');
  if (normalized.startsWith(`${normalizedTree}/`)) {
    return normalized.slice(normalizedTree.length + 1);
  }
  return normalized.replace(/^\.\//, '');
}

function createGitleaksSnapshot({
  repositoryPath,
  ref,
  maxFileBytes,
}: Pick<RepositoryContentInput, 'repositoryPath' | 'ref' | 'maxFileBytes'>): {
  treePath: string;
  blockedPaths: Set<string>;
  cleanup: () => void;
} {
  const temporaryPath = mkdtempSync(join(tmpdir(), 'comp-sync-repository-'));
  const archivePath = join(temporaryPath, 'repository.tar');
  const treePath = join(temporaryPath, 'tree');
  const reportPath = join(temporaryPath, 'gitleaks.json');
  mkdirSync(treePath);

  try {
    runCommand({
      command: 'git',
      args: ['archive', '--format=tar', `--output=${archivePath}`, ref],
      cwd: repositoryPath,
    });
    runCommand({
      command: 'tar',
      args: ['-xf', archivePath, '-C', treePath],
      cwd: repositoryPath,
    });

    const configPath = join(repositoryPath, '.gitleaks.toml');
    const gitleaksArgs = [
      'dir',
      treePath,
      '--report-format',
      'json',
      '--report-path',
      reportPath,
      '--exit-code',
      '0',
      '--no-banner',
      '--redact=100',
      '--max-target-megabytes',
      String(Math.max(1, Math.ceil(maxFileBytes / 1_000_000))),
      ...(existsSync(configPath) ? ['--config', configPath] : []),
    ];
    runCommand({ command: 'gitleaks', args: gitleaksArgs, cwd: repositoryPath });

    const report: Array<{ File?: string }> = existsSync(reportPath)
      ? JSON.parse(readFileSync(reportPath, 'utf8') || '[]')
      : [];
    const blockedPaths = new Set(
      report
        .map((finding) => finding.File)
        .filter((filePath): filePath is string => !!filePath)
        .map((filePath) => normalizeReportPath(filePath, treePath)),
    );

    return {
      treePath,
      blockedPaths,
      cleanup: () => rmSync(temporaryPath, { recursive: true, force: true }),
    };
  } catch (error) {
    rmSync(temporaryPath, { recursive: true, force: true });
    throw error;
  }
}

function languageFor(filePath: string): string {
  const extension = filePath.includes('.') ? filePath.slice(filePath.lastIndexOf('.') + 1) : '';
  return /^[a-z0-9+-]+$/i.test(extension) ? extension.toLowerCase() : '';
}

function renderFileSection(filePath: string, content: string): string {
  const language = languageFor(filePath);
  return [
    `## ${filePath}`,
    '',
    `\`\`\`\`${language}`,
    content.replace(/\s+$/, ''),
    '\`\`\`\`',
    '',
  ].join('\n');
}

export function buildRepositoryContentArtifacts({
  artifactKey,
  title,
  repositoryPath,
  ref,
  includePathSuffixes,
  excludePathPatterns,
  maxFileBytes,
  maxArtifactBytes,
  maxTotalBytes,
  secretScan,
  allowedEmailDomains,
  sourceUrl,
}: RepositoryContentInput): EvidenceArtifact[] {
  const commit = runGit({
    repositoryPath,
    args: ['rev-parse', ref],
  }).trim();
  const normalizedSuffixes = includePathSuffixes.map((suffix) => suffix.toLowerCase());
  const normalizedExcludes = excludePathPatterns.map((pattern) => pattern.toLowerCase());
  const trackedBlobs = listTrackedBlobs(repositoryPath, ref);
  const commonHeader = [
    `Pinned ref: ${ref}`,
    `Commit: ${commit}`,
    ...(sourceUrl ? [`Source: ${sourceUrl}`] : []),
    'Safety: tracked text only; secret and patient-data checks applied before indexing.',
    '',
  ].join('\n');
  const chunkPrefix = (number: string): string =>
    [`# ${title} - content chunk ${number}`, '', commonHeader].join('\n');
  const maxChunkBodyBytes =
    maxArtifactBytes - Buffer.byteLength(chunkPrefix('000')) - Buffer.byteLength('\n');
  if (maxChunkBodyBytes <= 0) {
    throw new Error(`${artifactKey} maxArtifactBytes is too small for its document header`);
  }
  const snapshot =
    secretScan === 'gitleaks'
      ? createGitleaksSnapshot({ repositoryPath, ref, maxFileBytes })
      : undefined;

  const included: Array<{ path: string; content: string }> = [];
  const skipped: string[] = [];
  let includedBytes = 0;

  try {
    for (const blob of trackedBlobs) {
      const normalizedPath = blob.path.toLowerCase();
      if (!normalizedSuffixes.some((suffix) => normalizedPath.endsWith(suffix))) {
        continue;
      }
      if (normalizedExcludes.some((pattern) => normalizedPath.includes(pattern))) {
        skipped.push(`${blob.path} | excluded path`);
        continue;
      }
      if (blob.mode === '120000') {
        skipped.push(`${blob.path} | symbolic link`);
        continue;
      }
      if (blob.size > maxFileBytes) {
        skipped.push(`${blob.path} | exceeds ${maxFileBytes} byte file limit`);
        continue;
      }
      if (snapshot?.blockedPaths.has(blob.path)) {
        skipped.push(`${blob.path} | possible secret: gitleaks finding`);
        continue;
      }

      const content = snapshot
        ? readFileSync(join(snapshot.treePath, blob.path), 'utf8')
        : runGit({ repositoryPath, args: ['show', `${ref}:${blob.path}`] });
      if (content.includes('\0')) {
        skipped.push(`${blob.path} | binary content`);
        continue;
      }

      const safetyIssue = findContentSafetyIssue({ content, allowedEmailDomains });
      if (safetyIssue) {
        skipped.push(`${blob.path} | ${safetyIssue.category}: ${safetyIssue.name}`);
        continue;
      }

      const contentBytes = Buffer.byteLength(content);
      if (Buffer.byteLength(renderFileSection(blob.path, content)) > maxChunkBodyBytes) {
        skipped.push(`${blob.path} | exceeds ${maxArtifactBytes} byte artifact limit`);
        continue;
      }
      if (includedBytes + contentBytes > maxTotalBytes) {
        skipped.push(`${blob.path} | exceeds total repository byte budget`);
        continue;
      }

      included.push({ path: blob.path, content });
      includedBytes += contentBytes;
    }
  } finally {
    snapshot?.cleanup();
  }

  const chunkBodies: string[] = [];
  let current = '';
  for (const file of included) {
    const section = renderFileSection(file.path, file.content);
    if (current && Buffer.byteLength(current + section) > maxChunkBodyBytes) {
      chunkBodies.push(current);
      current = '';
    }
    current += section;
  }
  if (current) chunkBodies.push(current);

  const indexContent = [
    `# ${title} - content index`,
    '',
    commonHeader,
    `- Tracked blobs: ${trackedBlobs.length}`,
    `- Included files: ${included.length}`,
    `- Included bytes: ${includedBytes}`,
    `- Content chunks: ${chunkBodies.length}`,
    `- Skipped candidate files: ${skipped.length}`,
    '',
    '## Included paths',
    '',
    ...(included.length > 0 ? included.map((file) => `- ${file.path}`) : ['- None']),
    '',
    '## Skipped paths',
    '',
    ...(skipped.length > 0 ? skipped.map((entry) => `- ${entry}`) : ['- None']),
    '',
  ].join('\n');

  const artifacts: EvidenceArtifact[] = [
    {
      key: `${artifactKey}-index`,
      title: `${title} content index`,
      content: indexContent,
      ...(sourceUrl && { sourceUrl }),
    },
  ];
  chunkBodies.forEach((body, index) => {
    const number = String(index + 1).padStart(3, '0');
    artifacts.push({
      key: `${artifactKey}-chunk-${number}`,
      title: `${title} content chunk ${number}`,
      content: [chunkPrefix(number), body].join('\n'),
      ...(sourceUrl && { sourceUrl }),
    });
  });

  return artifacts;
}
