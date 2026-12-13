// Laedt den fertigen Installer als GitHub-Release hoch.
// Aufruf: GH_TOKEN=... node tools/publish.mjs
// Macht alles selbst, damit keine doppelten Entwuerfe entstehen.
// Die grosse Datei geht ueber curl: Node bricht bei 120 MB ab.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const token = process.env.GH_TOKEN;
if (!token) {
  console.error('GH_TOKEN fehlt. Setze ihn zuerst.');
  process.exit(1);
}

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const version = pkg.version;
const tag = 'v' + version;
const { owner, repo } = pkg.build.publish[0];
const api = `https://api.github.com/repos/${owner}/${repo}/releases`;
const uploads = `https://uploads.github.com/repos/${owner}/${repo}/releases`;
const headers = { authorization: `token ${token}`, accept: 'application/vnd.github+json' };

const files = [
  [`dist/DataMania Setup ${version}.exe`, `DataMania-Setup-${version}.exe`],
  [`dist/DataMania Setup ${version}.exe.blockmap`, `DataMania-Setup-${version}.exe.blockmap`],
  [join('dist', 'latest.yml'), 'latest.yml'],
];

function uploadAsset(releaseId, path, name) {
  const url = `${uploads}/${releaseId}/assets?name=${encodeURIComponent(name)}`;
  const res = spawnSync(
    'curl',
    [
      '-sS', '-X', 'POST', '-T', path,
      '-H', `Authorization: token ${token}`,
      '-H', 'Content-Type: application/octet-stream',
      url, '-w', '\nHTTPCODE:%{http_code}',
    ],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  if (res.error) throw new Error(`curl startet nicht: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`curl endet mit ${res.status}: ${(res.stderr || '').trim()}`);
  const code = Number((/HTTPCODE:(\d+)/.exec(res.stdout || '') || [])[1]);
  if (!(code >= 200 && code < 300)) throw new Error(`Upload fehlgeschlagen: HTTP ${code}`);
}

// 1. Altes Release mit gleichem Tag weg, sonst gibt es Doppel
const list = await (await fetch(api, { headers })).json();
for (const rel of Array.isArray(list) ? list : []) {
  if (rel.tag_name !== tag) continue;
  await fetch(`${api}/${rel.id}`, { method: 'DELETE', headers });
  console.log(`altes Release ${rel.id} entfernt`);
}

// 2. Entwurf anlegen
const created = await fetch(api, {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ tag_name: tag, name: `DataMania ${version}`, draft: true, prerelease: false }),
});
if (!created.ok) {
  console.error('Release anlegen fehlgeschlagen:', created.status, await created.text());
  process.exit(1);
}
const rel = await created.json();

// 3. Dateien hochladen
for (const [path, name] of files) {
  const started = Date.now();
  console.log('lade hoch:', name);
  uploadAsset(rel.id, path, name);
  console.log(`fertig: ${name} (${Math.round((Date.now() - started) / 1000)} s)`);
}

// 4. Veroeffentlichen
const done = await (
  await fetch(`${api}/${rel.id}`, {
    method: 'PATCH',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ draft: false }),
  })
).json();
console.log('Release fertig:', done.html_url);
