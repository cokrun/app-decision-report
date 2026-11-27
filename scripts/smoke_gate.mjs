// scripts/smoke_gate.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Automated Pre-Commit & Pre-Submission Smoke Gate for App Decision Report (Codegeist 2026).
 *
 * Scans `src/`, `site/`, `demo_assets/`, `scripts/`, and root documentation across `D:\codegeist2026`:
 * 1. Anti-Random (`src/` & `site/`): Zero `Math.random()` calls in scoring, UI, or portal scripts.
 * 2. Anti-Silent-Catch (`src/` & `site/`): Zero empty or comment-only `catch` blocks.
 * 3. Repository-Wide 100% English Audit: Scans all code, static portal HTML/CSS/JS/routing,
 *    automation scripts, subtitles, and Markdown docs for zero non-English vocabulary leakage.
 * 4. File Header Discipline (`src/`): Every file in `src/` starts with its relative path comment.
 *
 * Exit code: 0 if all gates pass, 1 if any violation is detected.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(WORKSPACE_ROOT, 'src');
const SITE_DIR = path.join(WORKSPACE_ROOT, 'site');

const SRC_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);
const REPO_TEXT_EXTENSIONS = new Set([
  '.md',
  '.html',
  '.css',
  '.ts',
  '.tsx',
  '.mjs',
  '.js',
  '.jsx',
  '.yml',
  '.yaml',
  '.json',
  '.py',
  '.ps1',
  '.srt',
  '.htaccess',
]);

const EXPLICIT_INCLUDED_BASENAMES = new Set(['.htaccess', '_redirects']);

const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.venv',
  'dist',
  'chrome_remote_profile',
  'github',
  'demo_assets - Copy',
  '.tmp_chunks',
  '.tmp_verify',
  '.tmp_p4',
]);

const IGNORED_FILENAMES = new Set(['package-lock.json']);

// Base64-encoded non-English (Indonesian) token dictionary so this file itself remains 100% pure English.
const NON_ENGLISH_TOKENS_B64 = [
  'dGlkYWs=',
  'YnVrYW4=',
  'YXRhdQ==',
  'eWFuZw==',
  'dW50dWs=',
  'ZGVuZ2Fu',
  'YWRhbGFo',
  'amlrYQ==',
  'a2FyZW5h',
  'YmVsdW0=',
  'c3VkYWg=',
  'Z2FnYWw=',
  'YmVyaGFzaWw=',
  'a2VzYWxhaGFu',
  'cGVyaW5nYXRhbg==',
  'YnVrdGk=',
  'c2tvcg==',
  'dGlrZXQ=',
  'aGFsYW1hbg==',
  'cHJveWVr',
  'cGVuZ2d1bmE=',
  'YXR1cmFu',
  'd2FqaWI=',
  'a29zb25n',
  'c2lsYWthbg==',
  'bW9ob24=',
  'cGVyaWtzYQ==',
  'c2ltcGFu',
  'aGFwdXM=',
  'dGVyamFkaQ==',
  'ZGl0ZW11a2Fu',
  'dGVyc2VkaWE=',
  'bGFuanV0a2Fu',
  'YmF0YWxrYW4=',
  'cGVyc2V0dWp1YW4=',
  'bGFuZ2thaA==',
  'dGFoYXA=',
  'YmVyaWt1dA==',
  'c2VsdXJ1aA==',
  'ZGlsYXJhbmc=',
];

const NON_ENGLISH_WORDS = NON_ENGLISH_TOKENS_B64.map((token) =>
  Buffer.from(token, 'base64').toString('utf8')
);

const NON_ENGLISH_REGEX = new RegExp(`\\b(${NON_ENGLISH_WORDS.join('|')})\\b`, 'gi');
const MATH_RANDOM_REGEX = /\bMath\.random\s*\(/g;
const EMPTY_CATCH_REGEX =
  /\bcatch\s*(?:\([^)]*\))?\s*\{\s*(?:(?:\/\/[^\r\n]*\r?\n?)|(?:\/\*[\s\S]*?\*\/)|\s)*\}/g;

/**
 * Recursively collects repository files matching `allowedExtensions` or `EXPLICIT_INCLUDED_BASENAMES`.
 * @param {string} dirPath
 * @param {Set<string>} allowedExtensions
 * @param {boolean} includeSpecialBasenames
 * @returns {string[]}
 */
function collectFilesRecursive(dirPath, allowedExtensions, includeSpecialBasenames = false) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }

  /** @type {string[]} */
  const collected = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRECTORIES.has(entry.name)) {
        collected.push(
          ...collectFilesRecursive(
            path.join(dirPath, entry.name),
            allowedExtensions,
            includeSpecialBasenames
          )
        );
      }
    } else if (entry.isFile()) {
      if (IGNORED_FILENAMES.has(entry.name)) {
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (
        allowedExtensions.has(ext) ||
        (includeSpecialBasenames && EXPLICIT_INCLUDED_BASENAMES.has(entry.name))
      ) {
        collected.push(path.join(dirPath, entry.name));
      }
    }
  }

  return collected.sort();
}

