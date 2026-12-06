import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateSeconds, formatDuration, waitText, FALLBACK_SECONDS} from '../web/guest-wait.js';

test('the estimate follows this device past runs, within sane bounds',()=>{
  assert.equal(estimateSeconds([]), FALLBACK_SECONDS);
  assert.equal(estimateSeconds([30, 50, 40]), 40, 'median of the samples');
  assert.equal(estimateSeconds([30, 50]), 40, 'even counts average the middle pair');
  assert.equal(estimateSeconds([1, 2]), 15, 'never promises an unrealistically short wait');
  assert.equal(estimateSeconds([500, 600]), 120, 'never promises an hour either');
  assert.equal(estimateSeconds(['x', 0, -5, null]), FALLBACK_SECONDS, 'junk samples are ignored');
});

test('the running copy never repeats an impossible estimate',()=>{
  assert.equal(waitText(12, 40), '正在生成… 已等待 12 秒 · 预计约 40 秒');
  assert.match(waitText(65, 40), /已等待 1 分 5 秒，比预计稍久，仍在处理/);
  assert.equal(waitText(0, 40, 'queued'), '排队中… 已等待 0 秒');
  assert.equal(formatDuration(59), '59 秒');
  assert.equal(formatDuration(60), '1 分 0 秒');
  assert.equal(formatDuration(125), '2 分 5 秒');
});
