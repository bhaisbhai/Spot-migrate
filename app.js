const state = {
  mode: 'import', // 'import' | 'migrate'
  user: null,
  entries: [], // { raw, type, artist?, title?, query?, id?, status, match }
  migrate: { selectedIds: null, includeLiked: true, progress: '', result: null, error: null },
};

const els = {};

function qs(id) {
  return document.getElementById(id);
}

async function init() {
  [
    'tabImportBtn', 'tabMigrateBtn', 'importModeContainer', 'migrateModeContainer',
    'connectSection', 'connectBtn', 'authError',
    'userBar', 'userName', 'logoutBtn',
    'importSection', 'trackInput', 'fileInput', 'parseBtn',
    'reviewSection', 'reviewBody', 'matchSummary', 'rematchBtn',
    'createSection', 'playlistName', 'playlistPublic', 'playlistDesc', 'createBtn',
    'resultSection', 'resultMessage', 'playlistLink',
    'migrateContent',
  ].forEach((id) => { els[id] = qs(id); });

  els.tabImportBtn.addEventListener('click', () => { state.mode = 'import'; updateVisibility(); });
  els.tabMigrateBtn.addEventListener('click', () => { state.mode = 'migrate'; updateVisibility(); });
  els.connectBtn.addEventListener('click', beginLogin);
  els.logoutBtn.addEventListener('click', () => { logout(); location.reload(); });
  els.parseBtn.addEventListener('click', onParse);
  els.rematchBtn.addEventListener('click', () => runMatching(true));
  els.createBtn.addEventListener('click', onCreatePlaylist);
  els.fileInput.addEventListener('change', onFileChosen);

  let migrateRoleUsed = null;
  try {
    const cameBack = await handleAuthCallback();
    if (cameBack) migrateRoleUsed = takePendingMigrateRole();
  } catch (err) {
    els.authError.textContent = err.message;
    els.authError.hidden = false;
  }

  if (isLoggedIn()) {
    try {
      state.user = await getCurrentUser();
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.hidden = false;
      logout();
    }
  }

  state.mode = migrateRoleUsed || loadExport() ? 'migrate' : 'import';
  updateVisibility();
}

function updateVisibility() {
  const loggedIn = isLoggedIn();
  els.connectSection.hidden = loggedIn || state.mode !== 'import';
  els.userBar.hidden = !loggedIn;
  if (loggedIn) els.userName.textContent = state.user?.display_name || state.user?.id || '';

  els.tabImportBtn.classList.toggle('active', state.mode === 'import');
  els.tabMigrateBtn.classList.toggle('active', state.mode === 'migrate');
  els.importModeContainer.hidden = state.mode !== 'import';
  els.migrateModeContainer.hidden = state.mode !== 'migrate';

  els.importSection.hidden = !(loggedIn && state.mode === 'import');
  if (loggedIn && state.mode === 'import' && !els.playlistName.value) {
    els.playlistName.value = 'Imported Playlist';
  }

  if (state.mode === 'migrate') renderMigrateSection();
}

function onFileChosen(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => { els.trackInput.value = reader.result; };
  reader.readAsText(file);
}

function onParse() {
  const lines = parseLines(els.trackInput.value);
  if (!lines.length) return;
  state.entries = lines.map((l) => ({ ...l, status: 'pending', match: null }));
  els.reviewSection.hidden = false;
  els.createSection.hidden = false;
  els.resultSection.hidden = true;
  renderReviewTable();
  runMatching(false);
}

