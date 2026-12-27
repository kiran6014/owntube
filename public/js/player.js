// One player interface for three very different sources:
//  - YouTube: official IFrame Player API (privacy-enhanced youtube-nocookie.com host).
//    Never downloads the video; YouTube streams it as usual.
//  - Google Drive: Drive's own /preview embed. Drive offers no API for embedded
//    players, so speed, looping, time and "ended" are not available.
//  - Uploaded file: the browser's <video> element, with optional subtitle tracks.
//    Audio files (kind: 'audio') use <audio> the same way.
//  - Facebook: Facebook's official Embedded Video Player (JavaScript SDK). Public
//    videos only. It can play, pause, seek and report the time, but not change speed.
//
// Every player exposes: controllable, getTime(), seek(t), play(), pause(), toggle(),
// setRate(r), getRate(), rates(), setSubtitles(on), destroy().

import { h, fileUrl } from './ui.js';

const LANGUAGE_CODES = {
  french: 'fr', français: 'fr', francais: 'fr', english: 'en', spanish: 'es', español: 'es', german: 'de', deutsch: 'de',
  italian: 'it', portuguese: 'pt', japanese: 'ja', korean: 'ko', chinese: 'zh', mandarin: 'zh', russian: 'ru', arabic: 'ar',
  hindi: 'hi', telugu: 'te', tamil: 'ta', dutch: 'nl', swedish: 'sv', turkish: 'tr', polish: 'pl', greek: 'el',
};
export function languageCode(language) {
  const l = String(language || '').trim().toLowerCase();
  if (!l) return '';
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(l)) return l.slice(0, 2);
  return LANGUAGE_CODES[l] || '';
}

// ---------- YouTube ----------
let ytApi = null;
export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytApi) {
    ytApi = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        ytApi = null;
        reject(new Error('YouTube did not respond. Check your internet connection or any content blocker.'));
      }, 15000);
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        prev?.();
        resolve(window.YT);
      };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => {
        clearTimeout(timer);
        ytApi = null;
        reject(new Error('Could not load the YouTube player. Check your internet connection or any content blocker.'));
      };
      document.head.append(s);
    });
  }
  return ytApi;
}

export const YT_ERRORS = {
  2: 'YouTube says this video ID is invalid.',
  5: 'This video can’t be played in the embedded HTML5 player.',
  100: 'This video was removed or made private by its owner.',
  101: 'The owner of this video does not allow it to be played on other sites.',
  150: 'The owner of this video does not allow it to be played on other sites.',
  152: 'This video can’t be embedded.',
  153: 'YouTube blocked playback because the page did not send a referrer. Open Owntube via http://localhost, not a file:// path.',
};

