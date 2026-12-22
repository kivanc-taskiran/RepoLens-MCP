import path from 'node:path';
import ts from 'typescript';
import type {
  FileAstAnalysis,
  FunctionMetric,
  ImportReference,
  ScannedFile,
  SupportedLanguage,
} from '../types.js';

const DECISION_SYNTAX_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CaseClause,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
]);

const LOGICAL_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

function getScriptKind(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, ts.ScriptKind> = {
    '.tsx': ts.ScriptKind.TSX,
    '.jsx': ts.ScriptKind.JSX,
    '.js': ts.ScriptKind.JS,
    '.mjs': ts.ScriptKind.JS,
    '.cjs': ts.ScriptKind.JS,
  };
  return map[ext] ?? ts.ScriptKind.TS;
}

function getLineNumber(sourceFile: ts.SourceFile, pos: number): number {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function isNestedFunctionNode(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

export function computeNodeCyclomaticComplexity(fnNode: ts.FunctionLikeDeclaration): number {
  let complexity = 1;
  const body = fnNode.body;
  if (!body) {
    return complexity;
  }

  function visit(node: ts.Node): void {
    if (node !== fnNode && isNestedFunctionNode(node)) {
      return;
    }
    if (DECISION_SYNTAX_KINDS.has(node.kind)) {
      complexity += 1;
    } else if (
      ts.isBinaryExpression(node) &&
      LOGICAL_OPERATORS.has(node.operatorToken.kind)
    ) {
      complexity += 1;
    }
    ts.forEachChild(node, visit);
  }

  visit(body);
  return complexity;
}

function extractOwnFunctionName(node: ts.FunctionLikeDeclaration): string | null {
  if (ts.isConstructorDeclaration(node)) {
    return 'constructor';
  }
  if (node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
    return node.name.text;
  }
  return null;
}

function inferFunctionName(
  node: ts.FunctionLikeDeclaration,
  sourceFile: ts.SourceFile,
  startLine: number,
): string {
  const ownName = extractOwnFunctionName(node);
  if (ownName) {
    return ownName;
  }
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  if (
    (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
    ts.isIdentifier(parent.name)
  ) {
    return parent.name.text;
  }
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return parent.left.getText(sourceFile);
  }
  return `<anonymous>@L${startLine}`;
}

function extractStringLiteral(node: ts.Expression | undefined): string | null {
  if (!node) {
    return null;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) {
    return false;
  }
  const modifiers = ts.getModifiers(node);
  return modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
}

function isNamedDeclarationExport(
  node: ts.Node,
): node is
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node)
  );
}

function collectExportDeclarationSymbols(node: ts.ExportDeclaration, exportsList: string[]): void {
  if (node.exportClause && ts.isNamedExports(node.exportClause)) {
    for (const el of node.exportClause.elements) {
      exportsList.push(el.name.text);
    }
  } else if (node.moduleSpecifier) {
    exportsList.push('*');
  }
}

function collectExportedSymbols(node: ts.Node, exportsList: string[]): void {
  if (ts.isExportAssignment(node)) {
    exportsList.push('default');
    return;
  }
  if (ts.isExportDeclaration(node)) {
    collectExportDeclarationSymbols(node, exportsList);
    return;
  }
  if (!hasExportModifier(node)) {
    return;
  }
  if (isNamedDeclarationExport(node) && node.name) {
    exportsList.push(node.name.text);
    return;
  }
  if (ts.isVariableStatement(node)) {
    for (const decl of node.declarationList.declarations) {
      if (ts.isIdentifier(decl.name)) {
        exportsList.push(decl.name.text);
      }
    }
  }
}

function collectCallImport(
  node: ts.CallExpression,
  sourceFile: ts.SourceFile,
  imports: ImportReference[],
): void {
  const arg = extractStringLiteral(node.arguments[0]);
  if (!arg) {
    return;
  }
  const line = getLineNumber(sourceFile, node.getStart(sourceFile));
  if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    imports.push({ specifier: arg, kind: 'dynamic', line, isTypeOnly: false });
  } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
    imports.push({ specifier: arg, kind: 'require', line, isTypeOnly: false });
  }
}

