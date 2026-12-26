# FacultyDay (offline Android app)

_Formerly "Office Time Tracker"._

**Download (always the latest APK):** https://github.com/shovon-mandal/Office-Time-tracker/releases/latest/download/FacultyDay.apk

**User guide (PDF, with pictures):** [বাংলা](docs/FacultyDay-User-Guide-Bangla.pdf) · [English](docs/FacultyDay-User-Guide-English.pdf)
— also inside the app: Settings → User guide, or ? (Help) → Full guide (PDF). A new install shows a short guide first.

Punch in / punch out office time tracker + class routine assistant for NUBTK teachers.
No login, no server — **all data stays on the phone**.

## Features
- **Punch In / Punch Out** — one in/out per day. Pressing *Punch Out again* asks for confirmation and replaces the
  out time; history shows 1st / 2nd / … / last punch out, and the **last one is counted**.
- Timer keeps counting even if the app is killed (start time is saved, not a running counter).
- Punch in / out time can be edited (Today screen or any day in *Days* / *Report*) — always with a confirmation prompt.
- Daily target can be more or less than 6 h: set it per weekday (Settings) or for a single day (tap 🎯 on Today / edit a day).
- Choose which progress bars show on Today (Today / Week / 10 days / Month).
- Job settings: hours per week (36 h → 6 h per working day), weekend days, month cycle (default 26 → 25),
  week start (auto = day after weekend, or manual), preset weekly office schedule.
- Day status: Working / Casual Leave / Medical Leave / Holiday (with reason) / Weekend + daily note.
- Progress bars: today, this week, 10-day blocks (26–05, 06–15, 16–25) and month.
- Report: Weekly, Monthly, 26–05, 06–15, 16–25, Manual date range; *Count all days* switch
  (leave/weekend/holiday counted as 6 h). CSV export.
- **Routine PDF import** (parsed on the phone): picks your classes by initial, teacher list and CR/ACR list.
  Change name/initial in Settings and your routine reloads from the stored PDF data.
- Class notifications 5 min and 2 min before (Room → Section → Time → Course), skipped on leave/holidays.
- One-tap **Add all classes to Calendar** (weekly repeating, with reminders).
- Call CR/ACR from a class card; save teachers / CRs to Contacts into a **NUBTK** group
  (`Name (Initial) NUBTK`, `Name CR CSE 4B Fall 2026 NUBTK`).
- **Reminders** (meeting, class test, presentation…) — notification 1 day before and 5 min before.
- Backup / Restore (JSON) + daily auto-backup to `Documents/FacultyDay/FacultyDay-backup.json`.
- Optional daily backup to the user's own Google Drive (`DriveBackup.java`): one data file, replaced each time, and each photo sent once; 500 MB at most.
  - Usual way: Google login (`GoogleDrive.java`), permission `drive.file` only, so the app sees just the files it made, in the Drive folder "FacultyDay". It needs an Android OAuth client in Google Cloud for package `com.shovon.officetracker` and the SHA-1 of the signing key (Drive API on, consent screen External and In production). There is no client secret and nothing to put in the code.
  - Other way: the user's own Apps Script web app (`driveScript()` in `www/js/app.js`), Drive folder "FacultyDay backup".
- Light / dark / auto theme.

## Build
Every push to `main` builds a signed APK with GitHub Actions and publishes it under **Releases**.
The keystore in `android/app/officetracker.keystore` is fixed on purpose so every new APK installs as an
update over the old one (data is kept).

Local build (needs Android SDK + JDK 17):
```
npm install
npm run sync
cd android && ./gradlew assembleRelease
```

## Project layout
- `www/` – the app (plain HTML/CSS/JS, no build step). `www/js/parser.js` = routine PDF parser.
- `android/` – Capacitor Android project; `NativeToolsPlugin.java` = calendar, contacts group, dialer.
- `docs/` – the user guide PDFs; the app opens them from here. Source and build: `docs/guide-src/` (see `CLAUDE.md`).
- `.github/workflows/build-apk.yml` – CI build + release.

No routine or other data is bundled: a fresh install asks your name and initial, then you upload the officially shared routine PDF and invigilator list (or add things manually). Personal data is never stored in the repo.
