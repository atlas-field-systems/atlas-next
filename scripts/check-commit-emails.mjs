// Fails when a commit in a range has an author or committer email that is not a GitHub noreply address
// (AGENTS.md: never include personal emails in commits). Merge commits are skipped: GitHub writes them
// on a web merge with the merger's account email, which only GitHub's email privacy setting controls. Usage: node scripts/check-commit-emails.mjs <base>..<head>
import { execFileSync, spawnSync } from 'node:child_process';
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
  const [base, head] = range.split('..');
  // A push that creates the branch sends an all-zero base, and a force push sends a base the clone no longer has.
  // Then only the pushed head can be checked.
  const known = /[^0]/.test(base) && spawnSync('git', ['cat-file', '-e', base + '^{commit}']).status === 0;
  if (!known) console.error('Base ' + base + ' is not in this clone; checking only ' + head);
  const args = known ? [range] : ['-1', head];
  const problems = emailProblems(execFileSync('git', ['log', '--no-merges', '--format=%H%x09%ae%x09%ce', ...args], { encoding: 'utf8' }));
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
}
