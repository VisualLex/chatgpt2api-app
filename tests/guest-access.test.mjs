import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GuestAccess, clientIp, normalizeIp} from '../lib/guest-access.js';
import {createGuestRoute} from '../lib/guest-route.js';

function tmpRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c2a-guest-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  return root;
}

function fakeReq({body = '', ip = '203.0.113.7', peer = '10.0.0.2', headers = {}, method = 'POST'} = {}) {
  const stream = {
    socket: {remoteAddress: peer},
    headers: {'content-type': 'application/json', ...headers},
    method,
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(body);
    },
  };
  return stream;
}

function fakeRes() {
  return {
    headersSent: false,
    status: 0,
    payload: null,
    writeHead(status) { this.status = status; this.headersSent = true; },
    end(value) { this.payload = value ? JSON.parse(value) : null; },
  };
}

test('quota is per address, capped by the configured limit, and resets daily',async t=>{
  const root = tmpRoot(t);
  let now = Date.parse('2026-12-06T10:00:00+08:00');
  const access = new GuestAccess({root, secret:'s', limit:2, now:() => now});
  assert.equal(access.status('1.1.1.1').remaining, 2);
  access.consume('1.1.1.1');
  access.consume('1.1.1.1');
  assert.throws(() => access.consume('1.1.1.1'), error => error.status === 429 && error.quota.remaining === 0);
  // Another address keeps its own budget.
  assert.equal(access.status('2.2.2.2').remaining, 2);
  // A new local day restores the budget.
  now = Date.parse('2026-12-07T00:30:00+08:00');
  assert.equal(access.status('1.1.1.1').remaining, 2);
  // The counter survives a restart within the same day.
  access.consume('3.3.3.3');
  const reopened = new GuestAccess({root, secret:'s', limit:2, now:() => now});
  assert.equal(reopened.status('3.3.3.3').remaining, 1);
});

test('a configured limit of zero blocks everyone without crashing',async t=>{
  const access = new GuestAccess({root: tmpRoot(t), secret:'s', limit:0});
  assert.equal(access.status('1.1.1.1').remaining, 0);
  assert.throws(() => access.consume('1.1.1.1'), error => error.status === 429);
});

test('only local peers may supply a forwarding header',()=>{
  assert.equal(clientIp({socket:{remoteAddress:'10.0.0.5'}, headers:{'x-real-ip':'198.51.100.9'}}), '198.51.100.9');
  assert.equal(clientIp({socket:{remoteAddress:'198.51.100.20'}, headers:{'x-real-ip':'203.0.113.99'}}), '198.51.100.20');
  assert.equal(clientIp({socket:{remoteAddress:'::ffff:10.1.2.3'}, headers:{'x-forwarded-for':'198.51.100.10, 10.1.2.3'}}), '198.51.100.10');
  assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
});

test('guest generation is accepted, counted, and only visible to its owner',async t=>{
  const root = tmpRoot(t);
  const access = new GuestAccess({root, secret:'s', limit:3, now:()=>Date.parse('2026-12-06T12:00:00+08:00')});
  const created = [];
  const tasks = new Map();
  const execute = async payload => {
    assert.equal(payload.path, '/local/tasks');
    assert.equal(payload.method, 'POST');
    assert.equal(payload.body.type, 'image');
    const id = '11111111-1111-4111-8111-111111111111';
    tasks.set(id, {id, type:'image', status:'succeeded', createdAt:new Date().toISOString(),
      params:{prompt:'一只猫', model:'gpt-image-2', size:'1024x1024', referenceFiles:[{id:'33333333-3333-4333-8333-333333333333', mimeType:'image/png', size:5, role:'input'}]},
      files:[{id:'22222222-2222-4222-8222-222222222222', mimeType:'image/png', size:10, role:'result'}]});
    created.push(payload.body.params);
    return {task:{id}};
  };
  const history = {get: id => { if (!tasks.has(id)) throw new Error('missing'); return tasks.get(id); }};
  const handle = createGuestRoute({execute, history, access, requestId: () => 'req_token_12345678'});

  const body = JSON.stringify({prompt:'一只猫', model:'gpt-image-2', size:'1024x1024'});
  const req = fakeReq({body, peer:'10.0.0.2', headers:{'x-real-ip':'198.51.100.5'}});
  const res = fakeRes();
  await handle(req, res, new URL('http://x/guest-api/generate'));
  assert.equal(res.status, 200);
  assert.equal(res.payload.quota.used, 1);
  assert.equal(created[0].prompt, '一只猫');
  assert.ok(!('guest' in created[0]), 'the guest marker never enters task params');

  // The same address can read its own task.
  const mine = fakeRes();
  await handle(fakeReq({peer:'10.0.0.2', headers:{'x-real-ip':'198.51.100.5'}, method:'GET'}), mine, new URL(`http://x/guest-api/tasks/${tasks.keys().next().value}`));
  assert.equal(mine.status, 200);
  assert.equal(mine.payload.files[0].url.startsWith('/f/'), true);
  assert.equal(mine.payload.prompt, '一只猫', 'the guest can read back its own prompt');
  assert.equal(mine.payload.model, 'gpt-image-2', 'parameters needed to regenerate are returned');
  assert.equal(mine.payload.size, '1024x1024');
  assert.equal(mine.payload.references.length, 1);
  assert.equal(mine.payload.references[0].url, '/f/33333333-3333-4333-8333-333333333333.png');

  // A different address cannot enumerate or read it.
  const other = fakeRes();
  await handle(fakeReq({peer:'10.0.0.2', headers:{'x-real-ip':'198.51.100.6'}, method:'GET'}), other, new URL(`http://x/guest-api/tasks/${tasks.keys().next().value}`));
  assert.equal(other.status, 404);
});

