import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  LanguageStat,
  ScannedFile,
  ScanOptions,
  ScanResult,
  SupportedLanguage,
} from '../types.js';

const DEFAULT_MAX_FILE_BYTES = 512 * 1024;

const DEFAULT_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
  '.gradle',
  'target',
  '.idea',
  '.vscode',
  '.cache',
]);

const DEFAULT_IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.svg',
  '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar', '.jar', '.war', '.class',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.wasm',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp4', '.mp3', '.wav', '.mov', '.avi', '.mkv',
  '.db', '.sqlite', '.sqlite3', '.pyc', '.o', '.a',
]);

const EXTENSION_LANGUAGE_MAP: Record<string, SupportedLanguage> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.java': 'java',
  '.json': 'json',
  '.md': 'markdown',
  '.mdx': 'markdown',
  '.yml': 'yaml',
  '.yaml': 'yaml',
};

interface IgnoreRule {
  regex: RegExp;
  negated: boolean;
  directoryOnly: boolean;
}

export function normalizePosixPath(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

export function classifyLanguage(filePath: string): SupportedLanguage {
  const ext = path.extname(filePath).toLowerCase();
  return EXTENSION_LANGUAGE_MAP[ext] ?? 'other';
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

function consumeGlobToken(cleaned: string, index: number): { fragment: string; step: number } {
  const ch = cleaned[index] ?? '';
  if (ch === '*' && cleaned[index + 1] === '*') {
    const hasTrailingSlash = cleaned[index + 2] === '/';
    return { fragment: hasTrailingSlash ? '(?:.*/)?' : '.*', step: hasTrailingSlash ? 3 : 2 };
  }
  if (ch === '*') {
    return { fragment: '[^/]*', step: 1 };
  }
  if (ch === '?') {
    return { fragment: '[^/]', step: 1 };
  }
  return { fragment: escapeRegexLiteral(ch), step: 1 };
}

function globToRegex(pattern: string): RegExp {
  const anchored = pattern.startsWith('/');
  const cleaned = anchored ? pattern.slice(1) : pattern;
  let regexBody = '';
  let index = 0;
  while (index < cleaned.length) {
    const token = consumeGlobToken(cleaned, index);
    regexBody += token.fragment;
    index += token.step;
  }
  const prefix = anchored || cleaned.includes('/') ? '^' : '(?:^|/)';
  return new RegExp(`${prefix}${regexBody}(?:$|/)`);
}

export function parseGitignorePatterns(lines: string[]): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const negated = trimmed.startsWith('!');
    const withoutNeg = negated ? trimmed.slice(1) : trimmed;
    const directoryOnly = withoutNeg.endsWith('/');
    const pattern = directoryOnly ? withoutNeg.slice(0, -1) : withoutNeg;
    if (!pattern) {
      continue;
    }
    rules.push({
      regex: globToRegex(pattern),
      negated,
      directoryOnly,
    });
  }
  return rules;
}

function isIgnoredByRules(
  relativePosixPath: string,
  isDirectory: boolean,
  rules: IgnoreRule[],
): boolean {
  let ignored = false;
  for (const rule of rules) {
    if (rule.directoryOnly && !isDirectory) {
      continue;
    }
    if (rule.regex.test(relativePosixPath)) {
      ignored = !rule.negated;
    }
  }
  return ignored;
}

async function loadGitignoreRules(
  rootPath: string,
  extraPatterns: string[],
): Promise<IgnoreRule[]> {
  const lines: string[] = [];
  try {
    const raw = await fs.readFile(path.join(rootPath, '.gitignore'), 'utf8');
    lines.push(...raw.split(/\r?\n/));
  } catch {
    // No root .gitignore present; continue with default exclusions.
  }
  lines.push(...extraPatterns);
  return parseGitignorePatterns(lines);
}

