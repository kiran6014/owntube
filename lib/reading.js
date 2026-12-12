// French reading texts: fetching readable text from a web page, one-click
// import from Wikipedia, Vikidia and Wikisource (through their public
// MediaWiki APIs), and word meanings from Wiktionary.
//
// Everything here runs only when you ask for it, one page at a time, for your
// own reading. Nothing is crawled, and sites that don't allow copying their
// lessons (Lingua.com, TV5Monde) are not fetched: paste the text you are
// allowed to use and keep the page's link with it instead.

import dns from 'node:dns/promises';
import net from 'node:net';
import { fetchWithTimeout } from './sources.js';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'];
export const MAX_TEXT_CHARS = 30000;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const USER_AGENT = 'Owntube/1.0 (private reading tool; one page on request)';

export class ReadingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- sites ----------

export const WIKIS = {
  wikipedia: { name: 'Wikipédia', host: 'fr.wikipedia.org', api: 'https://fr.wikipedia.org/w/api.php', page: 'https://fr.wikipedia.org/wiki/' },
  vikidia: { name: 'Vikidia', host: 'fr.vikidia.org', api: 'https://fr.vikidia.org/api.php', page: 'https://fr.vikidia.org/wiki/' },
  wikisource: { name: 'Wikisource', host: 'fr.wikisource.org', api: 'https://fr.wikisource.org/w/api.php', page: 'https://fr.wikisource.org/wiki/' },
};

// Sites whose lessons are not fetched (see the note at the top).
const NO_FETCH = [
  { re: /(^|\.)lingua\.com$/i, name: 'Lingua.com' },
  { re: /(^|\.)tv5monde\.com$/i, name: 'TV5Monde' },
];

export function wikiFromUrl(url) {
  for (const [key, w] of Object.entries(WIKIS)) {
    const host = url.hostname.replace(/^fr\.m\./i, 'fr.');
    if (host.toLowerCase() !== w.host) continue;
    let title = null;
    const m = url.pathname.match(/^\/wiki\/(.+)$/);
    if (m) title = decodeURIComponent(m[1]);
    else if (url.searchParams.get('title')) title = url.searchParams.get('title');
    if (title) return { site: key, title: title.replace(/_/g, ' ') };
  }
  return null;
}

// ---------- safe fetching ----------

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateAddress(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

function parseUserUrl(input) {
  let text = typeof input === 'string' ? input.trim() : '';
  if (!text) throw new ReadingError(400, 'Paste the address of a web page.');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) throw new ReadingError(400, 'Only http:// and https:// pages can be read.');
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new ReadingError(400, 'That is not a web address. It should look like https://…');
  }
  if (!/^https?:$/.test(url.protocol)) throw new ReadingError(400, 'Only http:// and https:// pages can be read.');
  if (url.username || url.password) throw new ReadingError(400, 'Addresses with a user name or password are not supported.');
  if (url.port && !['80', '443'].includes(url.port)) throw new ReadingError(400, 'Only pages on the normal web ports can be read.');
  return url;
}

async function checkHost(url, lookup) {
  const blocked = NO_FETCH.find((s) => s.re.test(url.hostname));
  if (blocked) {
    throw new ReadingError(
      422,
      `${blocked.name} doesn’t allow its lessons to be copied, so Owntube won’t fetch them. Open the page, copy the text you want to study, paste it here, and keep the link in “Source link” so you can go back to it.`,
    );
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try {
    addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  } catch {
    throw new ReadingError(422, `Could not find the site ${url.hostname}. Check the address and your internet connection.`);
  }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new ReadingError(400, 'Owntube only reads public web pages, not addresses on your own network.');
  }
}

