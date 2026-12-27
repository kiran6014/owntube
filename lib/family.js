// The family: each account's own library, playlists shared with the other
// children, and the notification feed the Admin sees on the dashboard.
//
// Storage:
//   DATA_DIR/library.json               the Admin's library (the library from
//                                       before accounts existed becomes the Admin's)
//   DATA_DIR/users/<id>/library.json    each child's library
//   DATA_DIR/family.json                notifications and assignments
// Uploaded video files stay in DATA_DIR/uploads for everyone.

import { inSectionOrder } from './sections.js';
import path from 'node:path';
import { Store } from './store.js';
import { upgradeSite } from './practice.js';

const MAX_NOTIFICATIONS = 1000;
const SAFE_USER_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const emptyFamily = () => ({ version: 1, notifications: [], assignments: [], practice: [] });
export function normalizeFamily(d) {
  const out = emptyFamily();
  if (Array.isArray(d?.notifications)) out.notifications = d.notifications;
  if (Array.isArray(d?.assignments)) out.assignments = d.assignments;
  if (Array.isArray(d?.practice)) out.practice = d.practice.map(upgradeSite); // practice web pages (practice.js)
  for (const [k, v] of Object.entries(d || {})) if (!(k in out)) out[k] = v;
  return out;
}

export class Family {
  constructor({ dataDir, accounts, adminStore }) {
    this.dataDir = dataDir;
    this.accounts = accounts;
    this.adminStore = adminStore;
    this.libraries = new Map(); // child id -> Store
    this.store = new Store(path.join(dataDir, 'family.json'), emptyFamily, normalizeFamily);
  }

  async load() {
    await this.store.load();
    for (const u of this.accounts.children) await this.libraryFor(u.id);
    return this;
  }

  /** The Store holding a user's videos, playlists, notes, loops and texts. */
  async libraryFor(userId) {
    if (userId === 'admin') return this.adminStore; // also before the Admin account exists
    const u = this.accounts.byId(userId);
    if (!u) throw new Error('Unknown account.');
    if (u.role === 'admin') return this.adminStore;
    if (!SAFE_USER_ID.test(u.id)) throw new Error('Bad account id.');
    let s = this.libraries.get(u.id);
    if (!s) {
      s = await new Store(path.join(this.dataDir, 'users', u.id, 'library.json')).load();
      this.libraries.set(u.id, s);
    }
    return s;
  }

  /** Every account with its library (Admin first). */
  async all() {
    const out = [];
    for (const u of this.accounts.users) out.push({ user: u, store: await this.libraryFor(u.id) });
    return out.sort((a, b) => (a.user.role === 'admin' ? -1 : b.user.role === 'admin' ? 1 : a.user.name.localeCompare(b.user.name)));
  }

  /** The Admin's assignments for one child. */
  assignmentsFor(userId) {
    return this.store.data.assignments.filter((a) => a.userId === userId);
  }

  /** Id of the list that holds the single videos assigned to a child. */
  static assignedListId(userId) {
    return `assigned-${userId}`;
  }

  /**
   * Playlists other family members have shared that `userId` may see (read-only):
   * the Admin's shared playlists, the playlists and videos the Admin assigned to
   * this child, and the shared playlists of the other children.
   * The Admin sees children's playlists by opening their library instead.
   */
  sharedFor(userId) {
    const me = this.accounts.byId(userId);
    if (!me || me.role === 'admin') return [];
    // Only tasks that point into the Admin's library; the child already has their own.
    const assigned = this.assignmentsFor(me.id).filter((a) => a.from !== 'child');
    const assignedLists = new Set(assigned.filter((a) => a.kind === 'playlist').map((a) => a.targetId));
    const out = [];
    for (const u of this.accounts.users) {
      if (u.id === me.id || u.disabled) continue;
      const s = u.role === 'admin' ? this.adminStore : this.libraries.get(u.id);
      if (!s) continue;
      const byId = new Map(s.data.videos.map((v) => [v.id, v]));
      const owner = { id: u.id, name: u.name, role: u.role };
      const sectionName = new Map((s.data.sections || []).map((x) => [x.id, x.name]));
      for (const p of inSectionOrder(s.data)) {
        const isAssigned = u.role === 'admin' && assignedLists.has(p.id);
        if (!p.shared && !isAssigned) continue;
        const section = sectionName.has(p.sectionId) ? { id: p.sectionId, name: sectionName.get(p.sectionId) } : null;
        out.push({ owner, playlist: { ...p, ...(isAssigned ? { assigned: true } : {}), ...(section ? { section } : {}) }, videos: p.videoIds.map((id) => byId.get(id)).filter(Boolean) });
      }
      if (u.role === 'admin') {
        const videos = assigned.filter((a) => a.kind === 'video').map((a) => byId.get(a.targetId)).filter(Boolean);
        if (videos.length) {
          const list = { id: Family.assignedListId(me.id), name: 'Assigned to you', videoIds: videos.map((v) => v.id), skipped: [], assigned: true };
          out.push({ owner, playlist: list, videos });
        }
      }
    }
    return out;
  }

  /** A video another family member shared with `userId`, or null. */
  sharedVideo(userId, videoId) {
    for (const s of this.sharedFor(userId)) {
      const v = s.videos.find((x) => x.id === videoId);
      if (v) return v;
    }
    return null;
  }

  /** True when any library still uses this uploaded file (so it must not be deleted). */
  fileInUse(storedName) {
    const stores = [this.adminStore, ...this.libraries.values()];
    return stores.some((s) =>
      s.data.videos.some(
        (v) =>
          v.file?.storedName === storedName ||
          v.thumbnail === `/media/thumbnails/${storedName}` ||
          (v.subtitles || []).some((x) => x.storedName === storedName),
      ),
    );
  }

  /** Adds an entry to the Admin's notification feed (only for what children do). */
  notify(user, kind, text, extra = {}) {
    if (!user || user.role !== 'child') return Promise.resolve();
    return this.store.update((d) => {
      d.notifications.unshift({
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
        userId: user.id,
        userName: user.name,
        kind,
        text: String(text).slice(0, 300),
        ...extra,
        at: new Date().toISOString(),
        read: false,
      });
      if (d.notifications.length > MAX_NOTIFICATIONS) d.notifications.length = MAX_NOTIFICATIONS;
    });
  }
}
