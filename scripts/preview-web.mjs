#!/usr/bin/env node
/**
 * Development preview for the management page without the Python backend:
 * boots lib/standalone-server.js with a stubbed manager (phase ready) and a
 * fixture admin route, then prints the login link.
 *
 *   node scripts/preview-web.mjs [--web-port 38661] [--data-dir <dir>]
 */
import path from 'node:path';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createStandaloneServer} from '../lib/standalone-server.js';
import {ADMIN_ROUTE} from '../lib/admin-route.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {values} = parseArgs({args: process.argv.slice(2), options: {
  'web-port': {type: 'string'},
  'data-dir': {type: 'string'},
  help: {type: 'boolean', short: 'h'},
}});
if (values.help) {
  console.info('用法：node scripts/preview-web.mjs [--web-port 38661] [--data-dir <目录>]');
  process.exit(0);
}

const dataDir = values['data-dir'] || path.join(root, '.preview-data');
const manager = {
  baseUrl: 'http://127.0.0.1:38650',
  paths: {root: dataDir, logs: path.join(dataDir, 'backend.log')},
  status: () => ({managed: true, phase: 'ready', message: '预览：号池运行中', baseUrl: 'http://127.0.0.1:38650'}),
  async start() { return this.status(); },
  async stop() {},
};

const ACCOUNTS = Array.from({length: 25}, (_, index) => ({
  ref: 'ref-' + String(index).padStart(2, '0'),
  email: `account-${String(index).padStart(2, '0')}@example.com`,
  type: 'plus',
  status: index % 7 === 3 ? '限流' : index % 11 === 5 ? '异常' : '正常',
  quota: 12 + (index % 5) * 7,
  quota_check_failed: index === 4,
}));

// A realistic long prompt: the task list only carries summary, the detail reads params.
const LONG_PROMPT = [
  '一只橘猫坐在木质窗台上晒太阳，水彩插画风格，柔和光线。',
  '',
  '画面细节：窗台木纹清晰可见，窗外是虚化的城市远景与午后逆光，猫的毛发边缘有暖色轮廓光，胡须在光里半透明。',
  '构图：主体居中偏右，左侧留白放一小盆薄荷；画面上三分之一留给窗外的天空，画面比例 16:9。',
  '色彩：以米白、浅木色、暖橙色为主，阴影用偏冷的灰蓝，避免高饱和的荧光色。',
  '质感：纸张颗粒感、水彩晕染边缘，铅笔线稿略微保留；不要数码涂抹的塑料感。',
  '光线：午后侧逆光，光斑落在窗台和猫的背部，地面有柔和的投影。',
  '禁止：不要真人、不要文字水印、不要在画面上叠加签名、不要额外的装饰边框。',
].join('\n');

const TASKS = [
  {id: 't-1', type: 'image', status: 'succeeded', summary: LONG_PROMPT.slice(0, 100), createdAt: '2026-11-08T20:56:00.000Z', finishedAt: '2026-11-08T20:56:42.000Z', params: {model: 'gpt-image-2', prompt: LONG_PROMPT, size: '1536x1024', resolution: '2k', quality: 'high', referenceCount: 0, referenceFiles: []}, result: {format: 'png', count: 1}},
  {id: 't-2', type: 'api_request', status: 'succeeded', summary: '一键生成测试请求', createdAt: '2026-11-08T20:12:00.000Z', finishedAt: '2026-11-08T20:12:04.000Z', params: {method: 'POST', path: '/v1/responses', model: 'gpt-5-codex', stream: true, prompt: '请把这段 Vue 3 组合式 API 的列表页改成虚拟滚动，并保持筛选和分页状态。'}, result: {httpStatus: 200, usage: {total_tokens: 321}}},
  {id: 't-3', type: 'quota', status: 'partial', summary: '额度刷新 25 个账号', createdAt: '2026-11-08T19:57:00.000Z', finishedAt: '2026-11-08T19:58:10.000Z', progress: {processed: 23, total: 25, errorCount: 2}, result: {processed: 23, total: 25, errorCount: 2}},
  {id: 't-4', type: 'relogin', status: 'running', summary: '重新登录 2 个账号', createdAt: '2026-11-08T19:57:00.000Z', progress: {processed: 1, total: 2}, result: {}},
  {id: 't-5', type: 'authorize', status: 'failed', summary: '邮箱批量导入授权', createdAt: '2026-11-07T10:00:00.000Z', finishedAt: '2026-11-07T10:01:00.000Z', result: {total: 3, succeeded: 2, failed: 1, failures: [{id: 'x1'}], errors: [{line: 2, reason: '密码为空或长度超限'}]}},
];