/** Fetches a public page (following up to 3 redirects, each checked). */
async function fetchPage(input, { fetcher = fetchWithTimeout, lookup = dns.lookup } = {}) {
  let url = parseUserUrl(input);
  for (let hop = 0; hop < 4; hop += 1) {
    await checkHost(url, lookup);
    let res;
    try {
      res = await fetcher(url.href, { redirect: 'manual', headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain;q=0.9' } }, 10000);
    } catch {
      throw new ReadingError(502, `Could not reach ${url.hostname}. The site may be down, or your internet connection is off.`);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = parseUserUrl(new URL(res.headers.get('location'), url).href);
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new ReadingError(422, 'This page needs a login or refuses other apps. Copy the text from your browser and paste it instead.');
    if (res.status === 404) throw new ReadingError(422, 'That page was not found (404). Check the address.');
    if (!res.ok) throw new ReadingError(502, `The site answered with an error (${res.status}). Try again later, or paste the text instead.`);
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type && !/text\/html|application\/xhtml|text\/plain/.test(type)) {
      throw new ReadingError(422, 'That address is not a web page with text (it may be a PDF, image or video). Copy the text and paste it instead.');
    }
    const length = Number(res.headers.get('content-length') || 0);
    if (length > MAX_PAGE_BYTES) throw new ReadingError(422, 'That page is too big to read here. Copy the part you want and paste it instead.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_PAGE_BYTES) throw new ReadingError(422, 'That page is too big to read here. Copy the part you want and paste it instead.');
    return { url, type, text: decode(buf, type) };
  }
  throw new ReadingError(422, 'That address redirects too many times.');
}

function decode(buf, type) {
  let charset = (type.match(/charset=([\w-]+)/i) || [])[1];
  if (!charset) {
    const head = buf.subarray(0, 2048).toString('latin1');
    charset = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

// ---------- HTML to readable text ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', oelig: 'œ', Eacute: 'É', Agrave: 'À', Ccedil: 'Ç', thinsp: ' ', shy: '' };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
  });
}

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'aside', 'form', 'button', 'select', 'textarea', 'iframe', 'object', 'figure', 'table', 'sup', 'math', 'template', 'menu', 'dialog']);
const SKIP_CLASS = /(^|[\s_-])(reference|references|infobox|navbox|navigation|mw-editsection|toc|thumb|metadata|hatnote|bandeau|noprint|mw-references|reflist|cookie|banner|share|social|advert|ads|sidebar|related|comments?|breadcrumb|footer|header|menu|newsletter|homonymie|ws-noexport|mw-jump-link)([\s_-]|$)/i;
const BLOCK_TAGS = new Set(['p', 'div', 'section', 'article', 'main', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'dd', 'dt', 'pre', 'ul', 'ol', 'dl', 'center', 'body']);
const VOID_TAGS = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'wbr', 'source', 'area', 'base', 'col', 'embed', 'track', 'param']);

