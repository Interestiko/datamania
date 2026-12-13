// Laedt den fertigen Installer als GitHub-Release hoch.
// Aufruf: GH_TOKEN=... node tools/publish.mjs
// Macht alles selbst, damit keine doppelten Entwuerfe entstehen.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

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
  const body = await readFile(path);
  const up = await fetch(`${uploads}/${rel.id}/assets?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    body,
  });
  console.log(up.ok ? 'ok  ' : 'FEHLER', name, up.status);
  if (!up.ok) {
    console.error(await up.text());
    process.exit(1);
  }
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
