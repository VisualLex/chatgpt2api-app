import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolveImageSize} from '../lib/image-options.js';
import {ImagePreferencesStore, createAdminHandler} from '../lib/admin-route.js';
import {createProvider} from '../lib/provider.js';

const tiers = ['1k', '2k', '4k'];
const expectedSizes = {
  '1:1': ['1024x1024', '2048x2048', '4096x4096'],
  '16:9': ['1920x1088', '2560x1440', '3840x2160'],
  '9:16': ['1088x1920', '1440x2560', '2160x3840'],
  '3:2': ['1536x1024', '2400x1600', '3600x2400'],
  '2:3': ['1024x1536', '1600x2400', '2400x3600'],
  '4:3': ['1365x1024', '2560x1920', '3840x2880'],
  '3:4': ['1024x1365', '1920x2560', '2880x3840']
};
const imageFixture = Buffer.from('mock image response; dimensions are not measured').toString('base64');

function preferencesStore(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c2a-resolution-contract-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return {root, store: new ImagePreferencesStore({root})};
}

function captureTransport() {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({path: new URL(url).pathname, body: JSON.parse(options.body)});
    return {
      ok: true,
      status: 200,
      headers: {get: () => null},
      text: async () => JSON.stringify({created: 123, data: [{b64_json: imageFixture}]})
    };
  };
  return {calls, fetcher};
}

test('tier presets preserve every existing ratio-to-size mapping', () => {
  for (const [ratio, sizes] of Object.entries(expectedSizes)) {
    for (const [index, resolution] of tiers.entries()) {
      assert.equal(resolveImageSize({resolution, aspect_ratio: ratio}), sizes[index]);
      assert.equal(resolveImageSize({resolution, aspectRatio: ratio}), sizes[index]);
      assert.equal(resolveImageSize({resolution, prompt: `画幅 ${ratio} 的风景`}), sizes[index]);
    }
  }
});

test('every non-auto tier needs a supported numeric ratio before deriving size', () => {
  for (const defaultImageTier of tiers) {
    const prefs = {defaultModel: 'gpt-image-2', defaultImageTier};
    for (const prompt of ['一张风景图片', '横屏宽幅风景', '4K高清方形海报', '画幅21:9风景']) {
      assert.equal(resolveImageSize({prompt}, prefs), undefined);
      assert.equal(resolveImageSize({prompt, resolution: defaultImageTier}), undefined);
      assert.equal(resolveImageSize({prompt, imageTier: defaultImageTier}), undefined);
    }
  }
  assert.throws(() => resolveImageSize({resolution: '4k', aspect_ratio: '21:9'}), /图片比例/);
});

test('explicit size including auto wins and request tier overrides saved tier', () => {
  const prefs = {defaultModel: 'gpt-image-2', defaultImageTier: '4k'};
  assert.equal(resolveImageSize({prompt: '16:9', size: 'auto'}, prefs), 'auto');
  assert.equal(resolveImageSize({prompt: '16:9', size: '1024x1536'}, prefs), '1024x1536');
  assert.equal(resolveImageSize({prompt: '16:9', resolution: 'auto'}, prefs), undefined);
  assert.equal(resolveImageSize({prompt: '16:9', imageTier: '2k'}, prefs), '2560x1440');
  assert.equal(resolveImageSize({prompt: '16:9', resolution: '1k', imageTier: '2k'}, prefs), '1920x1088');
  assert.equal(resolveImageSize({aspect_ratio: '3:2', prompt: '16:9'}, prefs), '3600x2400');
  assert.equal(resolveImageSize({prompt: 'aspect ratio 16 : 9', size: ' '}, prefs), '3840x2160');
  assert.equal(resolveImageSize({size: 'auto', resolution: 'invalid', aspect_ratio: '21:9'}, prefs), 'auto');
});

