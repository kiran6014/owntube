# Owntube

A private video library for a family that runs on your own computer or server. It works like a simple YouTube-style library, but you choose the videos and their order. It's built for study: speed control, A-B sentence looping, timestamped notes, subtitles, reading and dictation. A parent (Admin) account manages the children's accounts.

- **Four sources, each with the right player**
  - **YouTube links** play in YouTube's official embedded player (privacy-enhanced `youtube-nocookie.com` mode). Videos are never downloaded or copied.
  - **Google Drive links** play in Drive's own preview player (`/file/d/<id>/preview`).
  - **Facebook links** (public videos and reels) play in Facebook's official embedded video player. Videos are never downloaded.
  - **Uploaded files** are saved to a folder on your disk and play in the browser's built-in player.
- **YouTube playlist import**: paste a playlist link, untick the videos you want to skip, and import. Later, **Check for new videos** fetches only what's new, and remembers what you skipped.
- **Library** with thumbnails, source badges, a language tag, search (titles and notes) and filters.
- **Playlists**: create them, add videos, and drag to reorder (on touch screens too; ↑/↓ buttons also work). Group them in **sections** in the menu, e.g. French › French playlist 1, French playlist 2.
- **Ordered playback** with Previous/Next, optional autoplay of the next video, and a queue beside the player.
- **Study tools** (YouTube, uploads and, except speed, Facebook):
  - speed from 0.5× to 2×, in steps of 0.1 (**−** and **+**)
  - jump back or forward 3 seconds
  - **A-B loop** with a repeat count (1, 2, 5, 7 or 10×, or forever) and an optional pause between repeats for shadowing
  - **saved loops**: keep as many A-B loops per video as you like, name them, and play them one after another
  - subtitles on/off
  - timestamped notes per video (click a time to jump back)
  - the app remembers where you stopped each video
- **Accounts for the family**: everyone logs in with an email and password. One **Admin** (the parent) adds accounts for the children, chooses which pages each child sees, sees what they add, manages their playlists and decides which playlists the brothers and sisters may see. Children add links only (no file uploads). See *Accounts: parent and children*.
- **Reading** (📖 in the menu): paste a text, read one from a web page, or import an article from Wikipédia, Vikidia or Wikisource in one click. Tag it A1–B2, tap any word for its meaning, take a short quiz after reading, and practise spelling with a **dictation** that is graded for words, accents and spelling, with scores per level.
- **Chrome extension (optional)**: on a child's Chrome, records which websites (domain only) they use and for how long, and shows it on the Dashboard. It tells the child plainly what it does, and the parent is warned if it goes quiet or is removed.
- **Earned fun time**: the parent marks playlists as fun time for a child. They open each day once all of that day's tasks are done, and every finished task earns minutes (unused minutes carry over). The server counts the minutes and stops the video when they run out.
- **Practice sites** (🎯 in the menu): the parent adds web pages such as Khan Academy or Duolingo for chosen children. They open in a new tab and Owntube times each session; the time shows on the Dashboard.
- **Rename videos** any time (✎ beside the title on the watch page, in playlists, or in the library menu). The old title is selected, so you just type the new one, and you can file the video in a playlist at the same time (**Tinbox** by default).
- **Mini player and picture-in-picture**: the video keeps playing in a corner when you scroll down to the study tools or notes.
- **Export and import** of your library, playlists, notes and saved loops as one file.
- **Phone, iPad and desktop layouts**, chosen automatically or forced with the **Layout** switch on the home page. Optional access from your phone or iPad over your home Wi-Fi, protected with a PIN.
- **Private by default**: it listens on `127.0.0.1` only, and everyone has to log in. There's no public sharing and no analytics.

## Requirements

