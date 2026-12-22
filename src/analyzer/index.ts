import { performance } from 'node:perf_hooks';
import type {
  AnalysisOptions,
  FileAstAnalysis,
  FunctionMetric,
  RepositoryAnalysis,
} from '../types.js';
import { analyzeFileAst } from './astParser.js';
import { buildDependencyGraph } from './dependencyGraph.js';
import { computeHealthScore } from './healthScore.js';
import { scanRepository } from './scanner.js';
import { auditRepositorySecurity } from './securityAuditor.js';

const DEFAULT_COMPLEXITY_THRESHOLD = 10;
const DEFAULT_MAX_HOTSPOTS = 20;

export async function analyzeRepository(
  rootPath: string,
  options: AnalysisOptions = {},
): Promise<RepositoryAnalysis> {
  const startedAt = performance.now();
  const complexityThreshold = options.complexityThreshold ?? DEFAULT_COMPLEXITY_THRESHOLD;
  const maxHotspots = options.maxHotspots ?? DEFAULT_MAX_HOTSPOTS;

  const scanResult = await scanRepository({
    rootPath,
    maxFileSizeBytes: options.maxFileSizeBytes,
    extraIgnorePatterns: options.extraIgnorePatterns,
  });

  const astFiles: FileAstAnalysis[] = [];
  for (const file of scanResult.files) {
    const parsed = analyzeFileAst(file);
    if (parsed) {
      astFiles.push(parsed);
    }
  }

  const allFunctions: FunctionMetric[] = astFiles.flatMap((file) => file.functions);
  const maxComplexity = allFunctions.reduce(
    (max, fn) => Math.max(max, fn.cyclomaticComplexity),
    0,
  );
  const averageComplexity =
    allFunctions.length === 0
      ? 0
      : Number(
          (
            allFunctions.reduce((sum, fn) => sum + fn.cyclomaticComplexity, 0) /
            allFunctions.length
          ).toFixed(2),
        );

  const hotspots = allFunctions
    .filter((fn) => fn.cyclomaticComplexity > complexityThreshold)
    .sort(
      (a, b) =>
        b.cyclomaticComplexity - a.cyclomaticComplexity ||
        a.filePath.localeCompare(b.filePath),
    )
    .slice(0, maxHotspots);

  const dependencies = buildDependencyGraph(astFiles);
  const security = auditRepositorySecurity(scanResult.files);
  const health = computeHealthScore({
    averageComplexity,
    maxComplexity,
    hotspots,
    complexityThreshold,
    dependencies,
    security,
  });

  const durationMs = Math.max(1, Math.round(performance.now() - startedAt));

  return {
    rootPath: scanResult.rootPath,
    analyzedAt: new Date().toISOString(),
    durationMs,
    scan: {
      totalFiles: scanResult.totalFiles,
      analyzedFiles: astFiles.length,
      skippedCount: scanResult.skippedCount,
      totalLines: scanResult.totalLines,
      totalCodeLines: scanResult.totalCodeLines,
      languages: scanResult.languages,
    },
    ast: {
      files: astFiles,
      totalFunctions: allFunctions.length,
      averageComplexity,
      maxComplexity,
      hotspots,
      complexityThreshold,
    },
    dependencies,
    security,
    health,
  };
}

export {
  analyzeFileAst,
  analyzeJavaFile,
  analyzePythonFile,
  analyzeTypeScriptOrJavaScript,
  computeNodeCyclomaticComplexity,
} from './astParser.js';
export {
  buildDependencyGraph,
  buildDependencyGraphFromEdges,
  findStronglyConnectedCycles,
  generateMermaidDiagram,
} from './dependencyGraph.js';
export { computeHealthScore } from './healthScore.js';
export {
  classifyLanguage,
  normalizePosixPath,
  parseGitignorePatterns,
  scanRepository,
} from './scanner.js';
export {
  auditFileSecurity,
  auditRepositorySecurity,
} from './securityAuditor.js';