function collectImportFromNode(
  node: ts.Node,
  sourceFile: ts.SourceFile,
  imports: ImportReference[],
): void {
  if (ts.isImportDeclaration(node)) {
    const specifier = extractStringLiteral(node.moduleSpecifier);
    if (specifier) {
      imports.push({
        specifier,
        kind: 'static',
        line: getLineNumber(sourceFile, node.getStart(sourceFile)),
        isTypeOnly: Boolean(node.importClause?.isTypeOnly),
      });
    }
    return;
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
    const specifier = extractStringLiteral(node.moduleSpecifier);
    if (specifier) {
      imports.push({
        specifier,
        kind: 'reexport',
        line: getLineNumber(sourceFile, node.getStart(sourceFile)),
        isTypeOnly: Boolean(node.isTypeOnly),
      });
    }
    return;
  }
  if (ts.isCallExpression(node)) {
    collectCallImport(node, sourceFile, imports);
  }
}

export function analyzeTypeScriptOrJavaScript(
  filePath: string,
  content: string,
  language: SupportedLanguage = 'typescript',
): FileAstAnalysis {
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(filePath),
  );

  const imports: ImportReference[] = [];
  const exportsList: string[] = [];
  const functions: FunctionMetric[] = [];

  function visit(node: ts.Node): void {
    collectImportFromNode(node, sourceFile, imports);
    collectExportedSymbols(node, exportsList);

    if (isNestedFunctionNode(node)) {
      const fnNode = node as ts.FunctionLikeDeclaration;
      if (fnNode.body) {
        const startLine = getLineNumber(sourceFile, fnNode.getStart(sourceFile));
        const endLine = getLineNumber(sourceFile, fnNode.getEnd());
        functions.push({
          name: inferFunctionName(fnNode, sourceFile, startLine),
          filePath,
          startLine,
          endLine,
          cyclomaticComplexity: computeNodeCyclomaticComplexity(fnNode),
          lineCount: Math.max(1, endLine - startLine + 1),
          parameterCount: fnNode.parameters.length,
        });
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return summarizeFileAst(filePath, language, imports, exportsList, functions);
}

function countKeywordComplexity(bodyText: string, pattern: RegExp): number {
  const matches = bodyText.match(pattern);
  return 1 + (matches ? matches.length : 0);
}

const PY_DECISION_PATTERN = /\b(if|elif|for|while|except|and|or)\b/g;

function extractPythonImportsFromLine(
  trimmed: string,
  lineNum: number,
  imports: ImportReference[],
): boolean {
  const fromMatch = /^from\s+([\w.]+)\s+import\s+/.exec(trimmed);
  if (fromMatch?.[1]) {
    imports.push({ specifier: fromMatch[1], kind: 'python', line: lineNum, isTypeOnly: false });
    return true;
  }
  const importMatch = /^import\s+([\w.,\s]+)/.exec(trimmed);
  if (!importMatch?.[1]) {
    return false;
  }
  for (const part of importMatch[1].split(',')) {
    const mod = part.trim().split(/\s+as\s+/)[0]?.trim();
    if (mod) {
      imports.push({ specifier: mod, kind: 'python', line: lineNum, isTypeOnly: false });
    }
  }
  return true;
}

function collectPythonFunctionBody(
  lines: string[],
  startIdx: number,
  indent: number,
): { endIdx: number; bodyText: string } {
  let endIdx = startIdx;
  const bodyLines: string[] = [];
  for (let j = startIdx + 1; j < lines.length; j += 1) {
    const candidate = lines[j] ?? '';
    const candidateTrim = candidate.trim();
    if (candidateTrim.length === 0 || candidateTrim.startsWith('#')) {
      continue;
    }
    if (candidate.length - candidate.trimStart().length <= indent) {
      break;
    }
    bodyLines.push(candidateTrim);
    endIdx = j;
  }
  return { endIdx, bodyText: bodyLines.join('\n') };
}

export function analyzePythonFile(filePath: string, content: string): FileAstAnalysis {
  const lines = content.split(/\r?\n/);
  const imports: ImportReference[] = [];
  const exportsList: string[] = [];
  const functions: FunctionMetric[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNum = i + 1;
    if (extractPythonImportsFromLine(line.trim(), lineNum, imports)) {
      continue;
    }

    const defMatch = /^(\s*)(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/.exec(line);
    if (!defMatch?.[2]) {
      continue;
    }

    const indent = defMatch[1]?.length ?? 0;
    const fnName = defMatch[2];
    const rawParams = defMatch[3]?.trim() ?? '';
    const paramCount = rawParams
      ? rawParams.split(',').filter((p) => p.trim() !== 'self').length
      : 0;

    if (indent === 0 && !fnName.startsWith('_')) {
      exportsList.push(fnName);
    }

    const { endIdx, bodyText } = collectPythonFunctionBody(lines, i, indent);
    functions.push({
      name: fnName,
      filePath,
      startLine: lineNum,
      endLine: endIdx + 1,
      cyclomaticComplexity: countKeywordComplexity(bodyText, PY_DECISION_PATTERN),
      lineCount: endIdx - i + 1,
      parameterCount: paramCount,
    });
  }

  return summarizeFileAst(filePath, 'python', imports, exportsList, functions);
}

export function analyzeJavaFile(filePath: string, content: string): FileAstAnalysis {
  const lines = content.split(/\r?\n/);
  const imports: ImportReference[] = [];
  const exportsList: string[] = [];
  const functions: FunctionMetric[] = [];
  const javaDecisionPattern = /\b(if|for|while|case|catch)\b|&&|\|\||\?/g;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim();
    const lineNum = i + 1;

    const imp = /^import\s+(?:static\s+)?([\w.*]+)\s*;/.exec(trimmed);
    if (imp?.[1]) {
      imports.push({ specifier: imp[1], kind: 'java', line: lineNum, isTypeOnly: false });
      continue;
    }

    const typeMatch = /^public\s+(?:final\s+|abstract\s+)?(?:class|interface|enum|record)\s+(\w+)/.exec(trimmed);
    if (typeMatch?.[1]) {
      exportsList.push(typeMatch[1]);
      continue;
    }

    const methodMatch = /^(?:public|protected|private)\s+(?:static\s+|final\s+|synchronized\s+)*[\w<>[\],\s]+\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w,\s]+)?\{/.exec(trimmed);
    if (methodMatch?.[1] && !['if', 'for', 'while', 'switch', 'catch'].includes(methodMatch[1])) {
      const fnName = methodMatch[1];
      const paramsRaw = methodMatch[2]?.trim() ?? '';
      const paramCount = paramsRaw ? paramsRaw.split(',').length : 0;
      const bodyEnd = findBraceBlockEnd(lines, i);
      const bodyText = lines.slice(i, bodyEnd + 1).join('\n');

      functions.push({
        name: fnName,
        filePath,
        startLine: lineNum,
        endLine: bodyEnd + 1,
        cyclomaticComplexity: countKeywordComplexity(bodyText, javaDecisionPattern),
        lineCount: bodyEnd - i + 1,
        parameterCount: paramCount,
      });
    }
  }

  return summarizeFileAst(filePath, 'java', imports, exportsList, functions);
}

function findBraceBlockEnd(lines: string[], startIndex: number): number {
  let depth = 0;
  let seenOpen = false;
  for (let i = startIndex; i < lines.length; i += 1) {
    const text = lines[i] ?? '';
    for (const ch of text) {
      if (ch === '{') {
        depth += 1;
        seenOpen = true;
      } else if (ch === '}') {
        depth -= 1;
        if (seenOpen && depth <= 0) {
          return i;
        }
      }
    }
  }
  return startIndex;
}

function summarizeFileAst(
  filePath: string,
  language: SupportedLanguage,
  imports: ImportReference[],
  exportsList: string[],
  functions: FunctionMetric[],
): FileAstAnalysis {
  const uniqueExports = [...new Set(exportsList)];
  const maxComplexity = functions.reduce(
    (max, fn) => Math.max(max, fn.cyclomaticComplexity),
    0,
  );
  const averageComplexity =
    functions.length === 0
      ? 0
      : Number(
          (
            functions.reduce((sum, fn) => sum + fn.cyclomaticComplexity, 0) /
            functions.length
          ).toFixed(2),
        );

  return {
    filePath,
    language,
    imports,
    exports: uniqueExports,
    functions,
    maxComplexity,
    averageComplexity,
  };
}

export function analyzeFileAst(file: ScannedFile): FileAstAnalysis | null {
  if (file.language === 'typescript' || file.language === 'javascript') {
    return analyzeTypeScriptOrJavaScript(file.relativePath, file.content, file.language);
  }
  if (file.language === 'python') {
    return analyzePythonFile(file.relativePath, file.content);
  }
  if (file.language === 'java') {
    return analyzeJavaFile(file.relativePath, file.content);
  }
  return null;
}
