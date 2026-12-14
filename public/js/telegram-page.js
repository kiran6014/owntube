// Telegram page (Admin only): set up a Telegram bot for yourself and for each
// child. Links sent to a person's bot go into their library and playlist.
import { api } from './api.js';
import { h, toast, confirmDialog } from './ui.js';
import { when } from './family.js';

let ticket = 0;

export async function renderTelegram(view) {
  const mine = ++ticket;
  if (!view.querySelector('.telegram-page')) view.replaceChildren(h('div', { class: 'page-header' }, h('h1', {}, 'Telegram')), h('p', { class: 'muted' }, 'Loading…'));
  let data;
  try {
    data = await api.telegram();
  } catch (err) {
    view.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Could not load the Telegram page'), h('p', {}, err.message)));
    return;
  }
  if (mine !== ticket || !location.hash.startsWith('#/telegram')) return;
  const rerender = () => renderTelegram(view);
  const anySet = data.accounts.some((a) => a.status.configured);
  view.replaceChildren(
    h('div', { class: 'page-header' }, h('h1', {}, 'Telegram'), h('p', { class: 'sub' }, 'Send a YouTube or Facebook link to your own Telegram bot and it is added to Owntube. Each person can have their own bot.')),
    h('div', { class: 'family telegram-page' }, setupHelp(!anySet, data.defaultPlaylist), h('div', { class: 'family-grid' }, data.accounts.map((a) => botCard(a, data.defaultPlaylist, rerender)))),
  );
}

function setupHelp(open, def) {
  return h(
    'details',
    { class: 'panel help', open },
    h('summary', {}, h('b', {}, 'How to set up a bot (5 minutes, once per person)')),
    h(
      'ol',
      {},
      h('li', {}, 'In Telegram, open ', h('b', {}, '@BotFather'), ', send ', h('code', {}, '/newbot'), ', and choose a name and a username ending in “bot” (for example ', h('code', {}, 'maya_owntube_bot'), ').'),
      h('li', {}, 'BotFather answers with a ', h('b', {}, 'token'), ' like ', h('code', {}, '123456789:AAE…'), '. Copy it into the person’s card below. Keep it secret: anyone with it can control the bot.'),
      h('li', {}, 'The person opens ', h('b', {}, '@userinfobot'), ' in Telegram (on their own phone) and sends it any message: it answers with their numeric ', h('b', {}, 'Id'), '. Put that number in ', h('b', {}, 'Telegram user ID'), '. Only messages from that account are read.'),
      h('li', {}, 'Pick the playlist the videos go into (', h('b', {}, def), ' by default; it is created if needed), then ', h('b', {}, 'Save'), '.'),
      h('li', {}, 'The person opens their bot in Telegram, presses ', h('b', {}, 'Start'), ', and sends it links. The bot answers with what was added.'),
    ),
    h('p', { class: 'muted' }, 'Owntube asks Telegram for new messages (it only connects out to api.telegram.org), so nothing has to be opened to the internet. Make a separate bot for each person: Telegram lets only one program read a bot. What children add by Telegram shows on the Dashboard like everything else they add.'),
  );
}

function statusLine(s) {
  if (!s.configured) return h('span', { class: 'tag' }, 'not set up');
  if (!s.enabled) return h('span', { class: 'tag off' }, 'turned off');
  if (s.lastError) return h('span', { class: 'tag off', title: s.lastError }, `problem: ${s.lastError}`);
  if (s.running && s.bot) return h('span', { class: 'tag on' }, `on · @${s.bot}`);
  if (s.running) return h('span', { class: 'tag on' }, 'starting…');
  return h('span', { class: 'tag' }, 'saved · starts with Owntube');
}

function botCard(a, def, rerender) {
  const s = a.status;
  const u = a.user;
  const listId = `tg-pl-${u.id}`;
  const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: s.tokenHint ? `saved (${s.tokenHint}) · paste a new one to change` : '123456789:AAE…' });
  const tgId = h('input', { type: 'text', inputmode: 'numeric', value: s.telegramUserId || '', placeholder: 'e.g. 123456789' });
  const playlist = h('input', { type: 'text', value: s.playlist || def, list: listId, maxlength: 200 });
  const busy = async (btn, fn) => {
    btn.disabled = true;
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };
  const saveBtn = h('button', { class: 'btn primary', type: 'submit' }, 'Save');
  const testBtn = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      onclick: () =>
        busy(testBtn, async () => {
          const r = await api.telegramTest(u.id, token.value);
          toast(r.ok ? `The token works: this is @${r.bot}.` : r.error, r.ok ? 'info' : 'error');
        }),
    },
    'Test token',
  );
  return h(
    'section',
    { class: 'panel person' },
    h('h3', {}, u.name, h('span', { class: 'tag' }, u.role === 'admin' ? 'you' : 'child'), statusLine(s)),
    s.source === 'env' ? h('p', { class: 'muted', style: 'margin:0' }, 'Set with TELEGRAM_BOT_TOKEN when Owntube starts. Saving here replaces it (the environment settings are then ignored).') : null,
    s.lastImportAt ? h('p', { class: 'muted', style: 'margin:0' }, `Last link ${when(s.lastImportAt)} · ${s.imported} added since Owntube started`) : null,
    h(
      'form',
      {
        class: 'import-form',
        onsubmit: (e) => {
          e.preventDefault();
          busy(saveBtn, async () => {
            const r = await api.telegramSave(u.id, { token: token.value, telegramUserId: tgId.value, playlist: playlist.value, enabled: true });
            toast(r.status.running ? `Saved. ${u.name}’s bot is on.` : 'Saved.');
            rerender();
          });
        },
      },
      h('label', { class: 'field' }, h('span', {}, 'Bot token from @BotFather'), token),
      h('label', { class: 'field' }, h('span', {}, `${u.role === 'admin' ? 'Your' : `${u.name}’s`} Telegram user ID (from @userinfobot)`), tgId),
      h('label', { class: 'field' }, h('span', {}, 'Add videos to playlist'), playlist, h('datalist', { id: listId }, [...new Set([def, ...a.playlists])].map((n) => h('option', { value: n })))),
      h(
        'div',
        { class: 'controls' },
        saveBtn,
        testBtn,
        s.configured
          ? h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, async () => { await api.telegramEnabled(u.id, !s.enabled); rerender(); }) }, s.enabled ? 'Turn off' : 'Turn on')
          : null,
        s.source === 'page'
          ? h(
              'button',
              {
                class: 'btn danger',
                type: 'button',
                onclick: async () => {
                  if (!(await confirmDialog({ title: 'Remove this bot?', message: `Owntube stops reading ${u.name}’s bot and forgets its token. The videos already added stay.`, confirm: 'Remove' }))) return;
                  await api.telegramRemove(u.id).catch((err) => toast(err.message, 'error'));
                  rerender();
                },
              },
              'Remove',
            )
          : null,
      ),
    ),
  );
}
