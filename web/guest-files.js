/** Pure helpers for the guest upload picker; no DOM so they can be tested. */
export const MAX_IMAGES = 4;
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 12 * 1024 * 1024;

const ACCEPTED = /^image\/(png|jpeg|webp)$/;

export function fileKey(file) {
  return `${file.name}|${file.size}|${file.lastModified || 0}`;
}

/**
 * Adds newly picked files to the current selection, keeping the first pick order
 * and skipping duplicates. Returns the accepted list plus the reasons rejected
 * files were dropped, so the page can explain instead of silently ignoring them.
 */
export function mergeSelection(existing, incoming, {max = MAX_IMAGES, limit = MAX_IMAGE_BYTES, totalLimit = MAX_TOTAL_BYTES} = {}) {
  const picked = [...(existing || [])];
  const errors = [];
  let rejectedCount = 0;
  let rejectedSize = 0;
  for (const file of incoming || []) {
    if (!ACCEPTED.test(file.type || '')) { errors.push(`${file.name}：仅支持 PNG、JPEG、WebP`); continue; }
    if (file.size > limit) { errors.push(`${file.name}：超过 6MB`); continue; }
    if (picked.some(item => fileKey(item) === fileKey(file))) continue;
    if (picked.length >= max) { rejectedCount += 1; continue; }
    const total = picked.reduce((sum, item) => sum + item.size, 0) + file.size;
    if (total > totalLimit) { rejectedSize += 1; continue; }
    picked.push(file);
  }
  if (rejectedCount) errors.push(`最多 ${max} 张，多出的 ${rejectedCount} 张未加入`);
  if (rejectedSize) errors.push(`参考图总大小超过 12MB，${rejectedSize} 张未加入`);
  return {files: picked, errors};
}

export function remainingSlots(files, max = MAX_IMAGES) {
  return Math.max(0, max - (files ? files.length : 0));
}

export function summaryText(files) {
  const count = files ? files.length : 0;
  if (!count) return '未选择参考图片，将直接按提示词生成';
  return `已选择 ${count} 张参考图；参考图越多，生成越慢`;
}