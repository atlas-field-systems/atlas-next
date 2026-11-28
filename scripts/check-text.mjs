// Fails when a tracked file holds an em dash or a personal email address (AGENTS.md rules).
// GitHub noreply addresses are allowed: commits use one on purpose.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Built at runtime so this file passes its own check.
const emDash = String.fromCharCode(0x2014);
const email = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?![\w-])/gi;
const allowed = address => /(^|\+|\.)noreply@|@users\.noreply\.github\.com$/.test(address);

export function textProblems(name, text) {
  return text.split('\n').flatMap((line, index) => [
    ...line.includes(emDash) ? [name + ':' + (index + 1) + ' has an em dash; use a comma, colon or new sentence'] : [],
    ...[...line.matchAll(email)].map(match => match[0]).filter(address => !allowed(address))
      .map(address => name + ':' + (index + 1) + ' has an email address; refer to "the owner" instead')
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0')
    .filter(name => name && name !== 'package-lock.json');
  const problems = files.flatMap(name => {
    try {
      const bytes = readFileSync(name);
      return bytes.includes(0) ? [] : textProblems(name, bytes.toString('utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  });
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
}
