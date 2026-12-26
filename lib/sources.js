// Parsing and checking of YouTube and Google Drive links.
// Nothing here downloads video data: we only read IDs from URLs and, when the
// network allows, ask YouTube/Drive for public metadata (title, availability).

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const DRIVE_ID = /^[A-Za-z0-9_-]{20,}$/;

function toUrl(input) {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/**
 * Returns { id, start } for a YouTube video URL, or null.
 * Supports watch?v=, youtu.be/, /shorts/, /embed/, /live/, /v/ and m./music. hosts.
 */
export function parseYouTubeUrl(input) {
  const url = toUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;

  if (host === 'youtu.be') {
    id = url.pathname.split('/')[1];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v');
    } else {
      const m = url.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
      if (m) id = m[2];
    }
  } else {
    return null;
  }

  if (!id || !YT_ID.test(id)) return null;
  return { id, start: parseStartTime(url.searchParams.get('t') || url.searchParams.get('start')) };
}

function parseStartTime(value) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const m = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

/**
 * Returns { id } for a Google Drive *file* link, { error } for a Drive link we
 * can't play (e.g. a folder), or null if it isn't a Drive link at all.
 */
export function parseDriveUrl(input) {
  const url = toUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') return null;

  if (/\/folders\//.test(url.pathname) || url.pathname.includes('/drive/u/')) {
    return {
      error:
        'This is a Google Drive folder link. Open the file inside the folder, choose Share > Copy link, and paste that file link instead.',
    };
  }

  let id = null;
  const fileMatch = url.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/);
  if (fileMatch) id = fileMatch[1];
  if (!id && (url.pathname === '/open' || url.pathname === '/uc' || url.pathname.startsWith('/thumbnail'))) {
    id = url.searchParams.get('id');
  }

  if (!id) {
    if (host === 'docs.google.com') {
      return { error: 'This looks like a Google Docs/Sheets/Slides link, not a file stored in Drive.' };
    }
    return {
      error:
        'Could not find a file ID in this Google Drive link. Use the link from Share > Copy link (it looks like https://drive.google.com/file/d/…/view).',
    };
  }
  if (!DRIVE_ID.test(id)) {
    return { error: 'The file ID in this Google Drive link looks incomplete. Copy the link again from Drive.' };
  }
  return { id };
}

export function youTubeThumbnail(id) {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

export function driveThumbnail(id) {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w640`;
}

export async function fetchWithTimeout(url, options = {}, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const YT_PRIVATE =
  'This YouTube video is set to Private, so only you can watch it on youtube.com. In YouTube Studio, open the video, set Visibility to "Unlisted" and save, then add the link again. Unlisted videos stay out of search and off your channel.';
const YT_NO_EMBED = 'The owner of this YouTube video has turned off embedding, so it can only be watched on youtube.com.';

/**
 * Asks YouTube's embedded player page why a video is refused.
 * Result: 'ok' | 'private' | 'no-embed' | null (unclear, or YouTube can't be reached)
 */
async function youTubeEmbedState(id, fetcher) {
  try {
    // The player refuses every video without a referrer, or with youtube.com as the referrer.
    const res = await fetcher(`https://www.youtube.com/embed/${id}?hl=en`, { headers: { Referer: 'http://localhost/' } });
    if (!res.ok) return null;
    // The player's answer is JSON inside a JSON string, so its quotes are escaped.
    const page = (await res.text()).replaceAll('\\"', '"');
    const at = page.indexOf('"previewPlayabilityStatus":');
    if (at < 0) return null;
    const answer = page.slice(at, at + 1500);
    if (/"status":"OK","playableInEmbed":true/.test(answer)) return 'ok';
    if (/video is private|private video/i.test(answer)) return 'private';
    if (/playback on other websites has been disabled/i.test(answer)) return 'no-embed';
    return null;
  } catch {
    return null;
  }
}

/**
 * Asks YouTube's public oEmbed endpoint about a video.
 * It answers 401 when embedding is off and 403 when the video is private. A refusal
 * only blocks the video when the embedded player page gives the reason too.
 * Result: { ok: true, title, author } | { ok: false, error } | { ok: null, warning }
 * ok:null means we couldn't reach YouTube, so the video is added unverified.
 */
