# Owntube

A private video library that runs on your own computer. It works like a simple YouTube-style library, but you choose the videos and their order. It's built for language study: speed control, A-B sentence looping, timestamped notes and subtitles.

- **Four sources, each with the right player**
  - **YouTube links** play in YouTube's official embedded player (privacy-enhanced `youtube-nocookie.com` mode). Videos are never downloaded or copied.
  - **Google Drive links** play in Drive's own preview player (`/file/d/<id>/preview`).
  - **Facebook links** (public videos and reels) play in Facebook's official embedded video player. Videos are never downloaded.
  - **Uploaded files** are saved to a folder on your disk and play in the browser's built-in player.
- **YouTube playlist import**: paste a playlist link, untick the videos you want to skip, and import. Later, **Check for new videos** fetches only what's new, and remembers what you skipped.
- **Library** with thumbnails, source badges, a language tag, search (titles and notes) and filters.
- **Playlists**: create them, add videos, and drag to reorder (on touch screens too; ↑/↓ buttons also work).
- **Ordered playback** with Previous/Next, optional autoplay of the next video, and a queue beside the player.
- **Study tools** (YouTube, uploads and, except speed, Facebook):
  - speed from 0.5× to 2×
  - jump back or forward 3 seconds
  - **A-B loop** with a repeat count (forever, 2×, 3×, 5×, 10×) and an optional pause between repeats for shadowing
  - **saved loops**: keep as many A-B loops per video as you like, name them, and play them one after another
  - subtitles on/off
  - timestamped notes per video (click a time to jump back)
  - the app remembers where you stopped each video
- **Mini player and picture-in-picture**: the video keeps playing in a corner when you scroll down to the study tools or notes.
- **Export and import** of your library, playlists, notes and saved loops as one file.
- **Phone, iPad and desktop layouts**, chosen automatically or forced with the **Layout** switch on the home page. Optional access from your phone or iPad over your home Wi-Fi, protected with a PIN.
- **Private by default**: it listens on `127.0.0.1` only. There are no accounts, no sharing and no analytics.

## Requirements

