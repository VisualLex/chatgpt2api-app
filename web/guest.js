/* Guest console: quota-bound generation with a device-local history. */
import {estimateSeconds, formatDuration, waitText} from '/guest-wait.js';
import {MAX_IMAGES, MAX_IMAGE_BYTES, fileKey, mergeSelection, remainingSlots, summaryText} from '/guest-files.js';
// Old bookmarks pointed at / with a login token in the hash; keep them working
// by handing the token to the admin entry instead of silently dropping it.
if (/^#token=/.test(location.hash)) location.replace('/admin' + location.hash);

const STORAGE_KEY = 'c2a_guest_tasks_v1';
const DURATION_KEY = 'c2a_guest_durations_v1';
const PENDING_KEY = 'c2a_guest_pending_v1';
const POLL_MS = 2000;
const POLL_LIMIT = 150;

const $ = id => document.getElementById(id);
const promptEl = $('prompt');
const modelEl = $('model');
const sizeEl = $('size');
const imageEl = $('image');
const generateEl = $('generate');
const quotaEl = $('quota');
const messageEl = $('message');
const resultCard = $('result-card');
const resultEl = $('result');
const historyEl = $('history');
const clearEl = $('clear');
const filesEl = $('files');
const filesNote = $('files-note');
const detailEl = $('detail');
const detailBody = $('detail-body');
const detailClose = $('detail-close');
const previews = new Map();
let selection = [];
let detailRequest = 0;

let busy = false;
let ticker = null;

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function expectedSeconds() {
  return estimateSeconds(readJson(DURATION_KEY, []));
}

function rememberDuration(seconds) {
  const samples = readJson(DURATION_KEY, []).filter(value => Number.isFinite(value) && value > 0).slice(-9);
  samples.push(Math.round(seconds));
  writeJson(DURATION_KEY, samples);
}

/** Paints the running state; the estimate comes from this device's own history. */
function renderWaiting(elapsedSeconds, status = 'running') {
  resultCard.hidden = false;
  resultEl.className = 'g-result';
  resultEl.replaceChildren();
  const note = document.createElement('p');
  note.className = 'g-empty';
  note.textContent = waitText(elapsedSeconds, expectedSeconds(), status);
  resultEl.append(note);
}

function stopTicker() {
  if (ticker) clearInterval(ticker);
  ticker = null;
}

function startTicker(startedAt) {
  stopTicker();
  const paint = () => renderWaiting((Date.now() - startedAt) / 1000);
  paint();
  ticker = setInterval(paint, 1000);
}

function localTasks() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter(id => typeof id === 'string').slice(0, 60) : [];
  } catch {
    return [];
  }
}

function saveLocalTasks(ids) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(0, 60)));
  } catch {
    // A full or blocked storage simply means no local history on this device.
  }
}

function rememberTask(id) {
  const ids = localTasks().filter(item => item !== id);
  ids.unshift(id);
  saveLocalTasks(ids);
}

function forgetTask(id) {
  saveLocalTasks(localTasks().filter(item => item !== id));
}

function showMessage(text) {
  messageEl.textContent = text || '';
  messageEl.hidden = !text;
}

function setQuota(quota) {
  if (!quota) return;
  quotaEl.textContent = `今日剩余 ${quota.remaining} / ${quota.limit} 张`;
}

async function request(url, options = {}) {
  const response = await fetch(url, {credentials: 'same-origin', ...options, headers: {'Content-Type': 'application/json', ...(options.headers || {})}});
  let body = {};
  try {
    body = await response.json();
  } catch {
    throw new Error('服务返回了无法识别的内容');
  }
  if (!response.ok) {
    const error = new Error(body.error || '请求失败');
    if (body.quota) error.quota = body.quota;
    throw error;
  }
  return body;
}

