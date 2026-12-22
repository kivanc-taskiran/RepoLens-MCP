import { describe, expect, it } from 'vitest';
import {
  buildDependencyGraph,
  buildDependencyGraphFromEdges,
} from '../src/analyzer/dependencyGraph.js';
import type { FileAstAnalysis } from '../src/types.js';

describe('dependencyGraph — Tarjan SCC, coupling metrics, and Mermaid output', () => {
  it('returns zero cycles for an acyclic DAG and computes exact fan-in/fan-out/instability', () => {
    const graph = buildDependencyGraphFromEdges(
      ['src/types.ts', 'src/core.ts', 'src/service.ts', 'src/cli.ts'],
      [
        { from: 'src/core.ts', to: 'src/types.ts', kind: 'static' },
        { from: 'src/service.ts', to: 'src/core.ts', kind: 'static' },
        { from: 'src/service.ts', to: 'src/types.ts', kind: 'static' },
        { from: 'src/cli.ts', to: 'src/service.ts', kind: 'static' },
      ],
    );

    expect(graph.circularDependencies).toHaveLength(0);
    const metrics = new Map(graph.moduleMetrics.map((m) => [m.modulePath, m]));

    // types.ts: fanIn=2, fanOut=0 => I = 0
    expect(metrics.get('src/types.ts')).toMatchObject({ fanIn: 2, fanOut: 0, instability: 0 });
    // core.ts: fanIn=1, fanOut=1 => I = 0.5
    expect(metrics.get('src/core.ts')).toMatchObject({ fanIn: 1, fanOut: 1, instability: 0.5 });
    // cli.ts: fanIn=0, fanOut=1 => I = 1
    expect(metrics.get('src/cli.ts')).toMatchObject({ fanIn: 0, fanOut: 1, instability: 1 });
    expect(graph.mermaidDiagram).toContain('flowchart LR');
    expect(graph.mermaidDiagram).not.toContain('classDef cycle');
  });

  it('detects simple 2-node cycles, nested figure-8 cycles, and disjoint cycles via Tarjan SCC', () => {
    const graph = buildDependencyGraphFromEdges(
      ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'pkg/x.ts', 'pkg/y.ts', 'src/leaf.ts'],
      [
        // Nested 4-node SCC: a -> b -> c -> a and b -> d -> b
        { from: 'src/a.ts', to: 'src/b.ts', kind: 'static' },
        { from: 'src/b.ts', to: 'src/c.ts', kind: 'static' },
        { from: 'src/c.ts', to: 'src/a.ts', kind: 'static' },
        { from: 'src/b.ts', to: 'src/d.ts', kind: 'static' },
        { from: 'src/d.ts', to: 'src/b.ts', kind: 'static' },
        // Separate 2-node SCC: x <-> y
        { from: 'pkg/x.ts', to: 'pkg/y.ts', kind: 'static' },
        { from: 'pkg/y.ts', to: 'pkg/x.ts', kind: 'static' },
        // Acyclic bridge
        { from: 'src/a.ts', to: 'src/leaf.ts', kind: 'static' },
      ],
    );

    expect(graph.circularDependencies).toHaveLength(2);
    const sortedCycles = graph.circularDependencies.map((c) => c.nodes);
    expect(sortedCycles).toContainEqual(['pkg/x.ts', 'pkg/y.ts']);
    expect(sortedCycles).toContainEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']);

    const fourNodeCycle = graph.circularDependencies.find((c) => c.nodes.length === 4);
    expect(fourNodeCycle?.severity).toBe('HIGH');
    expect(graph.mermaidDiagram).toContain('classDef cycle');
    expect(graph.mermaidDiagram).toContain('-.->');
  });

  it('detects self-referencing module loops', () => {
    const graph = buildDependencyGraphFromEdges(
      ['src/self.ts'],
      [{ from: 'src/self.ts', to: 'src/self.ts', kind: 'static' }],
    );

    expect(graph.circularDependencies).toHaveLength(1);
    expect(graph.circularDependencies[0]?.nodes).toEqual(['src/self.ts']);
  });

  it('resolves TypeScript ESM .js import specifiers back to .ts source modules', () => {
    const astFiles: FileAstAnalysis[] = [
      {
        filePath: 'src/index.ts',
        language: 'typescript',
        imports: [{ specifier: './utils/math.js', kind: 'static', line: 1, isTypeOnly: false }],
        exports: ['main'],
        functions: [],
        maxComplexity: 0,
        averageComplexity: 0,
      },
      {
        filePath: 'src/utils/math.ts',
        language: 'typescript',
        imports: [{ specifier: '../index.js', kind: 'static', line: 1, isTypeOnly: false }],
        exports: ['add'],
        functions: [],
        maxComplexity: 0,
        averageComplexity: 0,
      },
    ];

    const graph = buildDependencyGraph(astFiles);
    expect(graph.edges).toHaveLength(2);
    expect(graph.circularDependencies).toHaveLength(1);
    expect(graph.circularDependencies[0]?.severity).toBe('HIGH');
  });
});
