import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../src/cli.js';
import type { RepositoryAnalysis } from '../src/types.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function createCapturedIo(): {
  stdoutLines: string[];
  stderrLines: string[];
  io: { stdout: (msg: string) => void; stderr: (msg: string) => void };
} {
  const stdoutLines: string[] = [];
  const stderrLines: string[] = [];
  return {
    stdoutLines,
    stderrLines,
    io: {
      stdout: (msg) => stdoutLines.push(msg),
      stderr: (msg) => stderrLines.push(msg),
    },
  };
}

describe('CLI — dogfooding self-scan and command behaviors', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('dogfoods RepoLens-MCP itself with high health score, zero cycles, and zero critical findings', async () => {
    const capture = createCapturedIo();
    const exitCode = await runCli(
      ['scan', REPO_ROOT, '--json', '--fail-on-critical'],
      capture.io,
    );

    expect(exitCode).toBe(0);
    expect(capture.stderrLines).toHaveLength(0);

    const parsed = JSON.parse(capture.stdoutLines.join('\n')) as RepositoryAnalysis;
    expect(parsed.health.grade).toBe('A');
    expect(parsed.health.overallScore).toBeGreaterThanOrEqual(90);
    expect(parsed.dependencies.circularDependencies).toHaveLength(0);
    expect(parsed.security.countsBySeverity.CRITICAL).toBe(0);
    expect(parsed.security.totalFindings).toBe(0);
  });

  it('supports markdown report, graph output, and version flag', async () => {
    const mdCapture = createCapturedIo();
    expect(await runCli(['scan', REPO_ROOT, '--markdown'], mdCapture.io)).toBe(0);
    expect(mdCapture.stdoutLines.join('\n')).toContain('# RepoLens-MCP Architectural Review Report');

    const graphCapture = createCapturedIo();
    expect(await runCli(['graph', REPO_ROOT], graphCapture.io)).toBe(0);
    expect(graphCapture.stdoutLines.join('\n')).toContain('flowchart LR');

    const versionCapture = createCapturedIo();
    expect(await runCli(['--version'], versionCapture.io)).toBe(0);
    expect(versionCapture.stdoutLines[0]).toContain('repolens-mcp');
  });

  it('exits with code 1 when --fail-on-critical detects a CRITICAL finding', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repolens-cli-'));
    tempDirs.push(tmpDir);
    const leaked = ['ghp_', 'Z'.repeat(36)].join('');
    await fs.writeFile(path.join(tmpDir, 'secret.ts'), `export const token = "${leaked}";\n`, 'utf8');

    const capture = createCapturedIo();
    const exitCode = await runCli(['audit', tmpDir, '--fail-on-critical'], capture.io);

    expect(exitCode).toBe(1);
    expect(capture.stdoutLines.join('\n')).toContain('SEC-002');
    expect(capture.stderrLines.join('\n')).toContain('CI gate failed');
  });
});
