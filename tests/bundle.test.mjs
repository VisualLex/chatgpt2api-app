import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

test('standalone package launches local management without a plugin manifest', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'chatgpt2api-app');
  assert.equal(pkg.version, '0.6.2');
  assert.equal(pkg.dsh, undefined);
  assert.equal(pkg.scripts.start, 'node scripts/launch.mjs');
  assert.ok(!pkg.files.includes('cordis.patch.yml'));
  assert.equal(pkg.main, './lib/index.js');
  assert.ok(fs.existsSync(path.join(root, pkg.main)));
  for (const file of ['start.sh', 'start-windows.bat']) {
    assert.ok(pkg.files.includes(file));
    assert.ok(fs.existsSync(path.join(root, file)));
  }
  assert.ok(pkg.files.includes('web'));
});

test('the DSH plugin panel form is fully removed', () => {
  for (const file of [
    path.join(root, 'lib', 'client.js'),
    path.join(root, 'lib', 'cordis-service.js'),
    path.join(root, 'lib', 'provider.js'),
    path.join(root, 'src', 'client'),
  ]) {
    assert.ok(!fs.existsSync(file), file);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./client'], undefined);
  assert.equal(pkg.exports['./provider'], undefined);
  const bundle = fs.readFileSync(path.join(root, 'web', 'assets', 'app.js'), 'utf8');
  assert.doesNotMatch(bundle, /__ModuleLoader__/);
});

test('package contains cross-platform bootstrap and no standalone Docker dependency', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(fs.existsSync(path.join(root, 'lib', 'platform-backend.js')));
  assert.ok(fs.existsSync(path.join(root, 'lib', 'archive.js')));
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'lib', 'index.js'), 'utf8'), /AIPoseStudio/);
  const ui = fs.readFileSync(path.join(root, 'web', 'assets', 'app.js'), 'utf8');
  assert.match(ui, /chatgpt2api-native\/manage/);
  assert.doesNotMatch(ui, /AIPoseStudio/);
  assert.doesNotMatch(ui, /show-admin-key/);
  assert.doesNotMatch(ui, /请输入管理员/);
});