# Study With Past Me

Study on camera in a video-call-style room where the people in the call are **you, from previous days**.
Every day you study is recorded (video only, no microphone). The next day, that recording "joins the call"
and studies alongside you. The more days you study, the more versions of you show up.

![The study room: today's you on camera, with five past selves from earlier days, each labelled with what they were studying and the date](docs/screenshots/study-room.png)

| Dashboard | Recordings |
|---|---|
| ![Dashboard with today's progress, streak, study calendar and daily chart](docs/screenshots/dashboard.png) | ![Recordings page with today and the five stored past days](docs/screenshots/recordings.png) |

<sub>Screenshots use demo data: an illustrated student stands in for the camera. See [Regenerating the screenshots](#regenerating-the-screenshots).</sub>

- **Study room**: live camera, past selves that join when you start, breaks that pause everyone, optional session goal, keep-on-top pin.
  Each past self is labelled with what you were studying that day and the date, where a call app would show a name.
- **Dashboard**: today vs. daily goal, this week, streaks, study calendar, daily chart, the hours you study, subjects, and every session.
- **Recordings**: what is stored, how much space it uses, play or delete a day.
- **Settings**: camera, resolution, frame rate, quality, video format, how many past selves to keep, daily goal, when a new day starts, and more.

Everything stays on your computer. The app makes no network requests.

## Install

The installers are in the `dist/` folder.

### Windows
- `Study With Past Me-Setup-1.0.0.exe`: a normal installer.
- `Study With Past Me-Portable-1.0.0.exe`: a single file, no install. It stores its data in a `StudyWithPastMe-data` folder next to the exe.

The app is not code-signed, so Windows SmartScreen may warn you. Click **More info → Run anyway**.
If the camera doesn't open, check **Settings → Privacy & security → Camera** and turn on "Let desktop apps access your camera".

### Arch Linux
```bash
sudo pacman -U study-with-past-me-1.0.0-x64.pacman
```
Or use the AppImage (needs `fuse2`: `sudo pacman -S fuse2`):
```bash
chmod +x study-with-past-me-1.0.0-x86_64.AppImage && ./study-with-past-me-1.0.0-x86_64.AppImage
```

### Other Linux (Ubuntu, Debian, Mint …)
```bash
sudo apt install ./study-with-past-me-1.0.0-amd64.deb
```
Or use the AppImage as shown above. On Ubuntu 24.04 and newer, AppImages need `--no-sandbox` because of an AppArmor restriction; the `.deb` doesn't.
If no camera shows up, make sure your user can access `/dev/video*` (some distros need you in the `video` group).

### Run from source (any OS)
Requires Node.js 20 or newer.
```bash
npm install
npm start
```

## How it works

- **Start studying** whenever you like and for as long as you like. Type a subject (optional) and choose a session goal or leave it open-ended.
- **Break** pauses your recording, the timer, and every past self. **Resume** continues. **End session** saves.
- **One past self per study day.** If you study several times in one day, those sessions are joined into that day's recording (shown as parts).
- **Automatic clean-up.** Today plus the last *N* study days are kept (default 5, change it under *Settings → Past selves to keep*). Older recordings are deleted automatically. Your stats are never deleted, so the dashboard keeps your full history.
- **When a past self's video ends**, they either loop (stay in the call) or leave the call, which shows you outlasted them. This is set in Settings.
- **Night owls:** a new study day starts at 4 AM by default, so a 1 AM session still counts for the day before. You can change this.
- Sessions shorter than 1 minute are not saved (adjustable).
- While you study, the screen won't go to sleep. Recording continues if the window is minimized. If the camera disconnects, the session moves to a break and continues in a new file when you resume. If the app closes or crashes, what was recorded is saved.

## Storage

Recordings are WebM video with no audio. With the defaults (426×240, 10 fps, Low quality, AV1),
the bitrate is capped at about **18 MB per hour**. A mostly still person studying usually produces less (about 7–10 MB/h in testing).
With 5 past selves at 3 h/day, that is roughly 100–300 MB in total.

| Setting | Effect on size |
|---|---|
| Resolution | 144p / 240p / 360p / 480p / 720p (or 4:3). Size grows with pixel count. |
| Frame rate | 5–30 fps. Studying is mostly still, so 8–12 fps is plenty. |
| Quality | Tiny / Low / Medium / High bitrate. |
| Video format | AV1 (smallest), VP9 (lighter on CPU), VP8 (largest). |

The Settings page shows an estimate for your current choices.

Default data locations:
- Windows: `%APPDATA%\Study With Past Me\` (`recordings\`, `sessions.json`, `settings.json`)
- Linux: `~/.config/Study With Past Me/`

You can move recordings to another drive under *Settings → Recordings folder*. The app always uses its own
sub-folder there, so automatic clean-up can never touch your other files.

## Building the packages

Before building packages to share, put your own name, email and homepage in `package.json`
(`author`, `homepage`). The `.deb` and `.pacman` formats require these fields.

```bash
npm run dist:win      # on Windows → installer + portable exe
npm run dist:linux    # on Linux   → AppImage, .deb, .pacman
npm run dist:arch     # on Linux   → just the Arch .pacman
```

- The Arch `.pacman` target needs `bsdtar`. It's already installed on Arch; on Ubuntu/Debian install `libarchive-tools`.
- From Windows you can build the Linux packages inside WSL (Ubuntu): copy the project into the WSL filesystem, then `npm ci && npm run dist:linux`.
- To regenerate the icon after editing `build/icon.svg`, run `npm run icon`.

## Regenerating the screenshots

The screenshots come from the real app running on generated demo data. Needs `ffmpeg` on your PATH.

```bash
npm run screenshots
```

`scripts/demo/make-demo.js` draws an illustrated student (`character.js`: the same person every day, in a different
outfit, light and activity), encodes five past days as recordings and today as a fake webcam, and writes about a year
of sessions to a folder in your temp directory. `scripts/demo/screenshots.js` then opens the app on that folder and
saves `docs/screenshots/`. Your own study data is never touched.

## Project layout

```
src/main/main.js        window, permissions, IPC, sleep blocker, close handling
src/main/library.js     sessions log, writing recordings, retention, crash recovery
src/main/webm.js        writes the duration into finished WebM files (for seeking)
src/main/store.js       settings defaults/validation, atomic JSON files
src/preload.js          the small API the page is allowed to use
src/renderer/           the UI (plain HTML/CSS/JS modules)
  js/call.js            study room: camera, recorder, past-self tiles
  js/media.js           codec choice, bitrate, exact-size frame pipeline
  js/dashboard.js       dashboard page; js/stats.js computes the numbers; js/charts.js draws them
  js/recordings.js      recordings page
  js/settings.js        settings page
scripts/demo/           demo data and the README screenshots
```

Technical note: Chromium's MediaRecorder ignores the downscaling requested from the camera and records the
camera's native size. The app therefore crops and scales each frame itself (`FramePipeline` in `media.js`), so the
resolution you pick is the resolution that is saved.
