import test from 'node:test';
import {AUTOMATIC_AUTHOR_RESUME_AT, automaticAuthorUpdateDelay} from '../supabase/functions/_shared/author-update-pause.js';
import assert from 'node:assert/strict';
import {buildAuthorDirectory,profiledAuthorNetwork,formattedAuthorName,publishedPaper,filterAuthors,authorEnrichmentTasks,authorEnrichmentKey,authorPhotoInputsChanged,authorIndexValue,authorInstitutions} from '../supabase/functions/_shared/author-directory.js';
import {validateAuthorPatch,authorAction} from '../supabase/functions/_shared/author-actions.js';
const orcid='0000-0002-1825-0097',other='0000-0001-5109-3700';
const papers=[{id:'p1',title:'Network research',publication_status:'published',journal:'Physical Review E',published_at:'2020-01-01',authors:[{name:'Jun-an Lu',institution:'Institute One',email:'lu@example.edu',orcid},{name:'Alice Smith'}]}, {id:'p2',title:'Synchronization',publication_status:'published',authors:[{name:'Lu Jun-An',institution:'Institute Two',orcid}]}, {id:'p3',title:'Preprint',publication_status:'unpublished',authors:[{name:'陆君安',orcid}]}, {id:'p4',title:'Different identity',publication_status:'published',authors:[{name:'Jun-an Lu',orcid:other}]}];
test('author directory unites ORCID variants, keeps distinct identities apart and counts distinct published papers',()=>{
 const authors=buildAuthorDirectory([...papers,papers[0]]),lu=authors.find(a=>a.orcid===orcid);
 assert.equal(authors.length,3);assert.equal(lu.paper_count,3);assert.equal(lu.published_count,2);assert(lu.aliases.includes('陆君安'));
 assert.deepEqual(lu.institutions,['Institute One','Institute Two']);assert(!publishedPaper(papers[2]));assert.equal(authors.filter(a=>a.orcid&&a.english_name==='Jun-an Lu').length,2);
});
test('all name formats keep the canonical full name and initials do not modify identity',()=>{
 const a={first_name:'Jun-an',last_name:'Lu',name_format:'default'};
 assert.equal(formattedAuthorName(a),'Jun-an Lu');assert.equal(formattedAuthorName(a,'family_given'),'Lu, Jun-an');assert.equal(formattedAuthorName(a,'initial_family'),'J.-A. Lu');
 assert.equal(formattedAuthorName({...a,name_format:'family_given'},'given_family'),'Lu, Jun-an');
});
test('explicit saved aliases unite separate name variants without rewriting paper metadata',()=>{
 const original=[{id:'a',publication_status:'published',authors:[{name:'Jun-an Lu',institution:'Wuhan University'}]},{id:'b',publication_status:'published',authors:[{name:'Junan Lu'}]}];
 const snapshot=structuredClone(original),profile={id:'saved',user_id:'owner',identity_keys:['name:junanlu'],first_name:'Jun-an',last_name:'Lu',aliases:['Junan Lu','Jun-an Lu'],institution:'Edited institute',email:'edited@example.org',updated_at:'2026-10-25T00:00:00Z'};
 const directory=buildAuthorDirectory(original,[profile]);assert.equal(directory.length,1);assert.equal(directory[0].published_count,2);assert.equal(directory[0].institution,'Edited institute');assert.equal(directory[0].email,'edited@example.org');assert.deepEqual(original,snapshot);
});
test('search covers original aliases and institutions, and both sorting modes work',()=>{
 const directory=buildAuthorDirectory(papers);
 assert.equal(filterAuthors(directory,'Institute Two')[0].orcid,orcid);assert.equal(filterAuthors(directory,'陆君安')[0].orcid,orcid);
 assert.equal(filterAuthors(directory,'','name')[0].last_name,'Smith');assert.equal(filterAuthors(directory,'','papers')[0].published_count,2);
});
test('edited author fields validate email, public homepages, ORCID and owner-specific photo paths',()=>{
 const person=buildAuthorDirectory(papers).find(a=>a.orcid===orcid),owner='12345678-1234-1234-1234-123456789012';
 const patch={first_name:'Jun-an',last_name:'Lu',name_format:'given_family',aliases:['陆君安'],email:'new@example.edu',orcid,photo_path:owner+'/12345678-1234-1234-1234-123456789012.jpg'};
 assert.equal(validateAuthorPatch(patch,person,owner).email,'new@example.edu');
 for(const extra of [{email:'bad'},{profile_url:'https://127.0.0.1/private'},{photo_path:'someone-else/photo.jpg'},{orcid:other},{name_format:'invalid'}])assert.throws(()=>validateAuthorPatch({...patch,...extra},person,owner));
});
test('author services deny an out-of-library identity before model or photo lookup',async()=>{
 let calls=0;const service={from:()=>({select(){return this;},eq(){return this;},order(){return this;},range:async()=>({data:[]})})};class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
 await assert.rejects(authorAction({service,userId:'owner',body:{action:'author_keywords',author_key:'unowned'},allPapers:async()=>papers,model:async()=>{calls++;},discoverPhotos:async()=>{calls++;},HTTPError}),e=>e.status===404);assert.equal(calls,0);
});

