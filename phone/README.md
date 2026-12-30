# Owntube Phone

A small, separate iPhone app for revising in bed or on the way: play videos with their saved loops, take the loop tests, and see and manage the children's practice. It is a web app you add to the Home Screen: no App Store and no Apple account.

It has its own server and its own address. It keeps no data: it logs in to the Owntube you already run and uses the same videos, loops, test scores and family accounts. The Owntube website is not changed by it, and works the same whether the phone app runs or not.

## What it does

- **Play**: go on where you stopped, videos with subtitles, videos with loops, playlists. (A video with neither, and in no playlist, is only on the website.) Loops repeat 1 to 10 times or forever, with a pause in between, a speed, and what comes next (next loop, start over, stop). Or play the whole video.
- **Half a loop**: **French** plays only the first half of each loop and hides the English (and the picture) until you tap **Show the English**; **English** is the other way round. **Play the full loop** plays both once.
- **Only the list of loops scrolls**: the picture, subtitles, settings and controls stay in place.
- **Subtitles** under a small picture: the loop's French and English in big letters. Tap the English to hide or show it, **A−** and **A+** change the size, **Only text** shrinks the picture to a strip. The texts are the ones saved with the loops, or the loop's name; a message says so when there is no text, or no English, yet. **Explain** (parent only) pauses and shows the saved explanation, or asks the one chosen on Owntube's 💡 Explanations page (ReadyServer unless you changed it).
- **Videos without loops** (Facebook reels, for example) fill the screen. The controls go away while they play; tap the picture (or, for Facebook, the small button at the top) to bring them back.
- **Pictures, PDFs and audio** of a playlist: pictures and PDFs open with zoom, pages and previous/next; uploaded audio plays with its loops and speed. Adding them is on the website.
- **Home** (the house) on the player goes back to the list of videos.
- **Updates load by themselves** when you come back to the app, never in the middle of a video or a test. Your account (top right on Play) shows the version and has **Clear cache and reload**, which keeps you logged in.
- **Dark screen** (the moon): a black page with the subtitles in dim letters, for listening at night. Tap to pause or play, tap twice to leave.
- **Test**: the loop tests of the website. The first choice is the meaning check, which needs no typing.
- **Notes**: the round Notes button in the player (green when the video has notes) adds a note at this moment and shows the ones you have. **Notes** on the Play tab lists them all, with their pictures from OneDrive (parent only). New pictures are taken on the website.
- **Words** (parent only): your vocabulary and its test, as on the website. Add words there, or select a word in an explanation.
- **Dashboard** (parent only): per child the minutes watched, practice sites, tasks, fun minutes and test scores. Mark a task done, give or remove a task, add or take away fun minutes.
- Children log in with their own account. They see Play, and Test when you allowed test modes for them. Fun-time videos stay on the website, which counts their minutes.

Adding videos, making loops, Reading, Subtitles, Telegram and the family settings stay on the website.

## Set it up on the server (once, after the merge)

For the server from [docs/deploy-vps.md](../docs/deploy-vps.md). The example address is `phone.kkk6014.xyz`.

**1. Address.** At GoDaddy › **kkk6014.xyz** › **DNS**, add a record: Type **A**, Name **phone**, Value: your server's IP (the same as for `owntube`).

**2. Server.** In PowerShell on your laptop run `ssh vps`, then paste:

```bash
cat > /srv/caddy/sites/owntube-phone.caddy <<'END'
phone.kkk6014.xyz {
	reverse_proxy owntube-phone:3020
}
END
cd /srv/apps/owntube
cp .env .env.before-phone
sed -i 's#^COMPOSE_FILE=.*#COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml:phone/docker-compose.yml#' .env
grep COMPOSE_FILE .env
docker compose up -d --build
cd /srv/caddy && docker compose exec -w /etc/caddy caddy caddy reload
```

`grep` must show the line that ends in `phone/docker-compose.yml`. From now on the automatic deploy updates both apps after a merge.

**3. iPhone.** Open `https://phone.kkk6014.xyz` in **Safari**, tap **Share › Add to Home Screen**, and open it from the Home Screen. Enter the Owntube PIN and your usual login there: the Home Screen app has its own login, separate from Safari's.

**To remove it:** `cd /srv/apps/owntube && cp .env.before-phone .env && docker compose up -d --remove-orphans`, then delete `/srv/caddy/sites/owntube-phone.caddy` and reload Caddy as above.

## Try it on your computer

With Owntube running on port 3010 (PowerShell, in the `owntube` folder):

```powershell
$env:PORT=3020; $env:OWNTUBE_URL="http://127.0.0.1:3010"; node phone/server.mjs
```

Open http://localhost:3020. It answers on this computer only. Close that window (or run `Remove-Item Env:PORT`) before you start Owntube in it again.

## Limits

- YouTube needs a connection, and stops when the iPhone locks or you switch apps. The app keeps the screen on while a video plays (iOS 18.4 or newer for a Home Screen app); on older versions set **Settings › Display & Brightness › Auto-Lock** to a longer time.
- An iPhone may ask you to tap the video once before it plays with sound, also when a playlist moves on to the next video. After that the loops run by themselves.
- Facebook videos: after a pause the iPhone may ignore the Play button. Tap the video itself, or press Play again to start its player anew. There is no speed and no pause between repeats.
- Google Drive videos play in Drive's own player: no loops, repeat or speed.

## Files and tests

```
server.mjs             serves the pages; passes /api, /media, login, logout and PIN on to Owntube
public/                the pages, styles and icons
docker-compose.yml     the container next to Owntube
```

The player wrappers and the test page are read from the website's `public/js` as they are (the list is in `server.mjs`), so a fix there reaches both.

```bash
node --test phone/test/*.test.mjs
node phone/test/phone.browser.cjs   # at iPhone size, needs Playwright
```
