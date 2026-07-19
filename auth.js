// Authorization Code + PKCE flow — no client secret, runs entirely in the browser.
// https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow

const TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token';
const AUTHORIZE_ENDPOINT = 'https://accounts.spotify.com/authorize';
const STORAGE_KEY = 'spot_migrate_tokens';
const VERIFIER_KEY = 'spot_migrate_pkce_verifier';
const STATE_KEY = 'spot_migrate_pkce_state';

function base64UrlEncode(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function randomString(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Base64Url(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return base64UrlEncode(new Uint8Array(digest));
}

function loadTokens() {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

function saveTokens(tokens) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    ...tokens,
    obtained_at: Date.now(),
  }));
}

function clearTokens() {
  localStorage.removeItem(STORAGE_KEY);
}

async function beginLogin() {
  const verifier = randomString(64);
  const state = randomString(16);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);

  const challenge = await sha256Base64Url(verifier);
  const params = new URLSearchParams({
    client_id: SPOTIFY_CONFIG.CLIENT_ID,
    response_type: 'code',
    redirect_uri: SPOTIFY_CONFIG.REDIRECT_URI,
    scope: SPOTIFY_CONFIG.SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  });
  window.location.assign(`${AUTHORIZE_ENDPOINT}?${params.toString()}`);
}

// Runs on every page load. If the URL carries an auth callback (?code=&state=),
// exchanges it for tokens and strips the query string. Returns true if a fresh
// exchange happened.
async function handleAuthCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');

  if (error) {
    window.history.replaceState({}, '', window.location.pathname);
    throw new Error(`Spotify authorization failed: ${error}`);
  }
  if (!code) return false;

  const expectedState = sessionStorage.getItem(STATE_KEY);
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  window.history.replaceState({}, '', window.location.pathname);
  if (!verifier || state !== expectedState) {
    throw new Error('Login state mismatch — please try connecting again.');
  }

  const body = new URLSearchParams({
    client_id: SPOTIFY_CONFIG.CLIENT_ID,
    grant_type: 'authorization_code',
    code,
    redirect_uri: SPOTIFY_CONFIG.REDIRECT_URI,
    code_verifier: verifier,
  });
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`Token exchange failed: ${await res.text()}`);
  saveTokens(await res.json());
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(STATE_KEY);
  return true;
}

async function refreshAccessToken(tokens) {
  const body = new URLSearchParams({
    client_id: SPOTIFY_CONFIG.CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
  });
  const res = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    clearTokens();
    throw new Error('Session expired — please reconnect to Spotify.');
  }
  const fresh = await res.json();
  // Spotify sometimes omits refresh_token on renewal; keep the old one in that case.
  saveTokens({ refresh_token: tokens.refresh_token, ...fresh });
  return loadTokens();
}

// Returns a valid access token, refreshing it first if it's expired or about to be.
async function getAccessToken() {
  let tokens = loadTokens();
  if (!tokens) return null;
  const ageSeconds = (Date.now() - tokens.obtained_at) / 1000;
  if (ageSeconds > tokens.expires_in - 60) {
    tokens = await refreshAccessToken(tokens);
  }
  return tokens.access_token;
}

function isLoggedIn() {
  return !!loadTokens();
}

function logout() {
  clearTokens();
}
