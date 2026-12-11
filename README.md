# Owntube

A private video library that runs on your own computer. It works like a simple YouTube-style library, but you choose the videos and their order. It's built for language study: speed control, A-B sentence looping, timestamped notes and subtitles.

- **Three sources, each with the right player**
  - **YouTube links** play in YouTube's official embedded player (privacy-enhanced `youtube-nocookie.com` mode). Videos are never downloaded or copied.
  - **Google Drive links** play in Drive's own preview player (`/file/d/<id>/preview`).
  - **Uploaded files** are saved to a folder on your disk and play in the browser's built-in player.
- **YouTube playlist import**: paste a playlist link, untick the videos you want to skip, and import. Later, **Check for new videos** fetches only what's new, and remembers what you skipped.
- **Library** with thumbnails, source badges, a language tag, search (titles and notes) and filters.
- **Playlists**: create them, add videos, and drag to reorder (on touch screens too; ↑/↓ buttons also work).
- **Ordered playback** with Previous/Next, optional autoplay of the next video, and a queue beside the player.
- **Study tools** (YouTube and uploads):
  - speed from 0.5× to 2×
  - jump back or forward 3 seconds
  - **A-B loop** with a repeat count (forever, 2×, 3×, 5×, 10×) and an optional pause between repeats for shadowing
  - subtitles on/off
  - timestamped notes per video (click a time to jump back)
  - the app remembers where you stopped each video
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
| `HOST`          | `127.0.0.1` | Only this computer can reach the app. Setting `0.0.0.0` exposes it to your network **without a login**, so don't do that on shared Wi-Fi. |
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

## Studying with the player

| Key | Action |
| --- | --- |
| `Space` / `K` | Play or pause |
| `←` / `→` | Back / forward 3 seconds |
| `[` / `]` | Slower / faster |
| `A` / `B` | Set loop start / end (pressing `B` turns the loop on) |
| `R` | Loop on or off |
| `X` | Clear the loop |
| `S` | Subtitles on or off |
| `M` | Pause and write a note at this moment |
| `N` / `P` | Next / previous video |

A typical shadowing loop: press **A** at the start of a sentence and **B** at its end. Choose **Play 3×** and **Pause 3s between**, then repeat the sentence aloud during each pause.

## Limitations

**Google Drive playback**

- Drive's preview player is a closed box: other sites cannot control it or read from it. On Drive videos, **speed, A-B loop, jump buttons, "Now" note times and auto-advance to the next video don't work**. Use Drive's own controls and press **Next** when you're done. Notes still work; type the time yourself.
- The file must be shared as **Anyone with the link**. Work or school Google accounts often block this. If so, upload the file to Owntube instead.
- Drive needs time to process newly uploaded videos, and very large or unusual files may never get a preview. Drive may also limit how often a popular file can be streamed.
- Owntube can check sharing when you add the link, but it can't detect playback errors inside Drive's player later. If you see "You need access" or a sign-in page there, fix the sharing settings.
- Thumbnails come from Drive's thumbnail service and only appear for publicly shared files. Otherwise a placeholder is shown.

**YouTube**

- Videos stream from YouTube, so you need an internet connection, and YouTube's own rules apply (ads, region blocks, age restrictions). Age-restricted videos usually can't play embedded; use the **Watch on YouTube** link.
- The subtitle on/off switch starts the player with captions on or off, in the video's language when available. Switching while a video plays relies on a YouTube player feature that isn't officially documented. If it ever stops working, the **CC** button inside YouTube's player always works.

**General**

- This is a single-person app without a login. Keep `HOST` at `127.0.0.1`.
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
lib/store.js         JSON file storage with safe (atomic) writes and a backup
lib/subtitles.js     .srt → .vtt conversion
public/index.html    Page shell and "Add video" dialog
public/css/style.css Responsive layout (desktop sidebar, mobile chips)
public/js/app.js     Routing, library grid, playlist editor
public/js/watch.js   Player page: queue, study tools, notes, subtitles
public/js/player.js  YouTube / Drive / file player wrappers, playlist reader
public/js/add.js     Add-video dialog, uploads, YouTube playlist import
test/                Automated tests (node --test)
```

## Credits

- Grid and embed approach adapted from [angelajholden/responsive-video-gallery](https://github.com/angelajholden/responsive-video-gallery) (MIT).
- Playback flow (YouTube IFrame API error handling, next/previous, keyboard shortcuts) inspired by [richardkrikler/yt-player](https://github.com/richardkrikler/yt-player). No code was copied.
- Drag-and-drop by [SortableJS](https://github.com/SortableJS/Sortable) (MIT).