test('guest requests are bounded by the allowlist and the daily quota',async t=>{
  const root = tmpRoot(t);
  const access = new GuestAccess({root, secret:'s', limit:1});
  let calls = 0;
  const execute = async () => { calls += 1; return {task:{id:'33333333-3333-4333-8333-333333333333'}}; };
  const handle = createGuestRoute({execute, history:{get(){throw new Error('x')}}, access});

  for (const body of [
    JSON.stringify({prompt:'', model:'gpt-image-2'}),
    JSON.stringify({prompt:'x', model:'gpt-4o'}),
    JSON.stringify({prompt:'x', size:'4096x4096'}),
    JSON.stringify({prompt:'x', image:'data:image/svg+xml;base64,PHN2Zz4='}),
  ]) {
    const res = fakeRes();
    await handle(fakeReq({body}), res, new URL('http://x/guest-api/generate'));
    assert.equal(res.status, 400, body);
  }
  assert.equal(calls, 0, 'rejected input never reaches the task queue');

  const ok = fakeRes();
  await handle(fakeReq({body: JSON.stringify({prompt:'可用的一次'})}), ok, new URL('http://x/guest-api/generate'));
  assert.equal(ok.status, 200);
  assert.equal(calls, 1);

  const blocked = fakeRes();
  await handle(fakeReq({body: JSON.stringify({prompt:'第二次'})}), blocked, new URL('http://x/guest-api/generate'));
  assert.equal(blocked.status, 429);
  assert.equal(blocked.payload.quota.remaining, 0);
  assert.equal(calls, 1);
});

test('guest endpoints refuse unknown paths and methods',async t=>{
  const access = new GuestAccess({root: tmpRoot(t), secret:'s', limit:5});
  const handle = createGuestRoute({execute: async () => ({task:{id:'x'}}), history:{get(){throw new Error('x')}}, access});
  for (const [url, method, expected] of [
    ['http://x/guest-api/generate', 'GET', 405],
    ['http://x/guest-api/users', 'GET', 404],
    ['http://x/guest-api/tasks/not-a-uuid', 'GET', 404],
    ['http://x/guest-api/quota', 'POST', 405],
  ]) {
    const req = fakeReq({});
    req.method = method;
    const res = fakeRes();
    await handle(req, res, new URL(url));
    assert.equal(res.status, expected, url);
  }
});
test('a reverse proxy listed in C2A_TRUSTED_PROXIES may report the visitor address',()=>{
  const req={socket:{remoteAddress:'203.0.113.10'}, headers:{'x-real-ip':'198.51.100.42'}};
  assert.equal(clientIp(req, new Set()), '203.0.113.10', 'an unlisted peer cannot choose its bucket');
  assert.equal(clientIp(req, new Set(['203.0.113.10'])), '198.51.100.42');
});

test('guest reference images are capped by count and total size',async t=>{
  const root = tmpRoot(t);
  const access = new GuestAccess({root, secret:'s', limit:9});
  const sent = [];
  const execute = async payload => { sent.push(payload.body.params); return {task:{id:'55555555-5555-4555-8555-555555555555'}}; };
  const handle = createGuestRoute({execute, history:{get(){throw new Error('x')}}, access});
  const png = bytes => 'data:image/png;base64,' + Buffer.alloc(bytes, 1).toString('base64');

  const ok = fakeRes();
  await handle(fakeReq({body: JSON.stringify({prompt:'两张参考', images:[png(1024), png(2048)]})}), ok, new URL('http://x/guest-api/generate'));
  assert.equal(ok.status, 200);
  assert.equal(sent[0].images.length, 2);
  assert.equal(sent[0].images[0].mime_type, 'image/png');

  const legacy = fakeRes();
  await handle(fakeReq({body: JSON.stringify({prompt:'单张', image:png(512)})}), legacy, new URL('http://x/guest-api/generate'));
  assert.equal(legacy.status, 200);
  assert.equal(sent[1].images.length, 1, 'the single-image form keeps working');

  const tooMany = fakeRes();
  await handle(fakeReq({body: JSON.stringify({prompt:'五张', images:[png(10), png(10), png(10), png(10), png(10)]})}), tooMany, new URL('http://x/guest-api/generate'));
  assert.equal(tooMany.status, 400);
  assert.match(tooMany.payload.error, /最多支持 4 张/);

  const tooBig = fakeRes();
  await handle(fakeReq({body: JSON.stringify({prompt:'总量超限', images:[png(5*1024*1024), png(5*1024*1024), png(3*1024*1024)]})}), tooBig, new URL('http://x/guest-api/generate'));
  assert.equal(tooBig.status, 413);
  assert.match(tooBig.payload.error, /12MB/);
  assert.equal(sent.length, 2, 'rejected selections never reach the queue');
});