function youTubePlayer(container, video, { onEnded, onError, onReady, onRate, subtitles, startAt, ownControls, sound }) {
  const target = h('div');
  container.append(target);
  let player = null;
  let ready = false;
  let destroyed = false;
  // The speed you chose. Kept here, never read back from YouTube: it reports the
  // speed late, so a loop gap could read its own 0.25× and keep it, and YouTube
  // may remember that slow speed for the next video.
  let wantRate = 1;
  let rateFixedAt = 0;
  let rateSetAt = 0; // YouTube reports a speed late: an echo of an earlier press is not a choice
  let held = false; // while hold() is on
  // Subtitles as you chose them on Owntube's CC button. YouTube loads its
  // captions again by itself after a seek (cc_load_policy, or your YouTube
  // caption setting), so a loop jumping back to A brought them back while the
  // button still said off. Every seek and every start of play now puts "off"
  // back, and so does YouTube loading its captions module (onApiChange).
  let wantSubs = Boolean(subtitles);
  // The sound you chose (mute button, volume slider). Kept here rather than read
  // back from YouTube: isMuted() can lag a moment behind mute()/unMute(), and
  // YouTube remembers "muted" for the next player too. Reading it back during a
  // loop's quiet gap once saved "muted" as your choice, and the sound never came
  // back. Now every hold(false), and every new player, puts back this choice.
  const want = { muted: Boolean(sound?.muted), volume: Number.isFinite(sound?.volume) ? sound.volume : 100 };
  function applySound() {
    if (!ready) return;
    try {
      if (sound) player.setVolume?.(want.volume); // with YouTube's own bar, its volume slider rules
      if (want.muted || held) player.mute();
      else player.unMute();
    } catch {
      /* player not ready */
    }
  }
  const lang = languageCode(video.language);

  loadYouTubeApi()
    .then((YT) => {
      if (destroyed) return;
      player = new YT.Player(target, {
        host: 'https://www.youtube-nocookie.com',
        videoId: video.youtubeId,
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          // Owntube draws its own control bar under the video: YouTube's bar,
          // title strip and hover overlay are not created at all.
          ...(ownControls ? { controls: 0, disablekb: 1, fs: 0 } : {}),
          iv_load_policy: 3, // no pop-up annotations over the video
          autoplay: 1,
          start: Math.floor(startAt ?? video.start ?? 0),
          cc_load_policy: subtitles ? 1 : 0,
          ...(lang ? { cc_lang_pref: lang, hl: lang } : {}),
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            ready = true;
            player.setPlaybackRate(wantRate);
            applySound();
            if (!subtitles) unloadCaptions();
            onReady?.();
          },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.ENDED) onEnded?.();
            if (!wantSubs && (e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING)) unloadCaptions();
          },
          // A speed picked in YouTube's own menu is your choice too.
          onPlaybackRateChange: (e) => {
            if (ownControls || !ready || held || e.data <= 0.25 || Date.now() - rateSetAt < 1500) return;
            wantRate = e.data;
            onRate?.(e.data);
          },
          onApiChange: () => {
            if (ready && !wantSubs) unloadCaptions();
          },
          onError: (e) => onError?.(YT_ERRORS[e.data] || `YouTube could not play this video (error ${e.data}).`, { youtube: true }),
        },
      });
    })
    .catch((err) => onError?.(err.message, { youtube: true }));

  function unloadCaptions() {
    try {
      player.setOption?.('captions', 'track', {});
    } catch {
      /* not supported */
    }
    try {
      player.unloadModule('captions');
      player.unloadModule('cc');
    } catch {
      /* not supported */
    }
  }

  return {
    kind: 'youtube',
    controllable: true,
    getTime: () => (ready ? player.getCurrentTime() : 0),
    getDuration: () => (ready ? player.getDuration() : 0),
    seek(t) {
      if (!ready) return false;
      player.seekTo(Math.max(0, t), true);
      if (!wantSubs) {
        unloadCaptions();
        setTimeout(() => !destroyed && !wantSubs && unloadCaptions(), 400); // after YouTube reloads them
      }
      return true;
    },
    play: () => ready && player.playVideo(),
    pause: () => ready && player.pauseVideo(),
    isPaused: () => !ready || player.getPlayerState() !== 1,
    isEnded: () => ready && player.getPlayerState() === 0,
    // A silent, almost frozen "pause" for the gap between loop repeats: muted,
    // slowest speed, still playing, so YouTube never shows its paused screen
    // (title bar, dimming, "More videos"). hold(false) puts speed and sound back.
    hold(on) {
      if (!ready) return;
      try {
        if (on && !held) {
          held = true;
          player.mute();
          player.setPlaybackRate(0.25);
        } else if (!on && held) {
          held = false;
          player.setPlaybackRate(wantRate);
        }
      } catch {
        held = false;
      }
      if (!on) applySound(); // always, even if nothing was held: sound back as you chose it
    },
    isHeld: () => held,
    /** Speeds the player up again if it is slower than you chose (not during a loop gap). */
    checkRate() {
      if (!ready || held || Date.now() - rateFixedAt < 2000) return;
      try {
        if (player.getPlaybackRate() < wantRate - 0.01) {
          rateFixedAt = Date.now();
          player.setPlaybackRate(wantRate);
        }
      } catch {
        /* ignore */
      }
    },
    /** Your mute choice (not the quiet of a loop gap). */
    isMuted: () => want.muted,
    setMuted(m) {
      want.muted = Boolean(m);
      applySound();
    },
    getVolume: () => want.volume,
    setVolume(v) {
      want.volume = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
      if (want.volume > 0 && want.muted) want.muted = false;
      applySound();
    },
    /** Puts the sound back if YouTube's player drifted from your choice (not during a loop gap). */
    checkSound() {
      if (!ready || held) return;
      try {
        if (player.isMuted() !== want.muted || (sound && player.getVolume && Math.abs(player.getVolume() - want.volume) > 1)) applySound();
      } catch {
        /* ignore */
      }
    },
    toggle() {
      if (!ready) return;
      if (player.getPlayerState() === 1) player.pauseVideo();
      else player.playVideo();
    },
    setRate(r) {
      wantRate = r;
      rateSetAt = Date.now();
      if (ready && !held) player.setPlaybackRate(r); // during a loop gap: when it ends
    },
    getRate: () => (ready ? player.getPlaybackRate() : wantRate),
    rates: () => (ready ? player.getAvailablePlaybackRates() : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]),
    // YouTube has no official caption toggle for embeds. loadModule/unloadModule
    // work in practice; the player's own CC button always works too.
    setSubtitles(on) {
      wantSubs = Boolean(on);
      if (!ready) return;
      try {
        if (on) {
          player.loadModule('captions');
          if (lang) player.setOption('captions', 'track', { languageCode: lang });
        } else unloadCaptions();
      } catch {
        /* ignore */
      }
    },
    destroy() {
      destroyed = true;
      try {
        // YouTube remembers mute for the next player: never leave it muted by a loop gap.
        if (ready && held && !want.muted) player.unMute();
      } catch {
        /* ignore */
      }
      try {
        player?.destroy();
      } catch {
        /* ignore */
      }
      container.replaceChildren();
    },
  };
}

