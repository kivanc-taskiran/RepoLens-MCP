import type {
  DependencyGraphResult,
  FunctionMetric,
  HealthGrade,
  HealthScoreResult,
  SecurityAuditResult,
} from '../types.js';

export interface HealthScoreInputs {
  averageComplexity: number;
  maxComplexity: number;
  hotspots: FunctionMetric[];
  complexityThreshold: number;
  dependencies: DependencyGraphResult;
  security: SecurityAuditResult;
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function scoreToGrade(score: number): HealthGrade {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

function computeComplexityScore(
  averageComplexity: number,
  hotspots: FunctionMetric[],
  threshold: number,
): number {
  let score = 100;
  if (averageComplexity > 5) {
    score -= (averageComplexity - 5) * 6;
  }
  for (const fn of hotspots) {
    const excess = Math.max(1, fn.cyclomaticComplexity - threshold);
    score -= Math.min(12, 3 + excess * 1.5);
  }
  return clamp(score);
}

function computeCircularityScore(dependencies: DependencyGraphResult): number {
  let score = 100;
  for (const cycle of dependencies.circularDependencies) {
    score -= cycle.severity === 'HIGH' ? 25 : 15;
  }
  return clamp(score);
}

function computeCouplingScore(dependencies: DependencyGraphResult): number {
  let score = 100;
  for (const mod of dependencies.moduleMetrics) {
    if (mod.fanOut > 8) {
      score -= (mod.fanOut - 8) * 3;
    }
    if (mod.fanIn + mod.fanOut > 12) {
      score -= (mod.fanIn + mod.fanOut - 12) * 2;
    }
  }
  return clamp(score);
}

function computeSecurityScore(security: SecurityAuditResult): number {
  const { CRITICAL, HIGH, MEDIUM, LOW } = security.countsBySeverity;
  const penalty = CRITICAL * 35 + HIGH * 18 + MEDIUM * 7 + LOW * 2;
  return clamp(100 - penalty);
}

function buildRecommendations(inputs: HealthScoreInputs): string[] {
  const recs: string[] = [];

  if (inputs.security.countsBySeverity.CRITICAL > 0) {
    recs.push(
      `Remediate ${inputs.security.countsBySeverity.CRITICAL} CRITICAL security finding(s) immediately (rotate exposed secrets and remove hardcoded credentials).`,
    );
  }
  if (inputs.security.countsBySeverity.HIGH > 0) {
    recs.push(
      `Address ${inputs.security.countsBySeverity.HIGH} HIGH severity security issue(s) to eliminate injection/XSS/TLS risks.`,
    );
  }
  if (inputs.dependencies.circularDependencies.length > 0) {
    recs.push(
      `Break ${inputs.dependencies.circularDependencies.length} circular dependency cycle(s) by extracting shared interfaces or inverting module dependencies.`,
    );
  }
  if (inputs.hotspots.length > 0) {
    const top = inputs.hotspots[0];
    if (top) {
      recs.push(
        `Refactor ${inputs.hotspots.length} high-complexity function(s) exceeding CC > ${inputs.complexityThreshold} (highest: ${top.name} at CC=${top.cyclomaticComplexity} in ${top.filePath}).`,
      );
    }
  }
  if (inputs.dependencies.hotspotModules.length > 0) {
    const topHub = inputs.dependencies.hotspotModules[0];
    if (topHub && topHub.fanIn + topHub.fanOut > 10) {
      recs.push(
        `Decouple highly connected hub module ${topHub.modulePath} (fan-in=${topHub.fanIn}, fan-out=${topHub.fanOut}).`,
      );
    }
  }

  if (recs.length === 0) {
    recs.push('Architecture health is strong: zero circular dependencies, zero security findings, and controlled cyclomatic complexity.');
  }

  return recs;
}

export function computeHealthScore(inputs: HealthScoreInputs): HealthScoreResult {
  const complexityScore = computeComplexityScore(
    inputs.averageComplexity,
    inputs.hotspots,
    inputs.complexityThreshold,
  );
  const circularityScore = computeCircularityScore(inputs.dependencies);
  const couplingScore = computeCouplingScore(inputs.dependencies);
  const securityScore = computeSecurityScore(inputs.security);

  const overallScore = clamp(
    complexityScore * 0.25 +
      circularityScore * 0.25 +
      couplingScore * 0.2 +
      securityScore * 0.3,
  );

  const grade = scoreToGrade(overallScore);
  const recommendations = buildRecommendations(inputs);
  const summary = `Grade ${grade} (${overallScore}/100) — Complexity: ${complexityScore}, Circularity: ${circularityScore}, Coupling: ${couplingScore}, Security: ${securityScore}`;

  return {
    overallScore,
    grade,
    breakdown: {
      complexityScore,
      circularityScore,
      couplingScore,
      securityScore,
    },
    summary,
    recommendations,
  };
}
