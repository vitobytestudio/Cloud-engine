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

assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'HTML must not contain inline scripts');
assert.doesNotMatch(html, /\sstyle\s*=/i, 'HTML must not contain inline styles');
assert.doesNotMatch(js, /\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(/, 'the concept must not call external or application APIs');
assert.match(html, /بيانات تجريبية|Sample data|Données fictives/, 'the UI warns that its data is fictional');
assert.match(html, /value="30"[\s\S]*value="90"[\s\S]*value="365"/, 'subscription durations exist only as sample values');
assert.match(html, /لا يفعّل اشتراكاً|will not activate|ne crée aucun abonnement/, 'activation is clearly marked as non-production');
assert.match(css, /font-family:\s*var\(--heading\)/, 'heading font is explicitly set');
assert.equal((css.match(/font-family:\s*var\(--heading\)/g) || []).length, 1, 'Reem Kufi is used only by the h1/h2/h3 rule');
assert.match(css, /h1,h2,h3\{[^}]*font-family:var\(--heading\)/, 'only semantic headings use Reem Kufi');
assert.match(headers, /Content-Security-Policy:[^\n]*script-src 'self'[^\n]*style-src 'self'/, 'static review app has a restrictive CSP');
assert.doesNotMatch(headers, /unsafe-inline|unsafe-eval/i, 'CSP does not permit inline code');
assert.match(headers, /X-Frame-Options: DENY/, 'the interface cannot be framed');
assert.match(wrangler, /name\s*=\s*"platform-admin-review-0c157bc6"/, 'the Worker has a dedicated non-customer review name');
assert.match(wrangler, /directory\s*=\s*"\.\/site"/, 'only the site directory is deployed');

const translationKeys = new Set([
  ...[...html.matchAll(/data-i18n(?:-placeholder|-aria-label)?="([^"]+)"/g)].map(match => match[1])
]);
for (const locale of ['ar', 'en', 'fr']) {
  const block = js.match(new RegExp(`${locale}: \\{([\\s\\S]*?)\\n    \\}`, 'm'))?.[1];
  assert.ok(block, `translation dictionary exists for ${locale}`);
  const defined = new Set([...block.matchAll(/([A-Za-z][A-Za-z0-9]*):/g)].map(match => match[1]));
  assert.deepEqual([...translationKeys].filter(key => !defined.has(key)), [], `all interface keys are translated in ${locale}`);
}

const assetRefs = [
  ...[...html.matchAll(/(?:src|href)="(?!https?:|#|data:)([^"?]+)"/g)].map(match => match[1]),
  ...[...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(match => match[1])
].filter(ref => !ref.startsWith('/') && !ref.startsWith('#'));
for (const ref of new Set(assetRefs)) await access(path.join(site, ref));
for (const font of [
  'ibm-plex-arabic-400.woff2', 'ibm-plex-arabic-600.woff2',
  'ibm-plex-latin-400.woff2', 'ibm-plex-latin-600.woff2',
  'reem-kufi-arabic-400-normal.woff2', 'reem-kufi-arabic-600-normal.woff2',
  'reem-kufi-latin-400-normal.woff2', 'reem-kufi-latin-600-normal.woff2',
  'reem-kufi-latin-ext-400-normal.woff2', 'reem-kufi-latin-ext-600-normal.woff2'
]) await access(path.join(site, 'assets/fonts', font));

console.log(`Platform UI concept checks passed: ${translationKeys.size} localized labels × 3 locales, local assets, restrictive headers, no API calls or inline code.`);
