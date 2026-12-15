#!/usr/bin/env node
/**
 * Management-page preparation, invoked by scripts/launch.mjs on every start.
 *
 * The shipped package carries no node_modules (users unzip and run start.sh),
 * so Vite is a development-time concern only:
 *  - a dev checkout with frontend/node_modules present runs the Vite build
 *    into web/ (deterministic asset names, single chunk);
 *  - otherwise the committed web/ build artifacts are reused as-is.
 */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = path.join(root, 'frontend', 'node_modules', 'vite', 'bin', 'vite.js');
const frontendPackage = path.join(root, 'frontend', 'package.json');
const webIndex = path.join(root, 'web', 'index.html');
const webApp = path.join(root, 'web', 'assets', 'app.js');
const webStyles = path.join(root, 'web', 'assets', 'app.css');

if (fs.existsSync(viteBin) && fs.existsSync(frontendPackage)) {
  const result = spawnSync(process.execPath, [viteBin, 'build'], {
    cwd: path.join(root, 'frontend'),
    stdio: 'inherit',
  });
  if (result.error) throw Object.assign(new Error('页面构建失败：' + result.error.message), {exitCode: 1});
  if (result.status !== 0) {
    throw Object.assign(new Error('页面构建失败，请检查 frontend 依赖是否完整，或改用已提交的 web/ 构建产物。'), {exitCode: 1});
  }
  console.info('管理页面已准备好。');
} else if (fs.existsSync(webIndex) && fs.existsSync(webApp) && fs.existsSync(webStyles)) {
  console.info('管理页面已准备好。');
} else {
  throw Object.assign(
    new Error('管理页面缺失：请在项目文件夹运行 npm --prefix frontend install 后执行 npm run build，或确认 web/ 构建产物完整。'),
    {exitCode: 1},
  );
}