async function runMatching(onlyUnmatched) {
  const targets = state.entries.filter((e) => !onlyUnmatched || e.status !== 'matched');
  const concurrency = 5;
  let cursor = 0;

  async function worker() {
    while (cursor < targets.length) {
      const entry = targets[cursor++];
      await matchEntry(entry);
      renderReviewTable();
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  renderSummary();
}

async function matchEntry(entry) {
  entry.status = 'searching';
  renderReviewTable();
  try {
    const match = entry.type === 'id'
      ? await getTrackById(entry.id)
      : await searchTrack(entry.artist, entry.title, entry.query);
    entry.match = match;
    entry.status = match ? 'matched' : 'unmatched';
  } catch (err) {
    entry.status = 'error';
    entry.error = err.message;
  }
}

function renderSummary() {
  const matched = state.entries.filter((e) => e.status === 'matched').length;
  els.matchSummary.textContent = `${matched} of ${state.entries.length} tracks matched.`;
}

function renderReviewTable() {
  els.reviewBody.innerHTML = '';
  state.entries.forEach((entry, i) => {
    const tr = document.createElement('tr');
    tr.className = `row-${entry.status}`;

    const include = document.createElement('td');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = entry.status === 'matched' && entry.included !== false;
    checkbox.disabled = entry.status !== 'matched';
    checkbox.addEventListener('change', () => { entry.included = checkbox.checked; });
    include.appendChild(checkbox);

    const original = document.createElement('td');
    original.textContent = entry.raw;

    const result = document.createElement('td');
    if (entry.status === 'searching') {
      result.textContent = 'Searching…';
    } else if (entry.status === 'matched') {
      result.innerHTML = `<a href="${entry.match.url}" target="_blank" rel="noopener">${entry.match.name} — ${entry.match.artists}</a>`;
    } else if (entry.status === 'unmatched') {
      result.textContent = 'No match found';
    } else if (entry.status === 'error') {
      result.textContent = `Error: ${entry.error}`;
    } else {
      result.textContent = '—';
    }

    const action = document.createElement('td');
    if (entry.status !== 'searching') {
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Retry with different search…';
      input.className = 'retry-input';
      const btn = document.createElement('button');
      btn.textContent = 'Search';
      btn.addEventListener('click', async () => {
        entry.query = input.value.trim() || entry.raw;
        entry.type = 'text';
        delete entry.artist;
        delete entry.title;
        await matchEntry(entry);
        renderReviewTable();
        renderSummary();
      });
      action.append(input, btn);
    }

    tr.append(include, original, result, action);
    els.reviewBody.appendChild(tr);
  });
  renderSummary();
}

async function onCreatePlaylist() {
  const name = els.playlistName.value.trim();
  if (!name) return;
  const uris = state.entries
    .filter((e) => e.status === 'matched' && e.included !== false)
    .map((e) => e.match.uri);

  if (!uris.length) {
    els.resultSection.hidden = false;
    els.resultMessage.textContent = 'No matched tracks selected — nothing to add.';
    els.playlistLink.hidden = true;
    return;
  }

  els.createBtn.disabled = true;
  els.createBtn.textContent = 'Creating…';
  try {
    const playlist = await createPlaylist(
      state.user.id,
      name,
      els.playlistPublic.checked,
      els.playlistDesc.value.trim(),
    );
    await addTracksToPlaylist(playlist.id, uris);
    els.resultSection.hidden = false;
    els.resultMessage.textContent = `Added ${uris.length} track(s) to "${name}".`;
    els.playlistLink.href = playlist.external_urls.spotify;
    els.playlistLink.textContent = 'Open playlist on Spotify';
    els.playlistLink.hidden = false;
  } catch (err) {
    els.resultSection.hidden = false;
    els.resultMessage.textContent = `Failed: ${err.message}`;
    els.playlistLink.hidden = true;
  } finally {
    els.createBtn.disabled = false;
    els.createBtn.textContent = 'Create Playlist & Add Tracks';
  }
}

// --- Migrate between accounts ---

function renderMigrateSection() {
  els.migrateContent.innerHTML = '';
  const exportData = loadExport();
  const loggedIn = isLoggedIn();

  if (!exportData) {
    renderMigrateStepSource(loggedIn);
  } else if (!loggedIn || state.user?.id === exportData.sourceUser.id) {
    renderMigrateStepSwitch(exportData, loggedIn);
  } else {
    renderMigrateStepImport(exportData);
  }
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  children.forEach((c) => node.appendChild(c));
  return node;
}

function renderMigrateStepSource(loggedIn) {
  const container = els.migrateContent;
  container.appendChild(el('p', { textContent: 'Step 1: connect the Spotify account you want to migrate tracks FROM.' }));

  if (!loggedIn) {
    const btn = el('button', { textContent: 'Connect source account' });
    btn.addEventListener('click', () => { setPendingMigrateRole('source'); beginLogin(); });
    container.appendChild(btn);
    return;
  }

  const status = el('p', { textContent: state.migrate.progress || '' });
  const btn = el('button', { textContent: 'Export playlists & Liked Songs' });
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    state.migrate.error = null;
    try {
      await exportSourceAccount(state.user, (msg) => {
        state.migrate.progress = msg;
        status.textContent = msg;
      });
      state.migrate.progress = '';
      renderMigrateSection();
    } catch (err) {
      status.textContent = `Failed: ${err.message}`;
      btn.disabled = false;
    }
  });
  container.append(btn, status);
}

