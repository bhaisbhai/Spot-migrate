# Spot-migrate

A tiny static web app with two ways to get tracks into a Spotify account.
No backend, no database — it runs entirely in the browser using Spotify's
Authorization Code + PKCE flow, so there's no client secret to protect.

## Mode 1: Text file import

1. **Log in with Spotify** — a standard OAuth consent screen.
2. **Paste or upload a text file** — one track per line, in any mix of:
   - `Artist - Title` (also accepts `–`/`—` dashes)
   - a Spotify track link (`https://open.spotify.com/track/...`)
   - a Spotify URI (`spotify:track:...`)
   - plain free text, searched as-is if no `Artist - Title` split is found
3. **Review matches** — each line is searched against Spotify's catalog
   and shown with its best match. Uncheck anything you don't want, or
   type an alternate search and hit "Search" to retry a line manually.
4. **Create the playlist** — name it, optionally mark it public, and every
   checked, matched track is added (in batches of 100, Spotify's API
   limit per request).

## Mode 2: Migrate between accounts

Copies your own playlists and Liked Songs from one Spotify account to
another — useful when moving to a new account.

1. **Connect the source account** (the one you're migrating *from*), then
   click **Export playlists & Liked Songs**. This reads every playlist
   *you own* (not ones you just follow) plus your full Liked Songs
   library, and keeps the result in your browser's `localStorage` —
   nothing is uploaded anywhere.
2. **Download the backup JSON** if you want an offline copy, then log out
   of Spotify.com in this browser (or open a private/incognito window —
   the app just follows whichever account Spotify's own login page has
   you signed into) and **connect the destination account**.
3. **Review and migrate** — pick which exported playlists to recreate,
   whether to also merge the liked tracks into the destination account's
   own Liked Songs, then click **Migrate to this account**. Playlists are
   recreated with the same name/description/public setting and tracks
   added by URI (no search/matching needed — the source data already has
   exact track identities).

Local files (tracks not in Spotify's catalog, e.g. songs you uploaded
yourself) can't be transferred via the API and are skipped, with a count
shown in the results.

Both modes share the same login — logging in for one and switching to the
other tab just reuses whichever account is currently connected.

## Setup

### 1. Register a Spotify app

1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
   and click **Create app**.
2. Fill in any name/description.
3. Under **Redirect URIs**, add the exact URL you'll load this app from,
   e.g. `http://127.0.0.1:5500/` for local testing, or your deployed URL
   (e.g. `https://spot-migrate.vercel.app/`). It must match exactly,
   including the trailing slash.
4. Under **APIs used**, select **Web API**.
5. Save, then copy the **Client ID** from the app's settings page.

### 2. Configure the app

Edit `config.js`:

```js
const SPOTIFY_CONFIG = {
  CLIENT_ID: 'paste-your-client-id-here',
  REDIRECT_URI: window.location.origin + window.location.pathname,
  SCOPES: 'playlist-modify-public playlist-modify-private playlist-read-private '
    + 'user-library-read user-library-modify user-read-private',
};
```

`REDIRECT_URI` is computed automatically from wherever the page is
loaded — just make sure that exact URL is registered as a Redirect URI
in step 1.

### 3. Run it

This is a plain static site — no build step, no dependencies. Any static
file server works:

```bash
npx serve .
# or
python3 -m http.server 5500
```

Then open the URL you registered as the Redirect URI.

### 4. Deploy (optional)

Import this repo into [Vercel](https://vercel.com) (framework preset
**Other**) or serve it via GitHub Pages — it's just static files. Whatever
URL it ends up at needs to be added as a Redirect URI in the Spotify
dashboard (step 1).

## File structure

```
spot-migrate/
├── index.html    # Page structure
├── style.css     # Styling
├── config.js     # Client ID / redirect URI / scopes — edit this
├── auth.js       # PKCE login, token storage, refresh
├── spotify.js    # Spotify Web API calls (search, playlists, library, pagination)
├── parser.js     # Text-file line parsing (mode 1)
├── migrate.js    # Account export/import orchestration (mode 2)
└── app.js        # UI wiring for both modes
```

## Notes

- Tokens (and, in mode 2, the exported playlist/likes data) live in your
  own browser's storage — nothing is sent anywhere except directly to
  Spotify's API.
- Matching in mode 1 uses Spotify's search endpoint with the artist/title
  split when available, so oddly formatted lines may need a manual retry
  in the review step. Mode 2 doesn't need matching — it transfers exact
  track URIs from the source account.
