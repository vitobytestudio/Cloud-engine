import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site');
const html = await readFile(path.join(site, 'index.html'), 'utf8');
const css = await readFile(path.join(site, 'styles.css'), 'utf8');
const js = await readFile(path.join(site, 'app.js'), 'utf8');
const headers = await readFile(path.join(site, '_headers'), 'utf8');
const wrangler = await readFile(path.join(root, 'wrangler.toml'), 'utf8');

assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'HTML has no inline scripts');
assert.doesNotMatch(html, /\sstyle\s*=/i, 'HTML has no inline styles');
assert.match(js, /request\('\/api\/admin\/session'\)/, 'the UI restores an authenticated backend session');
assert.match(js, /\/api\/admin\/stores/, 'store records come from the protected backend API');
assert.match(js, /ar-DZ-u-nu-latn/, 'Arabic locale formatting uses Latin digits');
assert.doesNotMatch(`${html}\n${js}\n${css}`, /[٠-٩۰-۹]/u, 'the interface contains no Arabic-Indic or Eastern Arabic digits');
assert.match(html, /id="loginForm"[\s\S]*id="createStoreForm"/, 'secure sign-in and store onboarding forms are present');
assert.match(html, /name="totp"[\s\S]*pattern="\[0-9\]\{6\}"/, 'MFA input accepts six Latin digits only');
assert.match(headers, /Content-Security-Policy:[^\n]*script-src 'self'[^\n]*connect-src 'self'/, 'CSP restricts scripts and API connections to the same origin');
assert.doesNotMatch(headers, /unsafe-inline|unsafe-eval/i, 'CSP does not permit inline code');
assert.match(headers, /X-Frame-Options: DENY/, 'the interface cannot be framed');
assert.match(wrangler, /name\s*=\s*"platform-admin-review-0c157bc6"/, 'the review site uses its isolated Worker');
assert.match(wrangler, /directory\s*=\s*"\.\/site"/, 'only the site directory is deployed');

const keys = new Set([...html.matchAll(/data-t(?:-placeholder)?="([^"]+)"/g)].map(match => match[1]));
for (const locale of ['ar', 'en', 'fr']) {
  const block = js.match(new RegExp(`${locale}: \\{([\\s\\S]*?)\\n    \\}`, 'm'))?.[1];
  assert.ok(block, `translation dictionary exists for ${locale}`);
  const defined = new Set([...block.matchAll(/([A-Za-z][A-Za-z0-9]*):/g)].map(match => match[1]));
  assert.deepEqual([...keys].filter(key => !defined.has(key)), [], `all static UI labels exist in ${locale}`);
}

for (const font of [
  'ibm-plex-arabic-400.woff2', 'ibm-plex-arabic-600.woff2',
  'ibm-plex-latin-400.woff2', 'ibm-plex-latin-600.woff2',
  'reem-kufi-arabic-400-normal.woff2', 'reem-kufi-arabic-600-normal.woff2',
  'reem-kufi-latin-400-normal.woff2', 'reem-kufi-latin-600-normal.woff2',
  'reem-kufi-latin-ext-400-normal.woff2', 'reem-kufi-latin-ext-600-normal.woff2'
]) await access(path.join(site, 'assets/fonts', font));

console.log(`Platform UI checks passed: ${keys.size} labels in 3 locales, secure API wiring, local fonts, and Latin digits only.`);
