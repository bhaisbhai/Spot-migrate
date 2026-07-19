// Fill these in after registering an app at https://developer.spotify.com/dashboard
// See README.md for step-by-step setup instructions.
const SPOTIFY_CONFIG = {
  CLIENT_ID: 'YOUR_SPOTIFY_CLIENT_ID',
  // Must exactly match a Redirect URI registered on the Spotify app (including trailing slash).
  REDIRECT_URI: window.location.origin + window.location.pathname,
  SCOPES: 'playlist-modify-public playlist-modify-private playlist-read-private '
    + 'user-library-read user-library-modify user-read-private',
};
