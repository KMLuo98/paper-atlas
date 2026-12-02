import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';

const directory = new URL('../dist/', import.meta.url);
const worker = await readFile(new URL('library-worker.js', import.meta.url), 'utf8');
const assetFiles = await readdir(new URL('assets/', directory));
const pdfAssets = await readdir(new URL('pdf-assets/', directory), {recursive: true, withFileTypes: true});
const assets = ['index.html', 'favicon.svg', 'logo.png', ...assetFiles.map(name => `assets/${name}`),
  ...pdfAssets.filter(entry => entry.isFile()).map(entry => `pdf-assets/${entry.parentPath.split(/[\\/]/).at(-1)}/${entry.name}`)].sort();
const version = createHash('sha256').update(worker).update(await readFile(new URL('index.html', directory)))
  .update(JSON.stringify(assets)).digest('hex').slice(0, 16);
await writeFile(new URL('library-worker.js', directory), `const libraryShellPrefix = 'paper-atlas-shell:' + self.registration.scope + ':';\n` +
  `const libraryShell = libraryShellPrefix + ${JSON.stringify(version)};\nconst libraryAssets = ${JSON.stringify(assets)};\n` + worker);
