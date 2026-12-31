# Folder Manager Pro

Multi-shop mobile folder stock and payment register. Plain HTML, CSS and JavaScript; data is stored in IndexedDB on your device. No server, no subscription.

## Put it online (free)
The app must be opened from an https address. Double-clicking index.html will not work.

**Netlify Drop (easiest):** unzip, open https://app.netlify.com/drop, drag the `folder-manager-pro` folder in, then sign up (free) so the site stays online.

**GitHub Pages:** create a repository, upload the contents of the folder (index.html at the top level), then Settings > Pages > Deploy from a branch > main.

**On your own computer:** run `python -m http.server 8000` inside the folder and open http://localhost:8000.

## Install on Android
1. Open your https address in Chrome with internet on.
2. Wait a few seconds (files and libraries are saved for offline use).
3. Menu ⋮ > Add to Home screen / Install app.

After that it works without internet. Chart.js and Lucide icons are fetched from cdn.jsdelivr.net on the first visit; until they load, simple bar charts are shown.

## Daily use
1. **Issue**: folders you give to a shop (central stock goes down, shop stock goes up).
2. **Install**: folders the shop actually fitted (shop stock goes down, work amount is added).
3. **Payment**: money received. Extra money is kept as advance and used for later work.
4. **Returns & damage**: good returns go back to central stock; damaged, faulty and inspection stock is kept separate.

To correct a mistake, open the entry and choose Edit or Reverse. Every change stays in its history. A change that would make any stock negative is refused.

## Important: your data
- Data lives only in this browser on this device. Phones do not sync with each other.
- Clearing browser data deletes it. **Download a backup often** (Backup & Restore).
- A different web address starts empty. Move data with backup and restore.
- There is no login. Anyone who can unlock the phone can use the app.

## Calculations
- Central stock = opening + purchases + good returns + adjustments - issued - central damage
- Shop held = issued (+ stock already at shop) - installed - returned - shop damage
- Balance = old due + (quantity × rate) - payments. Negative means advance.
- Payments settle the old due first, then the oldest installations.

## Files
- `js/ledger.js` all calculations
- `js/db.js`, `js/store.js` database, saving, audit, backup
- `js/pages.js`, `js/forms.js`, `js/ui.js`, `js/app.js` screens
- `sw.js`, `manifest.webmanifest`, `icons/` offline and install
- `tests/` run with `node --test tests/ledger.test.mjs`

After changing any file, raise `VERSION` in `sw.js` (fmp-v1 to fmp-v2) before uploading.
