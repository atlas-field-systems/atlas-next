// Fails when a commit in a range has an author or committer email that is not a GitHub noreply address
// (AGENTS.md: never include personal emails in commits). Usage: node scripts/check-commit-emails.mjs <base>..<head>
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const allowed = address => /@users\.noreply\.github\.com$/.test(address) || address === 'noreply@github.com';

export function emailProblems(log) {
  return log.split('\n').filter(Boolean).flatMap(line => {
    const [sha, authorEmail, committerEmail] = line.split('\t');
    return [['author', authorEmail], ['committer', committerEmail]]
      .filter(([, address]) => !allowed(address))
      .map(([role, address]) => sha.slice(0, 7) + ' has ' + role + ' email ' + address
        + '; use the GitHub noreply address (turn on "Keep my email addresses private" in GitHub email settings)');
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const range = process.argv[2];
  if (!range) throw new Error('Usage: node scripts/check-commit-emails.mjs <base>..<head>');
  const problems = emailProblems(execFileSync('git', ['log', '--format=%H%x09%ae%x09%ce', range], { encoding: 'utf8' }));
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
}
