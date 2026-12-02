import {AUTOMATIC_AUTHOR_RESUME_AT, automaticAuthorUpdateDelay} from '../supabase/functions/_shared/author-update-pause.js';
import {sameAuthor} from '../supabase/functions/_shared/author-identity.js';
import {cachedAuthorPhotos,clearAuthorPhotoCache} from '../src/author-photo-cache.js';
import {authorAffiliations,recentAuthorAffiliations,countryName} from '../supabase/functions/_shared/author-affiliations.js';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {parseHTML} from 'linkedom';
import {escapeHTML} from '../src/core.js';
import {cachedNetwork} from '../src/network-cache.js';
import {buildAuthorDirectory,filterAuthors,formattedAuthorName,publishedPaper,authorInstitutions,authorIndexValue,authorSortValue,authorEnrichmentTasks,researchPapers,authorEnrichmentKey,searchAuthorPapers} from '../supabase/functions/_shared/author-directory.js';
const uid='12345678-1234-1234-1234-123456789012',orcid='0000-0002-1825-0097';
const papers=[{id:'a',status:'ready',title:'Research A',journal:'Physical Review E',publication_status:'published',published_at:'2024-01-01',authors:[{name:'Jun-an Lu',orcid,institution:'School of Physics, Wuhan University, Wuhan, China',email:'lu@example.edu',aliases:['陆君安']},{name:'Alice Smith',institution:'Example Institute'}]},{id:'b',status:'ready',title:'Research B',publication_status:'published',authors:[{name:'Junan Lu',orcid,institution:'Department of Mathematics, Second University, USA'}]}];
function fixture({now=AUTOMATIC_AUTHOR_RESUME_AT}={}){
 const {document,window}=parseHTML('<html><body><main id="app"></main></body></html>');Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){const option=this.querySelector('option[selected]')||this.querySelector('option');return option?.getAttribute('value')??option?.textContent??'';},set(value){for(const option of this.querySelectorAll('option'))option.toggleAttribute('selected',option.getAttribute('value')===value);}});const storage=new Map(),rows=[],calls=[],routes=[];
 const db={from:table=>{assert.equal(table,'author_profiles');return {select(){return this;},eq(key,value){assert.equal(key,'user_id');assert.equal(value,uid);return this;},order(){return this;},range:async()=>({data:rows})};},storage:{from:()=>({createSignedUrls:async()=>({data:[]})})}};
 const context={automaticAuthorUpdateDelay:()=>automaticAuthorUpdateDelay(now),sameAuthor,cachedNetwork,cachedAuthorPhotos,clearAuthorPhotoCache,document,db,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},getLanguage:()=> 'zh',e:escapeHTML,buildAuthorDirectory,filterAuthors,formattedAuthorName,publishedPaper,authorInstitutions,authorIndexValue,authorSortValue,authorEnrichmentTasks,researchPapers,authorEnrichmentKey,searchAuthorPapers,authorAffiliations,recentAuthorAffiliations,countryName,journalFull:p=>p.journal||'',safeURL:x=>/^https:\/\//.test(x)?x:'',openPhotoInput(){},Date,Map,Set,URL,crypto,console,setTimeout,clearTimeout,location:{hash:'#/author-directory'},FormData:class{constructor(form){this.entries=[...form.querySelectorAll('input,textarea,select')].map(n=>[n.name,n.value]);}*[Symbol.iterator](){yield* this.entries;}},api:async(action,body)=>{calls.push({action,body});if(action==='author_photo_candidates')return {candidates:[{key:'image',image:'data:image/png;base64,aA==',title:'Jun-an Lu',source:'https://example.edu/faculty/lu',exact:true}]};const author=buildAuthorDirectory(state.papers,rows).find(p=>p.key===body.author_key||p.identity_keys.includes(body.author_key)),profile={...author.profile,id:author.profile?.id||(author.orcid?'saved':'alice-profile'),user_id:uid,identity_keys:author.identity_keys,first_name:author.first_name,last_name:author.last_name,aliases:author.aliases,institution:author.institution,email:author.email,orcid:author.orcid,keywords:author.keywords,...(body.profile||{})};if(action==='author_keywords'){profile.keywords=Array.from({length:10},(_,i)=>({zh:'研究词'+i,en:'topic '+i}));profile.research_summary='网络科学研究';profile.keywords_paper_ids=['a','b'];profile.keywords_generated_at=new Date().toISOString();profile.keywords_lookup_key=authorEnrichmentKey(author,'keywords');profile.keywords_lookup_status='ready';}if(action==='author_match_photo'){profile.photo_lookup_key=authorEnrichmentKey(author,'photo');profile.photo_lookup_status='not_found';}if(action==='author_match_information'){profile.information_lookup_key=authorEnrichmentKey(author,'information');profile.information_lookup_status='not_found';}const existing=rows.findIndex(r=>r.id===profile.id);if(existing<0)rows.push(profile);else rows[existing]=profile;return {profile};}};
 const source=fs.readFileSync(new URL('../src/author-directory.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export function','function');vm.createContext(context);vm.runInContext(source,context);
 const state={user:{id:uid},papers:structuredClone(papers)},app=document.querySelector('#app');
 const ui=context.createAuthorDirectory({state,async syncMetadata(){const result=await context.db.from('author_profiles').select('*').eq('user_id',uid).order('id').range(0,249);state.authorProfiles=[...result.data];},shell:(_,html)=>{app.innerHTML=html;},icon:()=>'',modal:(title,html)=>{const el=document.createElement('div');el.innerHTML='<h2>'+title+'</h2>'+html;document.body.append(el);return {el,close:()=>el.remove()};},busy:async(_,fn)=>fn(),toast(){},go:r=>routes.push(r),uiIcons(){}});
 return {ui,document,state,context,calls,routes,rows};
}
test('author rankings show public metrics and distinct incoming library citations',async()=>{
 const f=fixture(),d=f.document;
 f.rows.push({id:'saved',identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',academic_metrics:{best:{publications:{value:42},citations:{value:0}}}});
 f.state.papers[1].references=[{title:'Research A'},{title:'Research A'}];
 f.state.papers.push({id:'trash',title:'Deleted paper',deleted_at:'2026-11-17',references:[{title:'Research A'}]});
 await f.ui.renderList();
 const sort=d.querySelector('#authors-sort');
 const select=value=>{sort.value=value;sort.onchange({target:sort});};
 const counts=()=>[...d.querySelectorAll('.author-entry strong[aria-label]')].map(el=>el.textContent);
 const index=()=>[...d.querySelectorAll('[data-author-index]')].map(el=>el.textContent);
 select('public-papers');assert.deepEqual(counts(),['42','—']);assert.deepEqual(index(),['42','—']);
 select('public-citations');assert.deepEqual(counts(),['0','—']);assert.match(d.querySelector('.author-entry h2').textContent,/Lu/);
 select('library-citations');assert.deepEqual(counts(),['1','1']);assert.deepEqual(index(),['1']);
});
test('author index keeps the first and last ranks and samples a small set of jump targets',()=>{
 const f=fixture(),groups=new Map(Array.from({length:50},(_,i)=>[String(50-i),'rank-'+i]));
 groups.set('—','rank-missing');
 const stops=f.context.authorIndexStops(groups);
 assert.equal(stops.length,10);
 assert.equal(stops[0][1],'rank-0');
 assert.equal(stops.at(-2)[1],'rank-49');
 assert.equal(stops.at(-1)[1],'rank-missing');
 assert.equal(new Set(stops.map(stop=>stop[1])).size,10);
 assert.equal(groups.size,51);
});
test('author cards/list show one English name, institution and published count with both sorts and three formats',async()=>{
 const f=fixture();await f.ui.renderList();const d=f.document;assert.equal(d.querySelectorAll('.author-entry').length,2);assert.equal(d.querySelector('.author-entry h2').textContent,'Alice Smith');assert(!d.querySelector('#authors-results').textContent.includes('陆君安'));
 d.querySelector('#authors-list').onclick();assert(d.querySelector('.author-entries.is-list'));const sort=d.querySelector('#authors-sort');sort.value='papers';sort.onchange({target:sort});assert.match(d.querySelector('.author-entry h2').textContent,/Lu/);assert.equal(d.querySelector('.author-entry .author-paper-count strong').textContent,'2');
 const format=d.querySelector('#authors-format');format.value='family_given';format.onchange({target:format});assert.match(d.querySelector('.author-entry h2').textContent,/^Lu, /);format.value='initial_family';format.onchange({target:format});assert.match(d.querySelector('.author-entry h2').textContent,/^J/);
 const search=d.querySelector('#authors-search');search.value='陆君安';search.oninput({target:search});assert.equal(d.querySelectorAll('.author-entry').length,1);
});
test('second directory visit reuses author calculations and cloud rows while paper edits invalidate the cache',async()=>{
 const f=fixture();let builds=0,reads=0;const build=f.context.buildAuthorDirectory,from=f.context.db.from;f.context.buildAuthorDirectory=(...args)=>{builds++;return build(...args);};f.context.db.from=(...args)=>{reads++;return from(...args);};await f.ui.renderList();await f.ui.renderDetail('orcid:'+orcid);await f.ui.renderList();assert.equal(builds,1);assert.equal(reads,1);f.state.papers[0].authors[0].institution='Third University';await f.ui.renderList();assert.equal(builds,2);assert.match(f.document.querySelector('#authors-results').textContent,/Third University/);f.ui.stop();
});
test('author list is displayed before slow avatar downloads finish',async()=>{
 const f=fixture();f.context.cachedAuthorPhotos=()=>new Promise(()=>{});await Promise.race([f.ui.renderList(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Profile rendering waited for avatars')),200))]);assert(f.document.querySelector('.author-entry'));f.ui.stop();
});
test('reader authors link to their profiles and show real cached photos without initials placeholders',async()=>{
 const f=fixture();f.rows.push({id:'lu-profile',user_id:uid,identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,photo_path:uid+'/lu.jpg'});f.context.cachedAuthorPhotos=async(_db,_owner,paths)=>new Map(paths.map(path=>[path,'https://example.edu/lu.jpg']));const host=f.document.createElement('div');f.document.body.append(host);const cleanup=f.ui.mountPaperAuthors(host,f.state.papers[0]);assert.equal(host.querySelectorAll('a').length,2);assert.equal(host.querySelectorAll('.author-avatar').length,0);for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));assert.equal(host.querySelectorAll('img').length,1);assert.equal(host.querySelectorAll('.author-avatar').length,1);assert(host.querySelector('a').getAttribute('href').includes('profile%3Alu-profile'));assert.equal(host.querySelectorAll('.reader-author-name')[1].textContent,'Alice Smith');assert.match(host.textContent,/Wuhan University/);cleanup();f.ui.stop();
});
test('author edit displays the signed photo without exposing an empty preview control',async()=>{
 const f=fixture(),d=f.document;
 f.rows.push({id:'lu-profile',user_id:uid,identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,photo_path:uid+'/lu.jpg'});
 const requested=[];
 f.context.cachedAuthorPhotos=async(_db,_owner,paths,options)=>{
  requested.push(options?.variant||'thumbnail');
  return new Map(paths.map(path=>[path,options?.variant==='original'?'https://example.edu/full.jpg':'https://example.edu/lu.jpg']));
 };
 await f.ui.renderDetail('orcid:'+orcid);
 d.querySelector('#author-edit').onclick();
 await new Promise(resolve=>setImmediate(resolve));
 const preview=d.querySelector('#author-edit-photo-preview');
 assert.equal(preview.hidden,false);
 assert.equal(preview.nextElementSibling.hidden,true);
 assert.equal(preview.querySelector('img').getAttribute('src'),'https://example.edu/lu.jpg');
 assert(requested.length>0&&requested.every(kind=>kind==='thumbnail'));
 await preview.onclick();
 assert.equal(requested.at(-1),'original');
 assert.equal(d.querySelector('[data-avatar-original] img').getAttribute('src'),'https://example.edu/full.jpg');
 preview.querySelector('img').onerror();
 assert.equal(preview.hidden,false);
 assert.equal(preview.querySelector('img'),null);
 assert.equal(preview.querySelector('[data-author-photo]').textContent,'JL');
 const empty=fixture();await empty.ui.renderDetail('orcid:'+orcid);
 empty.document.querySelector('#author-edit').onclick();
 const missing=empty.document.querySelector('#author-edit-photo-preview');
 assert.equal(missing.hidden,true);assert.equal(missing.hasAttribute('disabled'),false);assert.equal(missing.querySelector('img'),null);
 assert.equal(missing.nextElementSibling.textContent,'JL');assert.equal(missing.nextElementSibling.hidden,false);assert.equal(missing.nextElementSibling.matches('button,a'),false);
});
test('author details link all papers, allow editable names and email, and request research keywords for the selected author',async()=>{
 const f=fixture(),key='orcid:'+orcid,snapshot=structuredClone(f.state.papers);await f.ui.renderDetail(key);const d=f.document;
 assert.equal(d.querySelectorAll('.author-paper').length,2);assert.equal(d.querySelector('.author-paper-authors').textContent,'Jun-an Lu; Alice Smith');assert.equal(d.querySelectorAll('.author-paper-authors').length,2);assert(d.querySelector('.author-detail-grid>.author-papers'));assert(d.querySelector('.author-information'));assert(!d.querySelector('#author-photo-auto'));assert(d.querySelector('#author-refresh-metrics'));d.querySelector('#author-edit').onclick();assert(d.querySelector('#author-photo-manual'));const photoMenu=d.querySelector('.author-photo-menu');assert(photoMenu);assert(!photoMenu.hasAttribute('open'));assert.equal(photoMenu.querySelector('summary').textContent,'照片设置');assert.equal(photoMenu.querySelectorAll('button').length,3);
 await d.querySelector('#author-keywords').onclick({currentTarget:d.querySelector('#author-keywords')});assert.equal(f.calls[0].action,'author_keywords');assert.equal(f.calls[0].body.author_key,key);assert.match(f.routes.at(-1),/^author\/profile/);
 await f.ui.renderDetail('profile:saved');assert.equal(d.querySelectorAll('.author-keywords .badge').length,10);
 d.querySelector('#author-edit').onclick();const form=d.querySelector('#author-edit-form');form.querySelector('[name=email]').value='new@example.edu';form.querySelector('[name=last_name]').value='Lu';form.querySelector('[name=aliases]').value='Jun-an Lu\n陆君安\nLu Jun-An';
 await form.onsubmit({preventDefault(){},currentTarget:form});assert.equal(f.calls.at(-1).action,'author_save');assert.equal(f.calls.at(-1).body.profile.email,'new@example.edu');assert(f.calls.at(-1).body.profile.aliases.includes('Lu Jun-An'));assert.deepEqual(f.state.papers,snapshot);
});
test('automatic photo lookup previews candidates with source links and does not select a photo automatically',async()=>{
 const f=fixture();await f.ui.renderDetail('orcid:'+orcid);f.document.querySelector('#author-edit').onclick();f.document.querySelector('#author-photo-auto').onclick();for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].action,'author_photo_candidates');assert.equal(f.document.querySelectorAll('.author-photo-candidates img').length,1);assert(f.document.querySelector('[data-author-photo-pick]'));assert.equal(f.document.querySelector('.author-photo-candidates a').getAttribute('href'),'https://example.edu/faculty/lu');
});

test('right-side indices follow both sorts, counts have no suffix, and affiliations occupy separate lines',async()=>{
 const f=fixture();await f.ui.renderList();const d=f.document;
 assert.deepEqual([...d.querySelectorAll('[data-author-index]')].map(n=>n.textContent),['A','J']);
 const sort=d.querySelector('#authors-sort');sort.value='papers';sort.onchange({target:sort});assert.deepEqual([...d.querySelectorAll('[data-author-index]')].map(n=>n.textContent),['2','1']);
 assert.equal(d.querySelector('.author-paper-count').textContent,'2');assert.equal(d.querySelectorAll('.author-card-wrapper:first-of-type .author-institution-line').length,2);
 const button=d.querySelector('[data-author-index]'),anchor=d.getElementById(button.dataset.authorIndex);let jumped=false;anchor.scrollIntoView=()=>jumped=true;button.onclick();assert(jumped);
});
test('bulk information matching requests public profiles, photos and keywords without selecting ambiguous photos',async()=>{
 const f=fixture();await f.ui.renderList();await f.document.querySelector('#authors-match-all').onclick();await f.document.querySelector('#author-match-everyone').onclick();
 assert.equal(f.calls.filter(c=>c.action==='author_match_photo').length,2);assert.equal(f.calls.filter(c=>c.action==='author_match_information').length,2);assert.equal(f.calls.filter(c=>c.action==='author_keywords').length,2);assert.equal(f.document.querySelector('#authors-match-all').textContent,' 匹配作者信息');assert(!f.calls.some(c=>c.action==='author_photo_candidates'));f.ui.stop();
});
test('bulk matching modal searches and scopes work to selected authors',async()=>{
 const f=fixture();await f.ui.renderList();f.document.querySelector('#authors-match-all').onclick();const input=f.document.querySelector('#author-match-search');input.value='Alice';input.oninput();assert.equal(f.document.querySelectorAll('[data-match-author]').length,1);f.document.querySelector('#author-match-select').onclick();await f.document.querySelector('#author-match-selected').onclick();assert.equal(f.calls.filter(c=>c.action==='author_match_information').length,1);assert(f.calls.every(c=>!c.body.author_key.includes(orcid)));f.ui.stop();
});
test('edit profile can explicitly match information without submitting the form',async()=>{
 const f=fixture();await f.ui.renderDetail('orcid:'+orcid);f.document.querySelector('#author-edit').onclick();const button=f.document.querySelector('#author-edit-match');assert.equal(button.type,'button');assert.equal(f.document.querySelectorAll('#author-edit-academic .author-academic-stats strong').length,4);await button.onclick({currentTarget:button});assert.equal(f.calls[0].action,'author_match_information');assert.equal(f.calls[0].body.automatic,false);assert(f.document.querySelector('#author-edit-form'));assert(f.document.querySelector('#author-edit-match-status').textContent.length>0);f.ui.stop();
});
test('analyzed papers queue author information without downloading portraits on the library homepage',async()=>{
 const f=fixture();
 f.context.location.hash='#/library';
 f.rows.push({id:'offscreen-profile',user_id:uid,identity_keys:['name:offscreen'],photo_path:uid+'/offscreen.jpg'});
 let portraitRequests=0;
 f.context.cachedAuthorPhotos=async(_db,_owner,paths)=>{portraitRequests+=paths.length;return new Map();};
 const count=action=>f.calls.filter(c=>c.action===action).length;
 f.ui.scheduleAutomatic();
 await new Promise(r=>setTimeout(r,1570));
 for(const action of ['author_match_information','author_match_photo','author_keywords'])assert.equal(count(action),2);
 assert(f.calls.slice(0,2).every(c=>c.action==='author_match_information'&&c.body.automatic));
 const initial=f.calls.length;
 f.ui.scheduleAutomatic();
 await new Promise(r=>setTimeout(r,1570));
 assert.equal(f.calls.length,initial);
 f.state.papers.push({id:'new',title:'New arXiv study',journal:'arXiv',status:'ready',authors:[{name:'Jun-an Lu',orcid}]});
 const event=new f.document.defaultView.CustomEvent('pa-authors-changed',{detail:{paperId:'new'}});
 f.document.dispatchEvent(event);
 await new Promise(r=>setTimeout(r,1570));
 assert.deepEqual(f.calls.slice(initial).map(c=>[c.action,c.body.author_key]),[
  ['author_match_information','profile:saved'],['author_match_photo','profile:saved'],['author_keywords','profile:saved']
 ]);
 assert.equal(portraitRequests,0);
 f.ui.stop();
});

test('cards expose an independent edit button and scoped paper search combines typo tolerance with journal filtering',async()=>{
 const f=fixture();await f.ui.renderList();const d=f.document,button=d.querySelector('[data-author-card-edit]');assert(button);assert(!button.closest('a'));
 button.onclick({preventDefault(){},stopPropagation(){}});assert(d.querySelector('#author-edit-form'));
 await f.ui.renderDetail('orcid:'+orcid);const input=d.querySelector('#author-paper-search');input.value='Reserach A';input.oninput();assert.equal(d.querySelectorAll('.author-paper').length,1);
 const journals=d.querySelector('#author-paper-journal');assert(journals);input.value='';input.oninput();journals.value='Physical Review E';journals.onchange();assert.equal(d.querySelectorAll('.author-paper').length,1);assert.match(d.querySelector('.author-paper h3').textContent,/Research A/);
});

test('bulk information updates honor saved photo misses instead of forcing another photo search',async()=>{
 const f=fixture();await f.ui.renderList();await f.document.querySelector('#authors-match-all').onclick();await f.document.querySelector('#author-match-everyone').onclick();const before=f.calls.filter(c=>c.action==='author_match_photo').length;
 await f.document.querySelector('#authors-match-all').onclick();await f.document.querySelector('#author-match-everyone').onclick();assert.equal(f.calls.filter(c=>c.action==='author_match_photo').length,before);f.ui.stop();
});

test('author details show academic homepages and sourced maximum metrics without replacing library counts',async()=>{
 const f=fixture();f.rows.push({id:'academic',user_id:uid,identity_keys:['orcid:'+orcid],first_name:'Jun-an',last_name:'Lu',orcid,scholar_url:'https://scholar.google.com/citations?user=abcd',researchgate_url:'https://www.researchgate.net/profile/Jun-An-Lu',academic_metrics:{best:{citations:{value:1234,provider:'scholar',url:'https://scholar.google.com/citations?user=abcd',checked_at:'2026-10-26T00:00:00Z'}}}});
 await f.ui.renderDetail('orcid:'+orcid);assert(f.document.querySelector('a[href*=scholar]'));assert(f.document.querySelector('a[href*=researchgate]'));assert.match(f.document.querySelector('.author-academic-stats').textContent,/1234/);assert.match(f.document.querySelector('.author-academic-stats').textContent,/2026-10-26/);assert.equal(f.document.querySelectorAll('.author-paper').length,2);
 f.document.querySelector('#author-edit').onclick();assert(f.document.querySelector('[name=scholar_url]'));assert(f.document.querySelector('[name=researchgate_url]'));f.ui.stop();
});

test('merge mode enables dragging and presents a confirmation for the chosen pair',async()=>{
 const f=fixture();await f.ui.renderList();const d=f.document;
 assert.equal(d.querySelector('.author-entry').getAttribute('draggable'),'false');
 const mode=d.querySelector('#authors-merge');mode.onclick({currentTarget:mode});
 assert.equal(mode.getAttribute('aria-pressed'),'true');
 const cards=d.querySelectorAll('.author-entry');assert.equal(cards[0].getAttribute('draggable'),'true');
 const click=element=>element.dispatchEvent(new d.defaultView.Event('click',{bubbles:true,cancelable:true}));
 click(cards[0]);assert(d.querySelector('.author-merge-source'));
 click(cards[1]);assert(d.querySelector('[data-merge-confirm]'));
 assert(!f.calls.some(call=>call.action==='author_merge'));
 d.querySelector('[data-merge-cancel]').onclick();assert(!d.querySelector('[data-merge-confirm]'));
});

test('the maintenance scheduler stays quiet before reset and the manual match button still works', async () => {
  const f=fixture({now:AUTOMATIC_AUTHOR_RESUME_AT-1000});
  let queued=0;
  f.context.setTimeout=(...args)=>{queued++;return setTimeout(...args);};
  f.ui.scheduleAutomatic();
  f.document.dispatchEvent(new f.document.defaultView.CustomEvent('pa-authors-changed',{detail:{paperId:'b'}}));
  assert.equal(queued,0);
  assert.equal(f.calls.length,0);
  await f.ui.renderDetail('orcid:'+orcid);
  f.document.querySelector('#author-edit').onclick();
  const button=f.document.querySelector('#author-edit-match');
  await button.onclick({currentTarget:button});
  assert.deepEqual(f.calls.map(call=>[call.action,call.body.automatic??false]),[
    ['author_match_information',false],['author_keywords',false],['author_match_photo',false]
  ]);
  assert(f.calls.slice(1).every(call=>call.body.fill_missing_only===true));
  f.ui.stop();
});