test('author keyword generation includes parsed preprints and updates only the claimed profile fields',async()=>{
 const row={id:'saved',source_key:'orcid:'+orcid,user_id:'owner',identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,aliases:[],keywords:[]},rows=[row],writes=[],inputs=[];
 const service={from:table=>{assert.equal(table,'author_profiles');return {select(){return this;},eq(key,value){if(key==='user_id')assert.equal(value,'owner');return this;},order(){return this;},range:async()=>({data:rows}),update(patch){writes.push(patch);Object.assign(row,patch);return this;},or(){return this;},maybeSingle:async()=>({data:{...row}}),single:async()=>({data:{...row}})};}};
 class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
 const result=await authorAction({service,userId:'owner',body:{action:'author_keywords',author_key:'profile:saved'},allPapers:async()=>papers.map(p=>({...p,status:'ready'})),limit:async()=>{},model:async(prompt,input,json)=>{assert(json);inputs.push(input);return {keywords:Array.from({length:10},(_,i)=>({zh:'研究词'+i,en:'topic '+i})),summary:'复杂网络与同步研究'};},HTTPError});
 assert.deepEqual(inputs[0].papers.map(p=>p.id).sort(),['p1','p2','p3']);assert.equal(result.profile.keywords.length,10);assert.equal(result.profile.user_id,'owner');assert.deepEqual(result.profile.keywords_paper_ids.sort(),['p1','p2','p3']);assert.equal(result.profile.keywords_lookup_status,'ready');assert.equal(result.profile.keywords_lookup_lease_until,null);
});
test('photo matching sends only public identity clues, without paper text or email',async()=>{
 let identity;
 const service={from:()=>({select(){return this;},eq(){return this;},order(){return this;},range:async()=>({data:[]})})};class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
 await authorAction({service,userId:'owner',body:{action:'author_photo_candidates',author_key:'orcid:'+orcid},allPapers:async()=>papers,limit:async()=>{},discoverPhotos:async person=>{identity=person;return {items:[],unavailable:false};},HTTPError});
 assert.equal(identity.email,'');assert(identity.name.includes('Lu'));assert.equal(identity.organization,'Institute One');assert(!('papers'in identity));assert(!('summary'in identity));
});

test('author search tolerates misspellings and group indices match count/name ordering',()=>{
 const people=buildAuthorDirectory(papers);assert(filterAuthors(people,'Junna Lu').length);assert(filterAuthors(people,'Instittue One').some(p=>p.orcid===orcid));
 const lu=people.find(p=>p.orcid===orcid);assert.equal(authorIndexValue(lu,'papers','given_family'),'3');assert.equal(authorIndexValue(lu,'name','family_given'),'L');assert.deepEqual(authorInstitutions({...lu,institution:'First; Second\nThird',institutions:[]}),['First','Second','Third']);
});
test('default author work reuses completed results, retries after new papers, and preserves manual edits',()=>{
 const p=buildAuthorDirectory(papers.map(p=>({...p,status:'ready'}))).find(p=>p.orcid===orcid);p.profile={};
 assert.deepEqual(authorEnrichmentTasks([p]).map(t=>t.kind),['information','photo','keywords']);
 const informationKey=authorEnrichmentKey(p,'information');
 p.profile={information_lookup_key:informationKey,information_lookup_status:'not_found',photo_lookup_key:authorEnrichmentKey(p,'photo'),photo_lookup_status:'not_found',keywords_lookup_key:authorEnrichmentKey(p,'keywords'),keywords_lookup_status:'ready'};
 assert.equal(authorEnrichmentTasks([p]).length,0);
 p.profile.information_lookup_status='source_unavailable';
 p.profile.information_lookup_at=new Date().toISOString();
 assert.equal(authorEnrichmentTasks([p]).length,0);
 p.papers.push({id:'new',title:'New arXiv paper',journal:'arXiv',status:'ready',summary:'A new result'});p.paper_count++;
 assert.deepEqual(authorEnrichmentTasks([p]).map(t=>t.kind),['information','photo','keywords']);
 p.photo_path='owner/manual.jpg';p.profile.keywords_manual=true;
 assert.deepEqual(authorEnrichmentTasks([p]).map(t=>t.kind),['information']);
});

