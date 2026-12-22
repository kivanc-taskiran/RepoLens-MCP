import type { RepositoryAnalysis, SecurityFinding } from '../types.js';

function padRight(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

function formatLanguageRows(analysis: RepositoryAnalysis): string[] {
  return analysis.scan.languages.map(
    (lang) =>
      `  ${padRight(lang.language, 12)} ${String(lang.fileCount).padStart(4)} files  ${String(lang.codeLines).padStart(6)} LOC`,
  );
}

export function formatTerminalSummary(analysis: RepositoryAnalysis): string {
  const { health, scan, ast, dependencies, security } = analysis;
  const lines: string[] = [
    '====================================================================',
    '  RepoLens-MCP — Static AST Architecture & Security Report',
    '====================================================================',
    `  Repository : ${analysis.rootPath}`,
    `  Duration   : ${analysis.durationMs} ms`,
    `  Health     : Grade ${health.grade} (${health.overallScore}/100)`,
    `  Breakdown  : Complexity ${health.breakdown.complexityScore} | Circularity ${health.breakdown.circularityScore} | Coupling ${health.breakdown.couplingScore} | Security ${health.breakdown.securityScore}`,
    '--------------------------------------------------------------------',
    `  Files      : ${scan.totalFiles} scanned (${scan.analyzedFiles} AST-analyzed, ${scan.skippedCount} skipped)`,
    `  Code Lines : ${scan.totalCodeLines} LOC (${scan.totalLines} total lines)`,
    `  Functions  : ${ast.totalFunctions} total | avg CC ${ast.averageComplexity} | max CC ${ast.maxComplexity}`,
    `  Graph      : ${dependencies.nodes.length} modules | ${dependencies.edges.length} edges | ${dependencies.circularDependencies.length} circular cycles | avg instability ${dependencies.averageInstability}`,
    `  Security   : ${security.totalFindings} findings (CRITICAL: ${security.countsBySeverity.CRITICAL}, HIGH: ${security.countsBySeverity.HIGH}, MEDIUM: ${security.countsBySeverity.MEDIUM}, LOW: ${security.countsBySeverity.LOW})`,
    '--------------------------------------------------------------------',
    '  Language Breakdown:',
    ...formatLanguageRows(analysis),
  ];

  if (ast.hotspots.length > 0) {
    lines.push('--------------------------------------------------------------------');
    lines.push(`  Complexity Hotspots (CC > ${ast.complexityThreshold}):`);
    for (const fn of ast.hotspots.slice(0, 10)) {
      lines.push(
        `  - CC=${fn.cyclomaticComplexity}  ${fn.name}()  [${fn.filePath}:${fn.startLine}]`,
      );
    }
  }

  if (dependencies.circularDependencies.length > 0) {
    lines.push('--------------------------------------------------------------------');
    lines.push('  Circular Dependencies (Tarjan SCC):');
    for (const cycle of dependencies.circularDependencies) {
      lines.push(`  - [${cycle.severity}] Cycle #${cycle.id}: ${cycle.nodes.join(' <-> ')}`);
    }
  }

  if (security.findings.length > 0) {
    lines.push('--------------------------------------------------------------------');
    lines.push('  Security Findings:');
    for (const finding of security.findings.slice(0, 15)) {
      lines.push(
        `  - [${finding.severity}] ${finding.ruleId} (${finding.cweId}) ${finding.title} @ ${finding.filePath}:${finding.line}`,
      );
    }
  }

  lines.push('--------------------------------------------------------------------');
  lines.push('  Recommendations:');
  for (const rec of health.recommendations) {
    lines.push(`  * ${rec}`);
  }
  lines.push('====================================================================');

  return lines.join('\n');
}

export function formatGraphOutput(analysis: RepositoryAnalysis): string {
  const { dependencies } = analysis;
  const lines: string[] = [
    '=== RepoLens-MCP Dependency Graph ===',
    `Modules: ${dependencies.nodes.length} | Edges: ${dependencies.edges.length} | Cycles: ${dependencies.circularDependencies.length} | Avg Instability: ${dependencies.averageInstability}`,
    '',
  ];

  if (dependencies.circularDependencies.length === 0) {
    lines.push('Circular Dependencies: None detected (acyclic DAG).');
  } else {
    lines.push('Circular Dependencies (Tarjan SCC):');
    for (const cycle of dependencies.circularDependencies) {
      lines.push(`  - [${cycle.severity}] Cycle #${cycle.id}: ${cycle.nodes.join(' -> ')}`);
    }
  }

  lines.push('');
  lines.push('Top Coupled Modules (Fan-In / Fan-Out / Instability):');
  for (const mod of dependencies.moduleMetrics.slice(0, 12)) {
    lines.push(
      `  - ${mod.modulePath} | Ca=${mod.fanIn} Ce=${mod.fanOut} I=${mod.instability}${mod.isHub ? ' [HUB]' : ''}`,
    );
  }

  lines.push('');
  lines.push('Mermaid Architecture Diagram:');
  lines.push('```mermaid');
  lines.push(dependencies.mermaidDiagram);
  lines.push('```');
  return lines.join('\n');
}

function formatFindingBlock(finding: SecurityFinding): string[] {
  return [
    `- [${finding.severity}] ${finding.ruleId} (${finding.cweId}) — ${finding.title}`,
    `  Location    : ${finding.filePath}:${finding.line}`,
    `  Evidence    : ${finding.snippet}`,
    `  Remediation : ${finding.remediation}`,
  ];
}

export function formatSecurityAuditOutput(analysis: RepositoryAnalysis): string {
  const { security } = analysis;
  const lines: string[] = [
    '=== RepoLens-MCP Security & Secret Audit ===',
    `Total Findings: ${security.totalFindings} (CRITICAL: ${security.countsBySeverity.CRITICAL}, HIGH: ${security.countsBySeverity.HIGH}, MEDIUM: ${security.countsBySeverity.MEDIUM}, LOW: ${security.countsBySeverity.LOW})`,
    `Critical Gate : ${security.passedCriticalGate ? 'PASS' : 'FAIL'}`,
    '',
  ];

  if (security.findings.length === 0) {
    lines.push('No static security vulnerabilities or hardcoded secrets detected.');
    return lines.join('\n');
  }

  for (const finding of security.findings) {
    lines.push(...formatFindingBlock(finding));
  }
  return lines.join('\n');
}

export function formatMarkdownReport(analysis: RepositoryAnalysis): string {
  const { health, scan, ast, dependencies, security } = analysis;
  const lines: string[] = [
    '# RepoLens-MCP Architectural Review Report',
    '',
    `- **Repository:** \`${analysis.rootPath}\``,
    `- **Analyzed At:** ${analysis.analyzedAt} (${analysis.durationMs} ms)`,
    `- **Architecture Health Score:** **${health.overallScore}/100 (Grade ${health.grade})**`,
    '',
    '## Health Score Breakdown',
    '',
    '| Dimension | Weight | Score |',
    '| --- | ---: | ---: |',
    `| Cyclomatic Complexity | 25% | ${health.breakdown.complexityScore}/100 |`,
    `| Circular Dependencies | 25% | ${health.breakdown.circularityScore}/100 |`,
    `| Coupling & Instability | 20% | ${health.breakdown.couplingScore}/100 |`,
    `| Static Security Audit | 30% | ${health.breakdown.securityScore}/100 |`,
    '',
    '## Repository Inventory',
    '',
    `- **Scanned Files:** ${scan.totalFiles} (${scan.analyzedFiles} AST-parsed, ${scan.skippedCount} skipped)`,
    `- **Lines of Code:** ${scan.totalCodeLines} code lines / ${scan.totalLines} total lines`,
    `- **Functions Analyzed:** ${ast.totalFunctions} (avg CC: ${ast.averageComplexity}, max CC: ${ast.maxComplexity})`,
    '',
    '| Language | Files | Code Lines | Total Lines |',
    '| --- | ---: | ---: | ---: |',
    ...scan.languages.map(
      (l) => `| ${l.language} | ${l.fileCount} | ${l.codeLines} | ${l.totalLines} |`,
    ),
    '',
    '## Complexity Hotspots',
    '',
  ];

  if (ast.hotspots.length === 0) {
    lines.push(`No functions exceed the cyclomatic complexity threshold (CC > ${ast.complexityThreshold}).`);
  } else {
    lines.push('| Function | File | Line | Cyclomatic Complexity | Lines |');
    lines.push('| --- | --- | ---: | ---: | ---: |');
    for (const fn of ast.hotspots) {
      lines.push(
        `| \`${fn.name}\` | \`${fn.filePath}\` | ${fn.startLine} | ${fn.cyclomaticComplexity} | ${fn.lineCount} |`,
      );
    }
  }

  lines.push('', '## Module Dependencies & Circularity (Tarjan SCC)', '');
  lines.push(
    `- **Modules:** ${dependencies.nodes.length} | **Internal Edges:** ${dependencies.edges.length} | **Circular Cycles:** ${dependencies.circularDependencies.length} | **Avg Instability (I):** ${dependencies.averageInstability}`,
  );
  lines.push('');

  if (dependencies.circularDependencies.length === 0) {
    lines.push('No circular dependencies detected (clean acyclic graph).');
  } else {
    for (const cycle of dependencies.circularDependencies) {
      lines.push(`- **[${cycle.severity}] Cycle #${cycle.id}:** ${cycle.nodes.map((n) => `\`${n}\``).join(' <-> ')}`);
    }
  }

  lines.push('', '### Architecture Dependency Diagram', '', '```mermaid', dependencies.mermaidDiagram, '```', '');
  lines.push('## Static Security & Secret Audit', '');

  if (security.findings.length === 0) {
    lines.push('No security issues or hardcoded secrets detected.');
  } else {
    lines.push('| Severity | Rule | CWE | Location | Issue | Remediation |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const f of security.findings) {
      lines.push(
        `| **${f.severity}** | \`${f.ruleId}\` | ${f.cweId} | \`${f.filePath}:${f.line}\` | ${f.title} | ${f.remediation} |`,
      );
    }
  }

  lines.push('', '## Recommendations', '');
  for (const rec of health.recommendations) {
    lines.push(`- ${rec}`);
  }
  lines.push('');

  return lines.join('\n');
}
