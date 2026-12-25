#!/usr/bin/env node
/**
 * This repository is public. Fails when a file holds a secret, someone's address, a private web address, a list we may
 * not publish, or the name of an earlier project: npm run check:public
 *
 * Words that must not be written here either, such as people's names, go in PUBLIC_CHECK_WORDS (comma separated; a
 * GitHub secret in CI). They are matched whole, in any case, and are never printed.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** SHA-256 of former names, in lower case with spaces, dots and hyphens removed, so they are not published by this file. */
const FORMER = new Set(['f90677f75bea69d5ea60d6430597fe03c95c31764b516479357cdef6907d4657']);
const LOCAL = String.raw`(?:localhost|127\.0\.0\.1|\[::1\]|postgres|host|ep-[a-z-]+\.example\.test|[\w.-]+\.(?:invalid|test|example))`;

const RULES = [
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['an API key', /\b(?:sk-(?:ant-|proj-|or-|lf-)?[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|xox[abprs]-[\w-]{10,}|npm_\w{30,}|n(?:pg|api|[as]k_live|t_live)_\w{10,}|sb_secret_[\w-]{20,}|sbp_\w{20,}|vc[a-z]_\w{20,}|vercel_blob_rw_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}|re_\w{8,}_\w{16,}|GOCSPX-[\w-]{20,}|sntr[ysu]+_\w{20,}|lin_api_\w{20,})/],
  ['a payment key', /\brzp_live_[A-Za-z0-9]{14}\b|\brzp_test_(?!placeholder|x+\b|test\b)[A-Za-z0-9]{14}\b/],
  ['a signed token', /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{10,}/],
  ['a database address with a password', new RegExp(String.raw`\bpostgres(?:ql)?://[^\s:/@"'<>]+:[^\s@"'<>]+@(?!${LOCAL}(?:[:/?"'\s]|$))`, 'i')],
  ['a monitoring address', /https:\/\/[0-9a-f]{32}@[\w.-]*sentry\.io/i],
  ['a private web address', /\b(?:[\w-]+\.)*(?:notion\.(?:so|site)|neon\.tech|[a-z]{20}(?:\.storage)?\.supabase\.co|[0-9a-f]{32}(?:\.\w+)?\.r2\.cloudflarestorage\.com|netlify\.app)\b|\b(?:ep|br)-[a-z]+-[a-z]+-[a-z0-9]{8}\b|\b(?:docs|drive)\.google\.com\/\w+|\bclaude\.ai\/code\/session|\bhooks\.slack\.com\//i],
  ['a private network address', /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/],
  ['a folder on someone’s computer', /(?:^|[\s"'`(=])\/(?:home|Users|root)\/[\w.-]+/],
];
const HOST = /@((?:[a-z\d-]+\.)+[a-z]{2,})\b/gi;
/** Reserved for examples, and GitHub's no-reply address. */
const EMAIL_OK = /(?:^|\.)(?:example\.(?:com|org|net|io|test)|example|test|invalid|localhost)$|^users\.noreply\.github\.com$/i;
const FILES = [
  ['a file that holds secrets', /(?:^|\/)(?:\.env(?!\.example$)[^/]*|\.mcp\.json.*|[^/]+\.(?:pem|key|p12))$/],
  ['a private company list', /(?:^|\/)(?:symbol-master|company-list)[^/]*\.json$/],
  ['an agent’s own folder', /(?:^|\/)(?:\.agents|\.claude|skills-lock\.json)(?:\/|$)/],
];
const seen = new Map();
const isFormer = (word) => seen.get(word) ?? seen.set(word, FORMER.has(createHash('sha256').update(word).digest('hex'))).get(word);
const former = (line) => { const words = line.toLowerCase().match(/[a-z]+/g) ?? []; return words.some((w, i) => isFormer(w) || isFormer(w + (words[i + 1] ?? ''))); };

/**
 * What is wrong with one file, as [line number, what]. The text itself is never returned.
 * @param {string} path @param {string} text @param {string[]} [words] @returns {[number, string][]}
 */
export function problemsIn(path, text, words = []) {
  /** @type {[number, string][]} */
  const found = FILES.filter(([, name]) => name.test(path)).map(([what]) => [0, what]);
  // A few company codes are examples. Hundreds are an exchange's list.
  if (new Set(text.match(/\bIN[EF][A-Z0-9]{8}\d\b/g)).size > 50) found.push([0, 'a list of Indian securities']);
  const listed = words.length > 0 ? new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '\\$&')).join('|')})(?![\p{L}\p{N}])`, 'iu') : null;
  text.split('\n').forEach((line, i) => {
    for (const [what, pattern] of RULES) if (pattern.test(line)) found.push([i + 1, what]);
    for (const { 1: host, index } of line.matchAll(HOST)) {
      // Looks only just before the "@": some recorded filings are one line of several megabytes. "https://user:password@host" is not an email.
      const before = line.slice(Math.max(0, index - 80), index);
      if (/[\w.+%-]$/.test(before) && !/:\/\/[^\s/@]*$/.test(before) && !EMAIL_OK.test(host)) found.push([i + 1, 'an email address']);
    }
    if (listed?.test(line)) found.push([i + 1, 'a word from PUBLIC_CHECK_WORDS']);
    if (former(line)) found.push([i + 1, 'a former project name']);
  });
  return found;
}

function main() {
  // Everything git would publish: tracked files, and new ones that are not ignored.
  const git = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const paths = [...new Set((git.stdout ?? '').split('\0').filter(Boolean))];
  if (git.status !== 0 || paths.length === 0) throw new Error('git could not list the files, so nothing was checked.');
  const words = (process.env.PUBLIC_CHECK_WORDS ?? '').split(',').map((w) => w.trim()).filter((w) => w.length > 2);
  let count = 0, checked = 0;
  for (const path of paths) {
    let bytes;
    try { bytes = readFileSync(path); } catch (error) { if (error.code === 'ENOENT') continue; throw error; } // deleted, not yet committed
    checked += 1;
    for (const [line, what] of problemsIn(path, bytes.toString('utf8'), words)) { count += 1; console.error(`${path}${line ? `:${line}` : ''}  ${what}`); }
  }
  if (count > 0) { console.error(`\n${count} thing${count === 1 ? '' : 's'} must not be public.`); process.exit(1); }
  console.log(`${checked} files checked${words.length ? `, with ${words.length} private words` : ''}. Nothing private found.`);
}
if (process.argv[1]?.endsWith('check-public.mjs')) main();