test('one-click photo matching saves only verified matches and never overwrites a manual photo',async t=>{
 t.mock.timers.enable({apis:['Date'],now:AUTOMATIC_AUTHOR_RESUME_AT});
 const uid='12345678-1234-1234-1234-123456789012';
 for(const scenario of ['verified','ambiguous','manual-race']){
  const row={id:'saved',user_id:uid,source_key:'orcid:'+orcid,identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,aliases:[],photo_path:'',photo_source:''},uploads=[];
  const service={rpc:async()=>({data:[{used_bytes:0,quota_bytes:10000000}]}),storage:{from:()=>({upload:async(path)=>{uploads.push(path);if(scenario==='manual-race'){row.photo_path=uid+'/manual.jpg';row.photo_source='manual';}return {};}})},from:()=>{
   let patch=null,filters=[];const run=async()=>{if(!filters.every(([k,v])=>row[k]===v))return {data:null};if(patch)Object.assign(row,patch);return {data:{...row}};};
   return {select(){return this;},eq(k,v){filters.push([k,v]);return this;},order(){return this;},range:async()=>({data:[row]}),update(value){patch=value;return this;},or(){return this;},single:run,maybeSingle:run};
  }};
  class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
  const args={service,userId:uid,body:{action:'author_match_photo',author_key:'profile:saved'},allPapers:async()=>papers,limit:async()=>{},discoverPhotos:async()=>({items:[{exact:scenario!=='ambiguous',bytes:new Uint8Array(500),mime:'image/png',source:'https://example.edu/person'}],unavailable:false}),HTTPError};
  const result=await authorAction(args);
  if(scenario==='ambiguous'){assert.equal(uploads.length,0);assert.equal(result.profile.photo_lookup_status,'ambiguous');let calls=0;await authorAction({...args,body:{...args.body,automatic:true},discoverPhotos:async()=>{calls++;}});assert.equal(calls,0);}
  else if(scenario==='manual-race'){assert.equal(result.profile.photo_source,'manual');assert.equal(result.profile.photo_path,uid+'/manual.jpg');}
  else{assert.equal(uploads.length,1);assert(result.profile.photo_path.startsWith(uid+'/'));assert.equal(result.profile.photo_source,'auto');assert.equal(result.profile.photo_lookup_lease_until,null);}
 }
});

test('photo misses are invalidated by identity edits but not alias order or unchanged values',()=>{
 const p=buildAuthorDirectory(papers).find(a=>a.orcid===orcid);
 assert(authorPhotoInputsChanged(p,{aliases:[...p.aliases,'New documented spelling']}));
 assert(authorPhotoInputsChanged(p,{email:'updated@example.edu'}));
 assert(!authorPhotoInputsChanged(p,{aliases:[...p.aliases].reverse(),orcid:p.orcid}));
 const first=authorEnrichmentKey(p,'information');assert.notEqual(first,authorEnrichmentKey({...p,aliases:[...p.aliases,'Another name']},'information'));
});

test('backend remembers a no-information result and retries only when the author inputs change',async t=>{
 t.mock.timers.enable({apis:['Date'],now:AUTOMATIC_AUTHOR_RESUME_AT});
 const row={id:'saved',user_id:'owner',source_key:'orcid:'+orcid,identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,aliases:[],updated_at:'2026-10-25T00:00:00Z'};let calls=0;
 const service={from:()=>{let patch;return {select(){return this;},eq(){return this;},order(){return this;},range:async()=>({data:[{...row}]}),update(value){patch=value;return this;},single:async()=>{if(patch)Object.assign(row,patch);return {data:{...row}};}};}};
 class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
 const args={service,userId:'owner',body:{action:'author_match_information',author_key:'profile:saved',automatic:true},allPapers:async()=>papers,limit:async()=>{},discoverInformation:async()=>{calls++;return [];},HTTPError};
 const first=await authorAction(args);assert.equal(first.profile.information_lookup_status,'not_found');const second=await authorAction(args);assert.equal(second.skipped,true);assert.equal(calls,1);
 row.aliases=['陆君安','New documented spelling'];await authorAction(args);assert.equal(calls,2);args.body.automatic=false;await authorAction(args);assert.equal(calls,3);
});

