// Turns raw text-file lines into search-ready entries.
// Supports: spotify:track:<id> URIs, open.spotify.com/track/<id> links,
// and free text lines, ideally "Artist - Title" (also accepts en/em dashes).

const URI_RE = /^spotify:track:([a-zA-Z0-9]+)$/;
const URL_RE = /open\.spotify\.com\/(?:intl-\w+\/)?track\/([a-zA-Z0-9]+)/;
const SEPARATOR_RE = /\s+[-–—]\s+/;

function parseLines(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseLine);
}

function parseLine(line) {
  const uriMatch = line.match(URI_RE);
  if (uriMatch) return { raw: line, type: 'id', id: uriMatch[1] };

  const urlMatch = line.match(URL_RE);
  if (urlMatch) return { raw: line, type: 'id', id: urlMatch[1] };

  const parts = line.split(SEPARATOR_RE);
  if (parts.length >= 2) {
    return { raw: line, type: 'text', artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  }
  return { raw: line, type: 'text', query: line };
}
