/** Wait-time copy for the guest console; pure so it can be unit tested. */
export const FALLBACK_SECONDS = 40;
const MIN_ESTIMATE = 15;
const MAX_ESTIMATE = 120;

export function estimateSeconds(samples, fallback = FALLBACK_SECONDS) {
  const values = (Array.isArray(samples) ? samples : [])
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value > 0 && value < 3600)
    .sort((a, b) => a - b);
  if (!values.length) return fallback;
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : Math.round((values[middle - 1] + values[middle]) / 2);
  return Math.min(MAX_ESTIMATE, Math.max(MIN_ESTIMATE, median));
}

export function formatDuration(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  if (value < 60) return `${value} 秒`;
  return `${Math.floor(value / 60)} 分 ${value % 60} 秒`;
}

/**
 * Progress line shown while a task is running. Once the wait passes the
 * estimate, say so plainly instead of repeating an impossible promise.
 */
export function waitText(elapsedSeconds, estimate, status = 'running') {
  const elapsed = Math.max(0, Math.floor(Number(elapsedSeconds) || 0));
  if (status === 'queued') return `排队中… 已等待 ${formatDuration(elapsed)}`;
  if (elapsed >= estimate) return `正在生成… 已等待 ${formatDuration(elapsed)}，比预计稍久，仍在处理`;
  return `正在生成… 已等待 ${formatDuration(elapsed)} · 预计约 ${formatDuration(estimate)}`;
}