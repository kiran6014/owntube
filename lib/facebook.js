// Facebook video links.
// Owntube only uses Facebook's official Embedded Video Player, which plays
// PUBLIC videos and reels (from Pages and public profiles). Nothing is
// downloaded, scraped or read from Facebook's private endpoints.
//
// Link handling follows the ideas of the Facebook adapter in the person's own
// "mot-a-mot" project (rewritten here for the server).

const FB_HOSTS = /^(?:www\.|m\.|web\.|mbasic\.|touch\.|business\.)?facebook\.com$/i;
const NUMERIC_ID = /^\d{5,25}$/;

function toUrl(input) {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  try {
    const url = new URL(text);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function isFacebookHost(hostname) {
  return FB_HOSTS.test(hostname) || /^fb\.(watch|com)$/i.test(hostname);
}

const SHARE_HELP =
  'Short share links hide the real address of the video. Open the link in your browser, then copy the address from the address bar (it looks like facebook.com/…/videos/123… or facebook.com/reel/123…) and paste that instead.';

/**
 * Parses a Facebook link.
 * Returns null when it isn't a Facebook link at all,
 *   { share: true, url } for short/share links that must be resolved first,
 *   { error } for Facebook links that can't be played here,
 *   { kind: 'video'|'reel', id, url } for a playable video (url is the clean, canonical address).
 */
export function parseFacebookUrl(input) {
  const url = toUrl(input);
  if (!url || !isFacebookHost(url.hostname)) return null;

  if (/^fb\.watch$/i.test(url.hostname)) {
    const code = url.pathname.split('/').filter(Boolean)[0];
    if (!code) return { error: SHARE_HELP };
    return { share: true, url: `https://fb.watch/${code}/` };
  }

  const path = url.pathname.replace(/\/+$/, '') || '/';
  const q = url.searchParams;

  let m = /^\/reels?\/(\d{5,25})/.exec(path);
  if (m) return { kind: 'reel', id: m[1], url: `https://www.facebook.com/reel/${m[1]}` };

  m = /^\/(?:([^/]+)\/)?videos\/(?:[^/]+\/)?(\d{5,25})/.exec(path);
  if (m) {
    const owner = m[1] && m[1] !== 'watch' ? `${m[1]}/` : '';
    return { kind: 'video', id: m[2], url: `https://www.facebook.com/${owner}videos/${m[2]}/` };
  }

  if (/^\/(?:watch(?:\/live)?|video\.php|video\/embed)$/.test(path) && NUMERIC_ID.test(q.get('v') || q.get('video_id') || '')) {
    const id = q.get('v') || q.get('video_id');
    return { kind: 'video', id, url: `https://www.facebook.com/watch/?v=${id}` };
  }

  if (path === '/plugins/video.php' && q.get('href')) {
    const inner = parseFacebookUrl(q.get('href'));
    if (inner && !inner.error && !inner.share) return inner;
  }

  m = /^\/share\/(?:([vrp])\/)?([A-Za-z0-9_-]+)/.exec(path);
  if (m) {
    if (m[1] === 'p') {
      return { share: true, post: true, url: `https://www.facebook.com/share/p/${m[2]}/` };
    }
    return { share: true, url: `https://www.facebook.com/share/${m[1] ? `${m[1]}/` : ''}${m[2]}/` };
  }

  if (path === '/watch') {
    return { error: 'This is the Facebook Watch feed, not a single video. Open the video itself and copy its link.' };
  }
  if (/^\/groups\//.test(path)) {
    return { error: 'Videos inside Facebook groups cannot be embedded on other sites, even in public groups. Watch it on Facebook instead.' };
  }
  if (/\/posts\/|^\/(?:permalink|story)\.php$/.test(path)) {
    return {
      error:
        'This is a link to a Facebook post. Owntube can only play the video itself: on Facebook, click the video (or its time stamp) so it opens on its own, then copy that address (facebook.com/…/videos/… or facebook.com/reel/…).',
    };
  }
  if (/^\/photo(\.php)?$|\/photos\//.test(path)) {
    return { error: 'This is a link to a Facebook photo, not a video.' };
  }
  return {
    error:
      'Could not find a video in this Facebook link. Use the link of a single public video or reel, like facebook.com/PageName/videos/123… or facebook.com/reel/123….',
  };
}

/**
 * Follows a Facebook share link (fb.watch/…, facebook.com/share/v/…) to the real
 * video address. Only reads the redirect headers; no page content is used.
 * Result: { ok: true, parsed } | { ok: false, error }
 */
export async function resolveFacebookShare(shareUrl, fetcher) {
  let current = shareUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    let res;
    try {
      res = await fetcher(current, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Owntube link check)' } });
    } catch {
      return { ok: false, error: `Could not reach Facebook to open this share link. ${SHARE_HELP}` };
    }
    const location = res.headers.get('location');
    if (!(res.status >= 300 && res.status < 400 && location)) break;
    let next;
    try {
      next = new URL(location, current).href;
    } catch {
      break;
    }
    if (/\/login|checkpoint/i.test(next)) {
      return {
        ok: false,
        error: `Facebook asks you to log in to open this link, so the video is probably not public. Only public videos can play outside Facebook. ${SHARE_HELP}`,
      };
    }
    const parsed = parseFacebookUrl(next);
    if (parsed && parsed.kind) return { ok: true, parsed };
    if (parsed && parsed.error) return { ok: false, error: parsed.error };
    current = next;
  }
  return { ok: false, error: `Could not find the video behind this share link. ${SHARE_HELP}` };
}
