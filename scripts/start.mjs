#!/usr/bin/env node
/** Standalone foreground program: local browser UI + supervised account pool. */
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {parseArgs} from 'node:util';
import {PlatformBackend, ensureManagedFiles, DEFAULT_PORT, validatePort, validateBindHost} from '../lib/platform-backend.js';
import {createStandaloneServer, DEFAULT_WEB_PORT, DEFAULT_WEB_HOST} from '../lib/standalone-server.js';
import {reportPythonEnvironment} from './python-check.mjs';

export function normalizePublicOrigin(value = '') {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { throw new Error('管理页面外部访问地址无效：请填写完整的 http(s):// 地址'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
    throw new Error('管理页面外部访问地址无效：只支持不带路径、查询或用户信息的 http(s):// 地址');
  }
  return url.origin;
}
export function normalizeSessionToken(value = '') {
  // 固定登录口令由部署方自行决定，不限制长度或字符强度；留空则每次启动随机生成。
  return String(value || '').trim();
}
function parseAllowedHosts(value) {
  return String(value || '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
}

export function parseOptions(args = process.argv.slice(2), env = process.env) {
  const {values} = parseArgs({args, options: {
    port: {type: 'string'}, 'web-port': {type: 'string'}, 'data-dir': {type: 'string'},
    python: {type: 'string'}, 'web-host': {type: 'string'}, 'api-host': {type: 'string'},
    'no-open': {type: 'boolean'}, help: {type: 'boolean', short: 'h'},
  }});
  if (values.help) return {help: true};
  const port = validatePort(values.port ?? env.CHATGPT2API_PORT ?? env.DSH_CHATGPT2API_PORT ?? DEFAULT_PORT);
  const webPort = validatePort(values['web-port'] ?? env.CHATGPT2API_WEB_PORT ?? DEFAULT_WEB_PORT);
  if (port === webPort) throw new Error('管理页面和 API 必须使用不同端口');
  return {
    port, webPort,
    dataDir: path.resolve(values['data-dir'] || env.CHATGPT2API_HOME || env.DSH_CHATGPT2API_HOME || path.join(os.homedir(), '.chatgpt2api')),
    pythonPath: values.python || env.CHATGPT2API_PYTHON || env.DSH_CHATGPT2API_PYTHON || '',
    open: !values['no-open'],
    webHost: validateBindHost(values['web-host'] ?? env.CHATGPT2API_WEB_HOST ?? DEFAULT_WEB_HOST),
    apiHost: validateBindHost(values['api-host'] ?? env.CHATGPT2API_API_HOST ?? '127.0.0.1'),
    publicOrigin: normalizePublicOrigin(env.CHATGPT2API_PUBLIC_ORIGIN),
    allowedHosts: parseAllowedHosts(env.CHATGPT2API_ALLOWED_HOSTS),
    sessionToken: normalizeSessionToken(env.CHATGPT2API_SESSION_TOKEN),
  };
}

const HELP = `ChatGPT2API 独立程序（Node.js 20.11+）

用法：npm start -- [选项]
  --port <端口>        OpenAI 兼容 API 端口（默认 38650）
  --web-port <端口>    浏览器管理页面端口（默认 38651）
  --data-dir <目录>   数据及运行环境目录（默认 ~/.chatgpt2api）
  --python <路径>     指定 Python 3.13 或更高的 3.x 解释器
  --web-host <地址>    管理页面监听地址（默认 127.0.0.1；容器可用 0.0.0.0）
  --api-host <地址>    API 后端监听地址（默认 127.0.0.1；容器可用 0.0.0.0）
  --no-open           不自动打开浏览器
  -h, --help          显示帮助

环境变量：CHATGPT2API_PUBLIC_ORIGIN 管理页面外部访问地址；
CHATGPT2API_ALLOWED_HOSTS 允许访问管理页面的 Host（逗号分隔）；
CHATGPT2API_SESSION_TOKEN 固定管理登录口令（不限制长度；不设置则每次启动随机生成）。
首次运行自动准备后端及 Python 环境，无需手动安装 Python 或 Docker。
按 Ctrl+C 停止；账号、密钥和图片保留在数据目录。
`;

function openBrowser(url) {
  const [command, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : ['xdg-open', [url]];
  const child = spawn(command, args, {stdio: 'ignore', detached: true, windowsHide: true});
  child.once('error', () => console.info('无法自动打开浏览器，请手动打开上方登录链接。'));
  child.unref();
}

export async function main() {
  const config = parseOptions();
  if (config.help) { console.info(HELP); return; }
  const manager = new PlatformBackend(config);
  reportPythonEnvironment(manager);
  const secret = ensureManagedFiles(manager.paths, process.env.CHATGPT2API_KEY || process.env.DSH_CHATGPT2API_KEY || '');
  const web = createStandaloneServer({manager, secret, webPort: config.webPort,
    webHost: config.webHost, publicOrigin: config.publicOrigin, allowedHosts: config.allowedHosts,
    ...(config.sessionToken ? {sessionToken: config.sessionToken} : {})});
  let stopping = false, lastStatus = '', timer;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    console.info('\n正在停止 ChatGPT2API…');
    await Promise.allSettled([web.close(), manager.stop()]);
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const {url, loginUrl} = await web.listen();
    console.info(`ChatGPT2API 独立程序\n管理页面：${url}\n本机登录链接：${loginUrl}\nAPI Base URL：${manager.baseUrl}/v1\n数据目录：${manager.paths.root}\n按 Ctrl+C 停止。登录链接只用于本机管理，请妥善保管。`);
    if (config.open) openBrowser(loginUrl);
    const report = () => {
      const status = manager.status();
      const message = status.error || status.message;
      const signature = status.phase + message;
      if (signature !== lastStatus) { lastStatus = signature; console.info(`[${status.phase}] ${message}`); }
    };
    timer = setInterval(report, 1000);
    report();
    void manager.start().then(report).catch(() => {
      if (stopping) return;
      report();
      console.error(`后端启动失败。可在管理页重试，或先停止程序后执行 npm run repair。日志：${manager.paths.logs}`);
    });
  } catch (error) {
    clearInterval(timer);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await Promise.allSettled([web.close(), manager.stop()]);
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error('启动失败：' + error.message); process.exitCode = 1; });
}