/**
 * Reads the video IDs of a public or unlisted YouTube playlist using YouTube's
 * own embedded player (no API key, nothing downloaded). Resolves to an array of IDs.
 */
export async function readYouTubePlaylist(listId) {
  const YT = await loadYouTubeApi();
  return new Promise((resolve, reject) => {
    const holder = h('div', { style: 'position:fixed;left:-10000px;top:0;width:320px;height:180px;', 'aria-hidden': 'true' });
    const target = h('div');
    holder.append(target);
    document.body.append(holder);
    let done = false;
    let poll = null;
    let player = null;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      try {
        player?.destroy();
      } catch {
        /* ignore */
      }
      holder.remove();
      fn(value);
    };
    const timer = setTimeout(
      () =>
        finish(
          reject,
          new Error('Could not read this playlist. Make sure it is set to Public or Unlisted on YouTube (private playlists can’t be read by other sites).'),
        ),
      20000,
    );
    player = new YT.Player(target, {
      host: 'https://www.youtube-nocookie.com',
      width: 320,
      height: 180,
      playerVars: { listType: 'playlist', list: listId, autoplay: 0, mute: 1, origin: window.location.origin },
      events: {
        onReady: () => {
          let last = -1;
          let stable = 0;
          poll = setInterval(() => {
            const ids = player.getPlaylist?.();
            if (Array.isArray(ids) && ids.length) {
              // wait until the list stops growing
              if (ids.length === last) stable += 1;
              else stable = 0;
              last = ids.length;
              if (stable >= 2) finish(resolve, [...new Set(ids)]);
            }
          }, 400);
        },
      },
    });
  });
}

