import type {
  ScannedFile,
  SecurityAuditResult,
  SecurityCategory,
  SecurityFinding,
  SecuritySeverity,
} from '../types.js';

interface SecurityRule {
  ruleId: string;
  title: string;
  severity: SecuritySeverity;
  cweId: string;
  category: SecurityCategory;
  pattern: RegExp;
  scanComments: boolean;
  redactMatch: boolean;
  remediation: string;
}

const PRIVATE_KEY_REGEX = new RegExp(
  ['-----BEGIN ', '(?:RSA |EC |DSA |OPENSSH )?', 'PRIVATE KEY-----'].join(''),
);

const SECURITY_RULES: SecurityRule[] = [
  {
    ruleId: 'SEC-001',
    title: 'Hardcoded AWS Access Key ID',
    severity: 'CRITICAL',
    cweId: 'CWE-798',
    category: 'secret',
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    scanComments: true,
    redactMatch: true,
    remediation: 'Revoke the key immediately in AWS IAM and inject credentials via environment variables or IAM roles.',
  },
  {
    ruleId: 'SEC-002',
    title: 'Hardcoded GitHub Access Token',
    severity: 'CRITICAL',
    cweId: 'CWE-798',
    category: 'secret',
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
    scanComments: true,
    redactMatch: true,
    remediation: 'Revoke the GitHub token immediately and store tokens in GitHub Actions Secrets or a secrets manager.',
  },
  {
    ruleId: 'SEC-003',
    title: 'Hardcoded OpenAI / Anthropic API Key',
    severity: 'CRITICAL',
    cweId: 'CWE-798',
    category: 'secret',
    pattern: /\bsk-(?:proj-|ant-api\d{2}-)?[A-Za-z0-9_-]{32,}\b/,
    scanComments: true,
    redactMatch: true,
    remediation: 'Rotate the API key and load it from process.env at runtime instead of committing it to source control.',
  },
  {
    ruleId: 'SEC-004',
    title: 'Hardcoded Stripe Secret Key',
    severity: 'CRITICAL',
    cweId: 'CWE-798',
    category: 'secret',
    pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{24,}\b/,
    scanComments: true,
    redactMatch: true,
    remediation: 'Roll the Stripe key in the Stripe Dashboard and move it to an encrypted secret store.',
  },
  {
    ruleId: 'SEC-005',
    title: 'Embedded Cryptographic Private Key',
    severity: 'CRITICAL',
    cweId: 'CWE-321',
    category: 'secret',
    pattern: PRIVATE_KEY_REGEX,
    scanComments: true,
    redactMatch: true,
    remediation: 'Remove private keys from the repository, rotate certificates/keys, and mount them via secure runtime secrets.',
  },
  {
    ruleId: 'SEC-006',
    title: 'Potential Hardcoded Secret Assignment',
    severity: 'HIGH',
    cweId: 'CWE-798',
    category: 'secret',
    pattern: /\b(?:api_?key|api_?secret|access_?token|auth_?token|db_?password|private_?secret|client_?secret)\b\s*[:=]\s*['"`][A-Za-z0-9/+_=.-]{16,}['"`]/i,
    scanComments: false,
    redactMatch: true,
    remediation: 'Replace hardcoded credentials with environment variables or a dedicated vault/secret manager.',
  },
  {
    ruleId: 'SEC-007',
    title: 'Dynamic Code Execution',
    severity: 'HIGH',
    cweId: 'CWE-95',
    category: 'code-execution',
    pattern: /\b(?:eval|new\s+Function)\s*\(/,
    scanComments: false,
    redactMatch: false,
    remediation: 'Avoid dynamic code evaluation; use safe data parsers (e.g., JSON.parse) or explicit dispatch maps.',
  },
  {
    ruleId: 'SEC-008',
    title: 'Unsafe Raw HTML Injection Sink',
    severity: 'HIGH',
    cweId: 'CWE-79',
    category: 'xss',
    pattern: /\bdangerouslySetInnerHTML\s*[:=]|\.\s*innerHTML\s*[+]?=/,
    scanComments: false,
    redactMatch: false,
    remediation: 'Prefer safe text bindings or sanitize untrusted HTML with a vetted sanitizer such as DOMPurify.',
  },
  {
    ruleId: 'SEC-009',
    title: 'Potential SQL Query String Interpolation',
    severity: 'HIGH',
    cweId: 'CWE-89',
    category: 'injection',
    pattern: /(?:`[^`]*\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^`]*\$\{[^`]*`|['"][^'"]*\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^'"]*['"]\s*\+\s*[A-Za-z_$])/,
    scanComments: false,
    redactMatch: false,
    remediation: 'Use parameterized queries / prepared statements instead of interpolating variables into SQL strings.',
  },
  {
    ruleId: 'SEC-010',
    title: 'Unsafe Shell Command Execution with Dynamic Input',
    severity: 'HIGH',
    cweId: 'CWE-78',
    category: 'injection',
    pattern: /\b(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+)/,
    scanComments: false,
    redactMatch: false,
    remediation: 'Use execFile/spawn with an explicit argument array instead of invoking a shell with interpolated strings.',
  },
  {
    ruleId: 'SEC-011',
    title: 'Weak Cryptographic Hash Algorithm (MD5/SHA-1)',
    severity: 'MEDIUM',
    cweId: 'CWE-327',
    category: 'crypto',
    pattern: /\bcreateHash\s*\(\s*['"`](?:md5|sha1)['"`]\s*\)/i,
    scanComments: false,
    redactMatch: false,
    remediation: 'Use SHA-256/SHA-512 for integrity checks or Argon2/scrypt/bcrypt for password hashing.',
  },
  {
    ruleId: 'SEC-012',
    title: 'Disabled TLS Certificate Verification',
    severity: 'HIGH',
    cweId: 'CWE-295',
    category: 'tls',
    pattern: /\brejectUnauthorized\s*:\s*false\b|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"`]?0['"`]?/,
    scanComments: false,
    redactMatch: false,
    remediation: 'Keep TLS verification enabled and configure a trusted CA bundle instead of disabling certificate validation.',
  },
];

const SEVERITY_ORDER: Record<SecuritySeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const PLACEHOLDER_TOKENS = ['example', 'placeholder', 'changeme', 'your_', 'dummy', 'xxxxx'];

function isPlaceholderSecret(matchText: string): boolean {
  const lower = matchText.toLowerCase();
  return PLACEHOLDER_TOKENS.some((token) => lower.includes(token));
}

function redactSecretSnippet(line: string, matchText: string): string {
  const trimmed = line.trim();
  if (matchText.length <= 8) {
    return trimmed.replace(matchText, '***REDACTED***');
  }
  const masked = `${matchText.slice(0, 4)}***${matchText.slice(-4)}`;
  return trimmed.replace(matchText, masked).slice(0, 140);
}

function isCommentLine(trimmedLine: string): boolean {
  return (
    trimmedLine.startsWith('//') ||
    trimmedLine.startsWith('*') ||
    trimmedLine.startsWith('/*') ||
    trimmedLine.startsWith('#')
  );
}

function evaluateRuleOnLine(
  rule: SecurityRule,
  filePath: string,
  rawLine: string,
  lineNumber: number,
  commentLine: boolean,
): SecurityFinding | null {
  if (commentLine && !rule.scanComments) {
    return null;
  }
  const match = rule.pattern.exec(rawLine);
  if (!match) {
    return null;
  }
  if (rule.ruleId === 'SEC-006' && isPlaceholderSecret(match[0])) {
    return null;
  }
  const snippet = rule.redactMatch
    ? redactSecretSnippet(rawLine, match[0])
    : rawLine.trim().slice(0, 140);

  return {
    ruleId: rule.ruleId,
    title: rule.title,
    severity: rule.severity,
    cweId: rule.cweId,
    filePath,
    line: lineNumber,
    snippet,
    remediation: rule.remediation,
    category: rule.category,
  };
}

export function auditFileSecurity(filePath: string, content: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const commentLine = isCommentLine(trimmed);
    for (const rule of SECURITY_RULES) {
      const finding = evaluateRuleOnLine(rule, filePath, rawLine, i + 1, commentLine);
      if (finding) {
        findings.push(finding);
      }
    }
  }

  return findings;
}

export function auditRepositorySecurity(files: ScannedFile[]): SecurityAuditResult {
  const findings: SecurityFinding[] = [];
  for (const file of files) {
    findings.push(...auditFileSecurity(file.relativePath, file.content));
  }

  findings.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.filePath.localeCompare(b.filePath) ||
      a.line - b.line,
  );

  const countsBySeverity: Record<SecuritySeverity, number> = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
  };

  for (const finding of findings) {
    countsBySeverity[finding.severity] += 1;
  }

  return {
    findings,
    countsBySeverity,
    totalFindings: findings.length,
    passedCriticalGate: countsBySeverity.CRITICAL === 0,
  };
}
