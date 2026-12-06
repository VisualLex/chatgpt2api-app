/** Anonymous guest API: quota-bound text-to-image, scoped to the caller's own tasks. */
import {clientIp} from './guest-access.js';

// Base64 inflates uploads by a third; the 12MB binary budget needs ~16MB on the wire.
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const MAX_PROMPT = 2000;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGES = 4;
const MAX_TOTAL_IMAGE_BYTES = 12 * 1024 * 1024;
const MODELS = new Set(['gpt-image-2', 'gpt-image-2.6']);
const SIZES = new Set(['auto', '1024x1024', '1536x1024', '1024x1536']);
const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fault = (message, status = 400) => Object.assign(new Error(message), {status});

async function readJson(req) {
  const length = Number(req.headers['content-length'] || 0);
  if (length > MAX_BODY_BYTES) throw fault('请求体过大', 413);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw fault('请求体过大', 413);
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    throw fault('请求格式无效', 400);
  }
}

function extension(mimeType) {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

function publicTask(task, ip, access) {
  const files = (task.files || [])
    .filter(file => file.role === 'result')
    .slice(0, 8)
    .map(file => ({id: file.id, mimeType: file.mimeType, size: file.size, url: `/f/${file.id}.${extension(file.mimeType)}`}));
  // Reference images belong to this task and this task is already proven to be
  // the caller's, so exposing their ids is no wider than the result ids above.
  const references = (task.params?.referenceFiles || [])
    .slice(0, 4)
    .filter(file => file && typeof file.id === 'string' && /^(image\/(png|jpeg|webp))$/.test(file.mimeType || ''))
    .map(file => ({id: file.id, mimeType: file.mimeType, size: Number(file.size) || 0, url: `/f/${file.id}.${extension(file.mimeType)}`}));
  return {
    taskId: task.id,
    status: task.status,
    createdAt: task.createdAt,
    finishedAt: task.finishedAt || null,
    error: task.status === 'failed' ? '生成失败，可以稍后重试' : '',
    prompt: typeof task.params?.prompt === 'string' ? task.params.prompt.slice(0, 2000) : '',
    model: typeof task.params?.model === 'string' ? task.params.model : '',
    size: typeof task.params?.size === 'string' ? task.params.size : 'auto',
    files,
    references,
    quota: access.status(ip),
  };
}

function guestImage(value) {
  if (typeof value !== 'string') throw fault('参考图片格式无效');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) throw fault('参考图片仅支持 PNG、JPEG、WebP');
  const size = Math.floor((match[2].length * 3) / 4);
  if (size > MAX_IMAGE_BYTES) throw fault('每张参考图片不能超过 6MB', 413);
  return {b64_json: match[2], mime_type: match[1], bytes: size};
}

function guestImages(body) {
  const raw = body.images !== undefined ? body.images : (body.image === undefined || body.image === '' ? [] : [body.image]);
  if (!Array.isArray(raw)) throw fault('参考图片格式无效');
  if (raw.length > MAX_IMAGES) throw fault(`最多支持 ${MAX_IMAGES} 张参考图片`);
  const images = raw.map(guestImage);
  const total = images.reduce((sum, image) => sum + image.bytes, 0);
  if (total > MAX_TOTAL_IMAGE_BYTES) throw fault('参考图片总大小不能超过 12MB', 413);
  return images.map(({b64_json, mime_type}) => ({b64_json, mime_type}));
}

export function createGuestRoute({execute, history, access, requestId = () => Math.random().toString(36).slice(2) + Date.now().toString(36)} = {}) {
  if (typeof execute !== 'function') throw new TypeError('缺少管理执行器');
  if (!access) throw new TypeError('缺少访客额度');

  async function generate(req) {
    const ip = clientIp(req);
    // Reject before doing any work so an exhausted visitor sees the limit at once.
    const status = access.status(ip);
    if (status.remaining <= 0) {
      const error = fault('今天的免费额度已用完，请明天再来', 429);
      error.quota = status;
      throw error;
    }
    const body = await readJson(req);
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) throw fault('请填写提示词');
    if (prompt.length > MAX_PROMPT) throw fault('提示词过长');
    const model = body.model === undefined ? 'gpt-image-2' : String(body.model);
    if (!MODELS.has(model)) throw fault('该模型不可用');
    const size = body.size === undefined ? 'auto' : String(body.size);
    if (!SIZES.has(size)) throw fault('图片尺寸不可用');
    const images = guestImages(body);
    const params = {prompt, model, size, response_format: 'b64_json', n: 1, ...(images.length ? {images} : {})};
    const submitted = await execute({
      path: '/local/tasks',
      method: 'POST',
      body: {type: 'image', params, requestId: requestId()},
    });
    const taskId = submitted?.task?.id;
    if (!taskId) throw fault('生成任务创建失败', 502);
    access.rememberTask(taskId, ip);
    // Count only accepted work; a rejected submission never consumes a slot.
    const quota = access.consume(ip);
    return {taskId, quota};
  }

  function task(req, id) {
    const ip = clientIp(req);
    if (!TASK_ID.test(id) || !access.ownsTask(id, ip)) throw fault('任务不存在', 404);
    let task;
    try {
      task = history.get(id);
    } catch {
      throw fault('任务不存在', 404);
    }
    return publicTask(task, ip, access);
  }

  const METHODS = {'/guest-api/quota': 'GET', '/guest-api/generate': 'POST'};

  return async function handle(req, res, url) {
    const pathname = url.pathname;
    try {
      if (METHODS[pathname]) {
        if (req.method !== METHODS[pathname]) throw fault('Method Not Allowed', 405);
        if (pathname === '/guest-api/quota') return send(res, 200, {quota: access.status(clientIp(req))});
        return send(res, 200, await generate(req));
      }
      const match = /^\/guest-api\/tasks\/([0-9a-f-]{36})$/i.exec(pathname);
      if (match) {
        if (req.method !== 'GET') throw fault('Method Not Allowed', 405);
        return send(res, 200, task(req, match[1]));
      }
      throw fault('接口不存在', 404);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      const payload = {error: String(error.message || '请求失败').slice(0, 200)};
      if (error.quota) payload.quota = error.quota;
      if (status === 500) payload.error = '服务暂时不可用，请稍后再试';
      return send(res, status, payload);
    }
  };
}

function send(res, status, value) {
  if (res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(JSON.stringify(value));
}