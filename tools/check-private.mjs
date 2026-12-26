// Last step of the build: stop if the site about to be deployed holds anything private.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const contact = existsSync('.sec_contact') ? readFileSync('.sec_contact', 'utf8').trim() : '';
const banned = [
  ['an email address', /[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/i],
  ['a home folder path', /(\/Users\/|\/home\/|C:\\Users\\)[\w.-]+/],
  [
    'a private key or token',
    /-----BEGIN [A-Z ]*PRIVATE KEY|\b(ghp|gho|github_pat|sk|AKIA)[-_A-Za-z0-9]{20,}/,
  ],
];
const exact = [contact, homedir(), `${userInfo().username}@`].filter((s) => s.length > 5);

const problems = [];
for (const f of files) {
  const path = join(f.parentPath, f.name);
  if (/\.map$|^\.(?!well-known)/.test(f.name))
    problems.push(`${path}: this kind of file should not be deployed`);
  const text = readFileSync(path, 'utf8');
  for (const [what, pattern] of banned) if (pattern.test(text)) problems.push(`${path}: contains ${what}`);
  if (exact.some((s) => text.includes(s))) problems.push(`${path}: contains a detail from this computer`);
}
if (problems.length) {
  console.error('Not safe to deploy:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`Privacy check passed: ${files.length} files`);
