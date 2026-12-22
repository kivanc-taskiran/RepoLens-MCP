import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeHealthScore } from '../src/analyzer/healthScore.js';
import { classifyLanguage, scanRepository } from '../src/analyzer/scanner.js';
import type { DependencyGraphResult, SecurityAuditResult } from '../src/types.js';

function emptyGraph(): DependencyGraphResult {
  return {
    nodes: ['src/a.ts'],
    edges: [],
    circularDependencies: [],
    moduleMetrics: [{ modulePath: 'src/a.ts', fanIn: 0, fanOut: 0, instability: 0, isHub: false, isOrphan: true }],
    hotspotModules: [],
    averageInstability: 0,
    mermaidDiagram: 'flowchart LR\n  M0["src/a.ts"]',
  };
}

function emptySecurity(): SecurityAuditResult {
  return {
    findings: [],
    countsBySeverity: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 },
    totalFindings: 0,
    passedCriticalGate: true,
  };
}

describe('scanner & healthScore', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('respects .gitignore rules, skips binary files, and classifies polyglot languages', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repolens-scan-'));
    tempDirs.push(tmpDir);

    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'ignored_dir/\n*.generated.ts\n', 'utf8');
    await fs.mkdir(path.join(tmpDir, 'ignored_dir'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'ignored_dir', 'skip.ts'), 'export const x = 1;\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'schema.generated.ts'), 'export const g = 2;\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'app.ts'), 'export const ok = true;\n\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'worker.py'), 'def run():\n    return 1\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'raw.dat'), Buffer.from([0x00, 0x01, 0x02, 0xff]));

    const result = await scanRepository({ rootPath: tmpDir });
    const paths = result.files.map((f) => f.relativePath);

    expect(paths).toEqual(['app.ts', 'worker.py']);
    expect(result.skippedCount).toBeGreaterThanOrEqual(4);
    expect(classifyLanguage('Main.java')).toBe('java');
    expect(classifyLanguage('config.yaml')).toBe('yaml');
  });

  it('computes accurate weighted health grades and actionable recommendations', () => {
    const healthy = computeHealthScore({
      averageComplexity: 2.5,
      maxComplexity: 6,
      hotspots: [],
      complexityThreshold: 10,
      dependencies: emptyGraph(),
      security: emptySecurity(),
    });
    expect(healthy.overallScore).toBe(100);
    expect(healthy.grade).toBe('A');

    const degradedGraph: DependencyGraphResult = {
      ...emptyGraph(),
      circularDependencies: [
        { id: 1, nodes: ['src/a.ts', 'src/b.ts', 'src/c.ts'], edges: [], severity: 'HIGH' },
        { id: 2, nodes: ['src/x.ts', 'src/y.ts'], edges: [], severity: 'MEDIUM' },
      ],
    };
    const degradedSecurity: SecurityAuditResult = {
      findings: [],
      countsBySeverity: { CRITICAL: 2, HIGH: 1, MEDIUM: 1, LOW: 0 },
      totalFindings: 4,
      passedCriticalGate: false,
    };

    const unhealthy = computeHealthScore({
      averageComplexity: 9,
      maxComplexity: 22,
      hotspots: [
        {
          name: 'godFunction',
          filePath: 'src/a.ts',
          startLine: 1,
          endLine: 80,
          cyclomaticComplexity: 22,
          lineCount: 80,
          parameterCount: 6,
        },
      ],
      complexityThreshold: 10,
      dependencies: degradedGraph,
      security: degradedSecurity,
    });

    expect(unhealthy.overallScore).toBeLessThan(70);
    expect(['D', 'F']).toContain(unhealthy.grade);
    expect(unhealthy.recommendations.length).toBeGreaterThanOrEqual(3);
  });
});