/** Picks the main part of a page: the biggest <article>, else <main>, else <body>. */
function mainPart(html) {
  const pick = (tag) => {
    const re = new RegExp(`<${tag}[\\s>][\\s\\S]*?<\\/${tag}>`, 'gi');
    const found = html.match(re) || [];
    return found.sort((a, b) => b.length - a.length)[0] || null;
  };
  const content = html.match(/<div[^>]+(?:id|class)=["'][^"']*\bmw-parser-output\b[\s\S]*/i);
  return pick('article') || pick('main') || (content && content[0]) || pick('body') || html;
}

/**
 * Turns HTML into plain paragraphs separated by blank lines.
 * Menus, footers, scripts, tables, references and similar parts are left out.
 */
export function htmlToText(html, { whole = false } = {}) {
  const src = (whole ? html : mainPart(html)).replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  let line = '';
  const flush = (gap = '\n\n') => {
    const t = line.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim();
    if (t) out.push(t, gap);
    line = '';
  };
  const stack = []; // tags we are inside of while skipping
  let skipDepth = 0;
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(src))) {
    if (!skipDepth) line += decodeEntities(src.slice(last, m.index).replace(/\s+/g, ' '));
    last = tagRe.lastIndex;
    const [, closing, rawName, attrs] = m;
    const name = rawName.toLowerCase();
    if (VOID_TAGS.has(name) || attrs.endsWith('/')) {
      if (name === 'br' && !skipDepth) line += '\n';
      continue;
    }
    if (!closing) {
      const cls = (attrs.match(/\b(?:class|id|role)=["']([^"']*)["']/gi) || []).join(' ');
      const hidden = /\bhidden\b|aria-hidden=["']true|display:\s*none/i.test(attrs);
      const skip = skipDepth > 0 || SKIP_TAGS.has(name) || SKIP_CLASS.test(cls) || hidden;
      stack.push({ name, skip });
      if (skip) skipDepth += 1;
      else if (BLOCK_TAGS.has(name)) flush();
    } else {
      // close the nearest open tag of this name (HTML on the web isn't always tidy)
      let i = stack.length - 1;
      while (i >= 0 && stack[i].name !== name) i -= 1;
      if (i < 0) continue;
      while (stack.length > i) {
        const t = stack.pop();
        if (t.skip) skipDepth -= 1;
      }
      if (!skipDepth && BLOCK_TAGS.has(name)) flush();
    }
  }
  if (!skipDepth) line += decodeEntities(src.slice(last).replace(/<[^>]*$/, '').replace(/\s+/g, ' '));
  flush();
  return tidy(out.join(''));
}

/** Normalizes spacing; drops tiny leftover lines like "Modifier" or "Lire la suite". */
export function tidy(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\[\d+\]|\[réf\. nécessaire\]|\[modifier[^\]]*\]/gi, '')
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim())
    .filter((p) => p && (p.length > 25 || /[.!?…»:]$/.test(p) || /\n/.test(p)))
    .join('\n\n')
    .trim();
}

function pageTitle(html) {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  const t = og?.[1] || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '';
  return decodeEntities(t.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim().slice(0, 200);
}

function clip(text) {
  if (text.length <= MAX_TEXT_CHARS) return { body: text, clipped: false };
  const cut = text.slice(0, MAX_TEXT_CHARS);
  const end = Math.max(cut.lastIndexOf('\n\n'), cut.lastIndexOf('. '));
  return { body: cut.slice(0, end > MAX_TEXT_CHARS * 0.6 ? end + 1 : MAX_TEXT_CHARS).trim(), clipped: true };
}

// ---------- MediaWiki (Wikipedia, Vikidia, Wikisource) ----------

async function wikiApi(site, params, fetcher = fetchWithTimeout) {
  const w = WIKIS[site];
  if (!w) throw new ReadingError(400, 'Choose Wikipedia, Vikidia or Wikisource.');
  const url = `${w.api}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`;
  let res;
  try {
    res = await fetcher(url, { headers: { 'User-Agent': USER_AGENT } }, 10000);
  } catch {
    throw new ReadingError(502, `Could not reach ${w.name}. Check your internet connection.`);
  }
  if (!res.ok) throw new ReadingError(502, `${w.name} answered with an error (${res.status}). Try again later.`);
  try {
    return await res.json();
  } catch {
    throw new ReadingError(502, `${w.name} sent an unexpected answer.`);
  }
}

/** Search titles on one of the wikis. */
export async function wikiSearch(site, query, fetcher) {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) throw new ReadingError(400, 'Type something to search for.');
  const data = await wikiApi(site, { action: 'query', list: 'search', srsearch: q, srlimit: '10', srnamespace: '0', srprop: 'snippet' }, fetcher);
  return (data.query?.search || []).map((r) => ({ title: r.title, snippet: decodeEntities(String(r.snippet || '').replace(/<[^>]+>/g, '')).slice(0, 240) }));
}

/** A random article title. */
export async function wikiRandom(site, fetcher) {
  const data = await wikiApi(site, { action: 'query', list: 'random', rnnamespace: '0', rnlimit: '1' }, fetcher);
  const title = data.query?.random?.[0]?.title;
  if (!title) throw new ReadingError(502, 'No random page came back. Try again.');
  return title;
}

