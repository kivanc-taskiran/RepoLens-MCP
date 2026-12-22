export type SupportedLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'java'
  | 'json'
  | 'markdown'
  | 'yaml'
  | 'other';

export interface ScannedFile {
  absolutePath: string;
  relativePath: string;
  extension: string;
  language: SupportedLanguage;
  sizeBytes: number;
  linesTotal: number;
  linesCode: number;
  linesBlank: number;
  content: string;
}

export interface ScanOptions {
  rootPath: string;
  maxFileSizeBytes?: number;
  includeHidden?: boolean;
  extraIgnorePatterns?: string[];
}

export interface LanguageStat {
  language: SupportedLanguage;
  fileCount: number;
  totalLines: number;
  codeLines: number;
}

export interface ScanResult {
  rootPath: string;
  files: ScannedFile[];
  skippedCount: number;
  languages: LanguageStat[];
  totalFiles: number;
  totalLines: number;
  totalCodeLines: number;
}

export type ImportKind =
  | 'static'
  | 'dynamic'
  | 'reexport'
  | 'require'
  | 'python'
  | 'java';

export interface ImportReference {
  specifier: string;
  kind: ImportKind;
  line: number;
  isTypeOnly: boolean;
}

export interface FunctionMetric {
  name: string;
  filePath: string;
  startLine: number;
  endLine: number;
  cyclomaticComplexity: number;
  lineCount: number;
  parameterCount: number;
}

export interface FileAstAnalysis {
  filePath: string;
  language: SupportedLanguage;
  imports: ImportReference[];
  exports: string[];
  functions: FunctionMetric[];
  maxComplexity: number;
  averageComplexity: number;
}

export interface DependencyEdge {
  from: string;
  to: string;
  kind: ImportKind;
}

export interface ModuleCoupling {
  modulePath: string;
  fanIn: number;
  fanOut: number;
  instability: number;
  isHub: boolean;
  isOrphan: boolean;
}

export interface CircularDependency {
  id: number;
  nodes: string[];
  edges: Array<{ from: string; to: string }>;
  severity: 'HIGH' | 'MEDIUM';
}

export interface DependencyGraphResult {
  nodes: string[];
  edges: DependencyEdge[];
  circularDependencies: CircularDependency[];
  moduleMetrics: ModuleCoupling[];
  hotspotModules: ModuleCoupling[];
  averageInstability: number;
  mermaidDiagram: string;
}

export type SecuritySeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type SecurityCategory =
  | 'secret'
  | 'injection'
  | 'xss'
  | 'crypto'
  | 'tls'
  | 'code-execution';

export interface SecurityFinding {
  ruleId: string;
  title: string;
  severity: SecuritySeverity;
  cweId: string;
  filePath: string;
  line: number;
  snippet: string;
  remediation: string;
  category: SecurityCategory;
}

export interface SecurityAuditResult {
  findings: SecurityFinding[];
  countsBySeverity: Record<SecuritySeverity, number>;
  totalFindings: number;
  passedCriticalGate: boolean;
}

export type HealthGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface HealthScoreBreakdown {
  complexityScore: number;
  circularityScore: number;
  couplingScore: number;
  securityScore: number;
}

export interface HealthScoreResult {
  overallScore: number;
  grade: HealthGrade;
  breakdown: HealthScoreBreakdown;
  summary: string;
  recommendations: string[];
}

export interface AnalysisOptions {
  complexityThreshold?: number;
  maxHotspots?: number;
  maxFileSizeBytes?: number;
  extraIgnorePatterns?: string[];
}

export interface RepositoryAnalysis {
  rootPath: string;
  analyzedAt: string;
  durationMs: number;
  scan: {
    totalFiles: number;
    analyzedFiles: number;
    skippedCount: number;
    totalLines: number;
    totalCodeLines: number;
    languages: LanguageStat[];
  };
  ast: {
    files: FileAstAnalysis[];
    totalFunctions: number;
    averageComplexity: number;
    maxComplexity: number;
    hotspots: FunctionMetric[];
    complexityThreshold: number;
  };
  dependencies: DependencyGraphResult;
  security: SecurityAuditResult;
  health: HealthScoreResult;
}
