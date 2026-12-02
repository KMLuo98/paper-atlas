import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {importLocalPaperCache} from '../src/device-cache-import.js';
import {createDeviceLibrary} from '../src/device-library.js';

const owner = '92ca43ee-e579-41aa-b566-1a0564fa243f';
const project = 'https://library.example.test';
const id = 'b95a047a-80ed-45cf-aec5-1a5921e427fa';
const path = owner + '/upload-key.pdf';
const original = '%PDF-1.7 local file';
const checksum = createHash('sha256').update(original).digest('hex');
const paper = {id, file_size:original.length, file_path:path};

function preparedFolder(data, account=owner) {
  const manifest = {format:'paper-atlas-pdf-cache', version:1, owner:account, project, files:[{id,size:original.length,sha256:checksum}]};
  return [
    new File([JSON.stringify(manifest)], 'paper-atlas-cache.json'),
    new File([data], id + '.pdf', {type:'application/pdf'})
  ];
}

function memoryStorage() {
  const stores = new Map();
  return {
    async open(name) {
      if (!stores.has(name)) {
        const saved = new Map();
        stores.set(name, {
          async keys() {return [...saved.keys()].map(url=>({url}));},
          async match(key) {return saved.get(key)?.clone();},
          async put(key,response) {saved.set(key,response.clone());}
        });
      }
      return stores.get(name);
    }
  };
}

test('a verified local PDF reopens using the cloud paper path without downloading or creating another paper', async () => {
  const db = {storage:{from() {assert.fail('There should be no Supabase file requests');}}};
  const storage = memoryStorage();
  const options = {db, storage, project, owner};
  const device = createDeviceLibrary(options);
  const context = {device, papers:[paper], owner, project};
  const files = preparedFolder(original);
  const result = await importLocalPaperCache(files, context);
  assert.deepEqual(result, {total:1,processed:1,saved:1,cached:0,skipped:0,failed:0});
  const reopened = createDeviceLibrary(options);
  assert.equal(await (await reopened.file(path)).text(), original);
  const again = await importLocalPaperCache(files, {...context,device:reopened});
  assert.equal(again.saved,0);
  assert.equal(again.cached,1);
});

test('an altered PDF of the same size or a cache folder for a different account cannot populate the cache', async () => {
  const other = 'b8076c31-eacf-466b-ace8-b648d2fe29ce';
  const device = {
    async cachedFilePaths() {return new Set();},
    async saveFile() {assert.fail('Unverified data must not be cached');}
  };
  const options = {device,papers:[paper],owner,project};
  const edited = '%PDF-1.7 fake file!';
  assert.equal(edited.length,original.length);
  const result = await importLocalPaperCache(preparedFolder(edited), options);
  assert.equal(result.skipped,1);
  assert.equal(result.saved,0);
  await assert.rejects(importLocalPaperCache(preparedFolder(original,other),options), /wrong-library/);
});
