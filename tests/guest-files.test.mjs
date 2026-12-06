import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeSelection, remainingSlots, summaryText, fileKey} from '../web/guest-files.js';

const file = (name, size = 1000, type = 'image/png', lastModified = 1) => ({name, size, type, lastModified});

test('picking again appends instead of replacing, and skips duplicates',()=>{
  const first = mergeSelection([], [file('a.png'), file('b.png')]);
  assert.equal(first.files.length, 2);
  const again = mergeSelection(first.files, [file('b.png'), file('c.png')]);
  assert.equal(again.files.length, 3, 'a repeated pick is not added twice');
  assert.deepEqual(again.files.map(item => item.name), ['a.png', 'b.png', 'c.png']);
});

test('the fourth image is the last accepted one',()=>{
  const four = mergeSelection([], [file('1.png'), file('2.png'), file('3.png')]);
  const five = mergeSelection(four.files, [file('4.png')]);
  assert.equal(five.files.length, 4);
  const six = mergeSelection(five.files, [file('5.png')]);
  assert.equal(six.files.length, 4);
  assert.match(six.errors.join('；'), /最多 4 张/);
  assert.equal(remainingSlots(six.files), 0);
});

test('wrong type, oversized and over-budget files are rejected with reasons',()=>{
  const gif = mergeSelection([], [file('a.gif', 10, 'image/gif')]);
  assert.equal(gif.files.length, 0);
  assert.match(gif.errors[0], /仅支持/);
  const big = mergeSelection([], [file('big.png', 7 * 1024 * 1024)]);
  assert.match(big.errors[0], /6MB/);
  const heavy = mergeSelection([], [file('1.png', 5 * 1024 * 1024), file('2.png', 5 * 1024 * 1024), file('3.png', 5 * 1024 * 1024)]);
  assert.equal(heavy.files.length, 2, '12MB total budget');
  assert.match(heavy.errors.join('；'), /12MB/);
});

test('the summary states the count and the cost of extra references',()=>{
  assert.match(summaryText([]), /未选择/);
  assert.match(summaryText([file('a.png')]), /已选择 1 张/);
  assert.equal(fileKey(file('a.png')), 'a.png|1000|1');
});
