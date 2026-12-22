import path from 'node:path';
import type {
  CircularDependency,
  DependencyEdge,
  DependencyGraphResult,
  FileAstAnalysis,
  ImportReference,
  ModuleCoupling,
} from '../types.js';

const TS_JS_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const MAX_MERMAID_NODES = 60;

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function resolveTsJsSpecifier(
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
): string | null {
  if (!specifier.startsWith('.')) {
    return null;
  }

  const fromDir = path.posix.dirname(fromFile);
  const rawTarget = path.posix.normalize(path.posix.join(fromDir, specifier));

  if (knownFiles.has(rawTarget)) {
    return rawTarget;
  }

  // Handle TypeScript ESM convention where source imports use .js/.mjs/.cjs for .ts/.tsx files
  const stripped = rawTarget.replace(/\.(?:mjs|cjs|js|jsx)$/, '');
  for (const ext of TS_JS_EXTENSIONS) {
    const candidate = `${stripped}${ext}`;
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }

  // Handle directory index files
  for (const ext of TS_JS_EXTENSIONS) {
    const indexCandidate = path.posix.join(rawTarget, `index${ext}`);
    if (knownFiles.has(indexCandidate)) {
      return indexCandidate;
    }
  }

  return null;
}

function resolvePythonSpecifier(
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
): string | null {
  const relPath = specifier.replace(/^\.+/, '').replace(/\./g, '/');
  if (!relPath) {
    return null;
  }

  const fromDir = path.posix.dirname(fromFile);
  const candidates = [
    `${relPath}.py`,
    `${relPath}/__init__.py`,
    path.posix.normalize(path.posix.join(fromDir, `${relPath}.py`)),
    path.posix.normalize(path.posix.join(fromDir, `${relPath}/__init__.py`)),
  ];

  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveJavaSpecifier(specifier: string, knownFiles: Set<string>): string | null {
  const suffix = `${specifier.replace(/\./g, '/')}.java`;
  for (const file of knownFiles) {
    if (file.endsWith(suffix)) {
      return file;
    }
  }
  return null;
}

function resolveImportTarget(
  fromFile: string,
  imp: ImportReference,
  knownFiles: Set<string>,
): string | null {
  if (imp.kind === 'python') {
    return resolvePythonSpecifier(fromFile, imp.specifier, knownFiles);
  }
  if (imp.kind === 'java') {
    return resolveJavaSpecifier(imp.specifier, knownFiles);
  }
  return resolveTsJsSpecifier(fromFile, imp.specifier, knownFiles);
}

function popStronglyConnectedComponent(
  root: string,
  stack: string[],
  onStack: Set<string>,
  adjacency: Map<string, string[]>,
): string[] | null {
  const component: string[] = [];
  while (stack.length > 0) {
    const popped = stack.pop();
    if (popped === undefined) {
      break;
    }
    onStack.delete(popped);
    component.push(popped);
    if (popped === root) {
      break;
    }
  }

  if (component.length > 1) {
    return component.sort((a, b) => a.localeCompare(b));
  }
  const single = component[0];
  if (single && (adjacency.get(single) ?? []).includes(single)) {
    return [single];
  }
  return null;
}

/**
 * Tarjan's Strongly Connected Components (SCC) algorithm in O(V + E).
 * Returns all SCCs that represent circular dependencies (size > 1 or self-loop).
 */
export function findStronglyConnectedCycles(
  nodes: string[],
  adjacency: Map<string, string[]>,
): string[][] {
  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  function updateLowlink(node: string, candidate: number): void {
    const current = lowlink.get(node) ?? candidate;
    lowlink.set(node, Math.min(current, candidate));
  }

  function strongConnect(node: string): void {
    indices.set(node, nextIndex);
    lowlink.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const neighbor of adjacency.get(node) ?? []) {
      if (!indices.has(neighbor)) {
        strongConnect(neighbor);
        updateLowlink(node, lowlink.get(neighbor) ?? 0);
      } else if (onStack.has(neighbor)) {
        updateLowlink(node, indices.get(neighbor) ?? 0);
      }
    }

    if (lowlink.get(node) === indices.get(node)) {
      const cycle = popStronglyConnectedComponent(node, stack, onStack, adjacency);
      if (cycle) {
        cycles.push(cycle);
      }
    }
  }

  for (const node of nodes) {
    if (!indices.has(node)) {
      strongConnect(node);
    }
  }

  return cycles.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));
}

function buildCircularDependencies(
  cycleComponents: string[][],
  edges: DependencyEdge[],
): CircularDependency[] {
  return cycleComponents.map((component, idx) => {
    const memberSet = new Set(component);
    const cycleEdges = edges
      .filter((edge) => memberSet.has(edge.from) && memberSet.has(edge.to))
      .map((edge) => ({ from: edge.from, to: edge.to }));

    const directories = new Set(component.map((n) => path.posix.dirname(n)));
    const severity: 'HIGH' | 'MEDIUM' =
      component.length >= 3 || directories.size > 1 ? 'HIGH' : 'MEDIUM';

    return {
      id: idx + 1,
      nodes: component,
      edges: cycleEdges,
      severity,
    };
  });
}

