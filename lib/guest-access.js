/** Guest access: per-IP daily quota and an ownership index for guest tasks. */
import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';

export const DEFAULT_GUEST_LIMIT = 10;
const MAX_LIMIT = 1000;
const TASK_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TASKS = 5000;

const fault = (message, status = 400) => Object.assign(new Error(message), {status});

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {timeZone: process.env.C2A_GUEST_TIMEZONE || 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'});

/** Calendar day in the configured time zone, so the quota boundary does not
 *  depend on the host's own TZ (CI runs in UTC, production in Asia/Shanghai). */
function localDay(now) {
  return DAY_FORMAT.format(new Date(now));
}

function readJson(file) {
  if (!file) return null;
  try {
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 8 * 1024 * 1024) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  if (!file) return;
  const temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
    const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(value));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } catch {
    // Quota bookkeeping must never reject an otherwise valid request.
  } finally {
    try { fs.unlinkSync(temporary); } catch {}
  }
}

export function normalizeIp(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const first = text.split(',')[0].trim();
  if (first.startsWith('::ffff:')) return first.slice(7);
  return first.slice(0, 64);
}

export function trustedProxies() {
  return new Set(String(process.env.C2A_TRUSTED_PROXIES || '')
    .split(',').map(value => normalizeIp(value)).filter(Boolean));
}

export function clientIp(req, trusted = trustedProxies()) {
  // Only trust proxy headers from local peers or explicitly listed proxies;
  // otherwise a remote client could pick its own bucket with a forged header.
  const peer = normalizeIp(req.socket?.remoteAddress || '');
  const trustedPeer = !peer || peer === '::1' || peer === '127.0.0.1' || peer.startsWith('10.')
    || peer.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(peer) || trusted.has(peer);
  if (trustedPeer) {
    const real = normalizeIp(req.headers['x-real-ip']);
    if (real) return real;
    const forwarded = normalizeIp(req.headers['x-forwarded-for']);
    if (forwarded) return forwarded;
  }
  return peer || 'unknown';
}

export class GuestAccess {
  constructor({root = null, secret = '', limit = DEFAULT_GUEST_LIMIT, now = () => Date.now()} = {}) {
    this.root = root ? path.resolve(root) : null;
    this.secret = String(secret || 'guest');
    this.file = this.root ? path.join(this.root, 'guest-quota.json') : null;
    this.tasksFile = this.root ? path.join(this.root, 'guest-tasks.json') : null;
    this.now = now;
    this.configuredLimit = this.#validLimit(limit) ? Number(limit) : DEFAULT_GUEST_LIMIT;
    this.state = {version: 1, day: localDay(this.now()), counts: {}};
    this.tasks = new Map();
    this.#load();
  }

  static fromEnv(root, secret) {
    const raw = process.env.C2A_GUEST_DAILY_LIMIT;
    const parsed = Number.parseInt(String(raw ?? ''), 10);
    const limit = Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_LIMIT ? parsed : DEFAULT_GUEST_LIMIT;
    return new GuestAccess({root, secret, limit});
  }

  #validLimit(value) {
    return Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= MAX_LIMIT;
  }

  #load() {
    const stored = readJson(this.file);
    if (stored && stored.version === 1 && typeof stored.day === 'string' && stored.counts && typeof stored.counts === 'object') {
      this.state = {version: 1, day: stored.day, counts: {}};
      for (const [key, value] of Object.entries(stored.counts)) {
        if (/^[a-f0-9]{16,64}$/.test(key) && Number.isInteger(value) && value >= 0 && value <= 100000) this.state.counts[key] = value;
      }
    }
    this.#roll();
    const tasks = readJson(this.tasksFile);
    if (tasks && tasks.version === 1 && tasks.items && typeof tasks.items === 'object') {
      const cutoff = this.now() - TASK_RETENTION_MS;
      for (const [id, entry] of Object.entries(tasks.items)) {
        if (!/^[a-f0-9-]{36}$/i.test(id) || !entry || typeof entry.ipHash !== 'string') continue;
        if (!Number.isFinite(Date.parse(entry.createdAt)) || Date.parse(entry.createdAt) < cutoff) continue;
        this.tasks.set(id, {ipHash: entry.ipHash, createdAt: entry.createdAt});
      }
    }
  }

  #roll() {
    const day = localDay(this.now());
    if (this.state.day !== day) {
      this.state = {version: 1, day, counts: {}};
      this.#save();
    }
  }

  #save() {
    writeJson(this.file, this.state);
  }

  #saveTasks() {
    const items = Object.fromEntries(this.tasks);
    writeJson(this.tasksFile, {version: 1, items});
  }

  get limit() {
    return this.configuredLimit;
  }

  ipHash(ip) {
    return createHash('sha256').update(`${this.secret}|${normalizeIp(ip)}`).digest('hex').slice(0, 32);
  }

  /** Reads the quota without consuming it. */
  status(ip) {
    this.#roll();
    const hash = this.ipHash(ip);
    const used = this.state.counts[hash] || 0;
    return {limit: this.configuredLimit, used, remaining: Math.max(0, this.configuredLimit - used), day: this.state.day};
  }

  /** Consumes one slot; call only after the generation was accepted. */
  consume(ip) {
    this.#roll();
    const hash = this.ipHash(ip);
    const used = this.state.counts[hash] || 0;
    if (used >= this.configuredLimit) {
      const error = fault('今天的免费额度已用完，请明天再来', 429);
      error.quota = {limit: this.configuredLimit, used, remaining: 0, day: this.state.day};
      throw error;
    }
    this.state.counts[hash] = used + 1;
    this.#save();
    return {limit: this.configuredLimit, used: used + 1, remaining: Math.max(0, this.configuredLimit - used - 1), day: this.state.day};
  }

  rememberTask(taskId, ip) {
    if (!/^[a-f0-9-]{36}$/i.test(String(taskId || ''))) return;
    this.tasks.set(taskId, {ipHash: this.ipHash(ip), createdAt: new Date(this.now()).toISOString()});
    this.#pruneTasks();
    this.#saveTasks();
  }

  ownsTask(taskId, ip) {
    const entry = this.tasks.get(String(taskId || ''));
    return Boolean(entry && entry.ipHash === this.ipHash(ip));
  }

  #pruneTasks() {
    const cutoff = this.now() - TASK_RETENTION_MS;
    for (const [id, entry] of this.tasks) {
      if (Date.parse(entry.createdAt) < cutoff || this.tasks.size > MAX_TASKS) this.tasks.delete(id);
    }
  }
}