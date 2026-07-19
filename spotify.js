// Thin wrapper around the Spotify Web API endpoints this app needs.

const API_BASE = 'https://api.spotify.com/v1';

async function apiFetch(path, options = {}) {
  const token = await getAccessToken();
  if (!token) throw new Error('Not connected to Spotify.');
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('Retry-After') || '1') * 1000;
    await new Promise((r) => setTimeout(r, retryAfter));
    return apiFetch(path, options);
  }
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Spotify API ${res.status}: ${detail}`);
  }
  return res.status === 204 ? null : res.json();
}

async function getCurrentUser() {
  return apiFetch('/me');
}

async function getTrackById(id) {
  try {
    const track = await apiFetch(`/tracks/${id}`);
    return trackToResult(track);
  } catch {
    return null;
  }
}

async function searchTrack(artist, title, rawQuery) {
  const q = artist && title
    ? `track:${title} artist:${artist}`
    : rawQuery;
  const params = new URLSearchParams({ q, type: 'track', limit: '1' });
  const data = await apiFetch(`/search?${params.toString()}`);
  const track = data.tracks?.items?.[0];
  return track ? trackToResult(track) : null;
}

function trackToResult(track) {
  return {
    uri: track.uri,
    id: track.id,
    name: track.name,
    artists: track.artists.map((a) => a.name).join(', '),
    album: track.album?.name,
    image: track.album?.images?.[track.album.images.length - 1]?.url,
    url: track.external_urls?.spotify,
  };
}

async function createPlaylist(userId, name, isPublic, description) {
  return apiFetch(`/users/${userId}/playlists`, {
    method: 'POST',
    body: JSON.stringify({ name, public: isPublic, description }),
  });
}

// Spotify caps additions at 100 URIs per request.
async function addTracksToPlaylist(playlistId, uris) {
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    await apiFetch(`/playlists/${playlistId}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ uris: chunk }),
    });
  }
}

// Follows Spotify's `next` cursor until exhausted, collecting `items` from each page.
async function getAllPages(firstPath) {
  const items = [];
  let path = firstPath;
  while (path) {
    const page = await apiFetch(path);
    items.push(...page.items);
    path = page.next ? page.next.replace(API_BASE, '') : null;
  }
  return items;
}

async function getOwnedPlaylists(userId) {
  const playlists = await getAllPages('/me/playlists?limit=50');
  return playlists.filter((p) => p.owner?.id === userId);
}

// Local files (uri starting with spotify:local:) can't be added to another
// account's playlist via the API, so they're filtered out and counted.
async function getPlaylistTrackUris(playlistId) {
  const items = await getAllPages(
    `/playlists/${playlistId}/tracks?limit=100&fields=items(track(uri,is_local)),next`,
  );
  const uris = [];
  let skippedLocal = 0;
  for (const item of items) {
    if (!item.track) continue;
    if (item.track.is_local) skippedLocal++;
    else uris.push(item.track.uri);
  }
  return { uris, skippedLocal };
}

async function getLikedTrackUris() {
  const items = await getAllPages('/me/tracks?limit=50');
  const uris = [];
  let skippedLocal = 0;
  for (const item of items) {
    if (!item.track) continue;
    if (item.track.is_local) skippedLocal++;
    else uris.push(item.track.uri);
  }
  return { uris, skippedLocal };
}

// PUT /me/tracks caps at 50 ids per request; it takes bare ids, not URIs.
async function saveTracksToLibrary(uris) {
  const ids = uris.map((uri) => uri.split(':').pop());
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    await apiFetch('/me/tracks', {
      method: 'PUT',
      body: JSON.stringify({ ids: chunk }),
    });
  }
}
