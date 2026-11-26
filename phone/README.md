# Jot on the phone

A web app you add to the Home Screen from Safari. It reads and writes one space's folder in Dropbox
(`Dropbox/Apps/Jot/<space>`); the Dropbox Mac app carries the same folder to the Mac. Why and how:
`plans/web-app.md`.

## Try it on this Mac (no Dropbox needed)

```bash
npm run dev:phone
```

Opens on http://localhost:5183 (and on your Wi-Fi address, for a phone on the same network). In
development the app talks to a **stand-in for Dropbox** built into `vite.phone.config.ts`, backed by
`dev-dropbox/` (gitignored): each folder in it is a space. Seed one from a copy of test data, never
from `~/Documents/Jot`:

```bash
mkdir -p dev-dropbox/Personal && rsync -a dev-folder/ dev-dropbox/Personal/
```

Edit files in `dev-dropbox/Personal` to play the Mac's part. "Connect Dropbox" goes straight through.

## Setting it up for real

1. **Create the Dropbox app** at dropbox.com/developers/apps: *Scoped access*, *App folder*, named
   "Jot" (the folder becomes `Dropbox/Apps/Jot`).
   - Permissions tab: `files.metadata.read`, `files.content.read`, `files.content.write`. Nothing else.
   - Settings tab: add the redirect URI, the site's address with a trailing slash
     (e.g. `https://jot-phone.pages.dev/`), and `http://localhost:5183/` for testing against real Dropbox.
   - Copy the **App key**. There's no secret to keep: the app uses PKCE.
2. **Move a space into Dropbox** on the Mac (Personal to start): Spaces → add a space → new folder
   `~/Dropbox/Apps/Jot/Personal` → bring my notes → forget the old one. Mark the folder
   *Available offline* in Finder. A space syncs to the phone only if its folder is in there.
3. **Build:**

   ```bash
   VITE_DROPBOX_APP_KEY=<app key> npm run build:phone
   ```

   (Without the key built in, the Connect screen asks for it once.)
4. **Host `dist-phone/`** anywhere static. Cloudflare Pages, free:

   ```bash
   npx wrangler pages deploy dist-phone --project-name jot-phone
   ```

   `phone/public/_headers` sets the security headers (only Dropbox may be contacted). Netlify reads the
   same file.
5. **On the phone:** open the site in Safari → Share → *Add to Home Screen* → open it from there →
   *Connect Dropbox*.
6. **Optional, the "Add to Jot" Shortcut:** Shortcuts → new shortcut → *Receive* text from the Share
   Sheet (or Ask for Input) → Dropbox *Save File* to `/Apps/Jot/Personal/inbox/` named with the current
   date (`yyyy-MM-dd HH-mm-ss.md`), *Ask Where to Save* off. One line becomes a to-do; several lines (or
   starting `note:`) a note. The Mac files them the next time Jot reads the folder.

Disconnect any time in Dropbox → Settings → Connected apps.

## If Dropbox gives the app a different folder ("Apps/Jot (1)")

Dropbox makes the app's folder the first time the app is connected. Personal is already at
`~/Dropbox/Apps/Jot/Personal`, moved there before any Dropbox app existed. So `Apps/Jot` is an ordinary
folder, and Dropbox may create **`Apps/Jot (1)`** for the app instead of taking it over. The phone can
only see the app's own folder.

**Check which folder the app got** (after step 5, connecting once):
- **On the phone:** if it opens on your to-dos, it's the right folder. If it says *"No Personal yet"*
  and the space list (tap the space name) is empty, the app got another folder.
- **At dropbox.com:** open Apps. A new folder such as `Jot (1)` that appeared when you connected is the
  app's folder.
- **In the App Console** (dropbox.com/developers/apps → Jot → Settings): the *App folder name* shows the
  name the app was given.

**If it's `Jot (1)`,** move the space into it:
1. Quit Jot on the Mac. Wait for Dropbox's menu-bar icon to show everything is up to date.
2. In Finder, move `~/Dropbox/Apps/Jot/Personal` into `~/Dropbox/Apps/Jot (1)/`. Moving keeps
   Dropbox's history; copying then deleting would upload it all again.
3. Open Jot on the Mac. Spaces → add a space → pick
   `~/Dropbox/Apps/Jot (1)/Personal` → *Open*. Check the notes are there, then forget the old Personal entry,
   which points at the old path.
4. Delete the empty `~/Dropbox/Apps/Jot` if you like. Don't rename `Jot (1)` to `Jot`: Dropbox tracks the
   app's folder, and renaming it can make it start a fresh one.
5. On the phone, tap *Try again*.

**To avoid it instead,** set things up the other way round before connecting anything:
1. Quit Jot on the Mac and rename `~/Dropbox/Apps/Jot` to `~/Dropbox/Apps/Jot-old`.
2. Create the Dropbox app named "Jot" and connect once, so Dropbox makes a fresh `Apps/Jot`.
3. Move `Jot-old/Personal` into it, repoint the space on the Mac as in step 3 above, and delete
   `Jot-old`.

The same goes for a Dropbox app with a different name, such as "Jot Phone". Its folder is
`Apps/Jot Phone`, so move the space there in the same way.

It isn't certain Dropbox makes `Jot (1)`; it may simply use the existing `Apps/Jot`. Check after
connecting either way.

## Testing against real Dropbox locally

```bash
VITE_DROPBOX_REAL=1 VITE_DROPBOX_APP_KEY=<app key> npm run dev:phone
```

Not yet tried against the real service: whether Dropbox lets the browser read the `Dropbox-API-Result`
header (it's documented to), the exact error shapes, and the sign-in round trip inside a Home Screen app.
Do those first (plan, Phase 0).
