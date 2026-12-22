# RepoLens-MCP

[![TypeScript](https://img.shields.io/badge/TypeScript-5.8%2B-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%20%7C%2022%20%7C%2024-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP](https://img.shields.io/badge/MCP-Model%20Context%20Protocol-111827)](https://modelcontextprotocol.io/)
[![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**RepoLens-MCP** is a fast, deterministic **Static AST Architecture Analyzer, Circular Dependency Detector, and Security Auditor** built in strict TypeScript. It runs both as a standalone **Developer CLI** (with CI quality gates) and as a native **Model Context Protocol (MCP) Server** so AI coding assistants (Claude Desktop, Cursor, VS Code, Antigravity) can inspect repository architecture, complexity hotspots, dependency graphs, and security vulnerabilities directly.

---

## Key Capabilities

- **TypeScript Compiler API AST Engine (`src/analyzer/astParser.ts`)**: Uses the official `typescript` compiler AST to extract static ES imports, type-only imports, dynamic imports, re-exports, CommonJS requires, exported symbols, and exact **McCabe Cyclomatic Complexity** per function (plus structural parsers for **Python** and **Java**).
- **Tarjan SCC Circular Dependency & Coupling Analyzer (`src/analyzer/dependencyGraph.ts`)**: Constructs the internal module dependency graph, detects **all circular dependencies** in linear $O(V + E)$ time via **Tarjan's Strongly Connected Components (SCC)** algorithm, computes Robert C. Martin's coupling metrics (afferent `Ca`, efferent `Ce`, instability `I = Ce / (Ca + Ce)`), identifies hub modules, and outputs ready-to-render **Mermaid `flowchart LR`** diagrams.
- **Deterministic Static Security & Secret Auditor (`src/analyzer/securityAuditor.ts`)**: Detects hardcoded AWS, GitHub, OpenAI/Anthropic, Stripe, generic API secrets, and PEM private key blocks (with automatic secret redaction in reports), plus dynamic code execution (`eval` / `new Function`), raw HTML injection sinks (`dangerouslySetInnerHTML` / `innerHTML`), SQL string interpolation, unsafe shell command execution, weak hash algorithms (`MD5` / `SHA-1`), and disabled TLS certificate validation — each tagged with severity, file path, exact line number, **CWE ID**, and remediation guidance.
- **Composite Architecture Health Score (`src/analyzer/healthScore.ts`)**: Computes a weighted **0–100 Architecture Health Score (Grade A–F)** across Complexity (25%), Circularity (25%), Coupling & Instability (20%), and Static Security (30%).
- **Dual CLI + Official MCP Server**: Ships a `repolens` CLI (`scan`, `graph`, `audit`, `mcp`) alongside an `@modelcontextprotocol/sdk` stdio server exposing 5 read-only architectural analysis tools.

---

## Architecture

```mermaid
flowchart LR
  CLI["src/cli.ts (CLI)"] --> ORCH["src/analyzer/index.ts"]
  CLI --> MCP_ENTRY["src/mcp/index.ts"]
  CLI --> FMT["src/report/formatter.ts"]
  MCP_ENTRY --> MCP_SRV["src/mcp/server.ts (5 MCP Tools)"]
  MCP_SRV --> ORCH
  MCP_SRV --> FMT
  ORCH --> SCAN["scanner.ts (.gitignore walker)"]
  ORCH --> AST["astParser.ts (TS Compiler API + Py/Java)"]
  ORCH --> GRAPH["dependencyGraph.ts (Tarjan SCC + Mermaid)"]
  ORCH --> SEC["securityAuditor.ts (CWE + Secret Scanner)"]
  ORCH --> HEALTH["healthScore.ts (0-100 Grade A-F)"]
  SCAN --> TYPES["src/types.ts"]
  AST --> TYPES
  GRAPH --> TYPES
  SEC --> TYPES
  HEALTH --> TYPES
  FMT --> TYPES
```

---

## Installation & Quick Start

```bash
git clone https://github.com/kivanc-taskiran/RepoLens-MCP.git
cd RepoLens-MCP
npm install
npm run build
```

### CLI Usage

```bash
# Run a full architecture, complexity, circularity, and security scan
node dist/cli.js scan .

# Output a full Markdown architectural review report (ideal for PR comments)
node dist/cli.js scan . --markdown

# Output machine-readable JSON with a CI critical-finding gate
node dist/cli.js scan . --json --fail-on-critical

# Print module coupling metrics, Tarjan SCC cycles, and a Mermaid dependency diagram
node dist/cli.js graph .

# Run a focused security & secret audit with CI gate
node dist/cli.js audit . --fail-on-critical

# Start the Model Context Protocol (MCP) stdio server
node dist/cli.js mcp
```

If installed globally (`npm link` or `npm i -g repolens-mcp`), invoke directly as `repolens scan .`, `repolens graph .`, `repolens audit .`, or `repolens mcp`.

---

## MCP Server Integration

RepoLens-MCP exposes **5 MCP tools** over stdio using the official `@modelcontextprotocol/sdk`:

| Tool Name | Purpose |
| --- | --- |
| `repolens_scan_summary` | Composite health score (0–100, Grade A–F), language breakdown, top hotspots, and summary stats |
| `repolens_dependency_graph` | Module fan-in/fan-out/instability, Tarjan SCC circular dependencies, and Mermaid diagram |
| `repolens_security_audit` | Static security & secret findings with CWE IDs, exact line numbers, redacted evidence, and fixes |
| `repolens_complexity_hotspots` | Functions and files exceeding McCabe cyclomatic complexity thresholds |
| `repolens_generate_report` | Complete Markdown architectural review report ready for PR reviews or documentation |

### Claude Desktop / Cursor / VS Code / Antigravity Configuration

Add to your `claude_desktop_config.json` or workspace `.mcp.json`:

```json
{
  "mcpServers": {
    "repolens": {
      "command": "node",
      "args": ["/absolute/path/to/RepoLens-MCP/dist/cli.js", "mcp"]
    }
  }
}
```

Or via `npx` once published:

```json
{
  "mcpServers": {
    "repolens": {
      "command": "npx",
      "args": ["-y", "repolens-mcp", "mcp"]
    }
  }
}
```

---

## Dogfooding: Real Self-Scan Metrics

RepoLens-MCP continuously scans itself in CI (`node dist/cli.js scan . --fail-on-critical`). Measured output on this repository:

```text
====================================================================
  RepoLens-MCP — Static AST Architecture & Security Report
====================================================================
  Health     : Grade A (100/100)
  Breakdown  : Complexity 100 | Circularity 100 | Coupling 100 | Security 100
--------------------------------------------------------------------
  Files      : 24 scanned (19 AST-analyzed, 4 skipped)
  Code Lines : 3213 LOC (3607 total lines)
  Functions  : 178 total | avg CC 2.76 | max CC 10
  Graph      : 19 modules | 32 edges | 0 circular cycles | avg instability 0.62
  Security   : 0 findings (CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0)
====================================================================
```

---

## Development & Verification

```bash
npm run typecheck   # Strict TypeScript type checking (tsc --noEmit)
npm test            # Run full Vitest suite (AST, Tarjan SCC, Security, MCP E2E, CLI dogfood)
npm run build       # Compile ESM bundle + declarations into dist/
npm run dogfood     # Self-scan RepoLens-MCP with --fail-on-critical
```

---

## Author & License

Created by **Kıvanç Mete Taşkıran** ([github.com/kivanc-taskiran](https://github.com/kivanc-taskiran) · `kivancmetetaskiran@gmail.com`).

Released under the [MIT License](LICENSE).