function renderMigrateStepSwitch(exportData, loggedIn) {
  const container = els.migrateContent;
  const likedCount = exportData.likedTracks.uris.length;
  container.appendChild(el('p', {
    textContent: `Exported ${exportData.playlists.length} playlist(s) and ${likedCount} liked song(s) `
      + `from ${exportData.sourceUser.displayName} on ${new Date(exportData.exportedAt).toLocaleString()}.`,
  }));

  const downloadBtn = el('button', { textContent: 'Download backup (.json)', className: 'secondary' });
  downloadBtn.addEventListener('click', () => downloadExportAsFile(exportData));
  container.appendChild(downloadBtn);

  container.appendChild(el('p', {
    textContent: 'Step 2: log out of Spotify.com in this browser (or open a private/incognito window), '
      + 'then connect the account you want to migrate TO.',
  }));
  const connectBtn = el('button', { textContent: 'Connect destination account' });
  connectBtn.addEventListener('click', () => {
    if (loggedIn) logout();
    setPendingMigrateRole('destination');
    beginLogin();
  });
  container.appendChild(connectBtn);

  const fileRow = el('div', { className: 'row' });
  fileRow.appendChild(el('label', { textContent: 'Or load a previously downloaded export: ' }));
  const fileInput = el('input', { type: 'file', accept: '.json' });
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      saveExport(JSON.parse(text));
      renderMigrateSection();
    } catch {
      alert('Could not read that file as a Spot-migrate export.');
    }
  });
  fileRow.appendChild(fileInput);
  container.appendChild(fileRow);

  const startOverBtn = el('button', { textContent: 'Start over', className: 'link-btn' });
  startOverBtn.addEventListener('click', () => { clearExport(); renderMigrateSection(); });
  container.appendChild(startOverBtn);
}

function renderMigrateStepImport(exportData) {
  const container = els.migrateContent;

  if (state.migrate.result) {
    const r = state.migrate.result;
    container.appendChild(el('p', {
      textContent: `Done — created ${r.playlistsCreated} playlist(s), added ${r.tracksAdded} track(s)`
        + (r.likedAdded ? `, saved ${r.likedAdded} Liked Song(s)` : '')
        + (r.skippedLocal ? `. Skipped ${r.skippedLocal} local file(s) Spotify's API can't transfer.` : '.'),
    }));
    const startOverBtn = el('button', { textContent: 'Start new migration' });
    startOverBtn.addEventListener('click', () => {
      clearExport();
      state.migrate = { selectedIds: null, includeLiked: true, progress: '', result: null, error: null };
      renderMigrateSection();
    });
    container.appendChild(startOverBtn);
    return;
  }

  if (!state.migrate.selectedIds) {
    state.migrate.selectedIds = new Set(exportData.playlists.map((p) => p.id));
  }

  container.appendChild(el('p', {
    textContent: `Connected as ${state.user.display_name || state.user.id} — ready to import `
      + `${exportData.sourceUser.displayName}'s export (${new Date(exportData.exportedAt).toLocaleString()}).`,
  }));

  const list = el('div', { className: 'checklist' });
  exportData.playlists.forEach((p) => {
    const label = el('label', { className: 'row' });
    const checkbox = el('input', { type: 'checkbox', checked: state.migrate.selectedIds.has(p.id) });
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.migrate.selectedIds.add(p.id);
      else state.migrate.selectedIds.delete(p.id);
    });
    const localNote = p.skippedLocal ? ` (${p.skippedLocal} local file(s) skipped)` : '';
    label.append(checkbox, document.createTextNode(` ${p.name} — ${p.uris.length} track(s)${localNote}`));
    list.appendChild(label);
  });
  container.appendChild(list);

  const likedCount = exportData.likedTracks.uris.length;
  if (likedCount) {
    const label = el('label', { className: 'row' });
    const checkbox = el('input', { type: 'checkbox', checked: state.migrate.includeLiked });
    checkbox.addEventListener('change', () => { state.migrate.includeLiked = checkbox.checked; });
    label.append(checkbox, document.createTextNode(` Include Liked Songs (${likedCount} track(s))`));
    container.appendChild(label);
  }

  const status = el('p', { textContent: state.migrate.progress });
  const migrateBtn = el('button', { textContent: 'Migrate to this account' });
  migrateBtn.addEventListener('click', async () => {
    migrateBtn.disabled = true;
    try {
      const result = await importIntoDestination(
        state.user.id,
        exportData,
        state.migrate.selectedIds,
        state.migrate.includeLiked && likedCount > 0,
        (msg) => { status.textContent = msg; },
      );
      state.migrate.result = result;
      renderMigrateSection();
    } catch (err) {
      status.textContent = `Failed: ${err.message}`;
      migrateBtn.disabled = false;
    }
  });
  container.append(migrateBtn, status);
}

init();