function route(pathname, method, body) {
  const [base, search] = pathname.split('?');
  const query = new URLSearchParams(search || '');
  // Same shape the admin route returns: account stats nested under `accounts`.
  if (base === '/health') return {status: 'ok', healthy: true, version: '0.6.2', baseUrl: manager.baseUrl, accounts: {active: 20, total: 1411, total_quota: 477, limited: 1, abnormal: 0, disabled: 0, total_success: 900, total_fail: 3}};
  if (base === '/api/accounts') {
    if (method === 'POST') return {added: 1, skipped: 0};
    if (method === 'DELETE') return {removed: Array.isArray(body?.tokens) ? body.tokens.length : 0};
    return {items: ACCOUNTS};
  }
  if (base === '/api/auth/users') {
    if (method === 'POST') return {id: 'k-new', key: 'sk-preview-generated', items: [{id: 'k-new', name: body?.name || '本机应用', enabled: true, created_at: '2026-11-08T12:00:00.000Z'}, {id: 'k-old', name: '历史哈希条目', enabled: true, created_at: '2026-10-01T09:00:00.000Z'}]};
    return {items: [{id: 'k-new', name: '本机应用', key: 'sk-preview-generated', enabled: true, created_at: '2026-11-08T12:00:00.000Z'}, {id: 'k-old', name: '历史哈希条目', enabled: false, created_at: '2026-10-01T09:00:00.000Z'}]};
  }
  if (base.startsWith('/api/auth/users/')) {
    if (method === 'DELETE') return {items: []};
    if (method === 'POST') return {items: [{id: base.split('/').pop(), name: '本机应用', key: body?.key, enabled: true, created_at: '2026-11-08T12:00:00.000Z'}]};
    return {items: []};
  }
  if (base === '/local/tasks' && method === 'POST') return {task: {id: 't-new', type: body?.type, status: 'queued', createdAt: new Date().toISOString()}};
  if (base === '/local/tasks') {
    // The admin route drops `params` from list items; only the detail carries them.
    let items = TASKS.map(({params, ...item}) => item);
    if (query.get('status')) items = items.filter(task => task.status === query.get('status'));
    if (query.get('type')) items = items.filter(task => task.type === query.get('type'));
    const pageSize = Number(query.get('pageSize') || 10);
    return {items: items.slice(0, pageSize), total: items.length, page: 1, pageCount: 1};
  }
  if (/^\/local\/tasks\/[^/]+(\/retry)?$/.test(base)) {
    if (method === 'DELETE') return {ok: true};
    if (method === 'POST') return {task: {id: 't-retry', type: 'quota', status: 'queued', createdAt: new Date().toISOString()}};
    const id = base.split('/')[3];
    return {task: TASKS.find(task => task.id === id) ?? TASKS[0]};
  }
  if (base === '/local/credential-vault') {
    if (method === 'POST') return {added: 2, skipped: 0, invalid: 0, total: 2, succeeded: 2, failed: 0};
    return {items: [{id: 'v1', email: 'pending@example.com', state: 'pending'}, {id: 'v2', email: 'failed@example.com', state: 'auth_failed', lastError: '邮箱验证码缺失'}]};
  }
  if (base.startsWith('/local/credential-vault/')) return method === 'DELETE' ? {ok: true} : {items: []};
  if (base === '/local/proxy') return method === 'POST' ? {url: body?.url, configured: !!body?.url} : {url: 'http://127.0.0.1:7897', configured: true, hasCredentials: false};
  if (base === '/local/proxy/test') return {result: {ok: true, status: 200, latency_ms: 132}};
  if (base === '/local/account-recovery') return method === 'POST' ? {autoRecover: body?.autoRecover !== false} : {autoRecover: true};
  if (base === '/local/models') return {models: ['gpt-image-2', 'gpt-image-2.6', 'gpt-image-2.6-flare']};
  if (base === '/local/image-preferences') return method === 'POST' ? {defaultModel: body?.defaultModel, defaultImageTier: body?.defaultImageTier} : {defaultModel: 'gpt-image-2', defaultImageTier: 'auto'};
  if (base === '/local/gif-capabilities') return {enabled: true, supportedModels: ['gpt-image-2.6']};
  if (base === '/local/open-images-dir') return {dir: dataDir, count: 3, opened: method === 'POST'};
  if (base.startsWith('/api/cpa/pools') || base.startsWith('/api/sub2api/')) {
    if (base.endsWith('/files')) return {files: ['pool-a.json']};
    if (base.endsWith('/accounts')) return {accounts: [{id: 'a1', email: 'remote@example.com'}]};
    return {pools: [], servers: []};
  }
  return {};
}

const adminRoute = {
  path: ADMIN_ROUTE,
  async fetch(request) {
    const body = await request.json();
    const value = route(String(body?.path || '/'), String(body?.method || 'GET'), body?.body);
    return Response.json(value);
  },
};

const app = createStandaloneServer({manager, secret: 'preview-admin-secret', webPort: Number(values['web-port'] || 38661), webRoot: path.join(root, 'web'), adminRoute});
const {url, loginUrl} = await app.listen();
console.info(`预览管理页面：${url}\n本机登录链接：${loginUrl}\n数据目录（fixture）：${dataDir}\nCtrl+C 停止。`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await app.close(); process.exit(0); });