test('merged identities share a network node and count each paper once, even in a filtered scope',()=>{
 const library=[
  {id:'a',authors:[{name:'Stefano Boccaletti'},{name:'S. Boccaletti',orcid},{name:'Alice Smith'}]},
  {id:'b',authors:[{name:'S. Boccaletti',orcid},{name:'Alice Smith'}]}
 ];
 const profiles=[
  {id:'old',first_name:'S.',last_name:'Boccaletti',orcid,identity_keys:['orcid:'+orcid],updated_at:'2026-01-01'},
  {id:'merged',first_name:'Stefano',last_name:'Boccaletti',orcid,source_key:'name:boccalettistefano',identity_keys:['name:boccalettistefano','orcid:'+orcid,'profile:old']}
 ];
 const directory=buildAuthorDirectory(library,profiles);
 const author=directory.find(p=>p.key==='profile:merged');
 assert.equal(author.paper_count,2);
 assert.equal(filterAuthors(directory,'Boccaeltti')[0],author);
 const network=profiledAuthorNetwork(library,profiles);
 assert.equal(network.nodes.length,2);assert.equal(network.edges.length,1);assert.equal(network.edges[0].weight,2);
 const scoped=profiledAuthorNetwork([...library].reverse(),profiles,[library[1]]);
 assert.equal(scoped.nodes.find(n=>n.profileKey===author.key).id,'name:boccalettistefano');
 assert.equal(scoped.edges[0].weight,1);
});

test('author merge is owner scoped, keeps the target name and rejects conflicting ORCID',async()=>{
 const target={id:'target',source_key:'orcid:'+orcid,user_id:'owner',identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,aliases:[]};
 const source={id:'source',source_key:'name:alicesmith',user_id:'owner',identity_keys:['name:alicesmith'],first_name:'Alice',last_name:'Smith',aliases:[]};
 const writes=[];
 const service={from:()=>({select(){return this;},eq(key,value){if(key==='user_id')assert.equal(value,'owner');if(key==='id')assert.equal(value,target.id);return this;},order(){return this;},range:async()=>({data:[target,source]}),update(patch){writes.push(patch);return this;},single:async()=>({data:{...target,...writes.at(-1)}})})};
 class HTTPError extends Error{constructor(status,message){super(message);this.status=status;}}
 const args={service,userId:'owner',body:{action:'author_merge',author_key:'profile:target',source_key:'orcid:'+other},allPapers:async()=>papers,HTTPError};
 await assert.rejects(authorAction(args),e=>e.status===409);
 assert.equal(writes.length,0);
 const {profile}=await authorAction({...args,body:{...args.body,source_key:'profile:source'}});
 assert.equal(profile.first_name,'Jun-an');
 assert(profile.identity_keys.includes('profile:source'));
 assert.equal(writes.length,1);
});

test('automatic author enrichment is paused until the quota reset before loading author data', async t => {
  const now = AUTOMATIC_AUTHOR_RESUME_AT - 1500;
  assert.equal(automaticAuthorUpdateDelay(now), 1500);
  assert.equal(automaticAuthorUpdateDelay(AUTOMATIC_AUTHOR_RESUME_AT), 0);
  t.mock.timers.enable({apis:['Date'],now});
  class HTTPError extends Error {
    constructor(status,message,retryAfter) {super(message);this.status=status;this.retryAfter=retryAfter;}
  }
  const noReads = {from() {assert.fail('Paused work must not read the library');}};
  for (const action of ['author_match_information','author_match_photo','author_keywords']) {
    await assert.rejects(authorAction({service:noReads,body:{action,automatic:true},HTTPError}),
      error=>error.status===429 && error.retryAfter===2);
  }
  const missingAuthor = {from() {
    return {select(){return this;},eq(){return this;},order(){return this;},range:async()=>({data:[]})};
  }};
  const manual = {action:'author_keywords',author_key:'manual-never-existed',fill_missing_only:true};
  await assert.rejects(authorAction({service:missingAuthor,userId:'owner',body:manual,allPapers:async()=>[],HTTPError}),
    error=>error.status===404);
});