/** Fetches one wiki page as readable text. */
export async function wikiPage(site, title, fetcher) {
  const t = String(title || '').trim().slice(0, 300);
  if (!t) throw new ReadingError(400, 'Choose a page title.');
  const data = await wikiApi(site, { action: 'parse', page: t, prop: 'text|displaytitle', redirects: '1', disableeditsection: '1', disabletoc: '1' }, fetcher);
  if (data.error) {
    throw new ReadingError(data.error.code === 'missingtitle' ? 404 : 502, data.error.code === 'missingtitle' ? `There is no page called “${t}” on ${WIKIS[site].name}.` : `${WIKIS[site].name}: ${data.error.info || 'error'}`);
  }
  const html = data.parse?.text || '';
  const finalTitle = decodeEntities(String(data.parse?.displaytitle || data.parse?.title || t).replace(/<[^>]+>/g, '')).trim();
  const text = htmlToText(html, { whole: true });
  if (!text) throw new ReadingError(422, `“${finalTitle}” has no readable text (it may be a list of chapters or links). Pick another page.`);
  const { body, clipped } = clip(text);
  return {
    title: finalTitle.slice(0, 200),
    body,
    clipped,
    sourceUrl: WIKIS[site].page + encodeURIComponent(String(data.parse?.title || t).replace(/ /g, '_')),
    sourceName: WIKIS[site].name,
  };
}

/** Reads any public page (wiki links go through the wiki's API). */
export async function readUrl(input, opts = {}) {
  const url = parseUserUrl(input);
  const wiki = wikiFromUrl(url);
  if (wiki) return wikiPage(wiki.site, wiki.title, opts.fetcher);
  const page = await fetchPage(url.href, opts);
  const text = page.type.includes('text/plain') ? tidy(page.text) : htmlToText(page.text);
  if (text.length < 40) throw new ReadingError(422, 'No readable text was found on that page (it may build its text with scripts, or need a login). Copy the text from your browser and paste it instead.');
  const { body, clipped } = clip(text);
  return {
    title: page.type.includes('text/plain') ? '' : pageTitle(page.text),
    body,
    clipped,
    sourceUrl: page.url.href,
    sourceName: page.url.hostname.replace(/^www\./, ''),
  };
}

// ---------- word meanings (English Wiktionary, French entries) ----------

const stripTags = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/**
 * Looks a French word up on en.wiktionary.org.
 * Returns { word, entries: [{ partOfSpeech, definitions: [text] }] } (entries may be empty).
 */
export async function lookupWord(word, fetcher = fetchWithTimeout) {
  const w = String(word || '').trim().slice(0, 60);
  if (!w || !/^[\p{L}'’-]+$/u.test(w)) throw new ReadingError(400, 'Choose a single word.');
  const tryWord = async (term) => {
    let res;
    try {
      res = await fetcher(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(term)}`, { headers: { 'User-Agent': USER_AGENT } }, 8000);
    } catch {
      throw new ReadingError(502, 'Could not reach Wiktionary. Check your internet connection, or use the dictionary links.');
    }
    if (res.status === 404) return [];
    if (!res.ok) throw new ReadingError(502, `Wiktionary answered with an error (${res.status}).`);
    const data = await res.json();
    return (data.fr || [])
      .map((e) => ({
        partOfSpeech: stripTags(e.partOfSpeech),
        definitions: (e.definitions || []).map((d) => stripTags(d.definition)).filter(Boolean).slice(0, 4),
      }))
      .filter((e) => e.definitions.length)
      .slice(0, 4);
  };
  let entries = await tryWord(w);
  // Words at the start of a sentence are capitalised: try lower case too.
  if (!entries.length && w !== w.toLowerCase()) entries = await tryWord(w.toLowerCase());
  return { word: w, entries };
}

// The level guess is shared with the browser.
export { guessLevel } from '../public/js/grade.js';
