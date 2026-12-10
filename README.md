# Focus Space

Focus Space is a bilingual focus timer and personal activity journal for the web and macOS. Its muted colours, clear typography and simple timer keep attention on the current task. The Insights view is available when you want to review how you spent your time.

[Open Focus Space on GitHub Pages](https://ericyaninsh.github.io/focus-space/).

To install the web app, open **Settings → Data & privacy → Install Focus Space**. Chrome and Edge offer installation on macOS and Windows. Use **File → Add to Dock** in Safari on macOS Sonoma or later. Safari's web app uses separate storage; export and restore a backup to move existing records. See [installation and desktop testing release instructions](docs/desktop-release.md) in English and Simplified Chinese.

![Focus Space timer with an empty session history](docs/screenshots/timer.png)

## Features

- Focus and break timers with custom durations, automatic transitions and optional chimes or notifications.
- Optional task notes, customisable categories and session history. New focus sessions start in **Work**. Ending a session early keeps the active time, and pauses are excluded.
- Personal Focus Insights with daily totals, date ranges, category breakdowns, an annual calendar and CSV export.
- English and Simplified Chinese, including support for Chinese input methods.
- Local JSON backups and restoration, plus offline use once the web app has cached a release.

## Development and builds

Use Node.js 24 and npm. From the project directory, run:

```sh
npm ci
npm run dev
```

Open [the local development preview](http://127.0.0.1:5173/).

| Command | Purpose |
| --- | --- |
| `npm test` | Run timer, statistics and data-format tests |
| `npm run build:pages` | Build the GitHub Pages site in `dist-web/` for `/focus-space/` |
| `npm run preview:pages` | Serve the Pages build at [localhost:4173/focus-space/](http://127.0.0.1:4173/focus-space/) |
| `npm run build:web` | Build the web app for a site served at the root path |
| `npm run build:mac` | Build and ad-hoc sign the macOS app on the current Mac architecture |
| `npm run build:desktop` | Build the bundled desktop app on macOS or Windows x64 |

For browser tests, run `npx playwright install chromium`, leave the Pages preview running, then run:

```sh
FOCUS_SPACE_URL=http://127.0.0.1:4173/focus-space/ FOCUS_SPACE_PRODUCTION=1 npm run test:browser
```

## macOS desktop app

Build with `npm run build:mac` using an Apple silicon or Intel build of Node.js that matches your Mac. The app is created at `outputs/Focus Space <version>/Focus Space.app`. Open it from Finder, or move it to **Applications** and choose **Options → Keep in Dock** from its Dock icon. The first build may download Electron. The built app can run offline.

The menu bar provides timer controls and the optional floating timer can restore the main window. Closing or minimising the window keeps the timer running. Quitting ends background execution, and the timer reconciles elapsed time the next time you open the app.

Before replacing an installed copy, export a backup using **File → Export Focus Space Data**, quit the app and retain a copy of the previous bundle. Replace the app in Applications and keep its data in `~/Library/Application Support/Focus Space/`. Roll back by quitting and restoring the previous bundle. Keep the bundle identifier and data format compatible in future builds. The app is ad-hoc signed for local use and has no automatic updates.

Run `npm run test:mac` on a Mac after building. The legacy-profile compatibility test also needs a prior build, which can be supplied with `FOCUS_SPACE_LEGACY_APP`.

## Privacy and storage

Focus Space stores preferences, task notes and session history locally. The web app uses browser storage for the current site and profile. The desktop app stores its data outside the application bundle. There is no Focus Space account, analytics integration, backend or cloud synchronisation. Fresh profiles start with default preferences and empty history.

To move between devices or between web and macOS, export a JSON backup from **Settings → Data & privacy** or the desktop **File** menu, then import it on the destination. Import replaces data after confirmation. Keep backup files private. Clearing browser site data removes web history. Browser storage is shared by pages on the same origin and profile, so a different URL path on the same host does not provide a separate storage boundary.

## Deployment and maintenance

In **Settings → Pages → Build and deployment**, select **GitHub Actions**. The workflow builds the static site, runs the unit tests and deploys approved updates pushed to `main`. **Actions → Deploy Focus Space to GitHub Pages → Run workflow** can retry a deployment from `main`. Keep the repository name, site origin and storage format stable across updates.

To roll back, revert the offending commit on a branch, build and test it locally, then merge the revert into `main`. GitHub Actions publishes the previous behaviour at the same URL. Installed web apps may continue to use their cached release until their open tabs and windows are closed and the service worker updates. Export a backup before testing a change to the data format.

## Known limitations

- Opening the web app for the first time requires internet access. Installation and offline support depend on the browser and its storage settings.
- Browser and macOS notification permissions, audio settings, sleep and background suspension can affect alerts. A closed browser or fully quit Mac app cannot deliver timer alerts.
- The macOS build is not notarised and is intended for local use.

## Copyright and third-party notices

Focus Space application code and original artwork are publicly viewable with all rights reserved. Third-party components remain subject to their own licences. Inter and Noto Sans SC are available under the SIL Open Font License. The interface and app icons use adapted [Google Material Symbols](third-party/material-symbols-notice.txt) under the Apache License 2.0. The web build includes the applicable font and runtime notices in `THIRD-PARTY-LICENSES.txt`; the macOS bundle includes its third-party notices and Electron's runtime notices.