export async function checkYouTube(id, fetcher = fetchWithTimeout) {
  const watchUrl = `https://www.youtube.com/watch?v=${id}`;
  let res;
  try {
    res = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`);
  } catch {
    return { ok: null, warning: 'Could not reach YouTube to check this video. It was added anyway; playback will show an error if it is unavailable.' };
  }
  if (res.status === 401 || res.status === 403) {
    const state = await youTubeEmbedState(id, fetcher);
    if (state === 'private') return { ok: false, error: YT_PRIVATE };
    if (state === 'no-embed') return { ok: false, error: YT_NO_EMBED };
    if (state === 'ok') return { ok: null, warning: 'The video was added, but YouTube did not give its title. You can rename it.' };
    return {
      ok: null,
      warning:
        res.status === 403
          ? 'The video was added, but YouTube would not confirm that it can be played here. If it does not play, check in YouTube Studio that Visibility is "Unlisted" or "Public", not "Private".'
          : 'The video was added, but YouTube would not confirm that it can be played here. If it does not play, check in YouTube Studio that "Allow embedding" is ticked.',
    };
  }
  if (res.status === 404 || res.status === 400) {
    return { ok: false, error: 'This YouTube video was not found. It may be private, deleted, or the link may be wrong.' };
  }
  if (!res.ok) {
    return { ok: null, warning: `YouTube answered with status ${res.status}. The video was added without checking.` };
  }
  try {
    const data = await res.json();
    return { ok: true, title: data.title, author: data.author_name };
  } catch {
    return { ok: null, warning: 'YouTube sent an unexpected answer. The video was added without checking.' };
  }
}

/**
 * Checks whether a Drive file can be viewed without signing in.
 * Result: { ok: true, title } | { ok: false, error } | { ok: null, warning }
 */
export async function checkDrive(id, fetcher = fetchWithTimeout) {
  let res;
  try {
    res = await fetcher(`https://drive.google.com/file/d/${encodeURIComponent(id)}/view`, { redirect: 'manual' });
  } catch {
    return { ok: null, warning: 'Could not reach Google Drive to check sharing. It was added anyway; if it does not open, check the sharing settings.' };
  }
  const location = res.headers.get('location') || '';
  if (res.status >= 300 && res.status < 400 && /accounts\.google\.com|ServiceLogin/i.test(location)) {
    return {
      ok: false,
      error:
        'This Google Drive file is not shared publicly. In Drive, choose Share > General access > "Anyone with the link" (Viewer), then paste the link again.',
    };
  }
  if (res.status === 404) {
    return { ok: false, error: 'Google Drive says this file does not exist, or it was deleted or moved to trash.' };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      error:
        'Google Drive refused access to this file. Set General access to "Anyone with the link". If it is a work or school account, your admin may block sharing outside the organization.',
    };
  }
  if (!res.ok) {
    return { ok: null, warning: `Google Drive answered with status ${res.status}. It was added without checking.` };
  }
  let title = null;
  try {
    const html = await res.text();
    const og = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i);
    const t = html.match(/<title>([^<]*)<\/title>/i);
    title = decodeEntities(og ? og[1] : t ? t[1].replace(/\s*-\s*Google Drive\s*$/i, '') : '') || null;
    if (/^(Google Drive|Sign-in|Sign in)/i.test(title || '')) title = null;
  } catch {
    // keep title null
  }
  return { ok: true, title };
}

function decodeEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

/**
 * Returns { listId } for a link to a YouTube playlist (youtube.com/playlist?list=…
 * or a watch link that carries &list=…), { error } for lists we can't read, or null.
 */
export function parseYouTubePlaylistUrl(input) {
  const url = toUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (host !== 'youtube.com' && host !== 'youtu.be') return null;
  const listId = url.searchParams.get('list');
  if (!listId) return null;
  if (listId === 'WL' || listId === 'LL' || listId === 'LM') {
    return {
      error:
        'Watch Later and Liked videos are private lists that other sites cannot read. Save those videos to a playlist set to Public or Unlisted and paste that playlist link instead.',
    };
  }
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(listId)) {
    return { error: 'The playlist ID in this link looks incomplete. Copy the playlist link again from YouTube.' };
  }
  if (/^RD/.test(listId)) {
    return { error: 'This is a YouTube "Mix", which YouTube generates on the fly. Save the videos you want to your own playlist and import that instead.' };
  }
  return { listId };
}

/** Title of a YouTube playlist via oEmbed, or null. */
export async function youTubePlaylistTitle(listId, fetcher = fetchWithTimeout) {
  try {
    const listUrl = `https://www.youtube.com/playlist?list=${listId}`;
    const res = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(listUrl)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.title === 'string' ? data.title : null;
  } catch {
    return null;
  }
}
