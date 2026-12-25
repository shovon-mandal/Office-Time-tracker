# FacultyDay: rules for every change

## Always keep the user guide up to date (standing rule from the owner)
Whenever something a user can see or do in the app changes, update **both** PDF guides in the same change:

1. Edit `docs/guide-src/bn.html` (Bangla-English mix) and `docs/guide-src/en.html` (English). Both must have the same pages and pictures; the build checks this.
2. If the screen changed, replace the picture in `docs/guide-src/img/` (780 × 1688 JPG, demo data only). `CROP` in `build.mjs` says which part is shown.
3. Set `VER` in `docs/guide-src/build.mjs` to the version that will be released.
4. Build: `cd docs/guide-src && npm install && npx playwright install chromium && npm run build`. It writes the two PDFs in `docs/`. Look at the changed pages.
5. Commit the PDFs with the code.

Keep the PDFs clickable: index → page, and "Index" on every page → back to the index. The build makes these links from the page ids.

**Do not rename or move the PDFs.** The installed apps open them from
`https://raw.githubusercontent.com/shovon-mandal/Office-Time-tracker/main/docs/FacultyDay-User-Guide-Bangla.pdf` (and `…-English.pdf`),
so a guide on `main` reaches every user without an app update.

This repository is public: only sample names, IDs and phone numbers in the guide.

## Other
- Every push to `main` builds and releases a new APK, and phones with auto update on install it.
- Add each user-visible change to `CHANGELOG` ("What's new") in `www/js/app.js`.
