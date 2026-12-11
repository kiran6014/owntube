// Subtitle helpers: accept .vtt or .srt and always store WebVTT, which is what
// the browser's <track> element understands.

export function toWebVtt(text) {
  let body = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
  if (/^WEBVTT/.test(body)) {
    if (!/-->/.test(body)) throw new Error('This .vtt file has no subtitle lines (no "-->" timings found).');
    return `${body}\n`;
  }
  // SRT: "00:00:01,000 --> 00:00:02,500" — commas become dots, numbers are allowed in VTT.
  if (!/\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(body)) {
    throw new Error('This does not look like an .srt or .vtt subtitle file (no "00:00:01,000 --> …" timings found).');
  }
  body = body.replace(
    /(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})(\s*-->\s*)(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})/g,
    (_, a, am, arrow, b, bm) => `${pad(a)}.${am.padEnd(3, '0')} --> ${pad(b)}.${bm.padEnd(3, '0')}`,
  );
  return `WEBVTT\n\n${body}\n`;
}

function pad(t) {
  return t.length === 7 ? `0${t}` : t;
}
