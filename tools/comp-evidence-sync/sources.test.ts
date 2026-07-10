import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildRepositoryContentArtifacts,
  buildRepositoryManifest,
  readApprovedGitFile,
} from './sources';

const temporaryDirectories: string[] = [];

function git(repositoryPath: string, args: string[]): void {
  const result = Bun.spawnSync(['git', ...args], {
    cwd: repositoryPath,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.toString());
  }
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('readApprovedGitFile', () => {
  test('reads only the exact content approved by immutable hash', () => {
    const repositoryPath = mkdtempSync(join(tmpdir(), 'comp-sync-source-'));
    temporaryDirectories.push(repositoryPath);
    const content = '# Evidence\n\nApproved security evidence.\n';

    git(repositoryPath, ['init', '--quiet']);
    git(repositoryPath, ['config', 'user.email', 'test@example.test']);
    git(repositoryPath, ['config', 'user.name', 'Comp Sync Test']);
    writeFileSync(join(repositoryPath, 'evidence.md'), content);
    git(repositoryPath, ['add', 'evidence.md']);
    git(repositoryPath, ['commit', '--quiet', '-m', 'add evidence']);

    const artifact = readApprovedGitFile({
      repositoryPath,
      ref: 'HEAD',
      filePath: 'evidence.md',
      expectedSha256: createHash('sha256').update(content).digest('hex'),
      artifactKey: 'approved-evidence',
      title: 'Approved evidence',
    });

    expect(artifact).toMatchObject({
      key: 'approved-evidence',
      title: 'Approved evidence',
      content,
    });
  });

  test('refuses a changed approved file until its hash is reviewed', () => {
    const repositoryPath = mkdtempSync(join(tmpdir(), 'comp-sync-source-'));
    temporaryDirectories.push(repositoryPath);

    git(repositoryPath, ['init', '--quiet']);
    git(repositoryPath, ['config', 'user.email', 'test@example.test']);
    git(repositoryPath, ['config', 'user.name', 'Comp Sync Test']);
    writeFileSync(join(repositoryPath, 'evidence.md'), 'changed evidence\n');
    git(repositoryPath, ['add', 'evidence.md']);
    git(repositoryPath, ['commit', '--quiet', '-m', 'add evidence']);

    expect(() =>
      readApprovedGitFile({
        repositoryPath,
        ref: 'HEAD',
        filePath: 'evidence.md',
        expectedSha256: '0'.repeat(64),
        artifactKey: 'approved-evidence',
        title: 'Approved evidence',
      }),
    ).toThrow(/approval hash changed/i);
  });

  test('builds repository evidence from metadata and file paths, never file contents', () => {
    const repositoryPath = mkdtempSync(join(tmpdir(), 'comp-sync-source-'));
    temporaryDirectories.push(repositoryPath);

    git(repositoryPath, ['init', '--quiet']);
    git(repositoryPath, ['config', 'user.email', 'test@example.test']);
    git(repositoryPath, ['config', 'user.name', 'Comp Sync Test']);
    writeFileSync(join(repositoryPath, 'security.md'), 'do-not-copy-this-content\n');
    writeFileSync(join(repositoryPath, 'app.ts'), 'const value = 1;\n');
    git(repositoryPath, ['add', '.']);
    git(repositoryPath, ['commit', '--quiet', '-m', 'add files']);

    const artifact = buildRepositoryManifest({
      artifactKey: 'api-repository',
      title: 'API repository security inventory',
      repositoryPath,
      ref: 'HEAD',
      includePathPatterns: ['security', 'pipeline'],
    });

    expect(artifact.content).toContain('security.md');
    expect(artifact.content).not.toContain('app.ts');
    expect(artifact.content).not.toContain('do-not-copy-this-content');
  });

  test('chunks safe tracked source while excluding configured, oversized, and unsafe files', () => {
    const repositoryPath = mkdtempSync(join(tmpdir(), 'comp-sync-source-'));
    temporaryDirectories.push(repositoryPath);

    git(repositoryPath, ['init', '--quiet']);
    git(repositoryPath, ['config', 'user.email', 'test@example.test']);
    git(repositoryPath, ['config', 'user.name', 'Comp Sync Test']);
    writeFileSync(join(repositoryPath, 'safe.ts'), 'export const safe = true;\n');
    writeFileSync(
      join(repositoryPath, 'unsafe.ts'),
      'const token = "Bearer abcdefghijklmnopqrstuvwxyz";\n',
    );
    writeFileSync(join(repositoryPath, 'ignored.ts'), 'export const ignored = true;\n');
    writeFileSync(join(repositoryPath, 'large.ts'), 'x'.repeat(200));
    writeFileSync(join(repositoryPath, 'image.png'), Buffer.from([0, 1, 2, 3]));
    symlinkSync('/etc/hosts', join(repositoryPath, 'link.ts'));
    git(repositoryPath, ['add', '.']);
    git(repositoryPath, ['commit', '--quiet', '-m', 'add source']);

    const artifacts = buildRepositoryContentArtifacts({
      artifactKey: 'repository-content',
      title: 'Repository source',
      repositoryPath,
      ref: 'HEAD',
      includePathSuffixes: ['.ts'],
      excludePathPatterns: ['ignored.ts'],
      maxFileBytes: 100,
      maxArtifactBytes: 300,
      maxTotalBytes: 1_000,
      secretScan: 'patterns',
      allowedEmailDomains: ['example.test'],
    });

    expect(artifacts[0].key).toBe('repository-content-index');
    expect(artifacts[0].content).toContain('safe.ts');
    expect(artifacts[0].content).toContain('unsafe.ts | possible secret: bearer token');
    expect(artifacts[0].content).toContain('ignored.ts | excluded path');
    expect(artifacts[0].content).toContain('large.ts | exceeds 100 byte file limit');
    expect(artifacts[0].content).toContain('link.ts | symbolic link');

    const chunks = artifacts.slice(1);
    expect(chunks).toHaveLength(1);
    expect(Buffer.byteLength(chunks[0].content)).toBeLessThanOrEqual(300);
    expect(chunks[0].content).toContain('## safe.ts');
    expect(chunks[0].content).toContain('export const safe = true;');
    expect(chunks[0].content).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(chunks[0].content).not.toContain('ignored = true');
  });

  test('stops at the configured total byte budget and records omitted paths', () => {
    const repositoryPath = mkdtempSync(join(tmpdir(), 'comp-sync-source-'));
    temporaryDirectories.push(repositoryPath);

    git(repositoryPath, ['init', '--quiet']);
    git(repositoryPath, ['config', 'user.email', 'test@example.test']);
    git(repositoryPath, ['config', 'user.name', 'Comp Sync Test']);
    writeFileSync(join(repositoryPath, 'a.ts'), 'a'.repeat(60));
    writeFileSync(join(repositoryPath, 'b.ts'), 'b'.repeat(60));
    git(repositoryPath, ['add', '.']);
    git(repositoryPath, ['commit', '--quiet', '-m', 'add source']);

    const artifacts = buildRepositoryContentArtifacts({
      artifactKey: 'repository-content',
      title: 'Repository source',
      repositoryPath,
      ref: 'HEAD',
      includePathSuffixes: ['.ts'],
      excludePathPatterns: [],
      maxFileBytes: 100,
      maxArtifactBytes: 300,
      maxTotalBytes: 60,
      secretScan: 'patterns',
      allowedEmailDomains: ['example.test'],
    });

    expect(artifacts[0].content).toContain('Included files: 1');
    expect(artifacts[0].content).toContain('b.ts | exceeds total repository byte budget');
  });
});
