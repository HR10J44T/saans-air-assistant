#!/usr/bin/env node
/**
 * Dependency-free static checks run locally and in CI:
 *  1. Syntax check of every JavaScript file (node --check).
 *  2. Project lint rules: no stray console.log in server code, no innerHTML/eval in the
 *     browser code, no unexplained TODO/FIXME, no trailing whitespace, final newline.
 *  3. Secret scan: fail if anything that looks like a Google API key or private key is committed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const IGNORED_DIRS = new Set(['node_modules', '.git', 'coverage', 'dist']);
const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.json',
  '.css',
  '.html',
  '.md',
  '.yml',
  '.yaml',
  '.svg',
  '.example',
]);

/**
 * All files under `dir`, skipping ignored directories.
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (IGNORED_DIRS.has(name)) return [];
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(root);
/** @type {string[]} */
const problems = [];
/**
 * @param {string} file
 * @param {number} line
 * @param {string} message
 */
const report = (file, line, message) =>
  problems.push(`${relative(root, file)}:${line}  ${message}`);

/** @type {{ test: RegExp, applies: (file: string) => boolean, message: string }[]} */
const RULES = [
  {
    test: /\bconsole\.log\(/,
    applies: (f) => f.includes(`${join('src', '')}`) || f.endsWith('server.js'),
    message: 'use the structured logger instead of console.log',
  },
  {
    test: /\.innerHTML\s*=|\binsertAdjacentHTML\(|\beval\(|new Function\(/,
    applies: (f) => f.includes(join('public', '')),
    message: 'unsafe DOM/eval API (XSS risk)',
  },
  {
    test: /\b(TODO|FIXME|XXX)\b/,
    applies: (f) => !f.endsWith('check.mjs'),
    message: 'unresolved TODO/FIXME marker',
  },
  {
    test: /AIza[0-9A-Za-z_-]{35}/,
    applies: () => true,
    message: 'possible Google API key committed',
  },
  {
    test: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    applies: (f) => !f.endsWith('check.mjs'),
    message: 'private key committed',
  },
];

for (const file of files) {
  const ext = extname(file) || (file.endsWith('.env.example') ? '.example' : '');
  if (!TEXT_EXTENSIONS.has(ext)) continue;
  const text = readFileSync(file, 'utf8');
  if (text.length > 0 && !text.endsWith('\n')) {
    report(file, text.split('\n').length, 'missing final newline');
  }

  text.split('\n').forEach((line, i) => {
    if (/[ \t]+$/.test(line)) report(file, i + 1, 'trailing whitespace');
    for (const rule of RULES) {
      if (rule.applies(file) && rule.test.test(line)) report(file, i + 1, rule.message);
    }
  });

  if (ext === '.js' || ext === '.mjs') {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
      const stderr = /** @type {{ stderr?: Buffer }} */ (err).stderr?.toString();
      report(file, 0, `syntax error\n${stderr ?? String(err)}`);
    }
  }
  if (ext === '.json') {
    try {
      JSON.parse(text);
    } catch (err) {
      report(file, 0, `invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

if (problems.length > 0) {
  process.stderr.write(`Static checks failed (${problems.length}):\n${problems.join('\n')}\n`);
  process.exit(1);
}
process.stdout.write(`Static checks passed for ${files.length} files.\n`);