- [Node.js](https://nodejs.org/) 20 or newer (`node --version` to check)
- A modern browser (Chrome, Edge, Firefox or Safari)

## Install and run

```bash
git clone https://github.com/kiran6014/owntube.git
cd owntube
npm ci
npm start
```

`npm ci` installs exactly the versions listed in `package-lock.json` and never changes that file. (`npm install` also works, but it can rewrite `package-lock.json`, which then blocks `git pull`. See *Updating* below.)

Then open **http://localhost:3000**. The first time, Owntube asks you to create the **Admin** account (your name, email and a password of at least 8 characters); after that, everyone logs in. Stop the app with `Ctrl+C` in the terminal. Your library is still there the next time you run `npm start`.

### Windows (PowerShell)

PowerShell often blocks `npm` with an error such as *"running scripts is disabled on this system"*. Use `npm.cmd` instead, which does the same thing:

```powershell
npm.cmd ci
npm.cmd start
```

**If port 3000 is already in use** (the terminal shows `EADDRINUSE`), pick another port with the `PORT` variable:

```powershell
$env:PORT=3010; npm.cmd start
```

Then open **http://localhost:3010**. The setting lasts until you close that PowerShell window. In the classic Command Prompt (`cmd`), use `set PORT=3010 && npm start`. On macOS or Linux, use `PORT=3010 npm start`.

Always open the app through `http://localhost:3000` (or your chosen port), not by double-clicking `index.html`. YouTube's player refuses to play on pages opened from a `file://` path.

### Updating

To get the latest version, stop Owntube (`Ctrl+C`) and run in the `owntube` folder:

```powershell
git restore package-lock.json
git pull
npm.cmd ci
npm.cmd start
```

`git restore package-lock.json` undoes any change an earlier `npm install` made to that file (it only holds version numbers, never your data). Without it, `git pull` can stop with *"Your local changes to package-lock.json would be overwritten"*. Your library in `data/` is never touched by these commands.

### Settings (optional environment variables)

| Variable        | Default     | What it does |
| --------------- | ----------- | ------------ |
| `PORT`          | `3000`      | Port to listen on. |
| `HOST`          | `127.0.0.1` | Only this computer can reach the app. `npm run start:lan` uses `0.0.0.0` instead, so phones and tablets on your network can open it (see *Phone and iPad*). |
| `ACCESS_PIN`    | (none)      | Optional extra lock before the login page: other devices must enter this PIN once. This computer never needs it. |
| `TRUST_PROXY`   | `loopback`  | Which reverse proxy to trust for `X-Forwarded-*` headers (Express *trust proxy* setting). The default trusts a proxy on the same machine, such as Caddy or nginx. |
| `COOKIE_SECURE` | (auto)      | `true` always marks the login cookie *Secure* (HTTPS only). Without it, the cookie is Secure whenever the page was opened over HTTPS. |
| `DATA_DIR`      | `./data`    | Where the library and uploaded files are stored. |
| `MAX_UPLOAD_MB` | `4096`      | Largest video file you can upload, in MB. |
| `MAX_FILE_MB`   | `50`        | Largest picture, PDF or audio file for a playlist, in MB. |
| `FILES_DIR`     | `data/files` | Where those files are stored. In Docker it is `/files`, a volume of its own (`OWNTUBE_FILES` in `.env`). |
| `OWNTUBE_URLS`  | (none)      | Addresses to show under *Settings › Phone & iPad*, comma-separated (useful in Docker or with Tailscale). |
| `VERIFY_LINKS`  | `true`      | When adding links, ask YouTube/Drive whether the video exists and can be embedded. Set `false` to skip the check (for example when offline). |
| `TELEGRAM_BOT_TOKEN` | (none) | Turns on the Telegram import (see *Adding videos › From Telegram*). Keep it secret. |
| `TELEGRAM_USER_ID`   | (none) | Your numeric Telegram user ID. Only messages from this account are read. |
| `TELEGRAM_PLAYLIST`  | `Tinbox` | Playlist that videos sent by Telegram are added to. Created if it doesn't exist. |
| `GEMINI_API_KEY`     | (none) | Lets **💡 Explain** ask Google's Gemini API (see *Explain a subtitle*). Keep it secret. |
| `GEMINI_MODEL`       | `gemini-3.8-flash` | Which Gemini model answers. |

Example on macOS/Linux: `PORT=8080 MAX_UPLOAD_MB=8000 npm start`. On Windows PowerShell: `$env:PORT=8080; $env:MAX_UPLOAD_MB=8000; npm.cmd start`.

## Where your data is stored

Everything lives in the `data/` folder inside the project (or in `DATA_DIR`). It's ignored by git, so your videos are never committed.

```
data/
├── accounts.json       ← accounts (passwords only as scrypt hashes) and login sessions (only as hashes)
├── library.json        ← the Admin's videos, playlists, notes, skipped list, reading texts and scores (plain JSON)
├── library.json.bak    ← the previous version, kept automatically
├── users/<id>/library.json ← each child's own library, in the same format
├── family.json         ← the feed of what the children added, the tasks the parent assigned, and the practice sites
├── extension.json      ← Chrome extension links per child (token hashes only), last report, removed or not
├── explanations.json   ← Google's explanations saved on loops (parent only)
├── explain-run.json    ← the run over whole videos (what is asked, saved, failed) and the hash of the extension's explanations token
├── tef.json            ← TEF mode: tasks of each day (planned, done, minutes, your texts), loops learnt, lessons done, hidden instructions (parent only)
├── tef-tests.json      ← answers of the timed TEF tests (parent only)
├── onedrive.json       ← the connection to your OneDrive for the pictures of notes (parent only; keep it private)
├── vocab.json          ← your vocabulary: words, categories, when each comes back (parent only)
├── grammar-content.json ← the grammar lessons you imported (parent only)
├── grammar.json        ← your grammar answers, when missed questions come back, and the time on the Grammar page (parent only)
├── fun.json            ← fun-time settings per child: earned playlists, minutes per task, minutes saved, history
├── activity/<id>.json  ← each person's watch time per day and video, completed videos, heatmaps, practice sessions, time per website (extension)
├── telegram.json       ← number of the last Telegram message read (bot from environment variables)
├── telegram-bots.json  ← bots set up on the Telegram page, with their tokens (keep this folder private)
├── telegram/<id>.json  ← number of the last message read, per page bot
├── library-before-import-….json ← made when an import replaces the library
├── auto-loops.json     ← auto loops from YouTube captions: chapter words, caption languages, what each video got, recent runs
├── logs/auto-loops.log ← one line per video and run of the auto loops (kept to about 1 MB)
├── backups/auto-loops/ ← library.json as it was before each auto loops run (last 14)
├── uploads/            ← your uploaded video files
├── files/              ← pictures, PDFs and audio of the playlists (in Docker: a volume of its own, not in data/)
├── thumbnails/         ← thumbnails captured from uploaded videos and files
└── subtitles/          ← subtitle files (.srt is converted to .vtt)
```

To **back up** or **move** your library, copy the whole `data/` folder. Large video files are never put in browser storage. The browser only keeps small preferences: speed, subtitle on/off, autoplay, loop settings and where you stopped each video.

## Accounts: parent and children

**First start.** Open Owntube and create the **Admin** account: that's the parent. Everything that was already in your library becomes the Admin's library, so nothing is lost when you update.

- On the computer that runs Owntube, the setup page needs only your name, email and password.
- From another device (your phone, or a server you reach over the internet), the setup page also asks for a **setup code**. It is printed in the terminal when Owntube starts (with Docker: `docker compose logs owntube`). This stops a stranger from creating the Admin before you do.

**Adding children.** Open **👪 Family** in the menu and press **＋ Add a child**: a name, the email the child logs in with, and a password. On the Family page, for each child you can:

- **Open their library** to see and manage their videos and playlists exactly as they see them (a yellow box says whose library you're in; **← Back to mine** returns). You can add, rename, reorder and delete there.
- Choose **which pages they see**: Library, Playlists, Reading, Practice, Settings. The Admin always sees every page. A turned-off page is hidden in the child's menu and closed on the server too.
- Tick a playlist as **shared** so the brothers and sisters can see it (read-only, under *Shared with you*). Your own playlists have a **Children can see it** switch on the playlist page. When a child adds a note or a loop to a shared video, it goes into their own copy; the original is never changed.
- **Edit** the name and email, set a **New password** (children can't reset it themselves), or **Turn off** the account (logs the child out at once; their library is kept).

**What children can do.** Children have their own library, playlists, notes, saved loops and reading texts. They add videos by **pasting links** (YouTube, Google Drive, Facebook, YouTube playlists); they can't upload files, subtitle files or use export/import.

**What the children added.** Each video, playlist or reading text a child adds, and each assigned video they finish, appears in the feed at the top of the **📊 Dashboard**, with **Open** and **Remove**. A red number next to **📊 Dashboard** counts the ones you haven't seen. The feed is shown only in Owntube (no messages are sent anywhere).

**Your password.** Everyone can change their own password under **⚙ Settings › Your account**; this logs out their other devices. Logins stay valid for 30 days of not being used. Too many wrong passwords in a row make the login wait a few minutes.

### Tasks and watch tracking

**Assigning.** On the Family page, press **＋ Assign** on a child's card and pick one of **the child's own** playlists or videos (add them first with **View as**), and how often: **every day**, **every week** (Monday to Sunday) or **every month**. It appears on their **✅ My tasks** page, which is the first page children see. Fun-time (earned) playlists are left out of the list. Tasks made before 2026-12-15 point into your own library and keep working as before (the child sees those under **Shared with you**).

**Minutes a day.** The Assign dialog can also set a time goal: **5 to 120 minutes a day**. A task with a goal is done when the child has watched that many minutes of its videos for each day of the period (a weekly task of 20 min a day needs 140 minutes that week), instead of finishing every video. This is separate from the fun-time minutes a finished task earns.

**To do and Done.** *My tasks* splits the tasks into **To do** and **Done** for the current day, week or month, with a progress bar per video. A video is **done when 95 % of it was watched** in that period (watching it in several sittings counts; skipping ahead doesn't). Next day, week or month the task starts again. A playlist task is done when every video in it is done.

**By hand.** On the child's card, **Mark done** completes a task for the current period (for example when a video can't be tracked), and **Undo** takes that back. **✕** removes the task; the watch history stays.

**What is tracked**, for everyone who logs in (parent included), while a video plays:

- **watch time** per day and per video (only while it really plays),
- which parts were watched and how often: the **heatmap**. Under each video, a bar shows the most-watched parts (darker = more often) and lists the most-replayed stretches; click one to jump there. **A-B loops count**: every repeat adds to the heatmap and to the loop count. When the parent opens a child's library, the bar shows the child's heatmap.
- **completion**: the first time 95 % of a video was watched.

The parent's feed also says when a child **finishes** an assigned video. **Google Drive** videos can't be tracked (Drive's player can't be read): use **Mark done** for those. The day is the day on the watching device's clock.

### Dashboard

**📊 Dashboard** (parent only) shows everyone on one screen, you included, for the last **7, 14 or 30 days**:

- **Today**, **this week** (since Monday) and the whole period, plus a bar per day of the time spent watching (hover a bar for the number, or open **Show as a table**);
- for each child, **tasks assigned vs done** in the current day, week or month;
- **time per video**, with how much of it was watched and how many loop repeats;
- the **most replayed parts** (which stretch, how many times), a good sign of where a child finds it hard;
- **practice sites**: time on each site and the latest sessions;
- **recent saves and finished tasks**, and at the top the feed of everything the children added.

### Earned fun time

Some playlists can be **earned**: a child watches them only after the day's work is done, and only for the minutes they earned.

**Setting it up.** On **👪 Family**, each child's card has **🎮 Fun time**. Tick **earned** next to the playlists that are fun time. You can pick the child's own playlists, or yours that the child can see (shared with *Children can see it*, or assigned). Set **minutes per finished task** (15 by default). **± Minutes** adds a bonus or takes minutes away.

**How it works for the child.**

- Each day, fun-time playlists are **locked until every task on *My tasks* is done**: today's daily tasks, and this week's and this month's tasks that aren't done yet. *My tasks* shows a 🔒 or 🎮 box with how many tasks are left and the minutes saved. If you add a task during the day, fun time locks again until it's done too.
- Once everything is done, **each finished task earns the minutes** you set, once per task and period (a weekly task pays once a week).
- **Unused minutes carry over** to the next day. Only the daily unlock starts again each day.
- While a fun-time video plays, the minutes count down (shown under the title). **Paused time is free**, but pressing play again checks the balance on the server first. At zero, the video stops and the child goes back to the library.
- Lessons and other playlists have no locks and **no required order**: the child can watch any video in any order.

**Why it can't be skipped from the page.** The server decides, not the page. A child's library doesn't contain the address of a fun-time video (no YouTube id, file or link) until the server hands out a **play pass**, which it only does when tasks are done and minutes are left. The page reports every 15 seconds and on every play or pause, and the server charges the time that passed while playing (a page that goes quiet still pays for up to a minute, and its pass runs out after 90 seconds). Uploaded fun-time files are only served to a child holding a pass. Re-adding the same YouTube link, or copying the video to another playlist, doesn't get round it: the video is recognised by what it plays. Children can't take videos out of a fun-time playlist or delete it.

**Limits.** Owntube controls Owntube. A child who opens YouTube itself can still watch YouTube there; to control that, use the Chrome extension and your browser's or router's parental controls. Google Drive's player can't report pause, so a Drive fun-time video counts while it's open.

### Practice sites (Khan Academy, Duolingo, any web page)

**Adding a site.** Open **🎯 Practice** and press **＋ Add a site**: the web address, a name, and which children see it. Ticking a child also switches their Practice page on. Settings per site: **minutes a day** (default 15), **sessions a day** (default 1) and **pause after no activity** (default 3 minutes). **✎ Edit** and **Remove** are on each card; removing a site keeps the time already practised.

**Daily time and sessions.** Each site has its own minutes a day: a session never gets more than what is left of today's minutes, and the server stops crediting time at the limit whatever the page or the extension does. With one session a day (the default), the site is **done for today** once its session ends, by **✓ Done**, the time limit, no activity or the tab closing. A session only counts once it has **a minute** of practice, so opening a site by mistake doesn't use it up. The child's card says how much is left, *✓ Done for today* or *🔒 Locked*, and the server refuses to start a site that is done or locked. Everything opens again the next day.

**Order between sites (optional, off by default).** In a site's dialog, next to each child, **Opens after** can name another site, for example Duolingo *After Khan Academy*. That site then stays **🔒 locked** for that child until the first site is **finished for today** (its minutes or its sessions are used up), and the child's card says *Opens after you finish Khan Academy today*. The order is per child: another child can have no order, or a different one. An order that goes in a circle (A after B, B after A) is refused. Removing a site frees the sites that waited for it.

**Reminders and closing the site.** At **5, 2 and 1 minutes left** the child is reminded: in the Owntube tab's title, as a message in Owntube, and as a browser notification if the child pressed **Allow reminders** on the Practice page. When the time is up, the session ends.

- With the **Chrome extension** (below) connected and its notice read, the extension shows its own reminders as Chrome notifications (with the minutes left on its toolbar icon) and **closes the site's tabs** when the time is up, then tells Owntube: the session says *tab closed by the extension* and the parent's feed gets a line.
- **Without the extension** (not installed, not connected, another browser, an iPad), Owntube can't close another tab. The Practice page says so in plain words, and the time still **stops counting** at the limit on the server.

**How the time is kept.** Sites like Khan Academy and Duolingo don't allow being shown inside another page, so **▶ Start** opens the site in a **new tab** and the Owntube tab keeps the clock. A bar at the bottom of Owntube shows the site, the time and whether it's counting:

- it **counts while Owntube is hidden**, which is when the child is on the practice tab;
- it **pauses when the child comes back to Owntube**;
- with the **activity check** switched on (button on the Practice page, Chrome and Edge only), it also **pauses when the mouse and keyboard haven't been used** for the site's no-activity minutes;
- **✓ Done** ends the session. A session also ends when **today's time** for the site is used up, after **15 minutes paused**, or when the Owntube tab is closed (the server closes it 3 minutes after the last report). Reloading Owntube picks the running session back up. The bar also shows the time left today.

The page reports to the server every 20 seconds, and the server never credits more than the time that really passed, so a page that was asleep or stopped can't add time. Each session is saved under the child with the site, start time and minutes. It shows on the **📊 Dashboard** under **🎯 Practice sites** (today, this week, the period, time per site, and the latest sessions with how each ended), and in the parent's feed when a session of a minute or more ends.

**What the clock can't see.** The Owntube tab can't look inside the other tab, so "counting" means "not on Owntube". If a child leaves Owntube for something else, the clock keeps running until the activity check, the time limit or **Done** stops it. Without the activity check (Firefox, Safari, iPad), only the time limit and **Done** stop it. For exact time per website on a Chrome computer, see *Chrome extension: time per website* below.

**When the time is up.** Each site has its own choice in its dialog:

- **Force close** (default): the session ends and the extension closes the site's tabs. For games and fun sites such as Duolingo.
- **Let them finish what they're doing**: the child is told that today's time is done, but the site stays open and the clock keeps counting until **✓ Done**. For learning sites such as Khan Academy. Extra time counts as practice (so it also earns fun minutes), up to 4 hours a day on one site.

### "Still there?" checks

So a child can't leave a video or practice site running to earn minutes. On **👪 Family**, each child's card has **👋 "Still there?" checks** (on by default):

- **No activity**: after 2 minutes (1 to 30) without mouse, keys or touch while time counts, the video and the clock stop and a box asks *Still there?*
- **Random check**: about every 10 minutes (8 to 12), the child types a word or taps the right button, because a mouse can be jiggled.
- **No answer in 30 seconds**: the video or practice session ends and its tab closes. Time earned before the question is kept, and your feed gets a line. The unanswered session doesn't use up the day's session, so the child can come back for the rest of today's minutes, and a site that waits for this one stays locked.

For practice sites, the Chrome extension (1.4.0 or newer) asks in a small window over the site. **Without it**, Owntube asks in its own tab with a sound, gives 60 seconds, and ends the session, but it can't see activity on the site (unless the *activity check* is allowed) and can't close tabs. Not checked: fun-time videos (they spend minutes), Google Drive videos (they aren't timed) and the phone app. Owntube can't see the mouse moving over YouTube's own player, so a child who only does that is asked too.

### Chrome extension: time per website

**Getting it.** **⚙ Settings › Chrome extension › Download extension** (parent only) gives the version that belongs to your Owntube as a zip, with the steps to install or update it.

The `extension/` folder holds **Owntube Activity**, a small Chrome extension (Manifest V3) for a child's Chrome. It records **which websites** the child uses and **for how long**, and sends that to the Dashboard.

**Practice time limits.** While a practice session runs in Owntube, the extension asks Owntube for the time left (`GET /ext/practice`, with the token), about once a minute and right at each reminder. It shows a Chrome notification at 5, 2 and 1 minutes left, and when the time is up it **closes every tab of that practice site** (the site's domain and its subdomains) and reports it (`POST /ext/practice/<session>/closed`). It doesn't block the site afterwards: opening it again outside Owntube simply isn't counted as practice. This needs the `notifications` permission (version 1.1.0); Chrome may ask to re-enable an unpacked extension after the update. Like the time per website, it only works after the child read the notice, which now says this too.

**What it records, and what it doesn't.** Only the website's domain (for example `khanacademy.org`), seconds per day and the start and end time of each visit, counted while a Chrome window is in front and the mouse or keyboard was used in the last 2 minutes. It never records page addresses beyond the domain, page titles, what is typed, or page content. Incognito windows are not counted. The server also refuses anything that isn't a domain, a number of seconds or a start and end time.

**The child is told.** When it's installed, the extension opens a page that says in plain words what it records and that the parent sees it. **Nothing is recorded until the child presses *I have read this***, and the page opens again at every Chrome start until then. The same text is in the toolbar popup (puzzle piece › Owntube Activity), which also lists today's websites on that computer. The Dashboard shows *hasn't read the notice yet* in the meantime.

**Setting it up (on the child's computer).**

1. In Owntube, open **👪 Family**, and on the child's card press **🌐 Chrome extension › Make a token**. Copy the token: it is shown only once (Owntube keeps just a hash). **New token** replaces it; **Disconnect** stops it.
2. In the child's Chrome, open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and choose the `owntube-extension` folder from the download above (or the project's `extension` folder).
3. The extension's **Settings** page opens from the popup: paste the Owntube address (the one you open Owntube with, e.g. `https://owntube.example.com` or `http://192.168.1.20:3010`) and the token, then **Save and test**. It says *Connected for <name>*.
4. Let the child read the notice and press **I have read this**.

The extension sends its totals every 5 minutes (to `/ext/report`, with the token). Owntube must be reachable from that computer.

**On the Dashboard** each child's card gets **🌐 Websites**: whether the extension reports (✓ reporting, not reporting lately, removed), time today, this week and in the period, time per website, and **Visits: from – to**: every visit with its date, start time, end time, website and length, newest first, grouped by day. Times are shown in the **time zone of the browser you open the Dashboard in** (it is named above the list). A visit is one stretch on one website: switching to another site, or more than 90 seconds away (idle, Chrome in the background, another tab), starts a new one. The latest 40 are listed, with **Show all** for the rest of the period; visits are kept for 120 days. Visit times are recorded from extension version 1.2.0 on, so older days only have totals.

**If it's turned off or removed.**

- **Removed**: Chrome opens a page on Owntube that records it; the Dashboard says *removed* and the feed tells you.
- **Turned off, or Chrome not used**: the extension just goes quiet. Owntube can't tell a switched-off extension from a computer that's off, so it shows the time of the last report, and **warns you** (⚠ on the Dashboard and in the feed) when the child is using Owntube but the extension hasn't reported for over 20 minutes. If the child uses Owntube on another device (an iPad), this warning can be a false alarm.

**Making it hard to remove: Chrome policy.** An unpacked extension can be switched off or removed by anyone who can use that Chrome. For real tamper resistance, install it with Chrome's **managed policies**, so it is force-installed and can't be removed or turned off by the child:

- `ExtensionInstallForcelist` (or `ExtensionSettings` with `installation_mode: force_installed`) installs it and hides the remove and turn-off buttons. Chrome only force-installs extensions from an update address: the simplest is publishing it to the Chrome Web Store as **unlisted** (only people with the link find it). On Windows and macOS, Chrome only force-installs extensions from outside the Web Store when the computer is managed (joined to a domain, or enrolled in Chrome Browser Cloud Management). See Google's [Set Chrome app and extension policies (Windows)](https://support.google.com/chrome/a/answer/7532015).
- The address and token can come from policy too, so the child can't change them: the extension reads `serverUrl` and `token` from Chrome's managed storage (`extension/managed_schema.json`). On Windows: registry key `HKLM\Software\Policies\Google\Chrome\3rdparty\extensions\<extension id>\policy`, string values `serverUrl` and `token`. The Settings page then shows them read-only.
- Also worth setting: `IncognitoModeAvailability` = 1 (no Incognito windows), `DeveloperToolsAvailability` = 2, and blocking other browsers or guest profiles, since the extension only sees this Chrome profile.

Policies are documented, not automated: setting them depends on your computer. **Step by step for one Windows laptop**, including packaging the extension yourself (`.crx` and a local update manifest, made with `tools/extension-package.mjs`) or through the Web Store, and checking it in `chrome://policy`: **[docs/extension-windows-forceinstall.md](docs/extension-windows-forceinstall.md)**.

### On your own server (VPS) with HTTPS

Owntube can run on a rented server so the family can use it from anywhere, at an address such as `https://owntube.example.com`. **[docs/deploy-vps.md](docs/deploy-vps.md)** walks through it step by step for Ubuntu 24.04 and a Windows laptop: SSH key login, firewall, Docker, HTTPS with Caddy, moving your library, Telegram, the Chrome extension, daily backups, updates, and adding more apps to the same server later. The pieces it uses are in the repository:

- `deploy/caddy/`: a shared [Caddy](https://caddyserver.com/) reverse proxy (its own Docker Compose stack) that gets and renews HTTPS certificates. Each app is one small file in `sites/`.
- `docker-compose.vps.yml`: Owntube's server settings, switched on with `COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml` in `.env`. Owntube then opens no port on the server; only Caddy reaches it, over a private Docker network called `web`.
- `deploy/backup/backup-app.sh`: a nightly dated copy of an app's data folder, keeping the last 14 days (unchanged files are stored once).
- `deploy/auto/owntube-deploy.sh` and `.github/workflows/deploy.yml`: automatic deploy after each merge into `main` (backup, update, restart, health check, rollback if it fails). Setup is step 17 of the guide.

Behind the proxy:

- the login and PIN cookies are marked **Secure** (HTTPS only), **HttpOnly** and **SameSite** (set `COOKIE_SECURE=true` to force it even if HTTPS isn't detected);
- requests through the proxy never count as "this computer", so the setup code and `ACCESS_PIN` still apply, and wrong PIN tries are counted per visitor (not for everyone behind the proxy);
- `TRUST_PROXY` must match where the proxy runs: `loopback` (default) for Caddy or nginx on the same machine without Docker, `uniquelocal` for a proxy in another container (set by `docker-compose.vps.yml`);
- without Docker, start Owntube with `PORT=3010 npm start` (it listens on 127.0.0.1 only) and use `reverse_proxy 127.0.0.1:3010` in the Caddyfile;
- with nginx, pass the original host and protocol: `proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme;`, and allow big uploads with `client_max_body_size 4g;`.

`ACCESS_PIN` is optional on top of the login (required when using Docker).

## Adding videos

Click **Add video**.

### YouTube

Paste any video link: `youtube.com/watch?v=…`, `youtu.be/…`, `/shorts/…` or `/live/…`. The title is filled in automatically. If the owner has turned off embedding, or the video is private or deleted, the app says so instead of adding a broken entry. If YouTube's answer is unclear, the video is added with a warning. A video that becomes unavailable later shows a clear message in the player with a **Watch on YouTube** link, and, when **Autoplay next** is on, moves on to the next video after a few seconds.

**Your own videos, not public**: in YouTube Studio set **Visibility** to **Unlisted** and keep **Allow embedding** ticked. Unlisted videos are not in search or on your channel, but anyone with the link can watch them. **Private** videos can't be played in any other site or app, not even by you.

### YouTube playlist

Paste a playlist link (`youtube.com/playlist?list=…`). If you paste a video link that is inside a playlist, tick **Import the whole playlist instead**.

1. The app reads the list of videos using YouTube's embedded player (no API key needed).
2. Untick any video you want to skip, set the name and language, and click **Import playlist**.
3. Later, open the playlist and click **⟳ Check for new videos**. Only videos that are new since last time are offered. Videos you skipped are shown unticked at the bottom, so you can bring them back.
4. Removing a video from an imported playlist also marks it as skipped.

The playlist must be **Public** or **Unlisted** on YouTube. Private playlists, *Watch Later* and *Liked videos* can't be read by other sites. YouTube's embedded player loads at most about **200 videos** of a playlist.

### Google Drive

Paste the file's share link (`drive.google.com/file/d/…/view`). First make the file viewable:

1. In Google Drive, right-click the video and choose **Share**.
2. Under **General access**, choose **Anyone with the link**, role **Viewer**.
3. Click **Copy link** and paste that link into Owntube.

When adding, Owntube checks whether the file is public and warns you if it isn't. Folder links and Docs/Sheets links are rejected with an explanation.

### Upload a file

Choose a file from your computer. Accepted types are **.mp4, .m4v, .webm, .ogv/.ogg and .mov**, up to `MAX_UPLOAD_MB`. **MP4 with H.264 video and AAC audio** plays in every browser. Some `.mov` files (HEVC/H.265) only play in Safari. If a file won't play, convert it, for example with [HandBrake](https://handbrake.fr/) using the "Fast 1080p30" preset. The thumbnail and duration are read in your browser while uploading, so no extra software is needed.

**Subtitles for uploaded videos:** on the video's page, add one or more `.srt` or `.vtt` files (for example one per language). The **CC Subtitles** button (or `S`) turns them on and off, and a menu lets you choose between several tracks.

### Sections: grouping playlists

When the menu gets long, group playlists in sections, like in a notebook: **French** › French playlist 1, French playlist 2.

- **🗂** next to *Playlists* makes a section. Click its name to open or close it (remembered in this browser).
- **Put a playlist in it**: drag it there (hold it over a closed section to open it), or choose the **section** on the playlist's page. On touch screens press and hold first.
- **Move a section** by dragging its name. **⋯** renames it, moves it up or down, or deletes it. Deleting a section keeps its playlists.
- Every account has its own sections. Children see the playlists you share under the names of your sections.
- Sections are saved in `library.json` and are part of the export.

### Pictures, PDFs and audio in a playlist

Open a playlist and press **+ Picture, PDF or audio** (or drop files on the page). They live in playlists only: they are not in the Library, and they don't count toward practice, watch time, tasks, tests or fun time. Whoever can see the playlist sees them too.

- **Upload files**: one or several at once, up to 50 MB each (`MAX_FILE_MB`). Pictures: JPG, PNG, GIF, WebP. Documents: PDF. Audio: MP3, M4A, AAC, WAV, OGG, Opus, FLAC. The server looks inside the file, so a renamed file of another type is refused. iPhone HEIC photos must be saved as JPG first.
- **Google Drive link**: share the file as **Anyone with the link** first. If its name doesn’t tell, choose whether it is a picture, a PDF or audio. It opens in Drive's own viewer, so Drive audio has **no speed and no loops**. Upload the file to get them.
- **Note** (optional): a line shown with the file, such as "Do page 2".
- **Pictures** zoom with a click. **PDFs** open page by page with zoom, and remember the page. **Uploaded audio** has the speed, A-B loops, saved loops and notes of the videos, and keeps playing in the mini player while you look at a PDF.
- **✎** changes the title and the note, or puts a new file in the place of the old one (**Replace the file…**).
- Children can add Drive links to their own playlists, but not upload.
- An uploaded file is deleted when you remove it from the last playlist it is in.

### Facebook

Paste the link of a **public** Facebook video or reel. These links work best:

- `facebook.com/PageName/videos/123…`
- `facebook.com/watch/?v=123…`
- `facebook.com/reel/123…`

Short share links (`fb.watch/…` and `facebook.com/share/v/…`) are opened once by Owntube to find the real video address. This only works when the video is public. If it fails, open the link in your browser and copy the address from the address bar.

What to know:

- Only **public** videos from Pages and public profiles can play outside Facebook. Private, "friends only" and **group** videos can't, even in public groups. Links to **posts** don't work: click the video inside the post so it opens on its own, and copy that link.
- Facebook doesn't let other apps read a video's title or thumbnail, so **type a title** when you add it. The card shows an "f" placeholder.
- Facebook can't be checked in advance. If the player stays empty or shows an error, the video isn't public; use **Open on Facebook**.
- Facebook's player can play, pause, jump and report the time, so **A-B loops, saved loops, notes at the current time and auto-advance work**. **Speed control does not** (Facebook's player has no speed setting for other sites).
- Facebook's player script (`connect.facebook.net`) loads only when you open a Facebook video. Ad and tracker blockers often block it; allow it for `localhost` if the video doesn't appear. Facebook can see that you watched the video, as on any site that embeds it.

### From Telegram

Send a YouTube or Facebook video link to your own Telegram bot, from your phone or anywhere, and Owntube adds it to your library and to the playlist **Tinbox**. Handy when you find a video on your phone: tap *Share › Telegram › your bot*.

How it works: while it runs, Owntube keeps a connection open to Telegram and hears about new messages right away. The connection only goes out from your computer to Telegram, so nothing is opened to the internet and no web address or router change is needed. Owntube only reads messages from **your** Telegram account and ignores everyone else without answering.

**Easiest: the ✈ Telegram page.** The parent opens **✈ Telegram** in the menu. It has the setup steps and one card per person (you and each child), with the bot's status (on as @name, turned off, or the problem Telegram reported), when the last link arrived, and a form: **bot token**, the person's **Telegram user ID** and the **playlist** the videos go into (**Tinbox** by default, or pick one of that person's playlists). **Test token** checks a token with Telegram without saving; **Save** starts the bot right away; **Turn off** / **Turn on** and **Remove** are there too. Each child can have their **own bot**: links sent to it go into the child's library and playlist and show in the Dashboard feed. Use a separate bot per person (Telegram lets only one program read a bot). Tokens are kept in `data/telegram-bots.json` on the server, never shown again in the browser (only the last 4 characters) and never logged.

The environment variables below still work: they set up the parent's bot. A bot saved on the Telegram page replaces them.

**Set it up once with environment variables (about 5 minutes):**

1. **Create your bot.** In Telegram, open a chat with **@BotFather** (the official one, with a blue check mark), send `/newbot`, and choose a name (e.g. *My Owntube*) and a username ending in `bot` (e.g. `myname_owntube_bot`). BotFather answers with a **token** like `123456789:AAE…`. Treat it like a password: anyone with it can control the bot.
2. **Find your user ID.** Open a chat with **@userinfobot** and press **Start**. It replies with your **Id**, a number like `123456789`.
3. **Say hello to your bot.** Open the chat with your new bot (the `t.me/…` link from BotFather) and press **Start**. A bot can't write to you until you've done this.
4. **Start Owntube with the two settings.** In PowerShell, in the `owntube` folder:

   ```powershell
   $env:TELEGRAM_BOT_TOKEN="123456789:AAE...your token..."
   $env:TELEGRAM_USER_ID="123456789"
   $env:PORT=3010; npm.cmd start
   ```

   The window shows *Telegram import is on: links you send to @your_bot go to the playlist "Tinbox".* These settings last until you close that PowerShell window; set them again each time (or see below to make them permanent). On macOS/Linux: `TELEGRAM_BOT_TOKEN=… TELEGRAM_USER_ID=… PORT=3010 npm start`.
5. **Send a link** to your bot. It answers within a few seconds, for example *✓ Added to Tinbox: Leçon 1*. The video shows up in the open Owntube page within about 20 seconds.

**Using it**

- Several links in one message are all added. YouTube video links (also Shorts and `youtu.be`) and public Facebook videos and reels are accepted; other links get a "not added" answer. YouTube playlist links aren't; use *YouTube playlist* above.
- A video that is already in Tinbox isn't added twice. One that is in your library but not in Tinbox is added to Tinbox.
- Links you send while Owntube is off are picked up the next time it starts, as long as that is within **24 hours** (Telegram keeps waiting messages for 24 hours).
- If the internet drops, Owntube keeps trying, waiting a bit longer each time (up to 5 minutes).
- To use another playlist, set `TELEGRAM_PLAYLIST`, e.g. `$env:TELEGRAM_PLAYLIST="My inbox"`.
- **Settings & backup › Telegram import** shows whether it's on.

**Make the settings permanent on Windows** (optional): run once in PowerShell
`[Environment]::SetEnvironmentVariable("TELEGRAM_BOT_TOKEN", "123456789:AAE...", "User")` and the same for `TELEGRAM_USER_ID`, then open a **new** PowerShell window. They are stored in your Windows user account, not in the project folder. Remove them later by running the same command with `$null` as the value.

**Docker:** add these lines to your `.env` file (a fresh copy of `.env.example` already has them, empty) and run `docker compose up -d`:

```
TELEGRAM_BOT_TOKEN=123456789:AAE...
TELEGRAM_USER_ID=123456789
TELEGRAM_PLAYLIST=Tinbox
```

**Keep it to one copy.** Only one program can read a bot's messages at a time. If Owntube runs both on your PC and in Docker with the same token, the window shows *another program is reading messages for this bot*: turn Telegram off in one of them (leave `TELEGRAM_BOT_TOKEN` empty), or create a second bot.

**If something goes wrong**

- *TELEGRAM_BOT_TOKEN does not look like a bot token* or *the bot token was refused*: copy the token again from BotFather (`/mybots` › your bot › *API Token*). If you think someone else has it, choose *Revoke current token* there and use the new one.
- *TELEGRAM_USER_ID must be your numeric Telegram user ID*: use the number from @userinfobot, not your @username.
- The bot doesn't answer: check that Owntube is running and its window says *Telegram import is on*, and that you pressed **Start** in the bot chat. Messages from any other account are ignored on purpose.

## Studying with the player

| Key | Action |
| --- | --- |
| `Space` / `K` | Play or pause |
| `←` / `→` | Back / forward 3 seconds |
| `[` / `]` | Slower / faster |
| `A` / `B` | Set loop start / end (pressing `B` turns the loop on) |
| `-` / `+` | Move A earlier / later by 0.5 s (`=` works as `+`, no Shift needed) |
| `R` | Loop on or off |
| `X` | Clear the loop |
| `L` | Save the current A-B as a loop |
| `,` / `.` | Previous / next saved loop |
| `I` | Picture-in-picture (uploads) or mini player (YouTube, Drive, Facebook) |
| `S` | Subtitles on or off |
| `U` | Sound on or off (YouTube, on Owntube's own control bar) |
| `N` | Note: pause, choose a part of the picture, write |
| `C` | Snapshot: save the whole picture without pausing |
| `M` | Pause and write a note at this moment, without a picture |
| `>` / `P` | Next / previous video |
| `G` | Mark sentences: start or finish (see *Mark sentences* below) |
| `T` | Mark sentences: tap at the start of a sentence |
| `Backspace` | Mark sentences: undo the last tap |
| `F` | Focus: hide both side panes, or show them again |
| `{` / `}` | Hide or show the left menu / the right panel |
| `?` | Show the shortcuts |

These are the default keys. **Change them in ⚙ Settings › Keyboard shortcuts**: click a key, then press the new one (Esc cancels). Each action can have two keys, ✕ removes a key and **Reset all to the defaults** brings the original keys back. If the key you press already belongs to another action, Owntube says so and asks whether to move it; keys used twice are marked in red. Tab, Enter and Esc can't be shortcuts. Your keys are saved with your account (in your `library.json`), so they are the same on every computer you log in on; each child has their own.

A typical shadowing loop: press **A** at the start of a sentence and **B** at its end. Under *Repeats* set **🔁** to **5×** (with **−** and **+**, or click it for the list) and press **⏸** until it says **3s** (each press goes on: 1, 2, 3, 5 seconds, then 0s for no pause), then repeat the sentence aloud during each pause.

### Mark sentences (tap-to-mark loops)

The quickest way to cut a video into one loop per sentence, without a transcript:

1. On the Watch page press **✋ Mark sentences** (under *Saved loops*) or `G`. A yellow bar appears under the video.
2. Play the video and press `T` (or the big **Tap** button, handy on an iPad) **each time a sentence starts**.
3. Every tap after the first saves a loop from the previous tap to this one, named **Sentence 1**, **Sentence 2**… Tap once more at the end of the last sentence. `Backspace` (or **↶ Undo tap**) removes the last tap and the loop it made.
   A coloured badge in the yellow bar says what your next tap does: green **TS** = it *starts* a sentence (before the first tap), orange **TE** = it *ends* the open sentence (saving it as a loop) and starts the next one.
4. Press **Done** or `G`.

You hear a sentence start a moment before your finger presses the key, so each tap is moved **0.3 s earlier**. Change that in *Settings › Mark sentences › Tap offset* (0 to 1.5 s): raise it if loops cut off the first sound, lower it if they start with the end of the previous sentence. Fine-tune any loop afterwards with its A/B **− +** buttons.

These loops are marked as *auto* loops, like the ones from ⚡ Auto loops: **🗑 Remove auto loops** in the bar deletes them all to start again, and loops you saved yourself stay. Works with YouTube, Facebook and uploaded videos (not Google Drive, whose player Owntube can't read the time from). Going back in the video and tapping starts a new run of sentences from there.

### Focus mode and text brightness

- **Left menu and right panel**: on the Watch page, ☰ (top left) hides the menu and the **Hide tools ⇥** button under the video hides the right panel (Previous/Next, study tools, saved loops, notes); **◱ Focus** or `F` hides both, so the video gets the whole width. A hidden pane can still be opened over the page for a moment (☰, **⇤ Tools**); press **📌 Pin** in it to keep it shown again. On other pages the menu is always shown.
- **Text brightness**: the **☀** slider at the top right, beside **＋ Add video**, or *Settings › Focus & text brightness*, dims **all text in Owntube** (menu included) from 100% down to 40%, so white text on the dark background is softer on the eyes. The video itself is not dimmed, and text inside the YouTube or Facebook player is theirs. Needs a browser from 2023 or later (Chrome 111, Safari 16.2); older browsers keep normal text.
- Both are saved with your account, so they follow you to every device.

### Saved loops

Under **Study tools › Saved loops**, press the red **＋** in the *A-B* row (Save A-B, or `L`) to keep the current loop. The toolbar buttons are icons; hover one to see its name. The list follows the video's time order, so a loop you add lands where it belongs; the order button (**⏱ / ⇣ / ⇡**) switches to newest-added at the bottom or at the top. Loop numbers always follow the video's time order. Loops are saved with the video in `data/library.json`, so they're still there next time, and they're included in exports.

- Click a saved loop to play it with your repeat and pause settings. `⏮`/`⏭` (or `,`/`.`) go to the previous/next saved loop.
- **✎** renames a loop or adjusts its times (for example `1:23.4`). **✕** deletes it.
- **⛓ Continue mode** keeps loops back to back: moving a loop's B moves the next loop's A with it (and moving A moves the B before), and after Save A-B the next A starts at that B. Use it to fix loops made from inaccurate subtitles.
- **Selecting loops**: **Shift+click** a second loop (in the list or on the loop bar) to select it and everything between it and the one you were on; **Ctrl+click** (⌘ on a Mac) adds or removes a single loop; **Esc** clears the selection. **⇆ Shift time** then moves only the selected loops. When exactly two loops that follow one another are selected, **⨝ Merge** joins them into one.
- **⇆ Shift loops** moves every loop start and end by some seconds (for example +0.5 when loops cut the end of sentences; a minus number moves them earlier). It asks first whether your own loops move too, and the last number is remembered in this browser.
- Videos with saved loops carry a **🔁 number** badge on their thumbnail in the Library and playlists. Clicking a loop on the bar under the video scrolls the list to it.
- Under *Play*, **‹** and **›** go through **◯ Whole**, **◐ French** and **◑ English** (click the middle for the list). **◐ French** plays only the first half of each saved loop, so you can guess the English (**◑ English** is the other way round). **Show the English** gives the answer, **▶ Play the full loop** plays both halves once. The video stays visible; tick **Hide the video while testing** in the same menu if its subtitles give the answer away.
- Under *Repeats*, **⏭ › Then next saved loop** lets you work through a dialogue sentence by sentence: each loop plays its repeats, then the next one starts. **⏹ Then stop** pauses the video when the repeats are done.

**⚡ Auto loops: one loop per sentence.** Instead of setting A and B for every sentence, press **⚡ Auto loops** and give Owntube the words with their times:

- a **.srt or .vtt** subtitle file (choose the file, or a subtitle file already added to this uploaded video), or
- a **transcript pasted as text**. On YouTube, open the description (*…more*), press **Show transcript**, select the whole transcript, copy and paste it. Lines that start with a time (`0:05`, `1:02:03`, `[00:05]`) are used. Nothing is downloaded from YouTube.

Short lines are joined until the sentence ends (`.`, `?`, `!`), very short sentences join the next one, and a stretch without punctuation is cut after about 20 seconds. Each loop is named after its sentence. Auto loops sit next to your own loops; **Replace the auto loops made before** swaps only the automatic ones. Not available for Google Drive videos (their player can't be controlled).

### Explain a subtitle (ReadyServer, Google window or Gemini)

When a video's loops have French text, the line of the current loop shows under the video. **💡 Explain** (parent only) shows the explanation saved for that line. If none is saved yet, it asks with a French tutor prompt and the line, and the answer is **saved on the loop**, so next time it is there at once (**💡 Explain ✓**), also in the phone app. The button is also there while you guess half of a loop; the explanation then gives you the answer. The prompt is at the top of `public/js/explain-prompt.js`. ReadyServer and Gemini also get rules and four of Google's answers to copy, so that they write pronunciations in plain English letters, such as *(vwah-toor)*, and the same kind of tips.

**Whom it asks** is your choice, on **💡 Explanations** or with **Ask with** in the panel under the video:

| | How | Needs |
|---|---|---|
| **ReadyServer** (default) | The server asks the AI that ReadyServer offers free with its servers. When it is busy, it tries again up to three times. A slow answer is waited for, up to four minutes. | Owntube running on a server rented at [ReadyServer](https://readyserver.ai/) |
| **Google window** (backup) | Google AI Mode opens beside the video and stays open. The next lines go on in the same conversation, and you can ask your own questions there. | Nothing. With the Chrome extension the answers are saved for you |
| **Gemini** | The server asks Google's Gemini API. When it is busy, it tries again up to three times within a minute, then says what is wrong. | A free key in `.env` |

When ReadyServer can't answer, the panel says why and has **Ask in a Google window**.

**On a second screen.** **⧉ Own window** in the explanation moves it to its own browser window; drag that to your other screen. It shows the line and its explanation, goes along with the loops and with the next video, and **💡 Explain** answers there. Everything in the panel works there too. While you guess half of a loop it hides the answer. It closes together with Owntube, and the next time you press **💡 Explain** it opens again by itself, with the same size and, where the browser allows it, in the same place (Chrome may put a new window on the screen Owntube is on). **⇲ Back under the video**, or closing the window yourself, puts it back for good. If nothing opens, allow pop-ups for Owntube.

**Brightness.** The window has its own **🔆 Brightness** slider at the top, remembered in this browser. The slider in Owntube's top bar does not change this window.

**Learn and Test mode.** **L** and **T** in the *Saved loops* buttons (parent only, like the explanations). In **Learn mode** the open explanation, in its own window or under the video, shows the saved explanation of each loop as it starts. A line without one is not asked by itself: press **💡 Explain**, or **Explain all loops** beforehand. In **Test mode** the explanation of each loop is hidden until you press **👁 Show explanation** (or **💡 Explain**); **🙈 Hide** puts it away, and the next loop starts hidden again. The French and English line under the video stays; to hide half of that too, use **◐ French** or **◑ English** under *Play*.

**Comparing them.** Press **↻ Ask again** with another one: the last answer of each is kept. The buttons above the text switch between them and show how many seconds Gemini and ReadyServer took. **✓ Keep only this one** deletes the others.

- **Google window with the extension** (see below, version 1.6.0): the first line opens the window and starts the conversation. For the next line the extension brings the window to the front and puts the line in its box: press **Enter** there. Each answer is saved on its own loop. Your own questions in that window are not saved.
- **Google window without the extension**: copy Google's answer, paste it in the box under the video and press **Save**. For the next line press **💡 Explain** again: the line is copied, so click in the Google window, press **Ctrl+V** and **Enter** to go on in the same conversation. If nothing opens the first time, allow pop-ups for Owntube.
- **✎ Edit**, **🗑 Delete** (all answers to that line) and **↻ Ask again** are above a saved explanation. If you correct a loop's French later, the explanation is kept with a note. The same French line elsewhere in the video, and loops that are made again, use the same explanation.
- **Phone app**: with Gemini or ReadyServer the answer appears in the app. With the Google window, Google opens and nothing is saved.

**ReadyServer.** Nothing to set up. To check it, open **💡 Explanations** and press **Test the connection**. It has no key and no limit per day; requests wait in a queue when it is busy. `qwen3.6-27b` answers directly, `qwen3.8-27b` thinks first and is slower. It answers only on ReadyServer's private network, so not when Owntube runs at home. ReadyServer says that it logs the time, model and size of requests, but not what is asked or answered ([FAQ](https://readyserver.ai/faq/)).

**Setting up the Gemini key (once).**

1. Open [Google AI Studio › API keys](https://aistudio.google.com/apikey), sign in with your own Google account, press **Create API key** and copy it. The free use needs no card.
2. Put it in the `.env` file beside `docker-compose.yml`: `GEMINI_API_KEY=your-key`. Never put it in the repository.
3. Run `docker compose up -d` in that folder (without Docker: set the environment variable and start Owntube again).
4. Open **💡 Explanations** and press **Check the key**.

**Whole videos with Gemini or ReadyServer.** Press **Explain all loops** in the explanation under a video, or tick videos on **💡 Explanations** and choose **Ask with**. The server asks line by line with a short pause (Gemini 6 to 9 seconds, ReadyServer 1 to 3), and skips lines that are already saved. When the service is busy or Google's limit per minute is reached, it waits and tries again. When Gemini's free limit of the day is used up, it goes on by itself after midnight in California. It also goes on after Owntube was restarted. **Try now**, **Stop** and **Go on with** another one are on that page.

**The free limit** differs per model and account and Google changes it; [AI Studio shows yours](https://aistudio.google.com/rate-limit). For another model set `GEMINI_MODEL`, for example `gemini-3.5-flash-lite`.

**What Google gets.** Only the French and English text of the line and the tutor prompt: no names, titles, accounts or anything about the children. With free use, Google may use requests and answers to improve its products, and people may read them ([terms](https://ai.google.dev/terms)). The key is sent to Google only; it is not in `data/`, exports or logs, and Owntube's pages never show it.

**Adults only.** Google's terms ask for users of 18 or older, and exclude apps that are aimed at or likely to be used by people under 18. In Owntube only the parent account can use the key or read the explanations, but whether a family app fits those terms is for you to judge.

**Connecting your Chrome (once), for the Google window.** This is for your own computer, not a child's.

1. Install or update the extension (**⚙ Settings › Chrome extension**, version 1.6.0 or newer).
2. On Owntube open **💡 Explanations** and press **Make a token**.
3. Click the extension's icon › **Settings**. Under *On your own computer* (the lower box) paste the address and the token, press **Allow Google and connect**, and allow google.com when Chrome asks.

Without a child's token the extension records nothing on your computer. A child's copy never gets access to google.com: Chrome only gives it when you allow it on that settings page.

**Whole videos, overnight, with the extension.** On **💡 Explanations** tick the videos and press **💡 Explain … lines**. The list has three parts: videos marked 💬 (subtitles ready) first, then those not ready yet, then those that are all explained. The buttons above it show just one part (ticks on videos that are then hidden are taken off), and **⇅** changes the order: newest, title, or most lines to explain. Within a minute the extension opens one Google window and asks line by line, with a random pause of 1 to 10 seconds in between. Lines that already have an explanation are skipped, and each French line is asked once. Leave Chrome open, the laptop's lid open and the charger in; the screen may go dark. The page shows how far it is, and in the morning which lines failed and why, with **Try the failed again**. The list is kept by Owntube, so a run goes on by itself after Chrome or the server was restarted. **Stop** and **Go on** work at any time.

**When the extension stops by itself.** If Google shows a sign-in page or its *unusual traffic* check, the run stops at once and says so; Owntube does not answer such a page. It also stops after five failed lines in a row, because then Google's page has probably changed. Only `extension/google-answer.js` knows how to read that page.

**Google's rules.** Google's terms don't allow automated use of its search pages. The pauses keep the pace low, but they are no guarantee: Google can still notice, show a check, or limit AI Mode for you for a while. Asking single lines with the button is much less likely to run into that than long runs.

### Auto loops from YouTube captions (many videos at once)

For YouTube videos whose description lists chapters, like

```
00:00 Listen and learn French with Subtitles
03:33 Listen and practice French with English Translation
11:33 Listen French story for beginners faster
```

Owntube can make the loops for you, for all such videos in one go. It takes the chapter whose title contains **English Translation** (you can change the words) and saves **one loop per caption line** in it: from the line's start to the next line's start, the last one ending where the chapter ends. In these videos each line is one slide, with the French spoken and the English on screen, so every loop holds both. Tags like `[Musique]` are not loops, and newer YouTube captions that show a long line in two pieces at once count as one line.

**Videos that already have loops are never changed**, and nothing else in a video is touched. Loops made this way are marked as auto loops, like ⚡ Auto loops.

1. On **Settings › Auto loops from YouTube captions**, drag **🔁 Owntube loops** to your browser's bookmarks bar (once, in Chrome or Edge on your computer).
2. Open any video on **www.youtube.com** and click that bookmark. A small *Owntube loop helper* window opens and says it is connected to the YouTube tab. (Allow pop-ups for youtube.com if the browser asks.)
3. **Choose the videos**: pick a playlist (or *All videos*, or *Not in any playlist*), press **Choose all shown** or tick videos one by one, tick **Dry run** to see the loops without saving anything, and press **Start**. Leave both windows open: the YouTube tab loads each video (muted), reads its captions and description, and the helper shows what each video got, about 10 seconds per video.
4. When the loops look right, untick **Dry run** and press **Start** again.

Only the videos you choose are run, and only YouTube videos of the parent's library without loops (the list shows those; *Only videos without loops* can be turned off to see the rest, which can only be dry-run). Not every video needs chapters: videos without a chapter list are just skipped. A video is **skipped** when its description has no chapter list or no chapter with those words (tick *Also try videos skipped before* after you change the words), and shown as a **problem** when it has no French captions, a caption line seems to be missing (a loop would be over 60 seconds), or there are fewer than 3 lines. Problem videos are tried again next time. The Settings panel lists what each video got and opens the log.

**A stretch with no captions.** Sometimes YouTube writes no captions for a minute or two inside the chapter. The 60-second guard then skips the video and says "A loop would be 121 s long". In the loop helper, tick *Save loops around missing captions* (off by default, per run): the loops before and after the hole are saved, the hole stays uncovered, and the report lists it (for example 7:47–9:34) so you can fill it by hand with tap-to-mark or ✎.

**Marking loops as verified.** After you have checked (and fixed) a video's loops, press **✓** in the *Saved loops* toolbar on the watch page, or use **⋮ › ✓ Loops: mark as verified** on its library card. The thumbnail badge then shows 🔁 12 ✓ in green. On the Library page the *loop status* menu filters by **✓ Loops verified**, **🔁 Loops to check** (has loops, not verified yet) and **No loops**; playlist pages have the same menu. Verifying is only a mark you set: editing loops later does not remove it, and the auto loops run never sets or clears it.

Captions often come a little early or late. **Settings › Auto loops from YouTube captions** has *Move every loop boundary by (seconds)* for new loops (default 0); for loops already made, use **⇆ Shift loops** under Saved loops on a video.

**Videos with no French captions.** Some of these videos have only an English (auto-generated) caption track, because YouTube heard the whole video as English: the track then holds the French lines, as YouTube spelled them, and the English translation, mixed. Owntube uses that track when there is no French one, tells French and English lines apart by their words, and makes one loop per **French line plus its English line**, ending at the end of the English line (or where the next French line starts, if that is earlier, because YouTube keeps a caption on screen after the voice has stopped). Where YouTube didn't catch the French lines at all (often in the second half of such videos), the loop runs from the end of the English line before to the end of this one, so the spoken French is inside it. The chapter's intro (“Now, let's listen to the story with translation…”) is skipped; if a chapter has no such intro, its first loop starts at its first caption line. Many such videos have **only English lines** in the track (no French at all): then each loop runs from the end of the English line before to the end of this English line, so the spoken French is inside it. A video with fewer than 3 English lines in the chapter is shown as a problem and nothing is saved. The report says *from the English captions* for these videos; always do a dry run first.

Before a run saves anything, a copy of `data/library.json` is put in `data/backups/auto-loops/`, and each video's result is written to `data/logs/auto-loops.log`.

Why a bookmark and not a nightly job on the server: since 2025 YouTube only hands captions to its own player (with a token the player makes in the browser), and it blocks caption requests from servers. The bookmark lets the YouTube page in your own browser read them. Only the caption text and the description go to Owntube; the video and its sound are not downloaded.

### Mini player and picture-in-picture

**On other pages.** When you open the library, a playlist or Settings while a video is on, it keeps playing in a **mini player** in the corner. **↑ Back to video** returns to the full watch page (the video keeps playing, nothing reloads), **⇆** moves it to the other corner, and **✕** stops it. With **Autoplay next** on, the next video in the playlist starts in the mini player too. Turn this off with **Mini player on other pages** under the video.

What happens depends on the source, because of what browsers allow:

| Source | When you go to another page | When you switch to another browser tab or app |
| ------ | --------------------------- | --------------------------------------------- |
| Uploaded file | Opens the browser's own **picture-in-picture** window, which floats above everything. If the browser refuses (some do without a fresh click), the corner mini player is used. Closing the PiP window leaves a small bar to go back or stop. | Chrome and Edge may open picture-in-picture by themselves (newer versions; they can ask once for permission). Safari: use the ⧉ button first. |
| YouTube, Google Drive, Facebook | The **corner mini player**. | Plays on in the background tab (sound only). |

Why not real picture-in-picture for YouTube, Drive and Facebook? Their players run inside the other site's frame, and browsers don't let a page pop someone else's frame out into a separate window. The only way would be to reload the video in a new window, which restarts it, so Owntube keeps the mini player instead. In Chrome, right-clicking twice on a YouTube video often offers the browser's own *Picture in picture* too.

**On the watch page.** When you scroll down to the study tools, notes or play list, the video moves to a small **mini player** in the corner and keeps playing. **↑ Back to video** scrolls back up, **⇆** moves it to the other corner and **✕** hides it until you scroll back. Turn it off with **Mini player when scrolling**.

The **⧉** button (or `I`):

- **Uploaded videos**: opens the browser's own **picture-in-picture** window, which stays on top even when you switch to another tab or app (Chrome, Edge, Safari and iPad Safari; Firefox shows its own PiP button on the video).
- **YouTube, Drive and Facebook**: these players run inside the other site's frame, which a page can't pop out into a separate window, so the button pins the mini player instead.

### Tall videos (reels and shorts)

Facebook reels open in a **tall 9:16 frame** that is as high as your screen allows, so nothing is cut off. Facebook's player also tells Owntube the video's real shape, so tall Facebook videos switch automatically. For anything else, such as YouTube Shorts or a vertical phone video you uploaded, press **▯ Tall frame** under the video (and **▭ Wide frame** to go back). Owntube remembers the choice for that video in this browser. The mini player is tall too.

### Sound on Facebook videos

Facebook's embedded player always starts muted. Owntube asks it to turn the sound on as soon as the video starts. Browsers only allow that after you've clicked somewhere on the page, which you normally have (you clicked the video). If the browser still keeps it muted (for example after reloading the page, or on an iPhone), a **🔇 Tap for sound** button appears on the video: one tap turns the sound on.

## Reading and dictation

Open **📖 Reading** in the menu.

### Adding a text

Click **＋ Add a text**, then either:

- **Paste** a text into the big box. Leave a blank line between paragraphs.
- **From Wikipédia, Vikidia or Wikisource**: pick the site, search (or press **🎲 Random**) and click a result. Owntube asks the site's public API for that one page and keeps only the article text (no infoboxes, references or menus). **Vikidia** is the encyclopedia for young readers: short, clear sentences, good for A2–B1. **Wikisource** has free books, tales and poems. A Wikipédia/Vikidia/Wikisource link pasted into *From a web page* works too.
- **From a web page**: paste the address of an article and press **Get text**. Owntube downloads that one page, keeps the article text and drops menus, ads and cookie banners. It doesn't work for pages that need a login or build their text with scripts; copy and paste the text instead.

Then check the title, pick a **level** (A1, A2, B1, B2; Owntube shows a rough guess from sentence length), trim the text to the part you want to study and **Save**. Very long pages are cut after about 30,000 characters.

**Lingua.com and TV5Monde** don't allow their lessons to be copied, so Owntube does not fetch them. Open the lesson in your browser, copy the text you want to work with, paste it, and put the lesson's address in **Source link**: the text then has a link back to the lesson (and its exercises and audio).

Only public web addresses are read (not addresses on your home network), one page at a time when you press the button.

### Reading

- **Tap or click any word** for its meaning in English (from the French entries of the English Wiktionary), with 🔊 to hear the word or the whole sentence, and links to WordReference, Larousse, Wiktionary and a translation of the sentence. Words like *l'*, *d'* and *qu'* are looked up as *le*, *de*, *que*.
- **☆ Keep word** (optional) keeps the word and its first meaning in a short list under that text. Nothing else is made from it.
- **🔊 Listen** reads the text aloud sentence by sentence and highlights each one; tap a word first to start from its sentence.
- **A− / A+** change the text size (remembered).
- **❓ Quiz**: five "which word is missing?" questions made from the text, with four choices taken from the same text. Each quiz gives a new set. Scores are saved.

### Dictation

Press **✍ Dictation** on a text. The text stays hidden while you write.

1. Choose the **voice** and **speed** (normal or slow), the sentence to **start at** and the **length** (1 to 15 sentences). Owntube remembers where you stopped and starts the next dictation from there.
2. For each sentence press **▶ Play**, **🐢 Slow**, or **⋯ By phrases** (short groups of words with time to write between them, like a real dictation). In the box, **Ctrl+Enter** replays the sentence and **Ctrl+Shift+Enter** replays it slowly.
3. Type what you hear. The **é è ê à ç œ « »…** buttons type French letters for you (handy on an English keyboard).
4. Press **✓ Check my dictation** when you're ready. Each word is marked: right (green), **accent mistake** (yellow), **spelling mistake** or **wrong word** (red), **missing** (wavy underline) or **extra** (grey). The right sentence is shown under yours.

**Score**: each right word is 1 point, a word that is right except for its accents is ½ point, and each extra word takes off ½ point, out of the number of words in the sentences. Punctuation is not graded; capital letters only if you tick **Grade capital letters**. If some boxes are empty you choose whether they count as missing.

**Your scores** on the Reading page shows, for each level, how many dictations and quizzes you did, the average of the last 10 and your best, plus how many accent and spelling mistakes you made recently.

### Voices

The dictation uses your browser's built-in French voice, so nothing needs installing in most cases:

- **Windows**: Microsoft Edge has the most natural free French voices (e.g. *Denise*, *Henri*). If no French voice is listed, open **Settings → Time & language → Speech → Add voices**, add **Français (France)**, and restart the browser.
- **iPad / iPhone**: Settings → Accessibility → Spoken Content → Voices → French (download *Amélie* or *Thomas*, the "Enhanced" ones sound best).
- **Chrome** on any computer has *Google français*.

A better voice engine (for example Piper or Kokoro running on your computer) can be added later without changing the pages: `public/js/speech.js` has a `registerProvider()` hook and describes what a voice provider needs.

## Vocabulary (🔤 Vocabulary, parent)

Your own word list, asked again at growing intervals.

- **Add from an explanation**: select a word in the 💡 explanation (under the video, in its own window, or in the phone app) and press **＋ Add**. The French with its article, the English and the pronunciation are filled in from the explanation; check them before you save. The subtitle line is saved with the word, with a link to that moment of the video. This does not work in the separate Google window, only once its answer is saved in Owntube.
- **Add by hand**: **＋ Word** under an explanation (keeps the subtitle line), or **＋ Add a word** on the page.
- **Nouns have their article.** For a single word you choose it, or say it is not a noun. Before a vowel use *un* or *une*, because *l’* hides the gender. Two right answers: `beau / belle`.
- **Categories**: tap existing ones or type a new one in the form. A word can be in several. Rename or delete a category on the page; its words stay.
- **The test** asks both directions (or the one you choose), typed. A word comes back **1, 3, 7, 14, 30 and 60 days** after each right answer in a row, then it is learnt. A miss starts again the next day. Each direction has its own schedule. At most **20 new words a day**.
- **Checking**: a wrong or missing accent still counts as right, and the letters are marked. A missing or wrong article is a miss; *la* and *une*, or *le* and *un*, are both accepted. **I was right** and **Count it as missed** overrule Owntube. A missed word is asked once more at the end; that does not change when it comes back.
- **Pronunciation** is never asked. **👁** shows it, and it shows by itself after you answer. **🔊** reads the word with the browser's French voice.
- **Practise** asks up to 20 words of the list you see, without changing when they come back.
- **TEF mode** has 10 minutes of vocabulary each day, taken from the review (on Sunday and the mock exam day from the light review). Days already planned keep their tasks.
- The words are in `data/vocab.json` and in the JSON export.

## Grammar (📘 Grammar, parent)

Topics in order, each with its rules, examples and typed exercises.

- **Import the lessons once.** The rules and exercises are in a file of their own, not in this repository. Import it on the empty 📘 Grammar page or in **⚙ Settings › Account and backup › Grammar lessons**. It is kept in `data/grammar-content.json`. A newer file takes the place of the old one; your answers stay.
- **A topic** shows the rules, a **recommended video** you can play there (nothing is loaded from YouTube before you press the button), and its exercises. Each exercise says where it comes from.
- **Answers are typed** (or chosen, where halves of sentences are matched). In a gap, the missing words, the words around them or the whole sentence are all right. Accents are forgiven and marked, except in exercises that say accents count. **I was right** and **Count it as missed** overrule Owntube.
- **Missed questions come back** after 1, 3, 7, 14, 30 and 60 days; a new miss starts again. **▶ Repeat them** at the top asks those of today. A question that was right the first time does not come back.
- **The time** on these pages is counted as grammar in the 400-hour plan: while the page is visible and you use it (2 minutes without a touch stop it, 15 while a video is open). While the clock of a TEF task runs, only that one counts.
- Lessons, answers and time are in the JSON export. That file then holds the lessons too, so keep it to yourself.

**The file with the lessons** is JSON: `{ "format": "owntube-grammar", "version": 1, "title", "topics": [{ "id", "group", "title", "lesson", "video": { "youtubeId", "title" }, "rules", "exercises": [{ "id", "how", "source", "kind": "gap" | "write" | "match", "strict", "options", "items": [{ "id", "q", "a": [answers], "en", "hint" }] }] }] }`. A gap is `____`. How the rules are written is in `public/js/grammar-core.js`; `test/fixtures/grammar-sample.json` is a small example.

## The 400-hour plan (🏁 400 hours, parent)

How far you are on the way to 400 hours of French, and when you get there. You enter nothing: the hours come from the tasks of TEF mode and from the Grammar page.

- **At the top**: hours done and to go, the day you finish if you do every task of the TEF plan, the day at your own pace of the last two weeks, and how far you are ahead of or behind the plan. Set **I want to finish by** to see how many hours a week that takes.
- **Stages**: four of 100 hours: Foundation 1, 2 and 3, and Exam preparation.
- **By skill**: done and planned in each stage. In all: grammar 50, listening 50, speaking 150, reading 50, writing 100. **At the finish** is what the TEF plan gives each skill by then; red means clearly less than this split asks for.
- **Week by week**: planned and done.
- **How the hours are counted** says which task counts for which skill. Hours before the plan (50 to begin with) can be changed there.

## Video notes and OneDrive (📝 Notes)

While a video plays:

- **📝 Note** (`N`) pauses it and shows its picture. Drag over the part you want (a click takes the whole picture again), write something if you like, and press **Save picture** or **⏱ Time only**. The video then goes on.
- **📸 Snapshot** (`C`) saves the whole picture and the video never pauses.
- **⏱ Time**, in the Notes tab, keeps only the moment.

Every note keeps its time and the subtitle said there (from the loop at that moment). **Notes** is a tab beside **Loops**, luminous green when the video has notes. **📝 Notes** in the menu lists the notes of all videos, newest first, and searches the text, the subtitles and the titles. 🔤 adds a word to your vocabulary: select it in the note first, or type it.

**Pictures are in your OneDrive**, compressed (WebP), at 360p, 480p (the start), 720p, 1080p or the original size. Owntube stores only where each picture is, and shows it on every device you log in on. Deleting a note puts its picture in OneDrive's recycle bin; deleting a whole video leaves its pictures there. Pictures are the parent's only. Children write notes with text and time.

**The small cloud** at the top right shows the connection: a green dot when OneDrive works, a red **!** when not, with one message saying what to do. Owntube looks every few minutes. A snapshot that can't be sent waits in the Notes tab with **Try again** until you close the page.

**Set up once**, in Settings › **Video notes and OneDrive**:

1. Microsoft lets apps in only through a free Azure account. If you have none, make one at <https://azure.microsoft.com/free> with the Microsoft account of your OneDrive. It asks for a phone number and a card to check who you are; what Owntube uses costs nothing.
2. Open [App registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), press **New registration**, name it `Owntube`, choose **Personal Microsoft accounts only**, leave the redirect URI empty, and press **Register**.
3. In the app's menu open **Authentication** and switch **Allow public client flows** on. Save.
4. Copy the **Application (client) ID** from **Overview**, paste it in Owntube and press **Connect**. Owntube shows a code: enter it on Microsoft's page and allow the access.
5. Pictures go to `Owntube notes`. **Choose a folder** picks or makes another one.

Owntube asks for the right to read and write your files (`Files.ReadWrite`), because you may choose any folder. It uses only the folder you chose. The key it gets is in `data/onedrive.json`, not in the export. **Disconnect** removes it; you can also take the right away at <https://account.live.com/consent/Manage>.

**How the picture is taken**: a page can't read the picture of YouTube, Facebook or Google Drive. There are two ways:

- **With the Owntube extension** (1.7.0 or newer, on your own Chrome): no question and no bar. Install or update it (**⚙ Settings › Chrome extension**), open its Settings (puzzle piece › Owntube Activity › Settings), and under **Pictures for video notes** enter your Owntube address and press **Allow and switch on**. Chrome asks for "Read and change all your data on all websites", because it has no smaller permission for taking a picture. The extension uses it only on your Owntube address, only when you press Note or Snapshot, and only for that tab. A child's Chrome is never asked. **Switch off** gives the permission back.
- **Without it**, your browser asks once per visit to share **this tab**, and Chrome keeps a bar on the screen while it is shared.

Uploaded videos need neither. Pictures are as sharp as the video is on your screen: for a sharper one, watch it larger or full screen. Safari on iPhone and iPad can do neither: there you keep text and time.

## TEF mode: a guided day (📅 TEF mode, parent)

TEF mode turns the four-month TEF Canada plan into a list of tasks for each day and leads you through them. It is off until you press **▶ Start TEF mode** on the **📅 TEF mode** page. Everything else in Owntube stays as it is, with or without it.

- **Today**: the next task with a **▶ Start** button, and all tasks of the day with their minutes. A first day before a Monday is a short day (4 hours); after that it is 4 hours on weekdays and 6 on Saturday and Sunday, with a shorter Saturday when the plan has a mock exam. Finish (✓), skip or undo any task, or add your own.
- **Instructions**: each step begins with what to do. Tick **Don't show this again** to hide them for that step; **?** in the bar at the bottom shows them once more, and *Choices* brings all of them back.
- **Task bar**: one thin line at the bottom with the time spent, pause, the step before and the next step (on a phone, the step before is under **?**). **▾** shrinks it to a small timer in the left corner; click the timer to get the bar back. The timer turns green with a ✓ when the step is finished. Owntube remembers which one you use. After a reload the task waits, paused.
- **New loops** go through five steps: first listen, understand, shadow, produce from English, and a test on later days. The player gets the right settings for each step (repeats, pause, French or English half, hidden text). Your own player settings are not changed.
- **Course lesson**: the next lesson of your course playlist, with what to learn from it. The *Road to A1* playlist (NFL) is found by its link or its name; it starts at Unité 1, Lesson 4. The points to learn were written from the lesson titles, so follow the teacher where they differ. Four long lessons (3.1, 3.3, 4.1 and 4.2) take two days: the first half of the video, then the rest with the homework. Another playlist, or none, can be picked in *Choices*. Import the playlist first (see *YouTube playlist*).
- **Record**: each day keeps what was planned, done and skipped, the minutes, and the texts you wrote. The page shows the week, your hours, loops learnt, lessons done, and about when you reach the next level at this pace (an estimate from usual course hours).
- **The whole plan, week by week**: which lessons and grammar topics come in which week if you go on with a lesson a day, and the checks: a first one in week 5, A2 in week 8, halfway in week 11, a full mock exam in week 17.
- **Choices**: course playlist, next lesson, video for the new loops, repeat this week.
- The record is in `data/tef.json` and in the JSON export.

## Timed TEF tests (⏱ TEF tests, parent)

Two listening and two reading tests in the format of TEF Canada, 40 questions each with four answers. A wrong answer costs nothing, as in the exam.

- **Listening**: you see the question, the recording plays once by itself, then you have a few seconds to answer. No way back. The parts: conversations with pictures (4), announcements, voicemails and street interviews (16), radio (10), other recordings (10). A full test takes about 28 minutes here, against 40 in the exam, because the recordings are shorter.
- **Reading**: 40 questions in 60 minutes, in any order. The parts: everyday documents (7), missing words (10), quick reading and graphs (5), work and official documents (10), press articles (8).
- Take a **full test**, one **half** (20 questions) or **one question type**. *Stop for now* or a reload keeps the test in this browser, with its clock standing still.
- **Score by question type**, for each test and for all together, and by what was asked: main idea, precise information, opinion and tone, grammar and vocabulary. It is not a CLB level: only the real exam gives one.
- **My mistakes**: every question you missed or left empty, with the text of the recording and why the right answer is right. **Practise** asks them again without a clock. A question leaves the list when you get it right on a later day.
- **TEF mode** opens these tests for its timed reading and listening. Keep *Listening 2* and *Reading 2* for the mock exam.
- The questions were written for Owntube. They are not real exam questions, and the people, places and studies in the texts are invented. The recordings are computer voices.
- Your answers are in `data/tef-tests.json` and in the JSON export.

### Adding a TEF test

1. Copy a file in `public/js/tef-bank/`, for example to `reading-3.js`, and write 40 questions. Each recording or text has its `part` and its `half` (20 questions each). In `o` the right answer comes first; the page mixes them. With `fixed: true` they keep their order and `a` says which one is right (0 to 3). `skill` is `idea`, `detail`, `inference` or `language`, `why` is the explanation.
2. Add a line to `TESTS` in `public/js/tef-test-core.js`.
3. Listening only: make the recordings with `python tools/tef-audio.py` (its first lines say what it needs).
4. `node --test test/tef-tests.test.js` checks the numbers. Do not change the order of the questions later: saved answers refer to their numbers.

## Subtitles, loop dictation and video reading

For videos that show French across the top of the picture and English across the bottom.

### 1. Read the subtitles (💬 Subtitles, parent)

Check a video's loops and mark them verified (✓). Then open **💬 Subtitles** in Chrome or Edge on a computer, tick the videos, press **📷 Read** and share this tab once. Owntube plays each loop muted, reads both lines up to 2 seconds in and **saves them by itself**. Keep the tab in front; you can leave it running. The video is then marked **💬** on its thumbnail.

- A line that can't be read well is left out. At the end, type it in under its picture and press **Save and close**; later, **✎ missing** beside the video does the same: the video at the top shows the slide of the line you are typing (**▶** plays it again). If more than half of a video's loops are unreadable, the video is not changed.
- **✎ Texts** corrects a line. **Remove 💬** leaves the video out of Test and Reading.
- It is free and stays on your computer (Tesseract, served by Owntube).

### 2. Tests on your loops (🧪 Test)

A video can be tested once its subtitles were read (💬), or once you mark it **test eligible** and its loops have text.

- **🎓 Test eligible:** after practising a video, press **🎓** beside ✓ above its saved loops (or use the ⋮ menu in the library). It is then listed by title at the top of **What to test**, in every mode. A marked video whose loops have no text yet is listed as not ready; read or type the text on 💬 Subtitles.
- **What to test:** one video, random loops from the test eligible videos, a random video, or random loops from all videos.
- **Mode:**
  - **Write the French** (the English is shown after checking), or **the French and the English**: dictation, graded for words, accents and spelling.
  - **Fill the gap:** the line is shown with one to three words missing; type them. An accent mistake is half a point.
  - **Meaning check:** pick the English among four lines; the wrong ones come from other loops of the same video, so it needs at least four different English lines.
  - **Put the lines in order:** three to five loops are played one after another; tap their lines in the order you hear them. Needs at least three loops.
- **Missed loops come back (spaced replay):** a loop under 80% is asked again in your next test, then 1, 3, 7 and 14 days after each time you get it right. Right five times in a row: it is learnt. Each mode counts by itself (the two dictations together).
- **Which loops:** new and missed ones first, **only the missed loops due now**, or **practise tested loops again** in random order.
- **Length:** a third of the loops, about 5, 10 or 20 minutes, all, or your own number. The test ends after that many. Stopping early keeps what you answered.
- The picture is **hidden** while you answer. YouTube's terms don't allow covering its player; this is your private app, so the choice is yours.
- **Children:** off until you tick a mode under **Family › Testing**. A child is tested on the videos in their own library (use **View as** to prepare them).

### 3. Read and listen (📖 Reading)

**🎬 From your videos** lists the lines of each 💬 video, French with English underneath. Tap a word for its meaning, **▶** plays a line in the video's own voice, **▶ Play all** plays them in order, with a slow option.

## Layout: desktop, iPad and mobile

Owntube picks a layout from your screen:

- **Desktop**: sidebar on the left, study tools beside the video.
- **iPad**: playlists as a row of buttons under the top bar, bigger touch targets, study tools beside the video in landscape and under it in portrait.
- **Mobile**: one column and a full-width video.

To force one, use the **Layout** switch on the home page (Library), or in **⚙ Settings & backup**. The choice is remembered in that browser.

- **Desktop** on a phone or iPad works like a browser's "Request desktop site": the page is drawn wider and you can zoom.
- **Mobile** or **iPad** on a computer shows the page at that device's width in the middle of the screen, which is handy to check how it looks.
- **Auto** goes back to choosing by screen size.

## Phone and iPad

Owntube runs on your computer. Your phone or iPad can open it over your **home Wi-Fi** while the computer is on and Owntube is running. Nothing goes through the internet, and your library stays in the one `data/` folder, so every device sees the same videos, playlists, notes and loops.

1. Stop Owntube with `Ctrl+C`.
2. Start it in phone mode with a PIN of your choice. In PowerShell:

   ```powershell
   $env:PORT=3010; $env:ACCESS_PIN="4821"; npm.cmd run start:lan
   ```

   On macOS/Linux: `PORT=3010 ACCESS_PIN=4821 npm run start:lan`.
3. The terminal shows an address like `http://192.168.1.23:3010`. Open it in Safari or Chrome on the phone or iPad (on the **same Wi-Fi**) and enter the PIN once.
4. **Windows Firewall** may ask whether Node.js can use the network. Allow **Private networks** only. If you missed the prompt and the phone can't connect, open *Windows Security › Firewall & network protection › Allow an app through firewall* and tick **Private** for Node.js.
5. The address is also shown under **⚙ Settings & backup › Phone & iPad**. Tip: on iPhone or iPad choose **Share › Add to Home Screen** to open it like an app.

Good to know:

- Use this on your **own home network** only, never on public or work Wi-Fi. Without `ACCESS_PIN`, anyone on the same Wi-Fi could open Owntube and change your library (the terminal warns you).
- `npm.cmd start` (without `:lan`) stays private: only this computer can open it.
- The computer's network address can change after your router restarts. The terminal always shows the current one.
- You can upload videos from the phone too. iPhones record `.mov` in HEVC, which plays on Apple devices but not in Chrome on Windows; convert it if you need it on the computer.
- "Where you stopped" and preferences such as speed and layout are kept per browser, so each device remembers its own.

## Self-hosting: Raspberry Pi, NAS or mini PC

Instead of keeping your Windows PC on, Owntube can run all the time on a small, quiet device at home. It needs very little: about 100 MB of memory and 200 MB of disk, plus the space for videos you upload (YouTube, Drive and Facebook videos take no space; they stream from those sites).

| Option | Good for | Notes |
| ------ | -------- | ----- |
| **Raspberry Pi 4 or 5** (2 GB+) | Cheapest always-on box, very low power (3–6 W) | Put uploads on a USB SSD, not the SD card. |
| **NAS with Docker** (Synology "Container Manager", QNAP "Container Station", Unraid, TrueNAS) | You already have one, or want lots of storage for uploads | Uses the included `docker-compose.yml`. |
| **Mini PC** (Intel N100 class, ~6–15 W) | More power, runs other things too | Install Docker, or Node.js and `npm start` like on Windows. |

Owntube stays **private**: everyone logs in, there are no public pages, and other devices can also be asked for your `ACCESS_PIN` once. **Don't open a port on your router** to reach it from outside; use **Tailscale** (below).

### With Docker (NAS, Raspberry Pi, mini PC)

The repository includes a `Dockerfile` and `docker-compose.yml`. Your library and uploads are kept in a `data` folder on the device (a Docker volume), so updating or rebuilding never deletes them. Pictures, PDFs and audio of the playlists are in a second volume, `owntube-files` (or the folder in `OWNTUBE_FILES`). `docker compose down -v` deletes that volume, so leave out the `-v`.

1. Install Docker: on a **Raspberry Pi** (Raspberry Pi OS 64-bit) run `curl -fsSL https://get.docker.com | sh`; on a **Synology** install *Container Manager* from Package Center; on **QNAP** *Container Station*.
2. Copy the Owntube folder to the device, for example `git clone https://github.com/kiran6014/owntube.git` (on a NAS you can also download the ZIP from GitHub and unpack it into a shared folder such as `docker/owntube`).
3. In that folder, copy `.env.example` to `.env` and edit it:
   - `ACCESS_PIN`: your own PIN (required; Owntube refuses to start with the example value).
   - `OWNTUBE_DATA`: where to keep the data, e.g. `/volume1/docker/owntube/data` on Synology.
   - `PUID` / `PGID`: the owner of that folder. Run `id` on the device to see yours (often `1000`/`1000` on a Pi, `1026`/`100` on Synology). If uploads fail with *permission denied*, these are wrong.
4. Start it: `docker compose up -d --build` (on Synology you can instead create a *Project* in Container Manager pointing at this folder).
5. Open `http://<device address>:3010` on any device at home (for a Pi often `http://raspberrypi.local:3010`) and enter the PIN.

For a rented server reachable from anywhere with HTTPS, follow [docs/deploy-vps.md](docs/deploy-vps.md) instead of the steps above.

Update later with `git pull` and `docker compose up -d --build`. Stop with `docker compose down`. Back up by copying the `data` folder (or **Export data** in Settings).

To move your existing library from Windows: copy your PC's `owntube\data` folder into the device's data folder before the first start, or use **Export** on the PC and **Import** on the new one (then copy `data/uploads` for uploaded videos).

### Without Docker (Raspberry Pi or mini PC)

Install Node.js 20+ (`curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs`), clone the repository, run `npm ci`, then `PORT=3010 ACCESS_PIN=your-pin npm run start:lan`. To start it automatically after a reboot, use a process manager such as `pm2` or a systemd service.

### Watching away from home: Tailscale

[Tailscale](https://tailscale.com/) is a free (for personal use) private network between your own devices. Your phone can reach Owntube at home from anywhere, without opening anything on your router, and nobody else can see it.

1. Create a Tailscale account and install Tailscale on the device that runs Owntube (Pi: `curl -fsSL https://tailscale.com/install.sh | sh` then `sudo tailscale up`; Synology/QNAP: Tailscale package from the app store).
2. Install the Tailscale app on your phone, iPad and laptop and sign in with the same account.
3. Open `http://<device name>:3010`, for example `http://raspberrypi:3010` (the name is shown in the Tailscale app). Enter your PIN once.

Optional: put those addresses in `OWNTUBE_URLS` in `.env` so they show under **Settings › Phone & iPad**. Avoid Tailscale *Funnel*: it makes a service public on the internet.

## Backup, export and import

Open **⚙ Settings & backup**.

Only the Admin can export and import.

- **Export data** downloads `owntube-backup-YYYY-MM-DD.json` with your videos, playlists, notes, saved loops, reading texts (with their kept words), quiz/dictation scores and watch history, plus the same for **each child's account** (name, email, pages, library, tasks and watch history). Passwords are never in the file.
- **Import** reads such a file:
  - **Merge** (recommended) adds the videos, playlists, notes, loops, texts and scores you don't have yet. Nothing is deleted or overwritten. The same YouTube, Drive or Facebook video is recognised and not added twice.
  - **Replace** makes your library exactly like the file. A copy of the old library is saved first as `data/library-before-import-<account>-<date>.json`.
  - Each child in the file goes into the account with the **same email**. A child without an account here gets one, **turned off** and without a usable password: on the Family page, set a **New password** and **Turn on**.
  - Older export files (from before accounts) go into the Admin's library.
- **Uploaded video files are not inside the export file** (they can be many gigabytes). To move them to another computer, also copy the `data/uploads`, `data/thumbnails` and `data/subtitles` folders into the new `data/` folder. After an import, Owntube tells you how many uploaded videos have no file yet.
- **Pictures, PDFs and audio**: the export has their names, notes, loops, playlist places and paths (`file.path`), not the files. To move them, also copy the files folder (`data/files`, or the `owntube-files` volume in Docker). An entry without its file says so; **✎ › Replace the file…** puts it back.
- Import files are checked: entries that aren't valid Owntube data are skipped. An import file can be at most 25 MB.

Copying the whole `data/` folder is still the simplest complete backup. In Docker it leaves out the pictures, PDFs and audio, on purpose: see [docs/deploy-vps.md](docs/deploy-vps.md), step 14, for copying those too.

## Limitations

**Google Drive playback**

- Drive's preview player is a closed box: other sites cannot control it or read from it. On Drive videos, **speed, A-B loop, jump buttons, "Now" note times and auto-advance to the next video don't work**. Use Drive's own controls and press **Next** when you're done. Notes still work; type the time yourself.
- The file must be shared as **Anyone with the link**. Work or school Google accounts often block this. If so, upload the file to Owntube instead.
- Drive needs time to process newly uploaded videos, and very large or unusual files may never get a preview. Drive may also limit how often a popular file can be streamed.
- Owntube can check sharing when you add the link, but it can't detect playback errors inside Drive's player later. If you see "You need access" or a sign-in page there, fix the sharing settings.
- Thumbnails come from Drive's thumbnail service and only appear for publicly shared files. Otherwise a placeholder is shown.

**Facebook**

- Only public videos and reels play. Private, friends-only and group videos, and links to posts, can't be embedded.
- No speed control, no titles or thumbnails from Facebook, and no check when adding. See *Adding videos › Facebook*.
- Facebook's player has not been tested in the development sandbox (it can't reach Facebook). It uses Facebook's documented Embedded Video Player API; if Facebook changes it, use **Open on Facebook**.

**YouTube**

- **Auto loops from YouTube captions** need a computer browser (Chrome or Edge) with the bookmark, the YouTube tab open while it runs, and French captions on the video (YouTube's auto captions are fine). They can't run on their own at night: YouTube no longer gives captions to servers. They read YouTube's own pages, so a YouTube change can break them; the dry run shows it before anything is saved. Loop names are YouTube's auto spelling ("voitur"); the times are what matters, and ✎ fixes a name.
- Videos stream from YouTube, so you need an internet connection, and YouTube's own rules apply (ads, region blocks, age restrictions). Age-restricted videos usually can't play embedded; use the **Watch on YouTube** link.
- The subtitle on/off switch starts the player with captions on or off, in the video's language when available. Switching while a video plays relies on a YouTube player feature that isn't officially documented. If it ever stops working, the **CC** button inside YouTube's player always works.

**Mini player and picture-in-picture**

- Real picture-in-picture (a window above other apps) works only for **uploaded** videos. YouTube, Drive and Facebook use the mini player inside Owntube.
- Opening picture-in-picture by itself when you change page needs a recent click (the click on the link counts). Opening it when you switch browser tabs is decided by the browser: Chrome and Edge may do it, Firefox and Safari don't.
- A running A-B loop stops looping while you're on another page; the video simply keeps playing.
- iPhone Safari only allows one video to play at a time and may pause the mini player when the page changes a lot; tap play again.

**Reading**

- Word meanings, Wikipédia/Vikidia/Wikisource imports and *From a web page* need an internet connection. They were tested with saved sample pages only: the development sandbox can't reach those sites. If a site changes its pages, copy and paste the text instead.
- Wiktionary meanings are in English and come from the French entries; some inflected forms only say "plural of …" or "past participle of …". Use the dictionary links for more.
- The quiz is made automatically from the text (missing-word questions). It can't ask comprehension questions about the meaning.
- Voices come from your browser, so they differ between Edge, Chrome, Safari and the iPad. A browser with no French voice can't read the dictation; the page tells you how to add one. iPad and iPhone only start speaking after a tap (every play button is one).
- The level guess only looks at sentence and word length. Set the level yourself when you know it.

**Practice sites**

- "Finished for today" means the site's minutes or sessions are used up. With one session a day, pressing **Done** after a minute already finishes it (and opens a site that waits for it); the Dashboard shows how long the session really was.
- Closing the site's tab needs the Chrome extension on that Chrome. It closes tabs of the site's domain only, and doesn't stop the child opening the site again outside Owntube (that time isn't counted as practice).
- Reminders from the extension come from Chrome's notifications. If Windows notifications or *Do not disturb* are off for Chrome, only the toolbar badge shows the minutes left.
- "Today" is the child's calendar day as their browser reports it; the server accepts at most two days off its own date.

**General**

- There's one Admin. If you forget the Admin password, stop Owntube and delete `data/accounts.json`: the next start asks for a new Admin (libraries are kept; children's accounts must be added again with the same emails, then their libraries come back after an export/import, or by moving `data/users/<old id>` to the new id).
- There's no "forgot password" email: Owntube doesn't send emails. The Admin sets new passwords for children.
- The answers of Gemini and ReadyServer were tested with stand-in servers, not with a real key or on ReadyServer's network. Like any AI answer, an explanation can be wrong.
- Telegram import goes through Telegram's servers: Telegram sees the links you send to your bot (as with any Telegram message). Nothing else from your library is sent to Telegram.
- "Where you stopped" is remembered per browser. Notes, playlists and the library are stored on the server in `data/library.json`.

## Development

```bash
npm run dev   # restarts the server when files change
npm test      # runs the automated tests (no internet needed)
# The Chrome extension (extension/) has no build step: load the folder unpacked in chrome://extensions.
```

Project layout:

```
server.js            Express server: JSON API, uploads, media streaming
lib/sources.js       YouTube/Drive link parsing and availability checks
lib/explanations.js  Saved explanations of loops and the run over whole videos
lib/gemini.js        Asks Google's Gemini API for explanations
lib/readyserver.js   Asks ReadyServer's AI for explanations
lib/ask.js           Their errors, and trying again when they are busy
lib/explain-runner.js  The run over whole videos with either of them
lib/files.js         Pictures, PDFs and audio: types, size, checks
lib/facebook.js      Facebook link parsing and share-link resolving
lib/telegram.js      Telegram import: reads your bot's messages, adds links, replies
lib/bots.js          One Telegram bot per account, set up on the Telegram page
lib/transcript.js    Subtitles / pasted transcripts → one A-B loop per sentence
lib/backup.js        Export file checks and merging for import
lib/tef.js           TEF mode: the record of each day, loops learnt, lessons done
lib/tef-tests.js     Timed TEF tests: the saved answers
lib/onedrive.js      OneDrive: sign-in with a code, folder, saving and reading pictures, connection check
lib/notes.js         What a note may keep: its subtitle line and the place of its picture
lib/vocab.js         Vocabulary: words, categories and the schedule of each word
lib/grammar.js       Grammar lessons: the imported content, answers and time
lib/presence.js      "Still there?" checks: settings per child
lib/zip.js           A folder as a .zip (extension download)
lib/store.js         JSON file storage with safe (atomic) writes and a backup
lib/accounts.js      Accounts, scrypt password hashes, sessions, login throttling
lib/auth.js          Setup and login pages, session cookie, who may do what
lib/family.js        Each account's library, shared and assigned playlists, the parent's feed
lib/tracking.js      Watch time, heatmaps, completion and task periods (day/week/month)
lib/subtitles.js     .srt → .vtt conversion
public/index.html    Page shell and "Add video" dialog
public/css/style.css Responsive layout (desktop sidebar, mobile chips)
public/js/app.js     Routing, library grid, playlist editor, settings & backup page
public/js/watch.js   Player page: queue, study tools, saved loops, mini player, notes, subtitles
public/js/play-queue.js Previous/Next and the playlist beside the player
public/js/files.js   Add or edit pictures, PDFs and audio in a playlist
public/js/file-page.js, file-view.js Page and viewer for pictures and PDFs (PDFs with pdf.js)
public/js/player.js  YouTube / Drive / Facebook / file player wrappers, playlist reader
public/js/layout.js  Auto / Desktop / iPad / Mobile layout switch
public/js/add.js     Add-video dialog, uploads, YouTube playlist import
public/js/family.js  Family page (Admin): children, tasks, pages, sharing
public/js/home.js    My tasks (children): To do and Done
public/js/dashboard.js Dashboard (Admin): everyone's numbers and the feed
public/js/telegram-page.js Telegram page (Admin): bots for the parent and each child
public/js/explain-window.js, explain-window-page.js The explanation in its own window (public/explanation.html)
public/js/tef.js     TEF mode (Admin): today's page, task bar, instructions
public/js/tef-plan.js, tef-course.js The plan's weeks, tasks and steps; the course's lessons
public/js/tef-tests.js, tef-test-core.js Timed TEF tests (Admin): the page; times, scores, mistakes
public/js/tef-bank/  The questions of the TEF tests; recordings in public/audio/tef/
public/js/notes.js, note-dialog.js, capture.js Video notes: rows and the page; the window to choose a part; taking the picture
public/js/drive-status.js, drive-settings.js OneDrive: the cloud at the top; its panel in Settings
public/js/vocab.js, vocab-form.js, vocab-core.js Vocabulary (Admin): page and test; the form and picking words; schedule and checking answers
public/js/grammar.js, grammar-core.js Grammar (Admin): pages and exercises; rules, checking answers, schedule
public/js/hours.js, hours-core.js The 400-hour plan (Admin): the page; counting and forecasting
public/js/tracking.js Sends what was watched to the server
tools/tef-audio.py   Makes the recordings of the listening tests with Piper voices
tools/extension-package.mjs Packaging helper for force-installing the Chrome extension (docs/extension-windows-forceinstall.md)
test/                Automated tests (node --test)
```

## Credits

- The voices of the TEF listening tests were made with [Piper](https://github.com/OHF-Voice/piper1-gpl): SIWIS (CC BY 4.0), UPMC Jessica and Pierre (CC BY-SA 4.0) and [Tom](https://git.bksp.space/Tjiho/French-tts-model-piper) (AGPLv3).
- PDFs are drawn with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0).
- Grid and embed approach adapted from [angelajholden/responsive-video-gallery](https://github.com/angelajholden/responsive-video-gallery) (MIT).
- Playback flow (YouTube IFrame API error handling, next/previous, keyboard shortcuts) inspired by [richardkrikler/yt-player](https://github.com/richardkrikler/yt-player). No code was copied.
- Facebook link handling follows the Facebook adapter of the owner's own *mot-a-mot* project.
- Drag-and-drop by [SortableJS](https://github.com/SortableJS/Sortable) (MIT).

## Changelog

### 2026-12-31: grammar lessons and the 400-hour plan

- New page 📘 **Grammar**: topics with rules, a recommended video that plays there, and typed exercises. Missed questions come back after 1, 3, 7, 14, 30 and 60 days. The lessons are in a file you import once; they are not in this repository. See "Grammar".
- New page 🏁 **400 hours**: progress by stage, skill and week, planned and done, and when you finish. See "The 400-hour plan". TEF mode links to it.
- Settings: a panel to import the lessons. The export and import have the lessons, answers and grammar time.
- Checks: `node --test test/grammar.test.js test/hours.test.js`, `node test/browser/grammar.cjs`.

### 2026-12-30: extension 1.7.0: note pictures without the sharing bar

- 📝 Note and 📸 Snapshot take their picture through the Owntube extension when you switch that on in its settings (your own Chrome only). Chrome's question and its "sharing this tab" bar are gone then. Without the extension, or if it doesn't answer, the tab is shared as before.
- New permission, optional and asked only when you switch it on: access to all websites, the only one Chrome has for taking a picture of a tab. Used on your Owntube address only.
- Checks: `node test/browser/notes-extension.cjs`.

### 2026-12-30: video notes with pictures in OneDrive

- 📝 **Note** (`N`) pauses the video and lets you keep a part of the picture; 📸 **Snapshot** (`C`) saves the whole picture without pausing; ⏱ **Time** keeps the moment. Each note keeps its subtitle line. See "Video notes and OneDrive".
- **Notes** is a tab beside Loops, luminous green when the video has notes. New page 📝 **Notes** with search over all videos.
- Pictures go to your OneDrive in the folder and size chosen in Settings; Owntube keeps only their place. A small cloud at the top shows whether the connection works.
- **Changed shortcut**: Next video is now `>`, because `N` is Note. A key you chose yourself stays.
- Owntube Phone: a Notes button in the player (green when there are notes) and a page with all notes and their pictures.
- Notes can be changed (✎), and a note may have only a time.
- Checks: `node --test test/notes.test.js`, `node test/browser/notes.cjs`, `node phone/test/phone.browser.cjs`.

### 2026-12-30: vocabulary with spaced tests

- New page **🔤 Vocabulary** and the **Words** tab in the phone app: your words with categories, the pronunciation behind 👁, the subtitle they came from, and a test in both directions that comes back after 1, 3, 7, 14, 30 and 60 days.
- **Select a word in an explanation** to add it, filled in with its article, meaning and pronunciation.
- TEF mode has a daily vocabulary task. A link can open a video at a loop (`#/watch/<id>?loop=<loop>&at=<seconds>`).
- Checks: `node --test test/vocab.test.js`, `node test/browser/vocab.cjs`.

### 2026-12-28: TEF review only asks videos marked 🎓

- *Missed loops due now* and the other review and weekly tests of TEF mode could ask loops from videos that are not marked 🎓, from misses of earlier tests. They now ask only 🎓 videos. Old misses stay saved and come back if you mark the video.
- Check: `node --test test/tef.test.js`.

### 2026-12-27: TEF mode follows the updated plan

- **Checks**: a light first check in week 5 (January 31) and the A2 check in week 8 (February 21), instead of A2 in week 5.
- **Long lessons take two days**: 3.1, 3.3, 4.1 and 4.2 don't fit in 90 minutes with their homework.
- **What to learn** is written for Unités 7 to 10 and the DELF A1 exam too (from the titles).
- *The whole plan* shows which course lessons come in which week, and the real number of new loops.
- Check: `node --test test/tef.test.js`.

### 2026-12-27: TEF mode, a guided day

- **📅 TEF mode** (parent): the TEF Canada plan as daily tasks, with instructions at the start of each step until you tick *Don't show this again*. It records what was planned, done and skipped (see *TEF mode: a guided day*).
- New loops, reviews and tests start with the plan's settings while a task runs; your own settings stay as they were.
- One lesson a day from the *Road to A1* (NFL) playlist, starting at Unité 1, Lesson 4, with what to learn from it.
- With TEF mode on, Owntube opens on today's tasks. Leaving it keeps the record.
- New `data/tef.json`, routes under `/api/admin/tef`, and `tef` in the export.
- Checks: `node --test test/tef.test.js`, `node test/browser/tef.cjs`.

### 2026-12-27: timed TEF tests

- **⏱ TEF tests** (parent): two listening and two reading tests of 40 questions in the format of TEF Canada, whole, by halves or by question type (see *Timed TEF tests*).
- Score by question type, and a list of mistakes with explanations that you can practise.
- TEF mode opens them for timed reading and listening, and links them from the exam, correction and mock exam tasks.
- New `data/tef-tests.json`, routes under `/api/admin/tef-tests`, and `tefTests` in the export.
- Checks: `node --test test/tef-tests.test.js`, `node test/browser/tef-tests.cjs`.

### 2026-12-27: Google's little tips in the explanations

- **ReadyServer and Gemini give the tips Google gives**: silent final letters, words that link (*grand embouteillage*), why it is *je* or *j'*, *le* or *la*, *mon* or *ma*, where a describing word goes, the dictionary form of verbs, and missing accents in the subtitle. The examples say what was swapped.
- Pronunciations are all in small letters, like Google's: *(vwah-toor)*.
- They now get four of Google's answers as samples. Your tutor prompt is unchanged. Saved explanations stay as they are until you press **↻ Ask again**.
- Check: `node --test test/readyserver.test.js`.

### 2026-12-27: pronunciation like Google's, compact study tools and menu

- **ReadyServer and Gemini write pronunciations like Google does**: *(pan-TOOR)* instead of *[pɛ̃.tyʁ]*, with a short tip where a sound is hard, and no pronunciations in the example sentences. Your tutor prompt is unchanged; the server adds rules and one of Google's answers as a sample. Explanations saved before stay as they are: press **↻ Ask again** to get a new one.
- **Study tools**: every row is one line. The pause says **0s** instead of *No pause*, so the button after it stays in its place. The times of A and B are beside the title.
- **Previous / Next** are **⏮** and **⏭** beside the playlist's name. Hover one to see the title of that video.
- **Left menu**: less space between the items, and all names start at the same place.
- Checks: `node --test test/readyserver.test.js`, `node test/browser/compact.cjs`.

### 2026-12-27: Learn and Test mode, brightness, simpler repeats

- **L** and **T** in the *Saved loops* buttons: **Learn mode** shows the explanation of each loop by itself, **Test mode** hides it until you ask (see *Explain a subtitle*). Learn mode is on at first.
- While a line is being asked, the explanation now goes along with the next loops instead of waiting for the answer.
- **🔆 Brightness** in the explanation's own window, separate from the main page. At 100% its text is stronger than before.
- **Repeats**: 1, 2, 5, 7, 10 or forever. **⏸ Pause** changes with each press (1, 2, 3, 5 seconds, no pause) instead of opening a list. A number you had chosen that is gone becomes the closest one. The phone app keeps its own choices.
- **💡 Explanations**: videos with subtitles ready (💬) come first, apart from those not ready and those already explained, with filter buttons and a sort button.
- Check: `node test/browser/learn-test.cjs`.

### 2026-12-27: ReadyServer is the default, explanation in its own window

- **💡 Explain asks ReadyServer** unless you choose another one. What was chosen before this update is set to ReadyServer once; a choice you make afterwards stays. The **Google window** is the backup, **Gemini** stays optional.
- **⧉ Own window** in the explanation: keep it on a second screen while you study. It goes along with the loops (see *Explain a subtitle*).
- **🗑 Delete** asks in the panel itself instead of in a dialog.
- Nothing new in `.env`, and the Chrome extension stays 1.6.0.
- Checks: `node --test test/readyserver.test.js`, `node test/browser/explain-window.cjs`.

### 2026-12-26: choose whom 💡 Explain asks, and compare

- **Three to choose from** on **💡 Explanations** or under the video: the **Google window** (default again), **Gemini** (now off until you choose it) and **ReadyServer**, the free AI that comes with a server rented there.
- **The Google window stays open.** The next line goes on in the same conversation: the extension puts it in the box, you press Enter, and the answer is saved on its loop. Without the extension: copy and paste as before.
- **Compare**: the last answer of each is kept, with who wrote it and how many seconds it took. **✓ Keep only this one** deletes the others.
- **Gemini** tries again when it is busy, for a minute at most, then says what is wrong. While you wait, you see the seconds and can ask in a Google window instead.
- **Chrome extension 1.6.0**: install it again under ⚙ Settings. With an older one, whole-video runs still work, but single answers have to be pasted.
- Nothing new in `.env`.
- Checks: `node --test test/readyserver.test.js test/gemini.test.js test/explanations.test.js`, `node test/browser/explanations.cjs`, `node test/browser/gemini.cjs`.

### 2026-12-27: speed bar and playlist sections

- **Speed** is a bar of three instead of a menu: **−**, the current speed, **+**. Each press changes it by 0.1, from 0.5× to 2×; a click on the speed goes back to 1.0×. `[` and `]` take the same steps. A speed changed in the player's own menu shows in the bar too.
- **Repeats** has **−** and **+** as well: 2× to 10×, then forever. **Whole** has **‹** and **›**: whole loop, French, English. It has its own row, *Play*. A click on the middle still opens the list.
- **Sections for playlists**: see *Sections: grouping playlists*. Nothing changes until you make one; existing playlists stay where they are.
- The phone app keeps its own menus. Its playlists follow the order of the sections, without the section names.
- Checks: `node --test test/sections.test.js`, `node test/browser/sections.cjs`, `node test/browser/slow-speed.cjs`, `node test/browser/loop-polish.cjs`.

### 2026-12-26: 💡 Explain asks Google's Gemini API

- **With a free Gemini key, Owntube asks Google itself** and saves the answer on the loop, in the same panel as before. No Google window, no extension, and your computer can be off. Also in the phone app. Parent account only.
- **Explain all loops** under a video, or several videos on **💡 Explanations**: skips saved lines, waits when Google's limit is reached, and goes on the next day by itself.
- The tutor prompt is the same, plus one maths or physics example when the line allows it.
- **To switch it on**: put `GEMINI_API_KEY` in `.env` and run `docker compose up -d`. Optional: `GEMINI_MODEL`. Without a key everything works as before, and the extension stays as the other way.
- **Privacy**: Google may use free requests to improve its products, so only the subtitle text is sent, never anything about the children.
- Checks: `node --test test/gemini.test.js`, `node test/browser/gemini.cjs` (with a stand-in for Google's server).

### 2026-12-26: private YouTube videos get the right message

- **Fix: a Private video was reported as "embedding turned off"**, even with *Allow embedding* ticked. Owntube now says that the video is Private and how to make it Unlisted.
- When YouTube refuses a video, Owntube asks YouTube's embedded player for the reason. If that is unclear, the video is added with a warning instead of being blocked. The same goes for playlist import and Telegram.
- Check: `node --test test/sources.test.js test/api.test.js`.

### 2026-12-26: pictures, PDFs and audio in playlists

- **+ Picture, PDF or audio** in a playlist: upload one or several files (up to 50 MB each), drop them on the page, or paste a Google Drive link. With an optional note per file.
- Pictures and PDFs open in a viewer with zoom, pages and Previous/Next. Uploaded audio has speed, A-B loops, saved loops and notes, and keeps playing while you look at a PDF. All of it also in the phone app.
- They stay out of the Library, practice, watch time, tasks, tests and fun time. Children can add Drive links, not upload.
- **Backup**: the files are in a Docker volume of their own (`owntube-files`), so the nightly backup keeps their names and paths but not the files. Nothing to change on the server.
- New settings `MAX_FILE_MB`, `FILES_DIR` and (Docker) `OWNTUBE_FILES`.
- Checks: `node --test test/files.test.js`, `node test/browser/playlist-files.cjs` (needs ffmpeg).

### 2026-12-26: extension 1.5.1: your own token works in either box

- **Fix: "This token is not valid"** when the token from **💡 Explanations** was pasted in the upper box of the extension's settings, which is for a child's computer. It is now moved to the right box and connected. The two boxes are named *On a child's computer* and *On your own computer*, and the error says which box to use.

### 2026-12-26: Google's explanations are saved on the loops, also overnight

- **💡 Explain saves the answer** on the loop and shows it at once the next time, on the website and in the phone app (parent only). With the extension connected this happens by itself; without it there is a box to paste into. Edit, delete and ask again.
- **New page 💡 Explanations**: connect your Chrome, and let it explain every line of the videos you pick, for example overnight: one line at a time, a random pause of 1 to 10 seconds, goes on after an interruption, and shows what was saved and what failed. It stops when Google asks for a sign-in or shows its *unusual traffic* check.
- **Chrome extension 1.5.0** (download it again under ⚙ Settings). New permissions: `scripting` (read the answer), `power` (keep the computer awake during a run) and, only when you allow it on the settings page, google.com. Nothing changes on a child's Chrome.
- Not in *Export data*: the explanations are in `data/explanations.json`, so a copy of the `data/` folder has them.
- Checks: `node --test test/explanations.test.js`, `node test/browser/explanations.cjs` (the real extension with stand-in Google pages).

### 2026-12-25: Explain is always there

- **Fix: 💡 Explain disappeared** while you were guessing half of a loop, until you pressed *Show the English*. It now stays beside *Play the full loop*, on the website and in the phone app. The explanation contains both lines, so it does give the answer.
- On the website the button is now under every video the parent opens (not Google Drive). Without a French line it says what is missing.
- Browser check of every state: `node test/browser/explain.cjs`.

### 2026-12-25: compact study tools and phone player

- **Study tools**: the red **＋** (Save A-B) is now in the *A-B loop* row. The subtitle mark is a small 💬 with a tick, and the *Saved loops* toolbar always fits on one line, without a scrollbar.
- **Hide the video while testing**: a new tick in the menu of the **◯ Whole** button (under *Repeats*), remembered in this browser. It is **off** at first, so the video now stays visible while you guess half of a loop. In the phone app the picture is still hidden while you guess.
- **Phone app player**: smaller buttons, *Loops / Video* and *Whole loop / French / English* on one line, and **only the list of loops scrolls**. The big subtitles are unchanged; the picture is only lower on short screens. With the phone on its side, the list and the controls sit beside the picture.
- Fix (phone app): **Play** pressed right after pausing a Facebook video could be taken for another pause.
- Browser checks: `node test/browser/loop-half.cjs`, `node phone/test/phone.browser.cjs`.

### 2026-12-25: Explain a subtitle with Google, loop filter in playlists, better picture reading

- **💡 Explain** (parent only): the watch page now shows the French and English of the current loop under the video, with a button that opens **Google AI Mode** in a small window at the right of the screen, asked with your tutor prompt and that line. The video pauses. From the second line on, the line is **copied** so you can paste it into the same Google conversation; Google does not let another page type into its window, bring it to the front or see whether it is still open. No key, no cost, nothing goes through Owntube's server.
- **Playlist pages** have the *loop status* filter of the Library (all / verified / to check / no loops). Moving a video while filtering keeps the hidden ones in their place.
- **Fix: short, clear subtitles were not read** ("I take my bag." ended up under *Missing lines*). White letters on black are now turned into black on white before reading, and bits of the scene along the edge of the strip no longer count against the subtitle or get saved with it.
- **Phone app**: Play starts with **With subtitles**, then **With loops**, then **Playlists**; the list of all videos is gone. Loops with only French say **No English text yet**. **Explain** under the subtitles opens Google AI Mode in a new tab.
- Tests: `test/ocr-text.test.js`. Browser checks: `node test/browser/explain.cjs`, `node test/browser/ocr.cjs`.

### 2026-12-25: "Still there?" checks, let them finish, download the extension

- **"Still there?" checks** stop a child from leaving videos or practice sites running to earn minutes. On for every child after this update; change it under **Family**.
- **Practice sites: when the time is up**, choose *Force close* or *Let them finish what they're doing* per site. Existing sites stay on *Force close*.
- **Settings › Download extension**: the Chrome extension as a zip, with install steps. The Docker image now contains it.
- **Extension 1.4.0** is needed for the checks on practice sites and for closing a video's tab. It asks for no new permissions. Its notice to the child now describes the checks.
- Tests: `test/presence.test.js`, `test/extension-download.test.js`. Browser check with the real extension: `node test/browser/presence.cjs`.

### 2026-12-25: play half of a loop and guess the rest

- **Hear the French, guess the English** (or the other way round), on the website and in the phone app. Website: the last button under *Repeats* (**◯ Whole**, **◐ French**, **◑ English**). Phone: **Whole loop / French half / English half** above the settings. Each saved loop is cut exactly in the middle, where the silence is.
- The other line stays hidden until you press **Show the English**, and so does the picture, because its subtitles would give the answer away. **Play the full loop** then plays both halves once and goes on with what you chose for after the repeats.
- The choice is remembered on each device. An A-B you have not saved always plays whole.

### 2026-12-25: Owntube Phone: Facebook pause, Home button, always the newest version

- **Fix: a Facebook video stayed paused for good.** Taps on the picture now go to Facebook's own player, which the iPhone always obeys. If the iPhone ignores the app's Play button, the app says "Tap the video to go on"; a second press on Play starts the player again at the same second. A small button at the top brings the controls back. Loops of Facebook videos repeat without a pause in between.
- **Fix: the app kept showing an old version** after an update. It now notices a new version when you come back to it and loads it, but never in the middle of a video or a test. New **Clear cache and reload** button and the version number under your account (top right). You stay logged in.
- **Home button** on the player, to choose another video.
- Subtitles also show for loops that only have a name, and a message says so when a loop has no text yet.
- Only the phone app changed.

### 2026-12-25: Owntube Phone: big subtitles, full-screen videos

- The phone app shows the loop's French and English in big letters under a smaller picture. Tap the English to hide it, change the text size, or show only the text. The dark screen shows both lines too.
- Videos without saved loops (Facebook reels, for example) fill the screen on the phone.
- Only the phone app changed.

### 2026-12-25: Owntube Phone, a separate small app for the iPhone

- New, in its own folder [phone/](phone/README.md): a Home Screen app with **Play** (saved loops with repeat, pause and speed), **Test** (the loop tests) and **Dashboard** (the children's practice, tasks and fun minutes), with a dark screen for the night. It has its own server and address and uses your Owntube's data. Setup: [phone/README.md](phone/README.md).
- Nothing in this web app changed.

### 2026-12-24: split a loop, test eligible videos, new test modes

- **Split a loop into two**: ✎ on a saved loop › **✂ Split into two…**. It cuts where the video is (or in the middle, when the video is elsewhere) and divides the French and English, which you can correct first. `POST /api/videos/<id>/loops/<loopId>/split`.
- **Fix: no picture while typing missing subtitles.** The video in **✎ missing** and **✎ Texts** was squeezed to nothing. It now shows by itself for the line you are typing, and stays on that line's slide.
- **🎓 Test eligible**: mark a video you practised; it is listed by title under **What to test**, for every mode. Kept in export and import.
- **New test modes** next to dictation: **Fill the gap**, **Meaning check** and **Put the lines in order**. Children get them when you tick them under **Family › Testing**.
- **Missed loops come back** in later tests, at growing intervals until you know them.
- Fix: a video in the mini player kept playing over a test.
- Fix: a dialog opened straight after another could close by itself.

### 2026-12-21: saved loops sort by video time again

- New loops you add by hand were listed at the bottom (the "newest at the bottom" sort). The default is now **video time order (⏱)**; the order button cycles time, newest at the bottom, newest at the top. Everyone starts in time order again (the old setting was saved automatically, so it is ignored); a choice you make with the button is remembered.

### 2026-12-21: loops verified mark and library filter

- ✓ button on the watch page (and a card menu item) marks a video's loops as checked by hand; the thumbnail badge turns green with ✓. New *loop status* filter on the Library: verified / to check / no loops. The mark is kept in export and import.

### 2026-12-21: loop helper retries slow captions

- When the YouTube player did not ask for the captions within 10 seconds ("did not load the captions in time"), the helper now switches the caption track off and on again and waits, up to 4 tries, before giving up.

### 2026-12-21: save loops around a stretch without captions

- Loop helper has a new box, *Save loops around missing captions* (off by default). When YouTube wrote no captions for part of a chapter, the loops on both sides are saved and the missing stretch is reported instead of the whole video being skipped.

### 2026-12-21: English-only caption tracks

- Videos whose English track has **no French lines at all** (only the English translation lines) now get loops too: each loop runs from the end of the English line before to the end of this English line, so the spoken French is inside it. The intro (“Now, let's listen…”) and the next chapter's intro shown a few seconds early are skipped, and the `>>` speaker marks are dropped. Only a chapter with fewer than 3 English lines is a problem.

### 2026-12-21: auto loops for videos that have only English captions

- When a video has no French caption track but an English one (YouTube heard French and English as English), the loop helper now uses that track: one loop per French line plus its English line, ending at the end of the English line. French lines missing from the captions are still inside their loop. The chapter's “Now, let's listen…” intro is skipped. Videos whose English track isn't a mix of French and English lines are shown as problems. No need to add the bookmark again; the helper asks the YouTube tab for English captions after French ones.

### 2026-12-21: shift loops on demand

- **⇆ Shift loops** in Saved loops: moves every loop start and end of the video by a number of seconds you type (+ later, − earlier; default +0.5, remembered). Only the auto loops move unless you untick the box. Loops never start before 0.
- **Settings › Auto loops from YouTube captions**: *Move every loop boundary by* sets a shift for new loops (−5 to +5 s, default 0), so a run can make loops already shifted.

### 2026-12-21: choose which videos get auto loops

- The loop helper no longer runs every waiting video: **you choose them**, by playlist (*All videos*, one playlist, or *Not in any playlist*) with **Choose all shown** / **Clear**, or by ticking videos one by one. Start shows how many are chosen. Your choice stays while the page redraws. Videos that already have loops can't be chosen for a real run.

### 2026-12-21: loop helper notices a lost YouTube tab

- **Start** in the loop helper now checks first that the YouTube tab is still there. If it was closed or went to another site, it says to click the bookmark on a YouTube page again, and nothing starts (no backup is made).
- During a run, if the YouTube tab stops answering for two videos in a row (it was reloaded or moved to another page), the run stops and says why, instead of waiting a minute on every remaining video.

### 2026-12-21: auto loops from YouTube captions, for many videos at once

- **🔁 Owntube loops bookmark + loop helper window**: for every YouTube video in the parent's library that has no loops yet, finds the description chapter whose title contains “English Translation” (changeable on Settings) and saves one loop per caption line in that chapter, from the line's start to the next line's start; the last loop ends at the chapter's end. See *Studying with the player › Auto loops from YouTube captions*.
- **Videos that already have loops are never touched**, also when loops are added while a run is going. Loops made this way are marked auto.
- **Dry run** (shows every loop, saves nothing), **one video** or **all waiting videos**, **stop after this video**.
- Before a run saves anything, `data/library.json` is copied to `data/backups/auto-loops/` (last 14 kept). Each result goes to `data/logs/auto-loops.log`, and the Settings panel shows what each video got (loops saved, skipped and why, problem and why).
- Checks before saving: the chapter must be inside the video (copied descriptions sometimes list chapters past the end), at least 3 lines, and no loop over 60 seconds (a missing caption line). Tags like `[Musique]` are left out; newer captions' two-piece lines and stray English words count with their slide; loops under 3 seconds join the one before.
- Not a nightly server job: YouTube now gives captions only to its own player in a browser and blocks servers (checked on 2026-12-21), so the captions are read by the YouTube page in your browser. Nothing is downloaded but caption text and the description.
- The helper page (`/loop-helper.html`) opens without the PIN, since another site opens it and the PIN cookie isn't sent then; it holds no personal data and its requests still need the PIN and the parent's login.
- New: `lib/autoloops.js`, `lib/autoloops-runner.js`, `public/loop-helper.html`, `public/js/loop-helper.js`, `public/js/loop-bookmarklet.js`, `public/js/auto-loops-panel.js`, tests `test/autoloops.test.js` (with captions of two real videos as fixtures) and `node test/browser/caption-loops.cjs [screenshot-folder]` (needs Playwright). The player, loop bar and ⚡ Auto loops dialog are unchanged.

### 2026-12-20: loop badge, continue mode, CC stays off, tidier saved loops

- **Videos with saved loops are marked**: a small amber badge (🔁 and the number of loops) in the top right of the thumbnail, in the Library, playlists, the Watch page's list and the home page tasks, so they stand out from plain playlist videos.
- **Continue mode** (⛓ in the Saved loops toolbar, remembered in this browser): loops follow one another with no gap. Moving a loop's B (the B − / + buttons or ✎ Edit) moves the next loop's A to the same time, and moving A moves the B of the loop before. After **Save A-B**, the next A starts where that loop ended and the video carries on from there, so you only set B. Made for fixing loops from inaccurate subtitles (Vibe, SRT). A neighbour that would become shorter than 0.3 s is left as it was.
- **Fix: CC Subtitles off came back on.** With Owntube's CC button off, YouTube loaded its captions again each time a loop jumped back to A, although the button still said off. Every seek, every start of play and every time YouTube loads its captions module now puts "off" back.
- **Sort saved loops** (⇣ / ⇡): newest at the bottom (default) or newest at the top, by when each loop was made. Remembered in this browser. The loop numbers stay in time order.
- **No name line under each saved loop** any more (added earlier today): the list is one line per loop again. The name still shows on hover and in ✎ Edit.
- **Repeats** are three small buttons side by side instead of three stacked menus: 🔁 repeats (∞, 2×, 3×, 5×, 10×), ⏸ pause between repeats, and ⏹ / ⏭ for what happens after (stop, or next saved loop). Each shows its setting and opens its choices on click.
- **Saved loops toolbar on one line**, icons only (name on hover): ⏮ ⏭ | ＋ Save A-B, ⚡ Auto loops, ✋ Mark sentences | ⛓ Continue, ⇣ sort.
- **Clicking a loop on the loop bar** also scrolls the Saved loops list to that loop's line and flashes it (only the list scrolls, not the page).
- Browser check: `node test/browser/loop-polish.cjs [screenshot-folder]` (needs Playwright); `loop-bar`, `youtube-loop` and `fun-study` checks updated for the new buttons.

### 2026-12-20: practice time earns fun minutes, per-site limits kept, one loop per subtitle line

- **Practice and assigned videos earn fun minutes**: every 30 minutes of practice-site time plus watching the videos of the child's tasks (added together, per day) earns 5 fun minutes, on top of the minutes per finished task. The server adds it up from its own records (practice sessions and watch tracking), pays each stretch of time once, and the minutes carry over like the rest of the balance. Fun-time videos themselves don't count. It counts from the day this update first runs (earlier practice isn't paid for after the fact), and time is paid for up to 7 days back after that; leftover minutes under 30 don't carry to the next day. The rate is a setting per child on the Family page (*🎮 Fun time*: “5 fun min for every 30 min of practice or assigned videos”; 0 turns it off). Parent and child see today's study minutes and how long until the next payment (Family page, Dashboard, the child's fun card). Stored in `data/fun.json` (`studyMinutes`, `studyEvery`, `studyCounted`).
- **Add or remove fun minutes** by hand: **± Add or remove minutes** now sits next to the balance in *🎮 Fun time* (a minus number takes minutes away, never below zero). Each change shows in *Latest changes*.
- **Fix: practice sites set to an hour were cut to 15 minutes.** When daily limits came in (2026-12-18), every site at 60 minutes was turned into 15, because 60 was the old default, so sites deliberately set to an hour were capped too. Sites now keep the minutes you set. Sites already changed can't be told apart from ones you set to 15 yourself, so set the hour again once with *✎ Edit* on the Practice page; it then stays.
- **Auto loops: one loop per subtitle line** is now the default. The dialog asks *Loops*: “One loop per subtitle line (as timed in the file)” or “Join lines into sentences (ends at . ? !)”; your last choice is remembered in this browser. Before, lines were always joined, so a subtitle file whose lines end mid-sentence became fewer, longer loops. `POST /api/videos/:id/loops/auto` takes `mode: 'lines' | 'sentences'` (default `lines`).
- **Saved loop names** get their own line under the times and buttons, up to two lines wide (the full name shows on hover), instead of being cut to one letter.
- Tests: `test/fun.test.js` (study pay, rate, add/remove), `test/practice.test.js` (each site keeps its own minutes after a restart), `test/transcript.test.js` (one loop per line). Browser check: `node test/browser/fun-study.cjs [screenshot-folder]` (needs Playwright).

### 2026-12-20: zoomable loop bar, sound controls, tidier study tools

- **Zoom the loop bar** under the video with the mouse wheel: it zooms around the pointer, down to a few seconds across. When zoomed, drag the bar (or scroll sideways, or Shift + wheel) to move along it; a click without dragging still jumps there or plays the loop you click. While the video plays off the shown stretch, the bar follows it. The small **R** at the end of the bar shows the whole video again (greyed out when you're not zoomed).
- **Loops that touch stay apart** on the bar: neighbouring loops take turns through four colours (blue, green, purple, pink) with a thin dark edge; the playing loop stays orange.
- **Sound on Owntube's own YouTube bar**: a mute button (red **🔇 Muted** when the sound is off) and a volume slider, remembered in this browser. New shortcut `U`.
- **Fix: sound sometimes disappeared** while using loops with a pause between repeats. The quiet gap mutes YouTube for a moment; the sound now always comes back as you set it: after every gap, when a loop is cleared, switched or the player rebuilt, and when you leave the video in the middle of a gap (YouTube remembered “muted” for the next video before). If YouTube ever drifts from your choice, the bar puts it back.
- **Mark sentences** shows a **TS / TE** badge: what the next tap does (start a sentence, or end the open one).
- **Study tools** are grouped in labelled rows (*Playback*, *A-B loop*, *Repeats*), then *Saved loops* with its buttons on one line; buttons and menus are one size. Saved loop times are smaller so “4:28.8 – 4:37.9” fits on one line.
- Browser check: `node test/browser/loop-bar.cjs [screenshot-folder]` (needs Playwright).

### 2026-12-20: your own shortcuts, tap-to-mark loops, focus mode and dimmer text

- **Change the keyboard shortcuts** in *⚙ Settings › Keyboard shortcuts*: click a key and press the new one; two keys per action; a warning (and an offer to move the key) when a key is already used, keys used twice shown in red; reset to the defaults. The `?` list on the Watch page shows your keys.
- **✋ Mark sentences**: play the video and tap `T` at each sentence start; each tap after the first saves a loop *Sentence N* from the tap before. `Backspace` undoes the last tap (and deletes its loop), taps move 0.3 s earlier by default (*Settings › Mark sentences › Tap offset*), loops are marked *auto*, and **🗑 Remove auto loops** clears them. YouTube, Facebook and uploads. New shortcut `G` starts and finishes.
- **Focus mode**: hide or pin the left menu (☰) and the right panel (**Hide tools / Tools**) on the Watch page, or both at once with **◱ Focus** / `F` (`{` and `}` for one side). A hidden pane opens over the page for a moment, with **📌 Pin** to keep it.
- **Text brightness** slider (40–100%) for all text in Owntube, including the left menu: under the video (☀) and in Settings.
- All of these are personal settings saved with your account (`settings` in your `library.json`; new route `PUT /api/settings`), so they follow you to every device; while the parent views a child's library, the parent's own settings stay in use. Not part of the JSON export.
- New: `POST /api/videos/:id/loops` accepts `auto: true`; `DELETE /api/videos/:id/loops?auto=1` removes a video's auto loops.
- Tests: `test/settings.test.js` (settings per account, checks, auto loops) and `test/browser/focus-mark.cjs` (tapping, undo, rebinding, focus, dimming; with a stand-in YouTube player, not the real one).

### 2026-12-20: extension 1.3.3: blanket hiding layer (from a working Stylus style)

- A user-made Stylus style on `youtube-nocookie.com/embed/` hid the overlay when my structural rule did not. 1.3.3 adds the same idea as a third layer in `youtube-clean.css`: every link, button, icon and image in the player becomes invisible and unclickable, and decorative backgrounds, gradients and borders on boxes are removed, except the captions and YouTube's error messages. Still gated by the popup checkbox; sends and reads nothing.

### 2026-12-20: extension 1.3.2: hide everything over the video, whatever YouTube calls it

- The popup said *Running* but YouTube's title strip, the "Plus de vidéos" teaser, the YouTube logo, the link icon and the pause button were still on the video: the script ran, but the **class names** I had listed did not match YouTube's current embed. 1.3.2 hides by structure instead: inside the player (`.html5-video-player`) **only the video and the captions are kept**; every other box is hidden, whatever it is called. YouTube's error messages (`.ytp-error`) are kept so a "video unavailable" is still explained. The old list of known names stays as a second layer.
- The rules now live in `extension/youtube-clean.css`, injected by Chrome itself through the manifest (`content_scripts[].css`), so YouTube's page security policy can't block them (it can block a style element added by script). The script only sets or removes `data-owntube-hide` on the page's `<html>` according to the popup checkbox.
- **Troubleshooting button** in the popup: *Copy what the YouTube player contains* copies the shape of the player (tag and class names, shown or hidden, sizes; **no text**) so you can paste it back if something is still visible. Open the Owntube tab with the video playing, click the extension's icon, press the button.
- The match patterns `youtube.com/embed/*` and `youtube-nocookie.com/embed/*` ignore the query string (`?enablejsapi=1&origin=…`), so the embed URLs Owntube creates are covered; the "frames" counter counts every frame the script starts in. I did not add a wider `youtube.com/*` pattern: it would ask for access to youtube.com pages you browse, without evidence that it is needed.
- Tests: the CSS rules (all gated by the switch), the switch following the checkbox, the counter, silent frames; and the real extension in Chromium against a stand-in embed page with a strict security policy and made-up class names: unknown overlay boxes hidden, video and captions kept, popup checkbox turns it off and on.
- Updating: `chrome://extensions` → **Reload**; then reload the Owntube tab.

### 2026-12-20: extension 1.3.1: more overlay boxes hidden, and a check that it runs

- The extension's overlay hiding (1.3.0) now also covers the video title (`.ytp-title`, shown over the thumbnail when a video loads or after you press Previous/Next), the big play button, cards and suggested-action boxes, the channel watermark, end-screen tiles and `ytp-ce-*` elements, the share and watch-later buttons, and it re-adds its style if YouTube ever drops it.
- **Proof that it runs**: the toolbar popup now says under the checkbox either *Running: it started in N YouTube video frames, last at …* or *Not seen yet…* (with the hint that Chrome may switch an extension off after an update that asks for new site access: check `chrome://extensions`). Only a counter and a time are stored; nothing is read from the video.
- Updating: `chrome://extensions` → **Reload**, then reload the Owntube tab.
- **Loops hardened (YouTube)**: after jumping back to A the loop checks 0.8 s later that the video is really playing and presses play if not (a seek can leave YouTube buffering, and a loop whose B is the end of the video leaves the player ended), unless you paused it yourself with Owntube's play button, the video or Space. New browser check `node test/browser/youtube-loop.cjs` (needs Playwright; not part of `npm test`) runs endless repeats, a 2 s pause, a count of 3 and a loop at the end of the video against a stand-in YouTube player. I could not reproduce a broken loop with it, so if loops still don't repeat on your YouTube, tell me what the status line next to *Loop* says (A → B, repeat count) and whether the video keeps playing past B.

### 2026-12-20: Chrome extension 1.3.0 hides YouTube's overlay on videos in Owntube

- Controls off alone did not stop YouTube's title strip, dimming and "More videos" box on your machine, and no page can style the inside of YouTube's player. The **Owntube Activity extension 1.3.0** now has a small content script that runs only inside YouTube's embedded player (`youtube.com/embed/*`, `youtube-nocookie.com/embed/*`) and hides those boxes with CSS. It reads nothing from the page and sends nothing; the extension notice the child reads says so. No new site permission is needed beyond Chrome's normal content-script prompt for those two addresses.
- **On by default; a checkbox in the toolbar popup** ("Hide YouTube's hover overlay on videos in Owntube") turns it off. It also works for a parent using the extension on their own Chrome, with or without a token.
- **Owntube's own control bar stays the default** for YouTube videos (from PR 27): the extension hides YouTube's native bar too, so with the extension installed the native bar would be gone. The switch *YouTube's own controls* is still there for browsers without the extension, but leave it off where the extension is installed. Phones and iPads cannot run the extension: there the own bar (no YouTube controls) is the whole fix, and YouTube may still show its title strip or "More videos" when paused.
- **Updating the extension**: unpacked: `chrome://extensions` → **Reload** on Owntube Activity. Force-installed by policy: run `node tools/extension-package.mjs prepare` and pack again as in docs/extension-windows-forceinstall.md (it now says version 1.3.0), then restart Chrome or press **Update** on `chrome://extensions`.
- Tests: manifest, the injected CSS and the popup switch (`test/extension-overlay.test.js`), and a run of the real extension in Chromium against a stand-in embed page.

### 2026-12-20: YouTube without YouTube's hover overlay (Owntube's own control bar)

- The hover overlay (title strip, dimming, control bar, "More videos") can't be switched off on a YouTube player that has controls, and a clear layer over the player did not stop it on your machine. So YouTube videos now start **without YouTube's controls** (`controls=0`, `disablekb`, no annotations): there is nothing for YouTube to show on hover.
- Owntube draws a small control bar under the video instead: play/pause, position slider with time, full screen. Speed, subtitles (CC), A-B loops, saved loops and the loop timeline work as before. Click the video to pause or play, double-click for full screen. The clear layer over the player is now always on for YouTube.
- New switch **YouTube's own controls** (next to Autoplay next) brings YouTube's native bar back; the player is rebuilt and carries on from the same second. The choice is remembered in the browser. With it on, the overlay can appear again.
- Not testable against real YouTube in the build sandbox; the new parameters and the layer were checked against a stand-in player.

### 2026-12-20: YouTube loops: no more paused screen, no black "Next repeat…" screen

- The "Next repeat…" black screen added earlier is gone. The video stays visible all the time.
- The cause of YouTube's overlay (title bar, dimming, "More videos") was the pause between repeats: it paused the YouTube player, and YouTube shows that screen whenever it is paused. On YouTube, a loop no longer pauses: during the pause the player is **muted and slowed to the slowest speed** (still playing, picture almost still), then jumps back to A with sound and speed restored. Uploaded files still really pause.
- The clear layer over the player while a loop is on (stops the hover overlay) stays; click pauses/plays, double-click is full screen. After the last repeat ("Then stop") the video is paused normally, so YouTube's own paused screen shows there.
- Not verifiable in the build sandbox (it can't reach YouTube); checked by reasoning and on the real site by the owner.

### 2026-12-20: tidier Family page, fun-time minutes clearly shown

- **Child card in clear sections**: a header (name, status, email, counts, last login, the action buttons) and then collapsible blocks for **Tasks**, **🎮 Fun time**, **🌐 Chrome extension**, **Pages this child sees** and **Playlist sharing**. Each block's title line shows its state at a glance (e.g. "2 of 3 done", "23 min saved · open today", "⚠ not reporting lately"); open/closed is remembered per child in this browser, and the extension block opens by itself when something is wrong. Playlist sharing and the earned-playlist choice are tidy tables.
- **Fun time for the parent**: the saved minutes show in the card header and as a big number in the Fun time block, with the minutes per task and the latest changes (earned, used, changed by you).
- **Fun time for the child**: the box on *My tasks* shows the minutes saved as a big number, plus what each finished task earns.

### 2026-12-20: shorter, tidier Dashboard feed (unread, clear, history)

- **What the children added** now shows only **unread** lines by default (switch *Unread only* off to see read ones too). Long lines are cut to two lines (hover for the whole text).
- **Clear** (✕ on a line) hides it from the feed and counts it as seen; **Clear all read** hides every line you have already seen. Nothing is deleted: the **History** view lists every line ever recorded, cleared ones marked.
- **Range**: 1, 2, 3, 7, 14 or 30 days, or History. Your choices and the read/cleared state are kept on the server (`data/family.json`: `read`, `cleared` on each line and `feedPrefs`), so every browser shows the same. A child's card on the Dashboard no longer lists lines you cleared.
- New API: `GET /api/admin/feed`, `PUT /api/admin/feed-prefs`, `POST /api/admin/notifications/clear`. The 7/14/30-day buttons at the top of the Dashboard still control the watch-time numbers only.

### 2026-12-20: play page — Previous/Next on the right, loop nudges, loop timeline, calmer YouTube loops

- **Previous and Next moved** from the button row under the video to the top of the right-hand column, above the study tools and saved loops (on a phone that column sits right under the video). The buttons show the neighbouring video's title. Shortcuts `P` and `N` are unchanged.
- **Nudge buttons on saved loops**: **A − +** and **B − +** between the time and the ✎ icon move a loop's start or end by 0.5 s. The loop plays right away so you can hear the result, B can't pass A (the loop stays at least 0.3 s long, the server's minimum), and the change is saved a moment after the last click.
- **Loop timeline** under the player: every saved loop is a coloured stretch of the video, the loop that is playing has its own colour, an unsaved A-B is outlined, and a line shows the position. Click a stretch to play that loop; click elsewhere on the bar to jump there. Shown for YouTube and uploaded files (Drive can't report time, Facebook can't report length).
- **Fix: YouTube's hover/paused overlay flashed during A-B loops** (title bar, dimming, "More videos"). While a loop is on, a clear layer covers the YouTube player so hovering no longer brings the overlay up; click pauses/plays, double-click is full screen, and with *Pause between repeats* it shows a black "Next repeat…" screen instead of YouTube's paused screen. Turn the loop off to use YouTube's own controls. The player also asks for `modestbranding` and no annotations. (Not verifiable in the build sandbox, which can't reach YouTube: please check it on your machine.)

### 2026-12-20: drag playlists into your own order

- The playlists in the sidebar (and the chip row on iPad and phone) can be **dragged into a new order**; on touch screens press and hold one first. The order is saved with each account (`data/library.json`, or the child's own library file), so it is still there after a reload. New `PUT /api/playlists/order`.

### 2026-12-18: guide to force-install the extension on Windows

- New **[docs/extension-windows-forceinstall.md](docs/extension-windows-forceinstall.md)**: force-installing Owntube Activity on one Windows laptop with the `ExtensionInstallForcelist` registry policy. Explains why Chrome on Windows needs Chrome Enterprise Core (or a domain) for a package from outside the Web Store, then two routes: your own `.crx` with a local `updates.xml`, or an unlisted Web Store item. Address and token from policy, checks in `chrome://policy` and `chrome://extensions`, updates, troubleshooting, extra lock-down policies and removal.
- New **`tools/extension-package.mjs`**: copies `extension/` with an `update_url`, and after Chrome's *Pack extension* prints the extension ID, writes `updates.xml` and prints the registry lines. Node only, nothing sent anywhere.

### 2026-12-18: website visits with start and end times

- **Dashboard › 🌐 Websites › Visits: from – to**: each visit's date, start, end, website and length, in the parent's local time (the time zone is named), grouped by day, newest first, with **Show all**.
- **Chrome extension 1.2.0** records visits (domain, start, end; a gap over 90 seconds or another website starts a new visit) and sends them with its 5-minute report; a visit still going on is sent again with a later end and the server keeps one entry per visit. The notice the child reads mentions the times. Kept 120 days, at most 5,000 per child; export/import carry them.

### 2026-12-18: daily practice time, order between sites, closing the tab

- **Minutes a day and sessions a day per practice site** (defaults 15 minutes and one session). Enforced on the server: a session gets at most what is left of today's minutes, and a site that is done for today can't start again until tomorrow. A session counts once it has a minute of practice. Sites still on the old 60-minute default move to 15 minutes; a limit you chose yourself stays.
- **Optional order per child** ("Opens after"): a site stays locked until another site is finished for today, e.g. Duolingo after Khan Academy. Shown as *🔒 Locked* to the child, refused by the server, circles refused. Export/import keep it.
- **Reminders at 5, 2 and 1 minutes left** in Owntube (tab title, message, browser notification when allowed).
- **Chrome extension 1.1.0** shows the reminders as Chrome notifications and **closes the practice site's tabs** when the time is up, then tells Owntube (`GET /ext/practice`, `POST /ext/practice/<id>/closed`); the parent's feed says so. New `notifications` permission; the notice the child reads says what it does. Without the extension the Practice page says the tab won't close, and the time still stops counting.

### 2026-12-15: automatic deploy to the server after a merge

- **GitHub Actions** (`.github/workflows/deploy.yml`): every pull request runs the tests. A push to `main` (a merge) runs the tests and then deploys to the server over SSH, with a deploy-only key and a pinned host key, both kept as GitHub secrets (`VPS_HOST`, `VPS_HOST_KEY`, `VPS_DEPLOY_KEY`). Without the secrets the deploy step is skipped. **Run workflow** on the Actions page deploys by hand.
- **`deploy/auto/owntube-deploy.sh`**, installed on the server as `/usr/local/bin/owntube-deploy`: backs up `data/`, `git pull --ff-only`, `docker compose up -d --build`, checks `/healthz` through Caddy, and goes back to the previous commit if the check fails. One deploy at a time; log in `~/owntube-deploy.log`.
- **`GET /healthz`** answers `ok` without the PIN or a login (nothing else is shown).
- Setup, step by step: [docs/deploy-vps.md](docs/deploy-vps.md), step 17.

### 2026-12-15: assign from the child's library, minutes a day, tidier Dashboard

- **Assign dialog lists the child's own library** (it showed the parent's playlists before). New tasks are stored with `from: "child"`; older tasks keep pointing into the parent's library. The API still defaults to the parent's library when `from` is left out.
- **Minutes a day** (5–120) for an assigned playlist or video. The task is done when that many minutes a day were watched in the period; *My tasks*, the Family page and the Dashboard show *x of y min*, and the parent's feed says when the goal is reached. Export/import keep it.
- **Dashboard layout**: cards share the width on wide screens instead of leaving an empty column, and stat tiles, task rows and tables no longer overflow or crop on narrow desktop windows or phones. **🌐 Websites** (Chrome extension) moved to the end of each child's card. Time per video shows the library title when the player sent none.
- Fixes: *My tasks* printed "null" when fun time wasn't set up; two requests at once on a new activity file could fail.

### 2026-12-15: step-by-step guide for your own server (VPS)

- New **[docs/deploy-vps.md](docs/deploy-vps.md)**: Owntube on an Ubuntu 24.04 VPS with its own subdomain, written for a Windows laptop. Covers DNS at GoDaddy, SSH key login with a non-root user, ufw (22, 80, 443 only), Docker, HTTPS with Caddy, moving the laptop's `data` folder, Telegram, pointing the Chrome extension at the new address, daily backups with rotation, updates, restarts after reboot, troubleshooting, and **adding more apps** to the same server.
- New `deploy/caddy/`: a shared Caddy reverse proxy in its own Compose stack on a Docker network `web`, with one file per app in `sites/`.
- New `docker-compose.vps.yml`: on a server, Owntube publishes no port (Docker would bypass the firewall), joins `web`, trusts the proxy container and always uses Secure cookies.
- New `deploy/backup/backup-app.sh`: dated daily snapshots of any app's data folder, keeping the last 14; unchanged files are hard links, so videos aren't stored 14 times.
- Fixes behind a reverse proxy: the PIN cookie is now **Secure** over HTTPS, and wrong PIN tries are counted per visitor instead of per proxy, so a stranger's wrong guesses can't lock the family out.

### 2026-12-14: Chrome extension for time per website

- New **Owntube Activity** Chrome extension (Manifest V3, `extension/` folder): records the domain of the website in front and the seconds spent there (only while Chrome is in front and the computer is in use; no page addresses, titles or content), and sends the totals every 5 minutes.
- **Plain disclosure to the child**: a first-run page explains what is recorded and that the parent sees it; nothing is recorded until the child presses *I have read this*. The toolbar popup repeats it and shows today's websites.
- **Per-child token** made on the Family page (shown once, stored only as a hash), sent with each report to `POST /ext/report`. Retries are counted once; never more than 24 h a day.
- **Dashboard › 🌐 Websites** per child: status, time today / this week / period, time per website. The parent is told when the extension is **removed** (Chrome opens an Owntube page) and warned when it goes **quiet while the child uses Owntube**.
- Settings can come from Chrome policy (managed storage). README explains installing it with managed policy (force-install) for real tamper resistance.
- Export/import carry time per website.

### 2026-12-14: earned fun time

- New **🎮 Fun time** on each child's Family card: mark playlists (the child's own or your shared/assigned ones) as **earned**, set **minutes per finished task**, and add or take away minutes.
- Fun-time playlists are **locked each day until all of that day's tasks are done**; then each finished task earns minutes (once per task and period). **Unused minutes carry over**; only the unlock resets daily.
- **Enforced on the server**: earned videos reach a child's page without their address until the server gives a play pass; play time is charged from the balance every 15 seconds and on play/pause; resuming re-checks the balance; at zero the server says stop and the page leaves the video. Uploaded files of earned videos are only served with a pass. Re-added links are recognised; children can't take videos out of an earned playlist.
- *My tasks* shows whether fun time is open and the minutes saved; the Dashboard shows it per child; earned playlists have a 🎮 in the menu and earned videos a *fun time* tag.
- Lesson and normal playlists keep **no required order**. Settings are kept in `data/fun.json`.

### 2026-12-14: practice sites with time tracking

- New **🎯 Practice** page. The parent adds web pages (Khan Academy, Duolingo or any address) and picks which children see them; picking a child switches their new **Practice** page on. Each site has a no-activity pause and a time limit per session.
- **▶ Start** opens the site in a new tab; the Owntube tab times the session (counts while Owntube is hidden, pauses when you're back, optional Chrome/Edge activity check), with **✓ Done**, a time limit, a 15-minute pause limit and server-side checks so time can't be inflated. A running session survives a reload.
- Sessions (site, start, minutes, how it ended) are stored per person in `data/activity/` and shown on the **📊 Dashboard**; the parent's feed notes sessions of a minute or more.
- Export/import carry the sites (children matched by email) and the sessions.

### 2026-12-14: easier renaming

- **Rename video** dialog: the **Language** field is gone; in its place a **Playlist** list puts the video in a playlist as you rename it. It starts on **Tinbox** (created if you don't have it yet), shows "(already in it)" where the video is, and has *Don’t add to a playlist*. A video already in the chosen playlist isn't added twice.
- The **Title** is fully selected when the dialog opens and on the first click into it, so typing replaces the old title straight away (also on iPad).
- The library card menu item is now just **✎ Rename**. A video's language is still set when you add it.

### 2026-12-14: Telegram page and automatic loops

- New **✈ Telegram** page for the parent: setup steps, each bot's status (on as @name, off, or the problem), last link received, **Test token**, Save, Turn off/on, Remove. The playlist defaults to **Tinbox** and can be any playlist of that person.
- **A bot per child**: links a child sends to their own bot go into their library and playlist, and appear in the Dashboard feed. The same bot can't be given to two people. Still outbound only (long polling); `TELEGRAM_*` environment variables keep working for the parent's bot.
- **⚡ Auto loops**: one A-B loop per sentence from a .srt/.vtt file, a subtitle file of the video, or a pasted transcript with times (e.g. YouTube's *Show transcript*). Short lines are merged; earlier auto loops can be replaced without touching your own. No YouTube downloading.

### 2026-12-14: parent dashboard

- New **📊 Dashboard** for the parent: one card per person (parent and every child) with time today, this week and over 7/14/30 days, minutes per day as bars (with a table view), assigned vs completed tasks, time and % watched per video with loop repeats, the most-replayed parts, and recent saves and finished tasks.
- The feed of what the children add (and finish) moved from the Family page to the top of the Dashboard; the unread count is now next to **📊 Dashboard**.

### 2026-12-14: tasks and watch tracking

- **Assign videos and playlists** to a child **every day, week or month** (Family page, **＋ Assign**). Assigned items appear for the child even if they aren't in the child's library.
- **✅ My tasks** for children (their first page): **To do** and **Done** for today, this week or this month, with progress per video.
- **Completion**: a video is done when **95 %** of it was watched in the period; the parent can **Mark done** (and **Undo**) by hand, e.g. for Google Drive videos. The parent's feed says when a child finishes an assigned video.
- **Watch tracking** for everyone: watch time per day and per video, completion, and a **heatmap** of the most-watched and replayed parts (A-B loop repeats included), shown under each video with the most-replayed stretches. Stored in `data/activity/`.
- **Export/import** also carry tasks and watch history.

### 2026-12-14: accounts for the family

- **Login with email and password** for everyone. Passwords are stored as salted **scrypt** hashes; logins use a random session token in an HttpOnly, SameSite=Lax cookie (Secure over HTTPS), stored on the server only as a hash, valid 30 days. Repeated wrong passwords are slowed down. Changes coming from other websites are refused.
- **First run creates the Admin** (the parent). Your existing library becomes the Admin's, so nothing changes in it. Creating the Admin from another device needs the setup code shown in the terminal.
- **Children's accounts** (new **👪 Family** page): add, edit, set a new password, turn off. Each child has their own library, playlists, notes, loops and reading texts in `data/users/<id>/`. Children add **links only** (no uploads, subtitle files or backups).
- **Pages per child**: the Admin chooses which pages (Library, Playlists, Reading, Settings) each child sees; the Admin sees all. Turned-off pages are closed on the server too.
- **The parent sees what children add**: a feed on the Family page (videos, playlists, reading texts) with Open and Remove, and an unread count in the menu. Not sent by Telegram.
- **The Admin manages children's libraries** ("Open Maya's library") and chooses per playlist whether **brothers and sisters can see it**. The Admin's own playlists can be shown to the children too. Shared playlists are read-only; notes and loops on them go into the child's own copy.
- **Change your password** under Settings.
- **Export/import** (Admin only) now hold the whole family (export format 3, no passwords); older files still import into the Admin's library.
- **Own server with HTTPS**: works behind Caddy or nginx (`TRUST_PROXY`, `COOKIE_SECURE`); requests through a proxy are never treated as "this computer". This also fixes `ACCESS_PIN` being skipped behind a proxy on the same machine.
- **Renamed "French reading" to "Reading"** everywhere it is shown, as Owntube is now for any subject. Reading, quiz and dictation work as before. The language field in *Add video* no longer starts with "French".

### 2026-12-12: French reading, dictation and renaming videos

- **Rename videos after adding them**: new ✎ button beside the title on the watch page and on each row of a playlist (e.g. for Facebook reels or Telegram imports that arrive as "Facebook reel 283872"). The library card menu item is now called **✎ Rename / language**.
- **French reading** (new 📖 page): add texts by pasting, from a web page, or in one click from **Wikipédia, Vikidia or Wikisource** (search or random article). Level tag **A1–B2** with a rough guess, filters by level, search. Lingua.com and TV5Monde are not fetched (their lessons can't be copied); paste the text and keep the lesson's link instead.
- **Reader**: tap a word for its English meaning (Wiktionary), hear it or the sentence, dictionary links, optional **Keep word** list per text, **Listen** with sentence highlighting, text size buttons.
- **Quiz** after each text: five missing-word questions, scores saved.
- **Dictation**: sentence by sentence with the browser's French voice (normal, slow, or by phrases), French-letter buttons, graded on demand for words, accents and spelling, with a word-by-word correction. Scores per level on the French reading page. A hook in `public/js/speech.js` lets a Piper or Kokoro voice be added later.
- **Export/import** now include reading texts and scores (export format 2; older export files still import).
- Fix: on iPad and phone layouts, short pages had a large empty gap under the menu.

### 2026-12-11: add videos from Telegram

- **Telegram import**: send YouTube or Facebook links to your own Telegram bot and they are added to your library and to the playlist **Tinbox** (change it with `TELEGRAM_PLAYLIST`; created automatically). Owntube only reads messages from your Telegram user ID, answers each message with what was added or why not, skips duplicates, and picks up links sent while it was off (up to 24 hours). Outgoing connection only; nothing is opened to the internet. Off unless `TELEGRAM_BOT_TOKEN` and `TELEGRAM_USER_ID` are set. Setup in *Adding videos › From Telegram*; Docker settings in `.env`.
- **The library updates by itself**: videos added elsewhere (Telegram, your phone) appear in an open Owntube page within about 20 seconds, or as soon as you come back to the tab.
- New **Telegram import** section under **⚙ Settings & backup**.

### 2026-12-11: tall reels, mini player everywhere, Facebook sound, self-hosting

The request was "Build it" for the open items, read as the four items below plus the package-lock fix.

- **Fix: Facebook reels were cut off** (about half the video missing, in every layout). Facebook's player is now scaled to fit instead of stretched, and reels open in a tall 9:16 frame. Facebook tells Owntube the real shape, so tall videos switch on their own. New **▯ Tall frame / ▭ Wide frame** button for any video (e.g. YouTube Shorts), remembered per video. Tall mini player too.
- **Mini player on every page**: a playing video keeps going in the corner when you open the library, a playlist or Settings, and returns without reloading. Autoplay next continues in the mini player. Uploaded videos switch to the browser's picture-in-picture window where the browser allows it, and Chrome/Edge can open it by themselves when you switch tabs. New switch **Mini player on other pages**.
- **Fix: Facebook videos started muted.** Owntube now turns the sound on when the video starts; when the browser still refuses, a **🔇 Tap for sound** button appears.
- **Self-hosting**: new `Dockerfile`, `docker-compose.yml` and `.env.example` for a Raspberry Pi, NAS or mini PC (data in a volume, `ACCESS_PIN` required, private by default), and a README guide for Docker, Raspberry Pi and Tailscale. New optional setting `OWNTUBE_URLS`.
- **Install and update with `npm ci`**, which never changes `package-lock.json`, so `git pull` isn't blocked any more. README *Updating* explains how to undo an earlier change.

### 2026-12-11: phone, iPad, Facebook and study upgrades

- **Facebook videos**: new source type. Paste a public video or reel link; it plays in Facebook's official embedded player. Share links (`fb.watch`, `/share/v/`) are resolved; groups, posts and private videos get a clear message. Library filter and badge for Facebook.
- **Mini player and picture-in-picture**: the video floats in a corner when you scroll away from it (can be turned off). The ⧉ button opens the browser's picture-in-picture window for uploaded videos, or pins the mini player for YouTube, Drive and Facebook. Shortcut `I`.
- **Saved loops**: keep many A-B loops per video, name and adjust them, step through them (`,`/`.`), and optionally play them one after another. Stored in `data/library.json`. Shortcut `L` saves the current loop. **Then stop** now pauses the video after the last repeat.
- **Export and import**: new **⚙ Settings & backup** page. Export everything (except video files) to one JSON file; import with Merge or Replace (Replace keeps a copy of the old library).
- **Phone and iPad**: new layouts for iPad and mobile, bigger touch targets on touch screens, and `npm run start:lan` to open Owntube from devices on your home Wi-Fi, protected by an optional `ACCESS_PIN`.
- **Layout switch**: force Desktop, iPad or Mobile from the home page (or Auto). Remembered per browser.
- Fix: the top bar no longer scrolls away on long pages.

### 2026-12-11: study tools beside the video

- Study tools moved to the right of the video on wide screens; `PORT` and `npm.cmd` instructions for Windows.

### 2026-12-11: first version

- Library with YouTube links, YouTube playlist import, Google Drive links and uploaded files; playlists with drag-and-drop order; ordered playback; speed, A-B loop, notes and subtitles for language study.
