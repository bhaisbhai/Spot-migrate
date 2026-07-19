// Account-to-account migration: export owned playlists + Liked Songs from one
// Spotify account, then recreate them on another. The exported JSON is kept in
// localStorage (separately from auth tokens) so it survives the logout/login
// cycle between connecting the source and destination accounts.

const EXPORT_STORAGE_KEY = 'spot_migrate_export_data';
const MIGRATE_ROLE_KEY = 'spot_migrate_role'; // sessionStorage: 'source' | 'destination'

function setPendingMigrateRole(role) {
  sessionStorage.setItem(MIGRATE_ROLE_KEY, role);
}

function takePendingMigrateRole() {
  const role = sessionStorage.getItem(MIGRATE_ROLE_KEY);
  sessionStorage.removeItem(MIGRATE_ROLE_KEY);
  return role;
}

function saveExport(data) {
  localStorage.setItem(EXPORT_STORAGE_KEY, JSON.stringify(data));
}

function loadExport() {
  const raw = localStorage.getItem(EXPORT_STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

function clearExport() {
  localStorage.removeItem(EXPORT_STORAGE_KEY);
}

// Reads the currently-logged-in account's owned playlists and Liked Songs.
async function exportSourceAccount(user, onProgress) {
  const ownedPlaylists = await getOwnedPlaylists(user.id);
  const playlists = [];
  for (const p of ownedPlaylists) {
    onProgress?.(`Reading playlist "${p.name}"…`);
    const { uris, skippedLocal } = await getPlaylistTrackUris(p.id);
    playlists.push({
      id: p.id,
      name: p.name,
      description: p.description || '',
      public: !!p.public,
      uris,
      skippedLocal,
    });
  }

  onProgress?.('Reading Liked Songs…');
  const liked = await getLikedTrackUris();

  const data = {
    sourceUser: { id: user.id, displayName: user.display_name || user.id },
    exportedAt: new Date().toISOString(),
    playlists,
    likedTracks: liked,
  };
  saveExport(data);
  return data;
}

function downloadExportAsFile(data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `spot-migrate-export-${data.sourceUser.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// Recreates the selected playlists (and optionally Liked Songs) on the
// currently-logged-in (destination) account.
async function importIntoDestination(destUserId, exportData, selectedPlaylistIds, includeLiked, onProgress) {
  const result = { playlistsCreated: 0, tracksAdded: 0, likedAdded: 0, skippedLocal: 0 };

  for (const p of exportData.playlists) {
    if (!selectedPlaylistIds.has(p.id)) continue;
    onProgress?.(`Creating "${p.name}"…`);
    const playlist = await createPlaylist(destUserId, p.name, p.public, p.description);
    await addTracksToPlaylist(playlist.id, p.uris);
    result.playlistsCreated++;
    result.tracksAdded += p.uris.length;
    result.skippedLocal += p.skippedLocal;
  }

  if (includeLiked && exportData.likedTracks.uris.length) {
    onProgress?.('Saving Liked Songs…');
    await saveTracksToLibrary(exportData.likedTracks.uris);
    result.likedAdded = exportData.likedTracks.uris.length;
    result.skippedLocal += exportData.likedTracks.skippedLocal;
  }

  return result;
}
