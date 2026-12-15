import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStandaloneServer} from '../lib/standalone-server.js';
import {ADMIN_ROUTE} from '../lib/admin-route.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = path.join(root, 'web');

test('committed build output uses deterministic single-chunk asset names', () => {
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  assert.match(html, /<script type="module"[^>]*src="\/assets\/app\.js"/);
  assert.match(html, /<link[^>]*rel="stylesheet"[^>]*href="\/assets\/app\.css"/);
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
    assert.equal(script[1].trim(), '', 'no inline executable code under the strict CSP');
  }
  assert.doesNotMatch(html, /https?:\/\//, 'no external asset URLs');
  assert.doesNotMatch(html, /__ModuleLoader__/, 'the DSH module loader is gone');
  assert.deepEqual(fs.readdirSync(path.join(web, 'assets')).sort(), ['app.css', 'app.js']);
  for (const file of ['index.html', 'logo.svg', 'assets/app.js', 'assets/app.css']) {
    assert.ok(fs.existsSync(path.join(web, file)), file);
  }
});

test('the management server allowlist serves every referenced asset', async t => {
  const manager = {
    baseUrl: 'http://127.0.0.1:38650',
    paths: {root: path.join(root, '.test-data'), logs: path.join(root, '.test-data', 'backend.log')},
    status: () => ({managed: true, phase: 'ready', message: 'Ready', baseUrl: 'http://127.0.0.1:38650'}),
    async start() { return this.status(); },
    async stop() {},
  };
  const adminRoute = {path: ADMIN_ROUTE, async fetch() { return Response.json({ok: true}); }};
  const app = createStandaloneServer({manager, secret: 'f'.repeat(48), webPort: 0, adminRoute});
  let address;
  try { address = await app.listen(); } catch (error) { await app.close(); throw error; }
  t.after(async () => { await app.close(); });
  const url = address.url.replace(/\/$/, '');
  async function head(route, type) {
    const response = await fetch(url + route, {redirect: 'manual'});
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get('content-type'), type);
    await response.arrayBuffer();
  }
  await head('/', /text\/html/);
  await head('/assets/app.js', /javascript/);
  await head('/assets/app.css', /text\/css/);
  await head('/logo.svg', /image\/svg\+xml/);
  const session = await fetch(url + '/api/session');
  assert.deepEqual(await session.json(), {authenticated: false});
  const missing = await fetch(url + '/assets/app.js.map');
  assert.equal(missing.status, 404, 'sourcemaps are not published');
  await missing.arrayBuffer();
});

test('the browser bundle carries the admin envelope without DSH plugin traces', () => {
  const bundle = fs.readFileSync(path.join(web, 'assets', 'app.js'), 'utf8');
  assert.match(bundle, /chatgpt2api-native\/manage/, 'admin calls go through the single envelope route');
  assert.match(bundle, /Access Token/, 'the account import surface survived the rewrite');
  assert.doesNotMatch(bundle, /__ModuleLoader__|slots\.inject/, 'no DSH module loader or slot registration');
});