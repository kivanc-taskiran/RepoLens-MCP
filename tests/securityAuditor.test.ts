import { describe, expect, it } from 'vitest';
import { auditFileSecurity } from '../src/analyzer/securityAuditor.js';

describe('securityAuditor — deterministic secret & vulnerability detection', () => {
  it('detects synthetic hardcoded secrets with exact line numbers, CWE IDs, and redacted snippets', () => {
    const awsKey = ['AKIA', '1234567890ABCDEF'].join('');
    const ghToken = ['ghp_', 'A'.repeat(36)].join('');
    const openaiKey = ['sk-', 'proj-', 'B'.repeat(36)].join('');
    const stripeKey = ['sk_', 'live_', 'C'.repeat(28)].join('');
    const pemHeader = ['-----BEGIN ', 'RSA ', 'PRIVATE KEY-----'].join('');

    const content = [
      `const a = "${awsKey}";`,
      `const b = "${ghToken}";`,
      `const c = "${openaiKey}";`,
      `const d = "${stripeKey}";`,
      `const e = "${pemHeader}";`,
    ].join('\n');

    const findings = auditFileSecurity('src/leaked.ts', content);
    expect(findings).toHaveLength(5);

    expect(findings[0]).toMatchObject({ ruleId: 'SEC-001', severity: 'CRITICAL', cweId: 'CWE-798', line: 1 });
    expect(findings[0]?.snippet).not.toContain(awsKey);
    expect(findings[1]).toMatchObject({ ruleId: 'SEC-002', severity: 'CRITICAL', cweId: 'CWE-798', line: 2 });
    expect(findings[2]).toMatchObject({ ruleId: 'SEC-003', severity: 'CRITICAL', cweId: 'CWE-798', line: 3 });
    expect(findings[3]).toMatchObject({ ruleId: 'SEC-004', severity: 'CRITICAL', cweId: 'CWE-798', line: 4 });
    expect(findings[4]).toMatchObject({ ruleId: 'SEC-005', severity: 'CRITICAL', cweId: 'CWE-321', line: 5 });
  });

  it('detects insecure code patterns (eval, XSS, SQL interpolation, exec, weak crypto, TLS bypass)', () => {
    const dynamicEval = ['ev', 'al(userInput);'].join('');
    const dynamicFn = ['new Func', 'tion("return 1")();'].join('');
    const reactXss = ['const el = { dangerouslySet', 'InnerHTML: { __html: raw } };'].join('');
    const sqlInterp = ['const q = `SEL', 'ECT * FROM users WHERE id = ${userId}`;'].join('');
    const shellExec = ['ex', 'ec(`ls ${dir}`);'].join('');
    const weakHash = ['crypto.create', 'Hash("md5").update(data);'].join('');
    const tlsBypass = ['const agent = { reject', 'Unauthorized: false };'].join('');

    const content = [
      dynamicEval,
      dynamicFn,
      reactXss,
      sqlInterp,
      shellExec,
      weakHash,
      tlsBypass,
    ].join('\n');

    const findings = auditFileSecurity('src/vuln.ts', content);
    const ruleIds = findings.map((f) => f.ruleId);

    expect(ruleIds).toEqual([
      'SEC-007',
      'SEC-007',
      'SEC-008',
      'SEC-009',
      'SEC-010',
      'SEC-011',
      'SEC-012',
    ]);
    expect(findings.map((f) => f.line)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(findings.map((f) => f.cweId)).toEqual([
      'CWE-95',
      'CWE-95',
      'CWE-79',
      'CWE-89',
      'CWE-78',
      'CWE-327',
      'CWE-295',
    ]);
  });

  it('produces zero false positives on clean code, parameterized SQL, SHA-256, and comments', () => {
    const cleanCode = `
      import crypto from 'node:crypto';
      // Never use dynamic code evaluation or disable TLS verification in production
      export function hashPayload(input: string): string {
        return crypto.createHash('sha256').update(input).digest('hex');
      }
      export const query = 'SELECT id, email FROM users WHERE id = $1';
      export const apiKey = 'your_placeholder_api_key_here';
    `;

    const findings = auditFileSecurity('src/clean.ts', cleanCode);
    expect(findings).toHaveLength(0);
  });
});