- [Node.js](https://nodejs.org/) 20 or newer (`node --version` to check)
- A modern browser (Chrome, Edge, Firefox or Safari)

## Install and run

```bash
git clone https://github.com/kiran6014/owntube.git
cd owntube
npm install
npm start
```

Then open **http://localhost:3000**. Stop the app with `Ctrl+C` in the terminal. Your library is still there the next time you run `npm start`.

### Windows (PowerShell)

PowerShell often blocks `npm` with an error such as *"running scripts is disabled on this system"*. Use `npm.cmd` instead, which does the same thing:

```powershell
npm.cmd install
npm.cmd start
```

**If port 3000 is already in use** (the terminal shows `EADDRINUSE`), pick another port with the `PORT` variable:

```powershell
$env:PORT=3010; npm.cmd start
```

Then open **http://localhost:3010**. The setting lasts until you close that PowerShell window. In the classic Command Prompt (`cmd`), use `set PORT=3010 && npm start`. On macOS or Linux, use `PORT=3010 npm start`.

Always open the app through `http://localhost:3000` (or your chosen port), not by double-clicking `index.html`. YouTube's player refuses to play on pages opened from a `file://` path.

### Settings (optional environment variables)

| Variable        | Default     | What it does |
| --------------- | ----------- | ------------ |
| `PORT`          | `3000`      | Port to listen on. |
| `HOST`          | `127.0.0.1` | Only this computer can reach the app. `npm run start:lan` uses `0.0.0.0` instead, so phones and tablets on your network can open it (see *Phone and iPad*). |
| `ACCESS_PIN`    | (none)      | When set, other devices must enter this PIN once before they can open Owntube. This computer never needs it. Always set one when using `start:lan`. |
| `DATA_DIR`      | `./data`    | Where the library and uploaded files are stored. |
| `MAX_UPLOAD_MB` | `4096`      | Largest video file you can upload, in MB. |
| `VERIFY_LINKS`  | `true`      | When adding links, ask YouTube/Drive whether the video exists and can be embedded. Set `false` to skip the check (for example when offline). |

Example on macOS/Linux: `PORT=8080 MAX_UPLOAD_MB=8000 npm start`. On Windows PowerShell: `$env:PORT=8080; $env:MAX_UPLOAD_MB=8000; npm.cmd start`.

## Where your data is stored

Everything lives in the `data/` folder inside the project (or in `DATA_DIR`). It's ignored by git, so your videos are never committed.

```
data/
├── library.json        ← videos, playlists, notes, skipped list (plain JSON)
├── library.json.bak    ← the previous version, kept automatically
├── library-before-import-….json ← made when an import replaces the library
├── uploads/            ← your uploaded video files
├── thumbnails/         ← thumbnails captured from uploaded videos
└── subtitles/          ← subtitle files (.srt is converted to .vtt)
```

To **back up** or **move** your library, copy the whole `data/` folder. Large video files are never put in browser storage. The browser only keeps small preferences: speed, subtitle on/off, autoplay, loop settings and where you stopped each video.

## Adding videos

Click **Add video**.

### YouTube

Paste any video link: `youtube.com/watch?v=…`, `youtu.be/…`, `/shorts/…` or `/live/…`. The title is filled in automatically. If the owner has turned off embedding, or the video is private or deleted, the app says so instead of adding a broken entry. A video that becomes unavailable later shows a clear message in the player with a **Watch on YouTube** link, and, when **Autoplay next** is on, moves on to the next video after a few seconds.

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

**Subtitles for uploaded videos:** on the video's page, add one or more `.srt` or `.vtt` files (for example French and English). The **CC Subtitles** button (or `S`) turns them on and off, and a menu lets you choose between several tracks.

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

## Studying with the player

| Key | Action |
| --- | --- |
| `Space` / `K` | Play or pause |
| `←` / `→` | Back / forward 3 seconds |
| `[` / `]` | Slower / faster |
| `A` / `B` | Set loop start / end (pressing `B` turns the loop on) |
| `R` | Loop on or off |
| `X` | Clear the loop |
| `L` | Save the current A-B as a loop |
| `,` / `.` | Previous / next saved loop |
| `I` | Picture-in-picture (uploads) or mini player (YouTube, Drive, Facebook) |
| `S` | Subtitles on or off |
| `M` | Pause and write a note at this moment |
| `N` / `P` | Next / previous video |

A typical shadowing loop: press **A** at the start of a sentence and **B** at its end. Choose **Play 3×** and **Pause 3s between**, then repeat the sentence aloud during each pause.

### Saved loops

Under **Study tools › Saved loops**, press **＋ Save A-B** (or `L`) to keep the current loop. Save one per sentence and the list stays in time order. Loops are saved with the video in `data/library.json`, so they're still there next time, and they're included in exports.

- Click a saved loop to play it with your repeat and pause settings. `⏮`/`⏭` (or `,`/`.`) go to the previous/next saved loop.
- **✎** renames a loop or adjusts its times (for example `1:23.4`). **✕** deletes it.
- Choose **Then next saved loop** to work through a dialogue sentence by sentence: each loop plays its repeats, then the next one starts. **Then stop** pauses the video when the repeats are done.

### Mini player and picture-in-picture

When you scroll down to the study tools, notes or play list, the video moves to a small **mini player** in the corner and keeps playing. **↑ Back to video** scrolls back up, **⇆** moves it to the other corner and **✕** hides it until you scroll back. Turn it off with **Mini player when scrolling**.

The **⧉** button (or `I`):

- **Uploaded videos**: opens the browser's own **picture-in-picture** window, which stays on top even when you switch to another tab or app (Chrome, Edge, Safari and iPad Safari; Firefox shows its own PiP button on the video).
- **YouTube, Drive and Facebook**: these players run inside the other site's frame, which a page can't pop out into a separate window, so the button pins the mini player instead.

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

## Backup, export and import

Open **⚙ Settings & backup**.

- **Export data** downloads `owntube-backup-YYYY-MM-DD.json` with your videos, playlists, notes and saved loops.
- **Import** reads such a file:
  - **Merge** (recommended) adds the videos, playlists, notes and loops you don't have yet. Nothing is deleted or overwritten. The same YouTube, Drive or Facebook video is recognised and not added twice.
  - **Replace** makes your library exactly like the file. A copy of the old library is saved first as `data/library-before-import-<date>.json`.
- **Uploaded video files are not inside the export file** (they can be many gigabytes). To move them to another computer, also copy the `data/uploads`, `data/thumbnails` and `data/subtitles` folders into the new `data/` folder. After an import, Owntube tells you how many uploaded videos have no file yet.
- Import files are checked: entries that aren't valid Owntube data are skipped. An import file can be at most 25 MB.

Copying the whole `data/` folder is still the simplest complete backup.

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

- Videos stream from YouTube, so you need an internet connection, and YouTube's own rules apply (ads, region blocks, age restrictions). Age-restricted videos usually can't play embedded; use the **Watch on YouTube** link.
- The subtitle on/off switch starts the player with captions on or off, in the video's language when available. Switching while a video plays relies on a YouTube player feature that isn't officially documented. If it ever stops working, the **CC** button inside YouTube's player always works.

**General**

- This is a single-person app without a login. Keep it private (`npm start`), or use phone mode only on your home Wi-Fi with an `ACCESS_PIN`.
- "Where you stopped" is remembered per browser. Notes, playlists and the library are stored on the server in `data/library.json`.

## Development

```bash
npm run dev   # restarts the server when files change
npm test      # runs the automated tests (no internet needed)
```

Project layout:

```
server.js            Express server: JSON API, uploads, media streaming
lib/sources.js       YouTube/Drive link parsing and availability checks
lib/facebook.js      Facebook link parsing and share-link resolving
lib/backup.js        Export file checks and merging for import
lib/store.js         JSON file storage with safe (atomic) writes and a backup
lib/subtitles.js     .srt → .vtt conversion
public/index.html    Page shell and "Add video" dialog
public/css/style.css Responsive layout (desktop sidebar, mobile chips)
public/js/app.js     Routing, library grid, playlist editor, settings & backup page
public/js/watch.js   Player page: queue, study tools, saved loops, mini player, notes, subtitles
public/js/player.js  YouTube / Drive / Facebook / file player wrappers, playlist reader
public/js/layout.js  Auto / Desktop / iPad / Mobile layout switch
public/js/add.js     Add-video dialog, uploads, YouTube playlist import
test/                Automated tests (node --test)
```

## Credits

- Grid and embed approach adapted from [angelajholden/responsive-video-gallery](https://github.com/angelajholden/responsive-video-gallery) (MIT).
- Playback flow (YouTube IFrame API error handling, next/previous, keyboard shortcuts) inspired by [richardkrikler/yt-player](https://github.com/richardkrikler/yt-player). No code was copied.
- Facebook link handling follows the Facebook adapter of the owner's own *mot-a-mot* project.
- Drag-and-drop by [SortableJS](https://github.com/SortableJS/Sortable) (MIT).

## Changelog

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
