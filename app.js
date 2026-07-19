const state = {
  user: null,
  entries: [], // { raw, type, artist?, title?, query?, id?, status, match }
};

const els = {};

function qs(id) {
  return document.getElementById(id);
}

async function init() {
  [
    'connectSection', 'connectBtn', 'authError',
    'userBar', 'userName', 'logoutBtn',
    'importSection', 'trackInput', 'fileInput', 'parseBtn',
    'reviewSection', 'reviewBody', 'matchSummary', 'rematchBtn',
    'createSection', 'playlistName', 'playlistPublic', 'playlistDesc', 'createBtn',
    'resultSection', 'resultMessage', 'playlistLink',
  ].forEach((id) => { els[id] = qs(id); });

  els.connectBtn.addEventListener('click', beginLogin);
  els.logoutBtn.addEventListener('click', () => { logout(); location.reload(); });
  els.parseBtn.addEventListener('click', onParse);
  els.rematchBtn.addEventListener('click', () => runMatching(true));
  els.createBtn.addEventListener('click', onCreatePlaylist);
  els.fileInput.addEventListener('change', onFileChosen);

  try {
    await handleAuthCallback();
  } catch (err) {
    els.authError.textContent = err.message;
    els.authError.hidden = false;
  }

  if (isLoggedIn()) {
    try {
      state.user = await getCurrentUser();
      showLoggedIn();
    } catch (err) {
      els.authError.textContent = err.message;
      els.authError.hidden = false;
      logout();
    }
  }
}

function showLoggedIn() {
  els.connectSection.hidden = true;
  els.userBar.hidden = false;
  els.userName.textContent = state.user.display_name || state.user.id;
  els.importSection.hidden = false;
  els.playlistName.value = 'Imported Playlist';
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

init();