// ---------- Google Drive ----------
function drivePlayer(container, video) {
  const iframe = h('iframe', {
    src: `https://drive.google.com/file/d/${encodeURIComponent(video.driveId)}/preview`,
    title: video.title,
    allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture',
    allowfullscreen: true,
    referrerpolicy: 'strict-origin-when-cross-origin',
  });
  container.append(iframe);
  const noop = () => {};
  return {
    kind: 'drive',
    controllable: false,
    getTime: () => null,
    getDuration: () => null,
    seek: noop,
    play: noop,
    pause: noop,
    isPaused: () => true,
    toggle: noop,
    setRate: noop,
    getRate: () => 1,
    rates: () => [1],
    setSubtitles: noop,
    destroy: () => container.replaceChildren(),
  };
}

// ---------- Facebook ----------
let fbSdk = null;
function loadFacebookSdk() {
  if (window.FB?.XFBML) return Promise.resolve(window.FB);
  if (!fbSdk) {
    fbSdk = new Promise((resolve, reject) => {
      const fail = (message) => {
        clearTimeout(timer);
        fbSdk = null;
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail('Facebook’s player did not load in time. Check your internet connection.'), 15000);
      if (!document.getElementById('fb-root')) document.body.prepend(h('div', { id: 'fb-root' }));
      window.fbAsyncInit = () => {
        clearTimeout(timer);
        window.FB.init({ xfbml: false, version: 'v25.0' });
        resolve(window.FB);
      };
      const s = h('script', { src: 'https://connect.facebook.net/en_US/sdk.js', async: true, crossorigin: 'anonymous' });
      s.onerror = () => fail('Facebook’s player could not load. Ad or tracker blockers (and some private-browsing modes) block it; allow connect.facebook.net for this page.');
      document.head.append(s);
    });
  }
  return fbSdk;
}