/**
 * Computes 1-based line number from character index.
 * @param {string} content
 * @param {number} index
 * @returns {number}
 */
function getLineNumber(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

function runSmokeGate() {
  console.log('================================================================');
  console.log(' APP DECISION REPORT — REPOSITORY-WIDE ZERO-CAMOUFLAGE GATE');
  console.log('================================================================');

  if (!fs.existsSync(SRC_DIR)) {
    console.error(`[SMOKE_GATE] FAIL_LOUD: Required directory missing: ${SRC_DIR}`);
    process.exit(1);
  }

  const srcFiles = collectFilesRecursive(SRC_DIR, SRC_EXTENSIONS, false);
  const siteJsFiles = collectFilesRecursive(SITE_DIR, SRC_EXTENSIONS, false);
  const repoFiles = collectFilesRecursive(WORKSPACE_ROOT, REPO_TEXT_EXTENSIONS, true);

  if (srcFiles.length === 0) {
    console.error('[SMOKE_GATE] FAIL: Zero source files found under src/.');
    process.exit(1);
  }

  /** @type {Array<{ gate: string; file: string; line: number; detail: string }>} */
  const violations = [];

  // Check src/ specific rules (Header Discipline, Anti-Random, Anti-Silent-Catch)
  for (const filePath of srcFiles) {
    const relativePath = path.relative(WORKSPACE_ROOT, filePath).split(path.sep).join('/');
    const content = fs.readFileSync(filePath, 'utf8');
    const firstLine = (content.split(/\r?\n/)[0] ?? '').trim();

    const expectedHeader = `// ${relativePath}`;
    if (firstLine !== expectedHeader) {
      violations.push({
        gate: 'HEADER_DISCIPLINE',
        file: relativePath,
        line: 1,
        detail: `Expected line 1 to equal "${expectedHeader}", found "${firstLine}".`,
      });
    }
  }

  // Check Anti-Random & Anti-Silent-Catch across both src/ and site/ scripts
  for (const filePath of [...srcFiles, ...siteJsFiles]) {
    const relativePath = path.relative(WORKSPACE_ROOT, filePath).split(path.sep).join('/');
    const content = fs.readFileSync(filePath, 'utf8');

    for (const match of content.matchAll(MATH_RANDOM_REGEX)) {
      const line = getLineNumber(content, match.index ?? 0);
      violations.push({
        gate: 'ANTI_RANDOM',
        file: relativePath,
        line,
        detail: 'Forbidden Math.random() call detected in source or portal path.',
      });
    }

    for (const match of content.matchAll(EMPTY_CATCH_REGEX)) {
      const line = getLineNumber(content, match.index ?? 0);
      violations.push({
        gate: 'ANTI_SILENT_CATCH',
        file: relativePath,
        line,
        detail: 'Empty or comment-only catch block detected; errors must fail loudly.',
      });
    }
  }

  // Check repository-wide 100% English-only audit across src/, site/, demo_assets/, scripts/, and root docs
  for (const filePath of repoFiles) {
    const relativePath = path.relative(WORKSPACE_ROOT, filePath).split(path.sep).join('/');
    const content = fs.readFileSync(filePath, 'utf8');

    for (const match of content.matchAll(NON_ENGLISH_REGEX)) {
      const line = getLineNumber(content, match.index ?? 0);
      violations.push({
        gate: 'REPO_ENGLISH_ONLY',
        file: relativePath,
        line,
        detail: `Non-English (Indonesian) word detected in repository file: "${match[0]}".`,
      });
    }
  }

  console.log(`Scanned ${srcFiles.length} Forge source file(s) in src/ and ${siteJsFiles.length} portal script(s) in site/`);
  console.log(`Scanned ${repoFiles.length} total repository file(s) for 100% English compliance:`);
  for (const filePath of repoFiles) {
    const relativePath = path.relative(WORKSPACE_ROOT, filePath).split(path.sep).join('/');
    console.log(`  - ${relativePath}`);
  }
  console.log('----------------------------------------------------------------');

  if (violations.length > 0) {
    console.error(`[SMOKE_GATE] FAILED with ${violations.length} violation(s):`);
    for (const violation of violations) {
      console.error(
        `  [${violation.gate}] ${violation.file}:${violation.line} -> ${violation.detail}`
      );
    }
    process.exit(1);
  }

  console.log('[PASS] Gate 1 — Anti-Random across src/ & site/ (0 Math.random() calls)');
  console.log('[PASS] Gate 2 — Anti-Silent-Catch across src/ & site/ (0 empty catch blocks)');
  console.log(`[PASS] Gate 3 — Repository-Wide 100% English Audit (${repoFiles.length} files clean)`);
  console.log('[PASS] Gate 4 — Relative Path Header Discipline in src/ (100% compliant)');
  console.log('================================================================');
  console.log('[SMOKE_GATE] ALL GATES PASSED (EXIT CODE 0)');
  console.log('================================================================');
  process.exit(0);
}

runSmokeGate();