test('saved defaults normalize and existing readers see later preference updates', t => {
  const {root, store} = preferencesStore(t);
  const saved = store.set({defaultModel: ' codex-gpt-image-2 ', defaultImageTier: ' 2K '});
  assert.deepEqual(saved, {defaultModel: 'codex-gpt-image-2', defaultImageTier: '2k'});
  const reader = new ImagePreferencesStore({root});
  assert.deepEqual(reader.get(), saved);
  assert.equal(resolveImageSize({prompt: '16:9'}, reader.get()), '2560x1440');
  store.set({defaultImageTier: '4k'});
  assert.equal(resolveImageSize({prompt: '16:9'}, reader.get()), '3840x2160');
  assert.equal(resolveImageSize({prompt: '风景'}, reader.get()), undefined);
  assert.deepEqual(Object.keys(reader.get()).sort(), ['defaultImageTier', 'defaultModel']);
  assert.deepEqual(fs.readdirSync(root), ['image-preferences.json']);
});

test('generation and edit bridges omit size without a ratio for all saved tiers', async t => {
  const {store} = preferencesStore(t);
  const {calls, fetcher} = captureTransport();
  const handler = createAdminHandler({
    baseUrl: 'http://127.0.0.1:38650', secret: 'resolution-test-secret',
    fetcher, preferencesStore: store
  });
  for (const defaultImageTier of tiers) {
    store.set({defaultModel: 'codex-gpt-image-2', defaultImageTier});
    for (const endpoint of ['/v1/images/generations', '/v1/images/edits']) {
      const reference = endpoint.endsWith('/edits')
        ? {images: [{b64_json: imageFixture, mime_type: 'image/png'}]} : {};
      const result = await handler.execute({path: endpoint, method: 'POST', body: {prompt: '风景', ...reference}});
      const request = calls.at(-1);
      assert.equal(request.path, endpoint);
      assert.equal(request.body.model, 'codex-gpt-image-2');
      assert.equal(Object.hasOwn(request.body, 'size'), false);
      assert.equal(Object.hasOwn(request.body, 'resolution'), false);
      assert.equal(result.data[0].b64_json, imageFixture);
    }
  }
});

test('bridge forwards derived or explicit sizes without claiming output dimensions', async t => {
  const {store} = preferencesStore(t);
  store.set({defaultModel: 'gpt-image-2', defaultImageTier: '4k'});
  const {calls, fetcher} = captureTransport();
  const handler = createAdminHandler({
    baseUrl: 'http://127.0.0.1:38650', secret: 'resolution-test-secret',
    fetcher, preferencesStore: store
  });
  for (const [overrides, expected] of [
    [{}, '3840x2160'], [{resolution: '2k'}, '2560x1440'],
    [{size: 'auto'}, 'auto'], [{size: '1024x1024'}, '1024x1024']
  ]) {
    const result = await handler.execute({
      path: '/v1/images/generations', method: 'POST',
      body: {prompt: '16:9风景', ...overrides}
    });
    assert.equal(calls.at(-1).body.size, expected);
    assert.equal(result.data[0].b64_json, imageFixture);
    assert.equal(Object.hasOwn(result, 'width'), false);
    assert.equal(Object.hasOwn(result, 'height'), false);
  }
});

test('provider forwards resolved size and does not itself interpret tiers or model capabilities', async () => {
  const {calls, fetcher} = captureTransport();
  const provider = createProvider({baseUrl: 'http://127.0.0.1:38650', apiKey: 'test-key'}, fetcher);
  await provider.generateImage({model: 'gpt-5', prompt: '16:9风景', resolution: '4k'});
  assert.equal(calls.at(-1).body.model, 'gpt-5');
  assert.equal(Object.hasOwn(calls.at(-1).body, 'size'), false);
  assert.equal(Object.hasOwn(calls.at(-1).body, 'resolution'), false);
  const result = await provider.generateImage({
    model: 'codex-gpt-image-2', prompt: '风景', size: '3840x2160',
    referenceImages: [{dataBase64: imageFixture, mimeType: 'image/png'}]
  });
  assert.equal(calls.at(-1).path, '/v1/images/edits');
  assert.equal(calls.at(-1).body.size, '3840x2160');
  assert.equal(result.data[0].b64_json, imageFixture);
  assert.equal(Object.hasOwn(result, 'width'), false);
  assert.equal(Object.hasOwn(result, 'height'), false);
});
