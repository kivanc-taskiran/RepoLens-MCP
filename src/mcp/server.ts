import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { analyzeRepository } from '../analyzer/index.js';
import { formatMarkdownReport } from '../report/formatter.js';

export const SERVER_NAME = 'repolens-mcp';
export const SERVER_VERSION = '1.0.0';

const repoPathSchema = z
  .string()
  .min(1)
  .describe('Absolute or relative path to the target repository directory to analyze.');

function jsonToolResponse(payload: unknown): {
  content: Array<{ type: 'text'; text: string }>;
} {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export function createRepoLensMcpServer(): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  server.registerTool(
    'repolens_scan_summary',
    {
      title: 'Repository Architecture Summary',
      description:
        'Scans a repository and returns overall Architecture Health Score (0-100, Grade A-F), language breakdown, top cyclomatic complexity hotspots, circular dependency count, and security totals.',
      inputSchema: {
        path: repoPathSchema,
        complexityThreshold: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Cyclomatic complexity threshold for hotspot flagging (default: 10).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ path: targetPath, complexityThreshold }) => {
      const analysis = await analyzeRepository(targetPath, { complexityThreshold });
      return jsonToolResponse({
        rootPath: analysis.rootPath,
        analyzedAt: analysis.analyzedAt,
        durationMs: analysis.durationMs,
        health: analysis.health,
        scan: analysis.scan,
        complexitySummary: {
          totalFunctions: analysis.ast.totalFunctions,
          averageComplexity: analysis.ast.averageComplexity,
          maxComplexity: analysis.ast.maxComplexity,
          hotspotCount: analysis.ast.hotspots.length,
          topHotspots: analysis.ast.hotspots.slice(0, 5),
        },
        dependencySummary: {
          moduleCount: analysis.dependencies.nodes.length,
          edgeCount: analysis.dependencies.edges.length,
          circularDependencyCount: analysis.dependencies.circularDependencies.length,
          averageInstability: analysis.dependencies.averageInstability,
        },
        securitySummary: {
          totalFindings: analysis.security.totalFindings,
          countsBySeverity: analysis.security.countsBySeverity,
          passedCriticalGate: analysis.security.passedCriticalGate,
        },
      });
    },
  );

  server.registerTool(
    'repolens_dependency_graph',
    {
      title: 'Dependency Graph & Circular Dependency Detector',
      description:
        'Builds the internal module dependency graph, computes Martin fan-in/fan-out/instability metrics, detects all circular dependencies via Tarjan SCC in O(V+E), and generates a Mermaid flowchart.',
      inputSchema: {
        path: repoPathSchema,
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ path: targetPath }) => {
      const analysis = await analyzeRepository(targetPath);
      return jsonToolResponse({
        rootPath: analysis.rootPath,
        moduleCount: analysis.dependencies.nodes.length,
        edgeCount: analysis.dependencies.edges.length,
        averageInstability: analysis.dependencies.averageInstability,
        circularDependencies: analysis.dependencies.circularDependencies,
        hotspotModules: analysis.dependencies.hotspotModules,
        moduleMetrics: analysis.dependencies.moduleMetrics,
        mermaidDiagram: analysis.dependencies.mermaidDiagram,
      });
    },
  );

  server.registerTool(
    'repolens_security_audit',
    {
      title: 'Static Security & Secret Audit',
      description:
        'Scans source files for hardcoded secrets/API keys, dynamic code execution, XSS sinks, SQL/shell injection patterns, weak cryptography, and disabled TLS validation with CWE IDs and remediation advice.',
      inputSchema: {
        path: repoPathSchema,
        minSeverity: z
          .enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'])
          .optional()
          .describe('Optional minimum severity filter.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ path: targetPath, minSeverity }) => {
      const analysis = await analyzeRepository(targetPath);
      const rank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
      const maxRank = minSeverity ? (rank[minSeverity] ?? 3) : 3;
      const filteredFindings = analysis.security.findings.filter(
        (f) => (rank[f.severity] ?? 3) <= maxRank,
      );

      return jsonToolResponse({
        rootPath: analysis.rootPath,
        totalFindings: filteredFindings.length,
        countsBySeverity: analysis.security.countsBySeverity,
        passedCriticalGate: analysis.security.passedCriticalGate,
        findings: filteredFindings,
      });
    },
  );

  server.registerTool(
    'repolens_complexity_hotspots',
    {
      title: 'Cyclomatic Complexity Hotspots',
      description:
        'Uses the TypeScript Compiler AST API (plus Python/Java parsers) to identify functions and files exceeding McCabe cyclomatic complexity thresholds.',
      inputSchema: {
        path: repoPathSchema,
        threshold: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Minimum cyclomatic complexity to flag as a hotspot (default: 10).'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Maximum number of hotspots to return (default: 20).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ path: targetPath, threshold, limit }) => {
      const analysis = await analyzeRepository(targetPath, {
        complexityThreshold: threshold ?? 10,
        maxHotspots: limit ?? 20,
      });

      const complexFiles = [...analysis.ast.files]
        .sort((a, b) => b.maxComplexity - a.maxComplexity)
        .slice(0, 10)
        .map((file) => ({
          filePath: file.filePath,
          language: file.language,
          functionCount: file.functions.length,
          maxComplexity: file.maxComplexity,
          averageComplexity: file.averageComplexity,
        }));

      return jsonToolResponse({
        rootPath: analysis.rootPath,
        complexityThreshold: analysis.ast.complexityThreshold,
        totalFunctions: analysis.ast.totalFunctions,
        averageComplexity: analysis.ast.averageComplexity,
        maxComplexity: analysis.ast.maxComplexity,
        hotspots: analysis.ast.hotspots,
        mostComplexFiles: complexFiles,
      });
    },
  );

  server.registerTool(
    'repolens_generate_report',
    {
      title: 'Generate Markdown Architectural Report',
      description:
        'Generates a complete Markdown architectural review report including health score breakdown, language inventory, complexity hotspots, Tarjan SCC cycles, Mermaid dependency diagram, and security audit.',
      inputSchema: {
        path: repoPathSchema,
        complexityThreshold: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Cyclomatic complexity threshold for hotspot flagging (default: 10).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ path: targetPath, complexityThreshold }) => {
      const analysis = await analyzeRepository(targetPath, { complexityThreshold });
      const markdown = formatMarkdownReport(analysis);
      return {
        content: [
          {
            type: 'text',
            text: markdown,
          },
        ],
      };
    },
  );

  return server;
}
