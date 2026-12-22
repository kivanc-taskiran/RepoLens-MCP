import { describe, expect, it } from 'vitest';
import {
  analyzeJavaFile,
  analyzePythonFile,
  analyzeTypeScriptOrJavaScript,
} from '../src/analyzer/astParser.js';

describe('astParser — TypeScript Compiler API & polyglot analysis', () => {
  it('computes exact McCabe cyclomatic complexity for linear and branching functions', () => {
    const code = `
      export function linear(a: number, b: number): number {
        return a + b;
      }

      export function classify(x: number, flag: boolean): string {
        if (x < 0) {
          return 'negative';
        } else if (x === 0) {
          return 'zero';
        }
        return flag ? 'positive-flagged' : 'positive';
      }
    `;

    const result = analyzeTypeScriptOrJavaScript('src/sample.ts', code);
    const byName = new Map(result.functions.map((f) => [f.name, f]));

    expect(byName.get('linear')?.cyclomaticComplexity).toBe(1);
    // 1 base + if + else if + ternary = 4
    expect(byName.get('classify')?.cyclomaticComplexity).toBe(4);
    expect(result.exports).toEqual(expect.arrayContaining(['linear', 'classify']));
  });

  it('counts loops, switch cases, catch clauses, and logical operators accurately', () => {
    const code = `
      export function complexRunner(items: number[], mode: string, fallback?: number): number {
        let total = 0;
        for (const item of items) {
          if (item > 0 && item < 100) {
            total += item;
          }
        }
        while (total > 500 || mode === 'drain') {
          total -= 10;
          break;
        }
        switch (mode) {
          case 'double':
            total *= 2;
            break;
          case 'half':
            total /= 2;
            break;
          default:
            break;
        }
        try {
          return total ?? fallback ?? 0;
        } catch {
          return -1;
        }
      }
    `;

    const result = analyzeTypeScriptOrJavaScript('src/complex.ts', code);
    expect(result.functions).toHaveLength(1);
    // 1 base + for-of(1) + if(1) + &&(1) + while(1) + ||(1) + case(2) + ??(2) + catch(1) = 11
    expect(result.functions[0]?.cyclomaticComplexity).toBe(11);
    expect(result.maxComplexity).toBe(11);
  });

  it('isolates nested arrow function complexity from the enclosing function', () => {
    const code = `
      export function outer(values: number[]): number[] {
        const mapped = values.map((v) => (v > 0 ? v : 0));
        return mapped;
      }
    `;

    const result = analyzeTypeScriptOrJavaScript('src/nested.ts', code);
    const outer = result.functions.find((f) => f.name === 'outer');
    const nested = result.functions.find((f) => f.name.startsWith('<anonymous>'));

    expect(outer?.cyclomaticComplexity).toBe(1);
    expect(nested?.cyclomaticComplexity).toBe(2);
  });

  it('extracts static imports, type imports, re-exports, dynamic imports, and require calls', () => {
    const code = `
      import fs from 'node:fs';
      import type { Foo } from './types.js';
      export { helper } from './helper.js';
      const legacy = require('./legacy');
      export async function loadPlugin() {
        return import('./plugin.js');
      }
    `;

    const result = analyzeTypeScriptOrJavaScript('src/imports.ts', code);
    expect(result.imports).toEqual([
      { specifier: 'node:fs', kind: 'static', line: 2, isTypeOnly: false },
      { specifier: './types.js', kind: 'static', line: 3, isTypeOnly: true },
      { specifier: './helper.js', kind: 'reexport', line: 4, isTypeOnly: false },
      { specifier: './legacy', kind: 'require', line: 5, isTypeOnly: false },
      { specifier: './plugin.js', kind: 'dynamic', line: 7, isTypeOnly: false },
    ]);
  });

  it('extracts imports and function complexity for Python and Java files', () => {
    const pyCode = `
import os, sys as system
from app.utils import format_name

def evaluate(items, strict):
    total = 0
    for item in items:
        if item > 0 and strict:
            total += item
    return total
`;
    const pyResult = analyzePythonFile('app/main.py', pyCode);
    expect(pyResult.imports.map((i) => i.specifier)).toEqual(['os', 'sys', 'app.utils']);
    expect(pyResult.exports).toContain('evaluate');
    expect(pyResult.functions[0]?.cyclomaticComplexity).toBe(4);

    const javaCode = `
import com.example.Service;

public class Controller {
    public int score(int x) {
        if (x > 10 && x < 20) {
            return x;
        }
        return 0;
    }
}
`;
    const javaResult = analyzeJavaFile('src/Controller.java', javaCode);
    expect(javaResult.imports.map((i) => i.specifier)).toEqual(['com.example.Service']);
    expect(javaResult.exports).toContain('Controller');
    expect(javaResult.functions[0]?.name).toBe('score');
    expect(javaResult.functions[0]?.cyclomaticComplexity).toBe(3);
  });
});