function isLikelyBinary(buffer: Buffer): boolean {
  const inspectLength = Math.min(buffer.length, 1024);
  for (let i = 0; i < inspectLength; i += 1) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

function computeLineCounts(content: string): {
  linesTotal: number;
  linesCode: number;
  linesBlank: number;
} {
  if (content.length === 0) {
    return { linesTotal: 0, linesCode: 0, linesBlank: 0 };
  }
  const lines = content.split(/\r?\n/);
  let linesBlank = 0;
  for (const line of lines) {
    if (line.trim().length === 0) {
      linesBlank += 1;
    }
  }
  return {
    linesTotal: lines.length,
    linesCode: lines.length - linesBlank,
    linesBlank,
  };
}

function aggregateLanguageStats(files: ScannedFile[]): LanguageStat[] {
  const map = new Map<SupportedLanguage, LanguageStat>();
  for (const file of files) {
    const existing = map.get(file.language);
    if (existing) {
      existing.fileCount += 1;
      existing.totalLines += file.linesTotal;
      existing.codeLines += file.linesCode;
    } else {
      map.set(file.language, {
        language: file.language,
        fileCount: 1,
        totalLines: file.linesTotal,
        codeLines: file.linesCode,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.codeLines - a.codeLines);
}

interface WalkContext {
  rootPath: string;
  maxFileSizeBytes: number;
  includeHidden: boolean;
  rules: IgnoreRule[];
  files: ScannedFile[];
  skippedCount: number;
}

async function processFileEntry(
  absolutePath: string,
  relativePath: string,
  fileName: string,
  ctx: WalkContext,
): Promise<void> {
  const ext = path.extname(fileName).toLowerCase();
  if (DEFAULT_IGNORED_FILES.has(fileName) || BINARY_EXTENSIONS.has(ext)) {
    ctx.skippedCount += 1;
    return;
  }

  const stat = await fs.stat(absolutePath);
  if (stat.size > ctx.maxFileSizeBytes) {
    ctx.skippedCount += 1;
    return;
  }

  const buffer = await fs.readFile(absolutePath);
  if (isLikelyBinary(buffer)) {
    ctx.skippedCount += 1;
    return;
  }

  const content = buffer.toString('utf8');
  const counts = computeLineCounts(content);
  ctx.files.push({
    absolutePath,
    relativePath,
    extension: ext,
    language: classifyLanguage(relativePath),
    sizeBytes: stat.size,
    linesTotal: counts.linesTotal,
    linesCode: counts.linesCode,
    linesBlank: counts.linesBlank,
    content,
  });
}

async function walkDirectory(currentDir: string, ctx: WalkContext): Promise<void> {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const absolutePath = path.join(currentDir, entry.name);
    const relativePath = normalizePosixPath(path.relative(ctx.rootPath, absolutePath));
    const isDir = entry.isDirectory();

    if (!ctx.includeHidden && entry.name.startsWith('.') && entry.name !== '.github') {
      ctx.skippedCount += 1;
      continue;
    }
    if (isDir && DEFAULT_IGNORED_DIRS.has(entry.name)) {
      ctx.skippedCount += 1;
      continue;
    }
    if (isIgnoredByRules(relativePath, isDir, ctx.rules)) {
      ctx.skippedCount += 1;
      continue;
    }

    if (isDir) {
      await walkDirectory(absolutePath, ctx);
    } else if (entry.isFile()) {
      await processFileEntry(absolutePath, relativePath, entry.name, ctx);
    }
  }
}

export async function scanRepository(options: ScanOptions): Promise<ScanResult> {
  const rootPath = path.resolve(options.rootPath);
  const rules = await loadGitignoreRules(rootPath, options.extraIgnorePatterns ?? []);

  const ctx: WalkContext = {
    rootPath,
    maxFileSizeBytes: options.maxFileSizeBytes ?? DEFAULT_MAX_FILE_BYTES,
    includeHidden: options.includeHidden ?? false,
    rules,
    files: [],
    skippedCount: 0,
  };

  await walkDirectory(rootPath, ctx);

  const languages = aggregateLanguageStats(ctx.files);
  const totalLines = ctx.files.reduce((sum, f) => sum + f.linesTotal, 0);
  const totalCodeLines = ctx.files.reduce((sum, f) => sum + f.linesCode, 0);

  return {
    rootPath,
    files: ctx.files,
    skippedCount: ctx.skippedCount,
    languages,
    totalFiles: ctx.files.length,
    totalLines,
    totalCodeLines,
  };
}
