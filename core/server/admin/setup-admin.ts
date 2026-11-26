import { readFileSync } from 'node:fs';
import { Accounts } from './accounts.ts';

const [, , dataDir, username] = process.argv;
if (!dataDir || !username) throw new Error('Usage: node core/server/admin/setup-admin.ts DATA_DIR USERNAME (password on stdin)');
const password = readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (!password) throw new Error('Password required');
const accounts = new Accounts(dataDir);
try {
  if (!await accounts.setup(username, password)) throw new Error('Accounts already configured');
} finally {
  accounts.close();
}
