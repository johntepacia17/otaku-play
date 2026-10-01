/**
 * Sets the dashboard login in the root .env file.
 *   npm run admin:set -- you@example.com            (generates a random password and prints it)
 *   npm run admin:set -- you@example.com "my-pass"  (uses the password you give)
 */
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const [email, passwordArg] = process.argv.slice(2);
if (!email?.includes('@')) {
  console.error('Usage: npm run admin:set -- <email> [password]');
  process.exit(1);
}

const password = passwordArg ?? randomBytes(9).toString('base64url');
const hash = bcrypt.hashSync(password, 12);

const path = new URL('../.env', import.meta.url);
const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n') : [];

function upsert(key: string, value: string) {
  const line = `${key}='${value}'`;
  const i = lines.findIndex((l) => l.startsWith(`${key}=`));
  if (i === -1) lines.push(line);
  else lines[i] = line;
}

upsert('ADMIN_EMAIL', email);
upsert('ADMIN_PASSWORD_HASH', hash);
writeFileSync(path, lines.join('\n').replace(/\n*$/, '\n'));

console.log(`Dashboard login updated for ${email}.`);
if (!passwordArg) console.log(`Generated password: ${password}`);
