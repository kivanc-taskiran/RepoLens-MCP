import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createRepoLensMcpServer } from '../src/mcp/server.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function extractTextContent(result: { content: unknown }): string {
  const items = result.content as Array<{ type: string; text?: string }>;
  const first = items[0];
  if (!first || first.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('Expected text content in MCP tool result');
  }
  return first.text;
}

describe('MCP Server — end-to-end tool registration and invocation', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('registers and executes all 5 RepoLens MCP tools over InMemoryTransport', async () => {
    const server = createRepoLensMcpServer();
    const client = new Client({ name: 'repolens-test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      const { tools } = await client.listTools();
      const toolNames = tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        'repolens_complexity_hotspots',
        'repolens_dependency_graph',
        'repolens_generate_report',
        'repolens_scan_summary',
        'repolens_security_audit',
      ]);

      // 1. repolens_scan_summary
      const summaryRes = await client.callTool({
        name: 'repolens_scan_summary',
        arguments: { path: REPO_ROOT },
      });
      const summary = JSON.parse(extractTextContent(summaryRes)) as {
        health: { overallScore: number; grade: string };
        securitySummary: { totalFindings: number };
      };
      expect(summary.health.overallScore).toBeGreaterThanOrEqual(90);
      expect(summary.health.grade).toBe('A');
      expect(summary.securitySummary.totalFindings).toBe(0);

      // 2. repolens_dependency_graph
      const graphRes = await client.callTool({
        name: 'repolens_dependency_graph',
        arguments: { path: REPO_ROOT },
      });
      const graph = JSON.parse(extractTextContent(graphRes)) as {
        moduleCount: number;
        circularDependencies: unknown[];
        mermaidDiagram: string;
      };
      expect(graph.moduleCount).toBeGreaterThan(5);
      expect(graph.circularDependencies).toHaveLength(0);
      expect(graph.mermaidDiagram).toContain('flowchart LR');

      // 3. repolens_security_audit (on a temporary repo with a synthetic issue)
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repolens-mcp-'));
      tempDirs.push(tmpDir);
      const syntheticKey = ['AKIA', '9876543210FEDCBA'].join('');
      await fs.writeFile(
        path.join(tmpDir, 'config.ts'),
        `export const key = "${syntheticKey}";\n`,
        'utf8',
      );
      const auditRes = await client.callTool({
        name: 'repolens_security_audit',
        arguments: { path: tmpDir, minSeverity: 'CRITICAL' },
      });
      const audit = JSON.parse(extractTextContent(auditRes)) as {
        totalFindings: number;
        passedCriticalGate: boolean;
        findings: Array<{ ruleId: string; cweId: string }>;
      };
      expect(audit.totalFindings).toBe(1);
      expect(audit.passedCriticalGate).toBe(false);
      expect(audit.findings[0]?.ruleId).toBe('SEC-001');

      // 4. repolens_complexity_hotspots
      const hotspotsRes = await client.callTool({
        name: 'repolens_complexity_hotspots',
        arguments: { path: REPO_ROOT, threshold: 4, limit: 5 },
      });
      const hotspots = JSON.parse(extractTextContent(hotspotsRes)) as {
        totalFunctions: number;
        hotspots: Array<{ cyclomaticComplexity: number }>;
      };
      expect(hotspots.totalFunctions).toBeGreaterThan(20);
      expect(hotspots.hotspots.length).toBeLessThanOrEqual(5);
      for (const fn of hotspots.hotspots) {
        expect(fn.cyclomaticComplexity).toBeGreaterThan(4);
      }

      // 5. repolens_generate_report
      const reportRes = await client.callTool({
        name: 'repolens_generate_report',
        arguments: { path: REPO_ROOT },
      });
      const markdown = extractTextContent(reportRes);
      expect(markdown).toContain('# RepoLens-MCP Architectural Review Report');
      expect(markdown).toContain('```mermaid');
      expect(markdown).toContain('Grade A');
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  });
});
