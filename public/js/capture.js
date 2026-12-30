// Pictures of the video for notes. An uploaded video is read directly. YouTube,
// Facebook and Drive play inside their own frame, which a page may not read, so for
// those the picture is cut out of this tab: taken by the Owntube extension when that
// is switched on (extension/pictures.js), else you share the tab once per visit
// (Chrome or Edge on a computer). Nothing leaves this computer until you save.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let shared = null; // { stream, screen: <video> }

export const canShareTab = () => Boolean(navigator.mediaDevices?.getDisplayMedia);
let failed = false; // the extension did not answer: this visit shares the tab
/** The extension takes the pictures: no question, and no bar from Chrome. */
export const byExtension = () => !failed && document.documentElement.dataset.owntubePictures === 'on';
/** A picture can be taken now, without a question. */
export const isReady = () => byExtension() || isSharing();

let asked = 0;
/** This tab as it is on the screen, from the extension. */
function askExtension() {
  asked += 1;
  const id = `${Date.now()}.${asked}`;
  return new Promise((resolve, reject) => {
    const done = (fn, value) => {
      clearTimeout(timer);
      window.removeEventListener('message', onAnswer);
      fn(value);
    };
    const onAnswer = (e) => {
      if (e.source !== window || e.data?.owntube !== 'picture' || e.data.id !== id) return;
      if (!e.data.url) return done(reject, new Error(e.data.error));
      const img = new Image();
      img.onload = () => done(resolve, img);
      img.onerror = () => done(reject, new Error('No picture.'));
      img.src = e.data.url;
    };
    const timer = setTimeout(() => done(reject, new Error('No answer.')), 5000);
    window.addEventListener('message', onAnswer);
    window.postMessage({ owntube: 'take-picture', id }, location.origin);
  });
}

export const isSharing = () => Boolean(shared?.stream.getVideoTracks().some((t) => t.readyState === 'live'));

/** Asks for this tab, unless it is shared already or the extension takes the pictures. Call it from a click or a key. */
export async function shareTab() {
  if (isReady()) return;
  if (!canShareTab()) throw new Error('Pictures of this video need Chrome or Edge on a computer. Uploaded videos work everywhere.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'never', frameRate: { max: 30 } }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' });
  } catch {
    throw new Error('Without sharing this tab, Owntube can’t take a picture of the video.');
  }
  const screen = document.createElement('video');
  screen.muted = true;
  screen.playsInline = true;
  screen.srcObject = stream;
  shared = { stream, screen };
  await screen.play();
  await sleep(500); // Chrome’s “sharing this tab” bar pushes the page down
}

export function stopSharing() {
  shared?.stream.getTracks().forEach((t) => t.stop());
  shared = null;
}

function canvasOf(source, x, y, w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  c.getContext('2d').drawImage(source, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}

/** The picture of an uploaded video as it is now, in its own size. */
export function ownPicture(el) {
  if (!el?.videoWidth) throw new Error('The video has no picture yet. Try again in a moment.');
  return canvasOf(el, 0, 0, el.videoWidth, el.videoHeight);
}

/** What this tab shows of `box` (an element) now. An error with `again` set: try again, the tab is shared then. */
export async function tabPicture(box) {
  let screen = shared?.screen;
  if (byExtension()) {
    try {
      screen = await askExtension();
    } catch (err) {
      failed = true;
      throw Object.assign(new Error(`The Owntube extension took no picture (${err.message}) Reload this page to try it again.`), { again: true });
    }
  }
  const sx = (screen.naturalWidth || screen.videoWidth) / window.innerWidth;
  const sy = (screen.naturalHeight || screen.videoHeight) / window.innerHeight;
  if (!(sx > 0) || Math.abs(sx - sy) / sx > 0.03) {
    stopSharing();
    throw new Error('That was not this tab. Press the button again and share “This tab”.');
  }
  const r = box.getBoundingClientRect();
  const left = Math.max(0, r.left);
  const top = Math.max(0, r.top);
  const width = Math.min(window.innerWidth, r.right) - left;
  const height = Math.min(window.innerHeight, r.bottom) - top;
  if (width < 20 || height < 20) throw new Error('The video is not on the screen.');
  return canvasOf(screen, left * sx, top * sy, width * sx, height * sy);
}

export const SIZES = [['360', '360p (smallest)'], ['480', '480p'], ['720', '720p'], ['1080', '1080p'], ['original', 'Original size']];
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

/** The size a part of the picture is saved in. It is made smaller to fit, never larger. */
export function savedSize(canvas, size, part = WHOLE) {
  const w = canvas.width * part.w;
  const h = canvas.height * part.h;
  const short = Number(size);
  const long = Math.round((short * 16) / 9);
  const [maxW, maxH] = w >= h ? [long, short] : [short, long];
  const scale = short ? Math.min(1, maxW / w, maxH / h) : 1;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** `part` (shares of the picture: x, y, w, h) as a compressed file. */
export async function toFile(canvas, size, part = WHOLE) {
  const { width, height } = savedSize(canvas, size, part);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, canvas.width * part.x, canvas.height * part.y, canvas.width * part.w, canvas.height * part.h, 0, 0, width, height);
  const as = (type, quality) => new Promise((r) => c.toBlob(r, type, quality));
  const webp = await as('image/webp', 0.82);
  if (webp?.type === 'image/webp') return webp;
  const jpeg = await as('image/jpeg', 0.85); // Safari can't write WebP
  if (!jpeg) throw new Error('The picture could not be made.');
  return jpeg;
}
