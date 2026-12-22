#!/usr/bin/env node
import { analyzeRepository } from './analyzer/index.js';
import { SERVER_VERSION, startMcpServer } from './mcp/index.js';
import {
  formatGraphOutput,
  formatMarkdownReport,
  formatSecurityAuditOutput,
  formatTerminalSummary,
} from './report/formatter.js';

export interface ParsedCliArgs {
  command: string;
  targetPath: string;
  json: boolean;
  markdown: boolean;
  failOnCritical: boolean;
  threshold?: number;
  help: boolean;
  version: boolean;
}

const HELP_TEXT = `RepoLens-MCP v${SERVER_VERSION}
Static AST Architecture Analyzer, Circular Dependency & Security Auditor (CLI + MCP Server)

Usage:
  repolens scan [path] [options]    Run full architecture, complexity, cycle, and security analysis
  repolens graph [path] [options]   Print Mermaid dependency graph and Tarjan SCC cycles
  repolens audit [path] [options]   Run static security and secret audit
  repolens mcp                      Start the Model Context Protocol (MCP) stdio server

Options:
  --json                            Output machine-readable JSON
  --markdown                        Output a complete Markdown architectural review report
  --fail-on-critical                Exit with code 1 if any CRITICAL security finding is detected
  --threshold <number>              Cyclomatic complexity hotspot threshold (default: 10)
  -h, --help                        Show help
  -v, --version                     Show version
`;

const BOOLEAN_FLAGS: Record<string, keyof Pick<ParsedCliArgs, 'json' | 'markdown' | 'failOnCritical' | 'help' | 'version'>> = {
  '--json': 'json',
  '--markdown': 'markdown',
  '--md': 'markdown',
  '--fail-on-critical': 'failOnCritical',
  '-h': 'help',
  '--help': 'help',
  '-v': 'version',
  '--version': 'version',
};

const KNOWN_COMMANDS = new Set(['scan', 'graph', 'audit', 'mcp']);

function applyCommandPositionals(parsed: ParsedCliArgs, positionals: string[]): void {
  const first = positionals[0];
  if (first && KNOWN_COMMANDS.has(first)) {
    parsed.command = first;
    parsed.targetPath = positionals[1] ?? '.';
  } else if (first) {
    parsed.targetPath = first;
  }
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const parsed: ParsedCliArgs = {
    command: 'scan',
    targetPath: '.',
    json: false,
    markdown: false,
    failOnCritical: false,
    help: false,
    version: false,
  };

  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    const flagKey = BOOLEAN_FLAGS[arg];
    if (flagKey) {
      parsed[flagKey] = true;
    } else if (arg === '--threshold') {
      const next = Number(argv[i + 1]);
      if (!Number.isNaN(next) && next > 0) {
        parsed.threshold = Math.floor(next);
        i += 1;
      }
    } else if (!arg.startsWith('-')) {
      positionals.push(arg);
    }
  }

  applyCommandPositionals(parsed, positionals);
  return parsed;
}

interface CliIo {
  stdout: (msg: string) => void;
  stderr: (msg: string) => void;
}

function renderScanOutput(args: ParsedCliArgs, analysis: Awaited<ReturnType<typeof analyzeRepository>>): string {
  if (args.json) {
    return JSON.stringify(analysis, null, 2);
  }
  if (args.markdown) {
    return formatMarkdownReport(analysis);
  }
  return formatTerminalSummary(analysis);
}

function evaluateCriticalGate(
  args: ParsedCliArgs,
  criticalCount: number,
  passed: boolean,
  io: CliIo,
): number {
  if (args.failOnCritical && !passed) {
    io.stderr(`CI gate failed: detected ${criticalCount} CRITICAL security finding(s).`);
    return 1;
  }
  return 0;
}

export async function runCli(
  argv: string[],
  io: CliIo = {
    stdout: (msg) => process.stdout.write(`${msg}\n`),
    stderr: (msg) => process.stderr.write(`${msg}\n`),
  },
): Promise<number> {
  const args = parseCliArgs(argv);
  if (args.version) {
    io.stdout(`repolens-mcp ${SERVER_VERSION}`);
    return 0;
  }
  if (args.help || argv.length === 0) {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (args.command === 'mcp') {
    await startMcpServer();
    return 0;
  }

  const analysis = await analyzeRepository(args.targetPath, {
    complexityThreshold: args.threshold,
  });

  if (args.command === 'graph') {
    io.stdout(args.json ? JSON.stringify(analysis.dependencies, null, 2) : formatGraphOutput(analysis));
    return 0;
  }
  if (args.command === 'audit') {
    io.stdout(args.json ? JSON.stringify(analysis.security, null, 2) : formatSecurityAuditOutput(analysis));
    return evaluateCriticalGate(args, analysis.security.countsBySeverity.CRITICAL, analysis.security.passedCriticalGate, io);
  }

  io.stdout(renderScanOutput(args, analysis));
  return evaluateCriticalGate(args, analysis.security.countsBySeverity.CRITICAL, analysis.security.passedCriticalGate, io);
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  const normalized = entry.replace(/\\/g, '/');
  return normalized.endsWith('/cli.js') || normalized.endsWith('/cli.ts');
}

if (isExecutedDirectly()) {
  runCli(process.argv.slice(2))
    .then((exitCode) => {
      if (exitCode !== 0) {
        process.exitCode = exitCode;
      }
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`RepoLens-MCP error: ${message}\n`);
      process.exitCode = 1;
    });
}
