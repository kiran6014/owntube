// The parent's OneDrive, where the pictures of video notes go. Owntube keeps only
// where each picture is (its OneDrive id and path), never the picture itself.
//
// Signing in uses Microsoft's "device code": Owntube shows a code, you type it on
// Microsoft's own page, and Owntube never sees your password. That needs no secret
// and no return address, so it works the same on localhost and on a server.
//
// Storage: DATA_DIR/onedrive.json
//   { clientId, refreshToken, account, folder: { id, path } | null }
// The refresh token opens your OneDrive files: keep the data folder private. It is
// not part of Export data.

import path from 'node:path';
import { Store } from './store.js';

const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'Files.ReadWrite User.Read offline_access';
const DEFAULT_FOLDER = 'Owntube notes';
const CLIENT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const ITEM_ID = /^[A-Za-z0-9!_.-]{1,200}$/;
const CHECK_EVERY = 5 * 60_000; // while all is well
const RECHECK_AFTER = 20_000; // after a problem
const MAX_PICTURE = 25 * 1024 * 1024;

const SIGN_IN = 'OneDrive wants you to sign in again. Press “Connect” in Settings.';
const NO_FOLDER = 'The OneDrive folder for your notes is gone. Choose another one in Settings.';

export class OneDriveError extends Error {
  /** kind: 'off' | 'signin' | 'folder' | 'full' | 'offline' | 'gone' | 'setup' | 'busy' | 'bad' */
  constructor(kind, message, status = 502) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
function clean(raw) {
  const f = raw?.folder;
  return {
    clientId: CLIENT_ID.test(raw?.clientId) ? raw.clientId : '',
    refreshToken: str(raw?.refreshToken, 10_000),
    account: str(raw?.account, 200),
    folder: typeof f?.id === 'string' && ITEM_ID.test(f.id) ? { id: f.id, path: str(f.path, 1000) } : null,
  };
}

const item = (id) => (id ? `/me/drive/items/${encodeURIComponent(id)}` : '/me/drive/root');
const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
/** "/Study/Owntube notes" of what OneDrive says about a file or folder. */
const pathOf = (it) => (it.root ? '/' : `${decoded((it.parentReference?.path || '').replace(/^.*?root:/, ''))}/${it.name}`);

/** A name OneDrive accepts: no " * : < > ? / \ |, no dot or space at the ends. */
export const fileName = (s) => s.replace(/["*:<>?/\\|#%\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.~]+|[\s.]+$/g, '').slice(0, 100).trim();

export class OneDrive {
  constructor(dataDir, { login = LOGIN, graph = GRAPH, fetcher = fetch, pollEvery = null, log = console } = {}) {
    this.store = new Store(path.join(dataDir, 'onedrive.json'), () => clean({}), clean);
    Object.assign(this, { login, graph, fetcher, pollEvery, log });
    this.access = null; // { token, until }
    this.refreshing = null;
    this.pending = null; // the sign-in that is going on: { code, url, until, clientId }
    this.problem = null; // { kind, message }
    this.space = null; // { used, total }
    this.checkedAt = 0;
    this.checking = null;
  }

  async load() {
    await this.store.load();
    return this;
  }

  get data() {
    return this.store.data;
  }

  get connected() {
    return Boolean(this.data.refreshToken);
  }

  /** What the page may know (never a token). state: 'off' | 'ok' | 'problem'. */
  status() {
    const p = this.pending;
    return {
      state: this.problem ? 'problem' : this.connected ? 'ok' : 'off',
      kind: this.problem?.kind || '',
      message: this.problem?.message || '',
      connected: this.connected,
      clientId: this.data.clientId,
      account: this.data.account,
      folder: this.data.folder?.path || '',
      space: this.space,
      pending: p ? { code: p.code, url: p.url } : null,
    };
  }

  #note(err) {
    if (['gone', 'off', 'bad'].includes(err.kind)) return; // says nothing about the connection
    this.problem = { kind: err.kind, message: err.message };
  }

  async #post(url, form) {
    let res;
    try {
      res = await this.fetcher(url, { method: 'POST', body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new OneDriveError('offline', 'Owntube could not reach Microsoft. Check the internet connection of the computer or server Owntube runs on.');
    }
    return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) };
  }

  // ---------- signing in ----------

  /** Starts a sign-in and waits for it in the background; status().pending has the code to show. */
  async connect(clientId) {
    const id = str(clientId, 100).trim();
    if (!CLIENT_ID.test(id)) throw new OneDriveError('bad', 'That is not an application ID. It looks like 1a2b3c4d-1234-1234-1234-1a2b3c4d5e6f.', 400);
    const { ok, body } = await this.#post(`${this.login}/devicecode`, { client_id: id, scope: SCOPE });
    if (!ok || !body.device_code) throw this.#setupError(body);
    const pending = { code: str(body.user_code, 40), url: /^https:\/\//.test(body.verification_uri) ? body.verification_uri : 'https://www.microsoft.com/link', until: Date.now() + (Number(body.expires_in) || 900) * 1000, clientId: id };
    this.pending = pending;
    this.#wait(pending, body.device_code, (Number(body.interval) || 5) * 1000);
  }

  cancelConnect() {
    this.pending = null;
  }

  #setupError(body) {
    const code = String(body.error_description || body.error || '');
    this.log.warn?.(`OneDrive sign-in: ${code.split('\n')[0].slice(0, 300)}`);
    if (/7000218|invalid_client/.test(code)) return new OneDriveError('setup', 'In Microsoft’s settings of your app, “Allow public client flows” is still off. Turn it on (step 3), save, and connect again.', 400);
    if (/700016|unauthorized_client|9002346|9002331/.test(code)) return new OneDriveError('setup', 'Microsoft does not know this application ID for personal accounts. Check the ID, and that the app accepts personal Microsoft accounts (step 2).', 400);
    return new OneDriveError('setup', `Microsoft refused: ${code.split('\n')[0].slice(0, 200) || 'no reason given'}`, 400);
  }

  async #wait(pending, deviceCode, every) {
    let gap = this.pollEvery ?? every;
    const fail = (err) => {
      if (this.pending !== pending) return;
      this.pending = null;
      this.problem = { kind: err.kind, message: err.message };
    };
    while (this.pending === pending) {
      await new Promise((r) => setTimeout(r, gap).unref?.());
      if (this.pending !== pending) return;
      if (Date.now() > pending.until) return fail(new OneDriveError('signin', 'The code was not used in time. Press “Connect” for a new one.'));
      try {
        const { ok, body } = await this.#post(`${this.login}/token`, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: pending.clientId, device_code: deviceCode });
        if (this.pending !== pending) return;
        if (ok && body.refresh_token) return await this.#signedIn(pending, body);
        if (body.error === 'authorization_pending') continue;
        if (body.error === 'slow_down') gap += 5000;
        else if (body.error === 'authorization_declined' || body.error === 'access_denied') return fail(new OneDriveError('signin', 'You said no on Microsoft’s page, so OneDrive is not connected.'));
        else if (body.error === 'expired_token') return fail(new OneDriveError('signin', 'The code was not used in time. Press “Connect” for a new one.'));
        else return fail(this.#setupError(body));
      } catch (err) {
        if (err.kind !== 'offline') return fail(err.kind ? err : new OneDriveError('setup', 'Connecting OneDrive did not work. Try again.'));
      }
    }
  }

  async #signedIn(pending, body) {
    this.#gotAccess(body);
    await this.store.update((d) => Object.assign(d, { clientId: pending.clientId, refreshToken: body.refresh_token }));
    try {
      const me = await this.#json('GET', '/me?$select=displayName,userPrincipalName,mail');
      const account = str(me.mail || me.userPrincipalName || me.displayName, 200);
      // Another account has other folders. The folder chosen before stays only if it is there.
      const known = this.data.folder && (await this.#folder(this.data.folder.id).catch(() => null));
      const folder = known || (await this.#defaultFolder());
      await this.store.update((d) => Object.assign(d, { account, folder: { id: folder.id, path: pathOf(folder) } }));
      this.problem = null;
      this.checkedAt = 0;
    } catch (err) {
      this.#note(err);
    }
    this.pending = null;
  }

  async #defaultFolder() {
    const there = await this.#json('GET', `/me/drive/root:/${encodeURIComponent(DEFAULT_FOLDER)}`).catch((err) => {
      if (err.kind !== 'gone') throw err;
      return null;
    });
    return there?.folder ? there : this.#makeFolder('', DEFAULT_FOLDER);
  }

  async disconnect() {
    this.pending = null;
    this.problem = null;
    this.access = null;
    this.space = null;
    await this.store.update((d) => Object.assign(d, { refreshToken: '', account: '' }));
  }

  // ---------- requests ----------

  #gotAccess(body) {
    this.access = { token: body.access_token, until: Date.now() + (Number(body.expires_in) || 3600) * 1000 - 120_000 };
  }

  /** Several requests at once share one renewal: Microsoft gives a new refresh token each time. */
  #token() {
    if (!this.connected) throw new OneDriveError('off', 'OneDrive is not connected. Connect it in Settings.', 409);
    if (this.access && Date.now() < this.access.until) return this.access.token;
    this.refreshing ||= (async () => {
      const used = this.data.refreshToken;
      const { ok, body } = await this.#post(`${this.login}/token`, { grant_type: 'refresh_token', client_id: this.data.clientId, refresh_token: used, scope: SCOPE });
      if (!ok || !body.access_token) {
        if (body.error === 'temporarily_unavailable' || !body.error) throw new OneDriveError('offline', 'Microsoft’s sign-in is not answering right now. Owntube tries again by itself.');
        throw new OneDriveError('signin', SIGN_IN);
      }
      this.#gotAccess(body);
      if (body.refresh_token) await this.store.update((d) => { if (d.refreshToken === used) d.refreshToken = body.refresh_token; });
      return body.access_token;
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async #request(method, url, { body, type, timeout = 30_000 } = {}) {
    for (let attempt = 0; ; attempt += 1) {
      const token = await this.#token();
      let res;
      try {
        res = await this.fetcher(url.startsWith('https:') || url.startsWith('http:') ? url : this.graph + url, {
          method,
          headers: { Authorization: `Bearer ${token}`, ...(type ? { 'Content-Type': type } : {}) },
          body,
          signal: AbortSignal.timeout(timeout),
        });
      } catch {
        throw new OneDriveError('offline', 'Owntube could not reach OneDrive. Check the internet connection of the computer or server Owntube runs on.');
      }
      if (res.ok) return res;
      const code = (await res.json().catch(() => ({})))?.error?.code || '';
      if (res.status === 401 && attempt === 0) {
        this.access = null;
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new OneDriveError('signin', SIGN_IN);
      if (res.status === 404 || res.status === 410) throw new OneDriveError('gone', 'That is no longer in your OneDrive.', 404);
      if (res.status === 507 || /quota/i.test(code)) throw new OneDriveError('full', 'Your OneDrive is full. Make room there, or save the note without its picture.', 507);
      if (res.status === 409) throw new OneDriveError('bad', 'There is already something with that name.', 409);
      if (res.status === 429 || res.status >= 500) throw new OneDriveError('busy', 'OneDrive is busy right now. Try again in a minute.');
      throw new OneDriveError('bad', `OneDrive refused this (${code || res.status}).`);
    }
  }

  async #json(method, url, body) {
    const res = await this.#request(method, url, body ? { body: JSON.stringify(body), type: 'application/json' } : {});
    return res.status === 204 ? null : res.json();
  }

  /** Runs `fn` and remembers whether OneDrive works, for the icon at the top. */
  async #watch(fn) {
    try {
      const r = await fn();
      this.problem = null;
      return r;
    } catch (err) {
      if (err instanceof OneDriveError) this.#note(err);
      throw err;
    }
  }

  // ---------- folders ----------

  async #folder(id) {
    const it = await this.#json('GET', item(id));
    if (!it.folder || it.deleted) throw new OneDriveError('gone', NO_FOLDER, 404);
    return it;
  }

  #makeFolder(parentId, name) {
    return this.#json('POST', `${item(parentId)}/children`, { name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' });
  }

  /** The folders in a folder ('' is the top): { id, path, up: id or null, folders: [{ id, name }] }. */
  async folders(id = '') {
    const here = await this.#folder(id);
    const folders = [];
    let next = `${item(id)}/children?$select=id,name,folder&$top=200`;
    for (let page = 0; next && page < 20; page += 1) {
      const r = await this.#json('GET', next);
      folders.push(...r.value.filter((x) => x.folder).map(({ id: i, name }) => ({ id: i, name })));
      // Only OneDrive's own address gets the token.
      next = r['@odata.nextLink']?.startsWith(`${this.graph}/`) ? r['@odata.nextLink'] : null;
    }
    folders.sort((x, y) => x.name.localeCompare(y.name));
    return { id: here.id, path: pathOf(here), up: here.root ? null : here.parentReference?.id || '', folders };
  }

  async makeFolder(parentId, name) {
    const clean = fileName(str(name, 200));
    if (!clean) throw new OneDriveError('bad', 'Give the folder a name.', 400);
    const made = await this.#makeFolder(parentId, clean);
    return this.folders(made.id);
  }

  async chooseFolder(id) {
    const f = await this.#folder(id);
    await this.store.update((d) => { d.folder = { id: f.id, path: pathOf(f) }; });
    if (this.problem?.kind === 'folder') this.problem = null;
  }

  // ---------- pictures ----------

  /** Saves a picture and returns where it is: { id, path }. */
  save(name, bytes, type) {
    return this.#watch(async () => {
      if (!this.connected) throw new OneDriveError('off', 'OneDrive is not connected. Connect it in Settings.', 409);
      if (!this.data.folder) throw new OneDriveError('folder', NO_FOLDER, 409);
      let it;
      try {
        it = await (await this.#request('PUT', `${item(this.data.folder.id)}:/${encodeURIComponent(name)}:/content?@microsoft.graph.conflictBehavior=rename`, { body: bytes, type, timeout: 60_000 })).json();
      } catch (err) {
        throw err.kind === 'gone' ? new OneDriveError('folder', NO_FOLDER, 409) : err;
      }
      return { id: it.id, path: pathOf(it) };
    });
  }

  /** The picture itself, passed on and not kept: { bytes, type }. */
  picture(id) {
    return this.#watch(async () => {
      const res = await this.#request('GET', `${item(id)}/content`);
      if (Number(res.headers.get('content-length')) > MAX_PICTURE) throw new OneDriveError('bad', 'That file is too big for a picture.');
      return Buffer.from(await res.arrayBuffer());
    });
  }

  /** To OneDrive's recycle bin. */
  async remove(id) {
    await this.#watch(() => this.#request('DELETE', item(id))).catch((err) => {
      if (err.kind !== 'gone') throw err;
    });
  }

  /** Looks whether OneDrive answers and the folder is there; at most once in a few minutes. */
  async check({ now = false } = {}) {
    if (!this.connected || this.pending) return;
    if (!now && Date.now() - this.checkedAt < (this.problem ? RECHECK_AFTER : CHECK_EVERY)) return;
    this.checking ||= (async () => {
      try {
        await this.#watch(async () => {
          if (!this.data.folder) throw new OneDriveError('folder', NO_FOLDER);
          const f = await this.#folder(this.data.folder.id).catch((err) => {
            throw err.kind === 'gone' ? new OneDriveError('folder', NO_FOLDER) : err;
          });
          // Moved or renamed in OneDrive: it is still the same folder.
          if (pathOf(f) !== this.data.folder.path) await this.store.update((d) => { d.folder = { id: f.id, path: pathOf(f) }; });
          const { quota } = await this.#json('GET', '/me/drive?$select=quota');
          this.space = quota?.total > 0 ? { used: quota.used, total: quota.total } : null;
          if (quota?.state === 'exceeded' || quota?.remaining === 0) throw new OneDriveError('full', 'Your OneDrive is full, so new pictures can’t be saved there.');
        });
      } catch (err) {
        if (!(err instanceof OneDriveError)) this.log.error?.(err);
      }
      this.checkedAt = Date.now();
      this.checking = null;
    })();
    await this.checking;
  }
}
