// Reading a subtitle off the picture: what is kept of Tesseract's answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subtitleOf } from '../public/js/ocr-text.js';

const line = (text, scores, y0, y1) => ({ text: `${text}\n`, bbox: { x0: 0, x1: 900, y0, y1 }, confidence: scores.reduce((a, b) => a + b, 0) / scores.length, words: text.split(' ').map((w, i) => ({ text: w, confidence: scores[i] })) });
const data = (...lines) => ({ blocks: [{ paragraphs: [{ lines }] }] });
const bottom = { height: 177, bottom: true };

test('a short line is kept although the scene shows along the edge', () => {
  const scene = line('See TEE TTT TTT —', [29, 40, 13, 10, 10], 0, 20);
  assert.equal(subtitleOf(data(scene, line('| take my bag.', [95, 96, 96, 96], 70, 110)), bottom), 'I take my bag.');
  const under = line('ee. CEE TNE.', [13, 25, 25], 160, 177);
  assert.equal(subtitleOf(data(line('Je prends mon sac.', [95, 96, 96, 96], 70, 110), under), { height: 177, bottom: false }), 'Je prends mon sac.');
});

test('an unsure line that is not at the scene’s edge is never dropped silently', () => {
  assert.equal(subtitleOf(data(line('Thcy wont homc', [40, 35, 30], 40, 80), line('at eight.', [95, 96], 90, 130)), bottom), '');
  assert.equal(subtitleOf(data(line('at eight.', [95, 96], 40, 80), line('Thcy wont homc', [20, 15, 10], 140, 177)), bottom), '');
});

test('two sure lines are joined; nothing readable is empty', () => {
  assert.equal(subtitleOf(data(line('They went home', [95, 95, 95], 40, 80), line('at eight.', [95, 96], 90, 130)), bottom), 'They went home at eight.');
  assert.equal(subtitleOf({ blocks: null }, bottom), '');
  assert.equal(subtitleOf(data(line('—', [96], 40, 80)), bottom), '');
});