function facebookPlayer(container, video, { onEnded, onError, onReady, onShape, subtitles, startAt }) {
  const host = h('div', { class: 'fb-host' });
  container.append(host);
  const elId = `fbv-${Math.random().toString(36).slice(2, 9)}`;
  const href = video.facebookKind === 'reel' ? `https://www.facebook.com/watch/?v=${video.facebookId}` : video.url;
  let player = null;
  let destroyed = false;
  let paused = true;
  const tokens = [];
  let readyTimer = null;
  let resizer = null;
  let muteTimer = null;
  let hint = null;

  // Facebook draws its player at the width we ask for and picks the height from
  // the video's shape (a reel is about 9:16). Stretching that box cuts the video
  // off, so instead the whole player is scaled to fit our frame, wide or tall.
  function fit() {
    const ifr = host.querySelector('iframe');
    if (!ifr || destroyed) return;
    const w = ifr.offsetWidth;
    const hgt = ifr.offsetHeight;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (!w || !hgt || !cw || !ch) return;
    const scale = Math.min(cw / w, ch / hgt);
    host.style.transform = `translate(${(cw - w * scale) / 2}px, ${(ch - hgt * scale) / 2}px) scale(${scale})`;
    if (hgt > w * 1.2) onShape?.('tall');
    else if (w > hgt * 1.2) onShape?.('wide');
  }

  // Browsers only let a video start with sound after you've clicked on the page.
  // Facebook's player starts muted anyway, so ask it to unmute; if the browser
  // still keeps it muted, show a button that unmutes with your click.
  function showUnmuteHint() {
    if (hint || destroyed) return;
    hint = h('button', { class: 'unmute-hint', type: 'button', title: 'Turn the sound on' }, '🔇 Tap for sound');
    hint.addEventListener('click', () => {
      try {
        player.unmute();
        if (player.getVolume?.() === 0) player.setVolume(1);
        player.play();
      } catch {
        /* ignore */
      }
      setTimeout(checkMuted, 600);
    });
    container.append(hint);
    muteTimer = setInterval(checkMuted, 1000);
  }
  function checkMuted() {
    if (!player || destroyed) return;
    let muted = false;
    try {
      muted = player.isMuted();
    } catch {
      return;
    }
    if (muted) showUnmuteHint();
    else if (hint) {
      hint.remove();
      hint = null;
      clearInterval(muteTimer);
    }
  }
  function tryUnmute() {
    try {
      player.unmute();
      if (player.getVolume?.() === 0) player.setVolume(1);
    } catch {
      /* ignore */
    }
    setTimeout(checkMuted, 1200);
  }

  const fail = (msg) => !destroyed && onError?.(msg, { facebook: true });
  loadFacebookSdk()
    .then((FB) => {
      if (destroyed) return;
      // Reels are tall: a narrow width keeps them a sensible size before scaling.
      const width = video.facebookKind === 'reel' ? 400 : Math.min(1280, Math.max(320, Math.round(container.clientWidth || 640)));
      host.append(
        h('div', {
          class: 'fb-video',
          id: elId,
          'data-href': href,
          'data-width': String(width),
          'data-allowfullscreen': 'true',
          'data-autoplay': 'true',
          'data-show-captions': subtitles ? 'true' : 'false',
          'data-show-text': 'false',
        }),
      );
      const onXfbml = (msg) => {
        if (destroyed || msg.type !== 'video' || msg.id !== elId) return;
        player = msg.instance;
        clearTimeout(readyTimer);
        let firstPlay = true;
        tokens.push(
          player.subscribe('startedPlaying', () => {
            paused = false;
            if (firstPlay) {
              firstPlay = false;
              tryUnmute();
            }
          }),
        );
        tokens.push(player.subscribe('paused', () => (paused = true)));
        tokens.push(player.subscribe('finishedPlaying', () => { paused = true; onEnded?.(); }));
        tokens.push(player.subscribe('error', () => fail('Facebook could not play this video. It may be private, removed, or not allowed outside Facebook.')));
        if (startAt) player.seek(startAt);
        tryUnmute();
        const ifr = host.querySelector('iframe');
        resizer = new ResizeObserver(fit);
        resizer.observe(container);
        if (ifr) resizer.observe(ifr);
        fit();
        onReady?.();
      };
      FB.Event.subscribe('xfbml.ready', onXfbml);
      tokens.push({ release: () => FB.Event.unsubscribe('xfbml.ready', onXfbml) });
      FB.XFBML.parse(host);
      readyTimer = setTimeout(() => {
        if (!player) fail('Facebook did not show this video. Only public videos and reels can play outside Facebook: if it is from a private profile, a group or “friends only”, watch it on Facebook.');
      }, 15000);
    })
    .catch((err) => fail(err.message));

  const ok = () => Boolean(player);
  return {
    kind: 'facebook',
    controllable: true,
    canChangeRate: false,
    getTime: () => (ok() ? player.getCurrentPosition() : 0),
    getDuration: () => (ok() ? player.getDuration() : 0),
    seek: (t) => ok() && player.seek(Math.max(0, t)),
    play: () => ok() && player.play(),
    pause: () => ok() && player.pause(),
    isPaused: () => !ok() || paused,
    toggle() {
      if (!ok()) return;
      if (paused) player.play();
      else player.pause();
    },
    setRate: () => {},
    getRate: () => 1,
    rates: () => [1],
    setSubtitles: () => {},
    destroy() {
      destroyed = true;
      clearTimeout(readyTimer);
      clearInterval(muteTimer);
      resizer?.disconnect();
      for (const t of tokens) {
        try {
          t?.release?.();
        } catch {
          /* ignore */
        }
      }
      try {
        player?.pause();
      } catch {
        /* ignore */
      }
      container.replaceChildren();
    },
  };
}

