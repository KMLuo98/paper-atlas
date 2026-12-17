import assert from 'node:assert/strict';
import test from 'node:test';
import {syncLibrary, PAPER_LIST_COLUMNS} from '../src/library-sync.js';
import {createDeviceLibrary} from '../src/device-library.js';

function cloud() {
  const rows = {papers: [], author_profiles: [], profiles: []};
  const requests = [], changes = [];
  let revision = 0;
  return {
    rows, requests, changes,
    revise(kind, id) {changes.push({kind, id, revision: String(++revision), removed: false});},
    async rpc(name, {p_after, p_until}) {
      requests.push({name, after:p_after, until:p_until});
      const until = Number(p_until ?? revision);
      return {data: {revision:String(revision), until:String(until), changes:p_after === null ? [] : changes.filter(c => +c.revision > +p_after && +c.revision <= until).slice(0,200)}};
    },
    from(table) {
      let records = [...rows[table]], fields, ids, owner;
      return {
        select(value) {fields = value; return this;},
        eq(key, value) {owner = value; records = records.filter(row => row[key] === value); return this;},
        order() {records.sort((a,b) => a.id.localeCompare(b.id)); return this;},
        limit(n) {records = records.slice(0,n); return this;},
        gt(key, value) {records = rows[table].filter(row => row.user_id === owner && row[key] > value).slice(0,200); return this;},
        in(key, value) {ids = value; records = records.filter(row => ids.includes(row[key])); return this;},
        async maybeSingle() {requests.push({table, fields, ids});return {data: records[0] ?? null};},
        then(done) {requests.push({table, fields, ids});return Promise.resolve({data:records}).then(done);}
      };
    }
  };
}

test('library bootstrap excludes full text and an unchanged startup checks only the revision', async () => {
  const db = cloud();
  db.rows.papers.push({id:'one',user_id:'owner',title:'A paper',created_at:'2026-11-01'});
  const first = await syncLibrary(db, 'owner');
  assert.equal(first.revision,'0');
  assert.equal(first.papers.length,1);
  assert.equal(db.requests.find(r => r.table === 'papers').fields, PAPER_LIST_COLUMNS);
  assert(!PAPER_LIST_COLUMNS.split(',').includes('full_text'));
  db.requests.length = 0;
  assert.strictEqual(await syncLibrary(db, 'owner', first), first);
  assert.deepEqual(db.requests, [{name:'paper_atlas_library_changes',after:'0',until:null}]);
});

test('library refresh transfers only changed paper and author records', async () => {
  const db = cloud();
  db.rows.papers.push({id:'one',user_id:'owner',title:'A',created_at:'2026-11-01'}, {id:'two',user_id:'owner',title:'B',created_at:'2026-11-02'});
  const first = await syncLibrary(db, 'owner');
  db.requests.length = 0;
  db.rows.papers[0] = {...db.rows.papers[0],title:'A revised'};
  db.rows.author_profiles.push({id:'person',user_id:'owner',first_name:'Alice'});
  db.revise('paper','one');db.revise('author','person');
  const synced = await syncLibrary(db, 'owner', first);
  assert.equal(synced.revision,'2');
  assert.deepEqual(synced.papers.map(row => row.title), ['B','A revised']);
  assert.equal(synced.authors[0].first_name,'Alice');
  assert.deepEqual(db.requests.filter(r => r.table).map(r => [r.table,r.ids]), [['papers',['one']],['author_profiles',['person']]]);
});