function computeCouplingMetrics(
  nodes: string[],
  edges: DependencyEdge[],
): ModuleCoupling[] {
  const fanInMap = new Map<string, number>();
  const fanOutMap = new Map<string, number>();

  for (const node of nodes) {
    fanInMap.set(node, 0);
    fanOutMap.set(node, 0);
  }

  for (const edge of edges) {
    fanOutMap.set(edge.from, (fanOutMap.get(edge.from) ?? 0) + 1);
    fanInMap.set(edge.to, (fanInMap.get(edge.to) ?? 0) + 1);
  }

  return nodes
    .map((modulePath) => {
      const fanIn = fanInMap.get(modulePath) ?? 0;
      const fanOut = fanOutMap.get(modulePath) ?? 0;
      const total = fanIn + fanOut;
      const instability = total === 0 ? 0 : Number((fanOut / total).toFixed(3));
      return {
        modulePath,
        fanIn,
        fanOut,
        instability,
        isHub: total >= 6 || fanOut >= 5 || fanIn >= 5,
        isOrphan: total === 0,
      };
    })
    .sort((a, b) => b.fanIn + b.fanOut - (a.fanIn + a.fanOut) || a.modulePath.localeCompare(b.modulePath));
}

function collectCycleNodeSet(circularDependencies: CircularDependency[]): Set<string> {
  const cycleNodes = new Set<string>();
  for (const cycle of circularDependencies) {
    for (const node of cycle.nodes) {
      cycleNodes.add(node);
    }
  }
  return cycleNodes;
}

export function generateMermaidDiagram(
  nodes: string[],
  edges: DependencyEdge[],
  circularDependencies: CircularDependency[],
): string {
  const cycleNodes = collectCycleNodeSet(circularDependencies);
  const displayedNodes = nodes.slice(0, MAX_MERMAID_NODES);
  const idMap = new Map<string, string>(displayedNodes.map((n, idx) => [n, `M${idx}`]));

  const lines: string[] = ['flowchart LR'];
  if (nodes.length > MAX_MERMAID_NODES) {
    lines.push(`  %% Showing top ${MAX_MERMAID_NODES} of ${nodes.length} modules`);
  }

  for (const node of displayedNodes) {
    lines.push(`  ${idMap.get(node)}["${node.replace(/"/g, "'")}"]`);
  }

  for (const edge of edges) {
    const fromId = idMap.get(edge.from);
    const toId = idMap.get(edge.to);
    if (fromId && toId) {
      const arrow = cycleNodes.has(edge.from) && cycleNodes.has(edge.to) ? '-.->' : '-->';
      lines.push(`  ${fromId} ${arrow} ${toId}`);
    }
  }

  const highlightedIds = displayedNodes
    .filter((n) => cycleNodes.has(n))
    .map((n) => idMap.get(n))
    .filter((id): id is string => Boolean(id));

  if (highlightedIds.length > 0) {
    lines.push('  classDef cycle fill:#ffebe9,stroke:#cf222e,stroke-width:2px,color:#82071e');
    lines.push(`  class ${highlightedIds.join(',')} cycle`);
  }

  return lines.join('\n');
}

export function buildDependencyGraphFromEdges(
  rawNodes: string[],
  rawEdges: DependencyEdge[],
): DependencyGraphResult {
  const nodes = [...new Set(rawNodes.map(toPosix))].sort((a, b) => a.localeCompare(b));
  const edgeKeys = new Set<string>();
  const edges: DependencyEdge[] = [];
  const adjacency = new Map<string, string[]>();

  for (const node of nodes) {
    adjacency.set(node, []);
  }

  for (const rawEdge of rawEdges) {
    const from = toPosix(rawEdge.from);
    const to = toPosix(rawEdge.to);
    const key = `${from}=>${to}`;
    if (edgeKeys.has(key) || !adjacency.has(from) || !adjacency.has(to)) {
      continue;
    }
    edgeKeys.add(key);
    edges.push({ from, to, kind: rawEdge.kind });
    adjacency.get(from)?.push(to);
  }

  const cycleComponents = findStronglyConnectedCycles(nodes, adjacency);
  const circularDependencies = buildCircularDependencies(cycleComponents, edges);
  const moduleMetrics = computeCouplingMetrics(nodes, edges);
  const hotspotModules = moduleMetrics.filter((m) => m.isHub).slice(0, 10);

  const connectedModules = moduleMetrics.filter((m) => !m.isOrphan);
  const averageInstability =
    connectedModules.length === 0
      ? 0
      : Number(
          (
            connectedModules.reduce((sum, m) => sum + m.instability, 0) /
            connectedModules.length
          ).toFixed(3),
        );

  const orderedForDiagram = moduleMetrics.map((m) => m.modulePath);
  const mermaidDiagram = generateMermaidDiagram(
    orderedForDiagram,
    edges,
    circularDependencies,
  );

  return {
    nodes,
    edges,
    circularDependencies,
    moduleMetrics,
    hotspotModules,
    averageInstability,
    mermaidDiagram,
  };
}

export function buildDependencyGraph(astFiles: FileAstAnalysis[]): DependencyGraphResult {
  const nodes = astFiles.map((f) => toPosix(f.filePath));
  const knownFiles = new Set(nodes);
  const edges: DependencyEdge[] = [];

  for (const file of astFiles) {
    const from = toPosix(file.filePath);
    for (const imp of file.imports) {
      const target = resolveImportTarget(from, imp, knownFiles);
      if (target) {
        edges.push({ from, to: target, kind: imp.kind });
      }
    }
  }

  return buildDependencyGraphFromEdges(nodes, edges);
}
