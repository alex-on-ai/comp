import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRepositoryManifest, readApprovedGitFile } from './sources';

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
});