test('metadata and paper files persist across new sessions on the same device', async () => {
  const storage = {stores:new Map(), async open(name) {
    if (!this.stores.has(name)) {
      const files = new Map();
      this.stores.set(name, {async match(key) {return files.get(key)?.clone();}, async put(key,response) {files.set(key,response.clone());}});
    }
    return this.stores.get(name);
  }};
  const db = cloud();
  db.rows.papers.push({id:'one',user_id:'owner',title:'A',created_at:'2026-11-01',file_path:'owner/1.pdf'});
  let downloads = 0, signed = 0;
  db.storage = {from: () => ({async createSignedUrl(path) {signed++;return {data:{signedUrl:'https://example.test/'+path}};}})};
  const file = new Blob(['paper contents'], {type:'application/pdf'});
  const config = {db, storage, owner:'owner', project:'https://project.example.test', async fetcher() {downloads++;return new Response(file);}};
  const first = createDeviceLibrary(config);
  await first.sync();
  const [opened, exported] = await Promise.all([first.file('owner/1.pdf'),first.file('owner/1.pdf')]);
  assert.equal(await opened.text(),await exported.text());
  const reopened = createDeviceLibrary(config);
  assert.equal((await reopened.readSnapshot()).papers[0].title,'A');
  assert.equal(await (await reopened.file('owner/1.pdf')).text(),'paper contents');
  assert.equal(downloads,1);assert.equal(signed,1);
  const other = createDeviceLibrary({...config,owner:'other'});
  assert.equal(await other.readSnapshot(),undefined);
  await assert.rejects(other.file('owner/1.pdf'),/Invalid library file/);
  assert.equal(downloads,1);
});

test('the same account can still read an archived PDF cached before switching projects', async () => {
  const stores = new Map();
  const storage = {
    async has(name) {return stores.has(name);},
    async open(name) {
      if (!stores.has(name)) {
        const files = new Map();
        stores.set(name, {
          async match(key) {return files.get(key)?.clone();},
          async put(key,response) {files.set(key,response.clone());},
          async keys() {return [...files.keys()].map(url=>({url}));}
        });
      }
      return stores.get(name);
    }
  };
  const db = {storage:{from() {assert.fail('The PDF is already available on this device');}}};
  const old = 'https://archive.example.test', current = 'https://library.example.test';
  const offline = createDeviceLibrary({db, storage, owner:'owner', project:old});
  await offline.saveFile('owner/archive.pdf',new Blob(['archive'],{type:'application/pdf'}));
  const migrated = createDeviceLibrary({db, storage, owner:'owner', project:current, archiveProject:old});
  assert.equal(await (await migrated.file('owner/archive.pdf')).text(),'archive');
  assert.deepEqual(await migrated.cachedFilePaths(new Map([['owner/archive.pdf',7]])),new Set(['owner/archive.pdf']));
  const anotherAccount = createDeviceLibrary({db, storage, owner:'other', project:current, archiveProject:old});
  assert.equal((await anotherAccount.cachedFilePaths(new Map([['owner/archive.pdf',7]]))).size,0);
});

test('an uncached PDF missing from current storage is read from the archive and saved locally', async () => {
  const files=new Map();
  const storage={async open(){return {
    async match(key){return files.get(key)?.clone();},
    async put(key,response){files.set(key,response.clone());}
  };}};
  const db=cloud();
  const path='owner/archive.pdf';
  db.rows.papers.push({id:'paper',user_id:'owner',title:'Paper',created_at:'2026-11-01',file_path:path});
  db.storage={from:()=>({async createSignedUrl(){return {error:{statusCode:'404',message:'Object not found'}};}})};
  const signed=[];
  const config={db,storage,owner:'owner',project:'https://library.example.test',
    async archiveDownload(id){signed.push(id);return {url:'https://archive.example.test/signed'};},
    async fetcher(url){assert.equal(url,'https://archive.example.test/signed');return new Response('%PDF-fixture',{headers:{'Content-Type':'application/pdf'}});}
  };
  const first=createDeviceLibrary(config);
  await first.sync();
  assert.equal(await (await first.file(path)).text(),'%PDF-fixture');
  const reopened=createDeviceLibrary(config);
  await reopened.saveForOffline(path);
  assert.deepEqual(signed,['paper']);
  await assert.rejects(reopened.file('owner/unknown.pdf'),{message:'Object not found'});
  assert.deepEqual(signed,['paper']);
});
