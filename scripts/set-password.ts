// Usage: npm run set-password -- "new password"
// Stores only the SHA-256 of the password in data/config.json (login.passwordSha256).
// The simple login is a gate, not access control: the job data itself is published.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const password = process.argv[2];
if (!password) {
  console.error('Usage: npm run set-password -- "new password"');
  process.exit(1);
}
const path = 'data/config.json';
const config = JSON.parse(readFileSync(path, 'utf8'));
config.login = { username: config.login?.username ?? 'lisinda', passwordSha256: createHash('sha256').update(password, 'utf8').digest('hex') };
writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
console.log(`Updated the password for "${config.login.username}" in ${path}. Commit it to redeploy.`);