async function readImageFile(file) {
  if (!file) return '';
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('参考图片仅支持 PNG、JPEG、WebP');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('每张参考图片不能超过 6MB');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

function previewFor(file) {
  const key = fileKey(file);
  if (!previews.has(key)) previews.set(key, URL.createObjectURL(file));
  return previews.get(key);
}

function releasePreview(file) {
  const key = fileKey(file);
  const url = previews.get(key);
  if (url) URL.revokeObjectURL(url);
  previews.delete(key);
}

function renderSelection() {
  filesEl.replaceChildren();
  selection.forEach((file, index) => {
    const figure = document.createElement('figure');
    figure.className = 'g-file';
    const img = document.createElement('img');
    img.src = previewFor(file);
    img.alt = `参考图 ${index + 1}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `移除第 ${index + 1} 张参考图`);
    remove.addEventListener('click', () => {
      releasePreview(file);
      selection = selection.filter(item => fileKey(item) !== fileKey(file));
      renderSelection();
    });
    figure.append(img, remove);
    filesEl.append(figure);
  });
  const slots = remainingSlots(selection, MAX_IMAGES);
  filesNote.textContent = slots ? `${summaryText(selection)}；还可添加 ${slots} 张` : `${summaryText(selection)}；已达上限`;
}

function addFiles(list) {
  const {files, errors} = mergeSelection(selection, list);
  selection = files;
  renderSelection();
  if (errors.length) showMessage(errors.join('；'));
  else showMessage('');
}

function openDetail() {
  if (!detailEl) return;
  if (typeof detailEl.showModal === 'function') {
    if (!detailEl.open) detailEl.showModal();
  } else {
    detailEl.setAttribute('open', '');
  }
}

function closeDetail() {
  detailRequest += 1;
  if (!detailEl) return;
  if (typeof detailEl.close === 'function' && detailEl.open) detailEl.close();
  else detailEl.removeAttribute('open');
}

function block(title, ...children) {
  const section = document.createElement('section');
  section.className = 'g-detail-block';
  const heading = document.createElement('h3');
  heading.textContent = title;
  section.append(heading, ...children);
  return section;
}

function renderDetail(task) {
  detailBody.replaceChildren();
  const prompt = document.createElement('p');
  prompt.className = 'g-detail-prompt';
  prompt.textContent = task.prompt || '未记录提示词';
  detailBody.append(block('提示词', prompt));

  if (task.references && task.references.length) {
    const grid = document.createElement('div');
    grid.className = 'g-detail-refs';
    task.references.forEach((file, index) => {
      const link = document.createElement('a');
      link.href = file.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const img = document.createElement('img');
      img.src = file.url;
      img.alt = `参考图 ${index + 1}`;
      link.append(img);
      grid.append(link);
    });
    detailBody.append(block(`参考图片（${task.references.length} 张）`, grid));
  } else {
    const none = document.createElement('p');
    none.className = 'g-detail-meta';
    none.textContent = '本次没有使用参考图片';
    detailBody.append(block('参考图片', none));
  }

  const result = (task.files || [])[0];
  if (result) {
    const wrap = document.createElement('div');
    wrap.className = 'g-detail-result';
    const img = document.createElement('img');
    img.src = result.url;
    img.alt = '生成结果';
    const link = document.createElement('p');
    link.className = 'g-detail-meta';
    const anchor = document.createElement('a');
    anchor.href = result.url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = '在新标签打开原图';
    link.append(anchor);
    wrap.append(img, link);
    detailBody.append(block('生成结果', wrap));
  } else {
    const none = document.createElement('p');
    none.className = 'g-detail-meta';
    none.textContent = task.status === 'failed' ? '本次没有生成结果' : '结果尚未生成';
    detailBody.append(block('生成结果', none));
  }

  const meta = document.createElement('p');
  meta.className = 'g-detail-meta';
  meta.textContent = `创建：${new Date(task.createdAt).toLocaleString()}${task.finishedAt ? ` · 完成：${new Date(task.finishedAt).toLocaleString()}` : ''}`;
  detailBody.append(meta);

  const actions = document.createElement('div');
  actions.className = 'g-detail-actions';
  const addAction = (label, hint, handler, primary = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `g-btn${primary ? ' g-primary' : ''}`;
    button.textContent = label;
    if (hint) button.title = hint;
    button.addEventListener('click', async () => {
      try {
        await handler();
      } catch (error) {
        showMessage(error.message);
      }
    });
    actions.append(button);
  };
  addAction('沿用参数', '把提示词、模型和尺寸填回表单，不立即生成', () => {
    useParameters(task);
    closeDetail();
  });
  if ((task.files || []).length) {
    addAction('沿用构建物', '把这次的生成结果加入参考图', () => useResultAsReference(task));
  }
  if (task.prompt) {
    addAction('重新生成', '使用相同参数再生成一张，会消耗 1 张额度', () => regenerate(task), true);
  }
  detailBody.append(actions);
}

async function showDetail(taskId) {
  const requestId = ++detailRequest;
  try {
    const task = await request(`/guest-api/tasks/${taskId}`);
    if (requestId !== detailRequest) return;
    renderDetail(task);
    openDetail();
  } catch (error) {
    showMessage(error.message);
  }
}

function renderResult(task) {
  const file = (task.files || [])[0];
  resultCard.hidden = false;
  resultEl.className = 'g-result';
  resultEl.replaceChildren();
  if (!file) {
    const note = document.createElement('p');
    note.className = 'g-empty';
    note.textContent = task.status === 'failed' ? '生成失败，可以调整提示词后重试。' : '正在生成，结果会显示在这里。';
    resultEl.append(note);
    return;
  }
  const img = document.createElement('img');
  img.src = file.url;
  img.alt = '生成结果';
  const links = document.createElement('div');
  links.className = 'g-result-links';
  const link = document.createElement('a');
  link.href = file.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = '在新标签打开原图';
  links.append(link);
  resultEl.append(img, links);
}

async function poll(taskId, startedAt = Date.now()) {
  for (let i = 0; i < POLL_LIMIT; i += 1) {
    const task = await request(`/guest-api/tasks/${taskId}`);
    setQuota(task.quota);
    if (task.status === 'queued' || task.status === 'running') {
      startTicker(startedAt);
    } else {
      stopTicker();
      renderResult(task);
    }
    if (['succeeded', 'partial', 'failed', 'interrupted'].includes(task.status)) {
      stopTicker();
      writeJson(PENDING_KEY, null);
      if (task.status === 'succeeded' || task.status === 'partial') rememberDuration((Date.now() - startedAt) / 1000);
      if (task.status === 'failed') showMessage('生成失败，已保留记录，可以重试。');
      await renderHistory();
      return task;
    }
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
  stopTicker();
  showMessage('生成仍在后台进行，稍后刷新本机记录查看。');
  return null;
}

async function submitGeneration({prompt, model, size, images}) {
  if (busy) return null;
  busy = true;
  generateEl.disabled = true;
  showMessage('');
  try {
    resultCard.hidden = false;
    resultEl.replaceChildren();
    const note = document.createElement('p');
    note.className = 'g-empty';
    note.textContent = '正在提交…';
    resultEl.append(note);
    const body = {prompt, model, size};
    if (images && images.length) body.images = images;
    const reply = await request('/guest-api/generate', {method: 'POST', body: JSON.stringify(body)});
    setQuota(reply.quota);
    rememberTask(reply.taskId);
    const startedAt = Date.now();
    writeJson(PENDING_KEY, {id: reply.taskId, startedAt});
    startTicker(startedAt);
    await poll(reply.taskId, startedAt);
    return reply.taskId;
  } catch (error) {
    stopTicker();
    writeJson(PENDING_KEY, null);
    if (error.quota) setQuota(error.quota);
    showMessage(error.message);
    if (resultCard.hidden === false && !resultEl.childElementCount) resultCard.hidden = true;
    return null;
  } finally {
    busy = false;
    generateEl.disabled = false;
  }
}

async function generate() {
  if (busy) return;
  try {
    const prompt = promptEl.value.trim();
    if (!prompt) throw new Error('请填写提示词');
    const images = [];
    for (const file of selection) {
      const data = await readImageFile(file);
      if (data) images.push(data);
    }
    await submitGeneration({prompt, model: modelEl.value, size: sizeEl.value, images});
  } catch (error) {
    showMessage(error.message);
  }
}

function classSafe(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

/** Fills the form from a record without submitting anything. */
function useParameters(task) {
  promptEl.value = task.prompt || '';
  modelEl.value = classSafe(task.model, ['gpt-image-2', 'gpt-image-2.6'], modelEl.value);
  sizeEl.value = classSafe(task.size, ['auto', '1024x1024', '1536x1024', '1024x1536'], 'auto');
  promptEl.focus();
  window.scrollTo({top: 0, behavior: 'smooth'});
}

async function fileFromUrl(url, name) {
  const response = await fetch(url, {credentials: 'same-origin'});
  if (!response.ok) throw new Error('读取图片失败');
  const blob = await response.blob();
  if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) throw new Error('图片格式不支持');
  return new File([blob], name, {type: blob.type, lastModified: Date.now()});
}

async function useResultAsReference(task) {
  const result = (task.files || [])[0];
  if (!result) throw new Error('这次没有可用的生成结果');
  const file = await fileFromUrl(result.url, `result-${task.taskId.slice(0, 8)}.${result.mimeType === 'image/jpeg' ? 'jpg' : (result.mimeType || '').split('/')[1] || 'png'}`);
  addFiles([file]);
  closeDetail();
  showMessage('已将生成结果加入参考图，可修改提示词后再生成');
  window.scrollTo({top: 0, behavior: 'smooth'});
}

async function regenerate(task) {
  if (busy) return;
  if (!task.prompt) throw new Error('这条记录没有保存提示词');
  closeDetail();
  const images = [];
  for (const [index, reference] of (task.references || []).entries()) {
    const response = await fetch(reference.url, {credentials: 'same-origin'});
    if (!response.ok) continue;
    const blob = await response.blob();
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取参考图失败'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(blob);
    });
    if (data) images.push(data);
  }
  await submitGeneration({
    prompt: task.prompt,
    model: classSafe(task.model, ['gpt-image-2', 'gpt-image-2.6'], 'gpt-image-2'),
    size: classSafe(task.size, ['auto', '1024x1024', '1536x1024', '1024x1536'], 'auto'),
    images,
  });
}

async function renderHistory() {
  const ids = localTasks();
  if (!ids.length) {
    historyEl.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'g-empty';
    empty.textContent = '还没有记录。生成成功后会自动出现在这里。';
    historyEl.append(empty);
    return;
  }
  const cards = [];
  for (const id of ids) {
    try {
      const task = await request(`/guest-api/tasks/${id}`);
      const file = (task.files || [])[0];
      if (!file) continue;
      const figure = document.createElement('figure');
      figure.tabIndex = 0;
      figure.setAttribute('role', 'button');
      figure.setAttribute('aria-label', `查看详情：${new Date(task.createdAt).toLocaleString()}`);
      const img = document.createElement('img');
      img.src = file.url;
      img.alt = '历史生成结果';
      img.loading = 'lazy';
      const caption = document.createElement('figcaption');
      caption.textContent = new Date(task.createdAt).toLocaleString();
      figure.append(img, caption);
      figure.addEventListener('click', () => showDetail(id));
      figure.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          showDetail(id);
        }
      });
      cards.push(figure);
    } catch (error) {
      if (error.message.includes('任务不存在')) forgetTask(id);
    }
  }
  historyEl.replaceChildren(...cards);
  if (!cards.length) {
    const empty = document.createElement('p');
    empty.className = 'g-empty';
    empty.textContent = '还没有可显示的记录。';
    historyEl.append(empty);
  }
}

async function refreshQuota() {
  try {
    const reply = await request('/guest-api/quota');
    setQuota(reply.quota);
  } catch (error) {
    quotaEl.textContent = '额度暂时不可用';
  }
}

generateEl.addEventListener('click', generate);
imageEl.addEventListener('change', () => {
  addFiles(Array.from(imageEl.files || []));
  imageEl.value = '';
});
detailClose.addEventListener('click', closeDetail);
detailEl.addEventListener('click', event => {
  if (event.target === detailEl) closeDetail();
});
clearEl.addEventListener('click', () => {
  saveLocalTasks([]);
  renderHistory();
});

async function resumePending() {
  const pending = readJson(PENDING_KEY, null);
  if (!pending || typeof pending.id !== 'string' || !Number.isFinite(pending.startedAt)) return;
  if (Date.now() - pending.startedAt > 30 * 60 * 1000) {
    writeJson(PENDING_KEY, null);
    return;
  }
  startTicker(pending.startedAt);
  try {
    await poll(pending.id, pending.startedAt);
  } catch {
    stopTicker();
    writeJson(PENDING_KEY, null);
  }
}

renderSelection();
refreshQuota();
renderHistory();
resumePending();