// ---------- Uploaded file ----------
function filePlayer(container, video, { onEnded, onError, onReady, onRate, subtitles, subtitleId, startAt }) {
  const audio = video.kind === 'audio';
  const el = h(audio ? 'audio' : 'video', {
    controls: true,
    playsInline: true,
    preload: 'metadata',
    autoplay: true,
    src: fileUrl(video),
  });
  for (const s of video.subtitles || []) {
    el.append(
      h('track', {
        kind: 'subtitles',
        label: s.label || 'Subtitles',
        srclang: languageCode(s.lang) || 'und',
        src: `/media/subtitles/${encodeURIComponent(s.storedName)}`,
        dataset: { id: s.id },
      }),
    );
  }
  let activeSub = subtitleId || video.subtitles?.[0]?.id || null;
  const applyTracks = (on) => {
    for (const track of el.textTracks) {
      const id = [...el.querySelectorAll('track')].find((t) => t.track === track)?.dataset.id;
      track.mode = on && id === activeSub ? 'showing' : 'disabled';
    }
  };
  el.addEventListener('loadedmetadata', () => {
    applyTracks(subtitles);
    if (startAt) el.currentTime = startAt;
    onReady?.();
  });
  el.addEventListener('ended', () => onEnded?.());
  // The browser's own menu can change the speed too. Loading or closing a file also resets it; that doesn't count.
  el.addEventListener('ratechange', () => el.readyState > 0 && onRate?.(el.playbackRate));
  el.addEventListener('error', () => {
    const code = el.error?.code;
    const msg = audio
      ? 'This audio file could not be played. Your browser may not know its format (MP3 and M4A play everywhere), or the file is missing on the server: in the playlist, press ✎ and choose “Replace the file”.'
      : code === 4
        ? 'Your browser can’t play this file’s format (some .mov, HEVC or AVI files won’t play in Chrome or Firefox). Convert it to MP4 with H.264 video and AAC audio, then upload it again.'
        : code === 2
          ? 'The video file could not be loaded. Is the Owntube server still running?'
          : 'This video file could not be played. It may be damaged, or it was removed from the data folder.';
    onError?.(msg, {});
  });
  container.append(el);
  // Chrome can open picture-in-picture by itself when you switch tabs while a
  // video plays, if the page offers it here. Other browsers ignore this.
  try {
    if (!audio) navigator.mediaSession?.setActionHandler('enterpictureinpicture', () => el.requestPictureInPicture().catch(() => {}));
  } catch {
    /* not supported */
  }
  return {
    kind: 'upload',
    controllable: true,
    element: el,
    getTime: () => el.currentTime,
    getDuration: () => el.duration,
    seek: (t) => {
      el.currentTime = Math.max(0, t);
    },
    play: () => el.play().catch(() => {}),
    pause: () => el.pause(),
    isPaused: () => el.paused,
    toggle: () => (el.paused ? el.play().catch(() => {}) : el.pause()),
    setRate: (r) => {
      el.playbackRate = r;
    },
    getRate: () => el.playbackRate,
    canPip: () => Boolean(!audio && document.pictureInPictureEnabled && !el.disablePictureInPicture),
    async togglePip() {
      if (document.pictureInPictureElement === el) await document.exitPictureInPicture();
      else await el.requestPictureInPicture();
    },
    rates: () => [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2],
    setSubtitles(on, id) {
      if (id) activeSub = id;
      applyTracks(on);
    },
    destroy() {
      if (document.pictureInPictureElement === el) document.exitPictureInPicture().catch(() => {});
      try {
        navigator.mediaSession?.setActionHandler('enterpictureinpicture', null);
      } catch {
        /* not supported */
      }
      el.pause();
      el.removeAttribute('src');
      el.load();
      container.replaceChildren();
    },
  };
}

export function createPlayer(container, video, options = {}) {
  container.replaceChildren();
  if (video.source === 'youtube') return youTubePlayer(container, video, options);
  if (video.source === 'drive') return drivePlayer(container, video, options);
  if (video.source === 'facebook') return facebookPlayer(container, video, options);
  return filePlayer(container, video, options);
}
