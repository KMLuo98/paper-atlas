import {libraryFiles} from '../src/device-library.js';
import {publisherKey} from '../src/paper-publisher.js';
import {duplicatePaperGroups} from '../src/paper-duplicates.js';
import {mountMobileRail} from '../src/mobile-rail.js';
import {bindDOIMatch} from '../src/doi-editor.js';
import {normalizeDOI} from '../supabase/functions/_shared/publication.js';
import {createReaderExchange} from '../src/reader-exchange.js';
import {annotationStore} from '../src/pdf-annotation-store.js';
import {referencesMarkup,openReferencesEditor,mountPaperSupplements} from '../src/paper-extras.js';
import {cachedNetwork,cachedCollaborationGroups} from '../src/network-cache.js';
import {openKeywordEditor} from '../src/keyword-editor.js';
import {sortPapers} from "../src/paper-sort.js";
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import {parseHTML} from 'linkedom';import * as core from '../src/core.js';import {filterMarkup,bindFilters,filterPapers} from '../src/filters.js';import {collaborationGroups} from '../supabase/functions/_shared/collaboration.js';import {renderSummary} from '../src/summary.js';import {passwordError} from '../supabase/functions/_shared/password.js';
const strip=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replaceAll('export function','function');
const pairs=Array.from({length:10},(_,i)=>({zh:'关键词'+i,en:'keyword '+i,kind:i===0?'domain':'topic',importance:100-i}));
const people=[{name:'Alice',institution:'Example University'},{name:'Bob'},{name:'Carol'}];
const papers=[{id:'one',title:'First network paper',journal:'PRE',published_at:'2020-05-01',authors:people.slice(0,2),keyword_pairs:pairs,status:'ready',citation_count:12,file_path:'owner/one.pdf'},{id:'two',title:'Second synchronization paper',journal:'Nature Communications',published_at:'2022-06-01',authors:people,keyword_pairs:pairs,status:'ready',references:[{title:'First network paper'}]},{id:'three',title:'Unpublished Chinese 中文稿件',publication_status:'unpublished',authors:[people[0]],keyword_pairs:pairs,status:'ready'}];
function fixture(width=1280){const highlights=[];const {document,window}=parseHTML('<html><body><div id="app"></div><div id="toast"></div></body></html>'),store=new Map();const storage={getItem:key=>store.get(key)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 window.matchMedia=query=>({matches:query.includes('min-width:851px')?width>=851:width<=700,addEventListener(){},removeEventListener(){}});window.HTMLElement.prototype.focus=()=>{};
 const context={...core,publisherKey,duplicatePaperGroups,mountMobileRail,publisherIcons:JSON.parse(fs.readFileSync(new URL('../src/publisher-icons.json',import.meta.url),'utf8')),normalizeDOI,bindDOIMatch,document,window,location:{hash:'#/library',pathname:'/paper-atlas/'},localStorage:storage,sessionStorage:storage,getLanguage:()=> 'zh',installI18n(){},createIcons(){},createAuthorDirectory:()=>({renderList(){},renderDetail(){}}),createChatUI:()=>({paint(){},reset(){},toggle(){},mount(){},updateModelLabels(){}}),createLibraryActions:()=>({uploadDialog(){},analyzePaper(){},batchAnalyze(){}}),configured:true,rememberSession(){},cloudConfig:{url:'https://example.supabase.co',key:'public'},db:{auth:{}},api:async()=>({}),updatePaper(){},deviceLibrary:()=>({readSnapshot:async()=>undefined,sync:async()=>({revision:'0',papers:[],authors:[],profile:{username:'Owner'}}),file:async()=>new Blob(['%PDF'],{type:'application/pdf'})}),createDeviceFilesPanel:()=>({mount(){},sync(){}}),installOfflineLibrary(){},libraryChanged(){},structuredClone,mountResponsivePDF:container=>{container.dataset.pdfMounted='yes';return()=>{};},openKeywordEditor,sortPapers,renderSummary,filterMarkup,bindFilters,filterPapers,collaborationGroups,cachedNetwork,cachedCollaborationGroups,passwordError,highlights,drawNetwork:(_svg,_data,{onSelectionChange})=>({destroy(){},reset(){},toggleLabels(){},highlight(id){highlights.push(id);onSelectionChange?.(id);return id;}}),mergePaperPDFs(){},setTimeout,clearTimeout,URL,crypto,console,innerWidth:width,innerHeight:900};
 const icons=fs.readFileSync(new URL('../src/main.js',import.meta.url),'utf8').match(/import \{ ([^\n]+) \} from 'lucide'/)[1].split(',').map(s=>s.trim());icons.forEach(n=>context[n]=null);
 context.loadNetworkPhotos=async()=>new Map();context.createReaderExchange=createReaderExchange;context.annotationStore=annotationStore;context.referencesMarkup=referencesMarkup;context.openReferencesEditor=openReferencesEditor;context.mountPaperSupplements=mountPaperSupplements;context.ensureStorageSpace=async()=>{};context.installHelpTooltips=()=>{};context.mountAdaptiveToolbars=()=>{};context.e=core.escapeHTML;context.createIcons=()=>{};context.history={state:null,pushState(state,_,hash){this.state=state;context.location.hash=hash;},replaceState(state,_,hash){this.state=state;if(hash)context.location.hash=hash;}};vm.createContext(context);vm.runInContext(strip('../src/reader-layout.js'),context);vm.runInContext(strip('../src/workspace-history.js'),context);vm.runInContext(strip('../src/appearance.js'),context);vm.runInContext(strip('../src/settings-view.js'),context);vm.runInContext(strip('../src/profile.js'),context);vm.runInContext(strip('../src/literature-search.js'),context);vm.runInContext(strip('../src/network-page.js').replace("const l=(zh,en)=>getLanguage()==='en'?en:zh;",''),context);context.l=(zh,en)=>zh;
 let source=strip('../src/main.js').replace(/^const libraryIntro=createLibraryIntro.*\r?\ninit\(\).*$/m,'');vm.runInContext(source+`\nthis.qa={state,render,renderLibrary,renderNetwork,renderReader,renderLiteratureSearch,updateVipStatus};`,context);context.qa.state.user={id:'owner',email:'owner@example.com'};context.qa.state.profile={username:'Owner'};context.qa.state.papers=structuredClone(papers);return {document,window,context,qa:context.qa};
}
test('successful login opens the study before dismissing its loading animation', async () => {
 const {context,document,qa}=fixture();
 const phases=[];
 context.location.hash='#/login';
 qa.state.user=null;
 context.FormData=class {
  get(key){return {identity:'qa@example.test',password:'synthetic-password'}[key];}
  has(key){return key==='remember';}
 };
 context.db.auth.signInWithPassword=async()=>({data:{session:{user:{id:'owner'}}}});
 context.db.from=()=>({select(){return this;},eq(){return this;},async single(){return {data:{username:'Owner'}};}});
 context.createLibraryIntro=(_,mode)=>{
  assert.equal(mode,'login');
  return {ready(){phases.push('ready');},destroy(){phases.push('destroy');}};
 };
 await qa.render();
 const form=document.querySelector('#auth-form');
 await form.onsubmit({preventDefault(){},currentTarget:form});
 assert(document.querySelector('.library-section'));
 assert.deepEqual(phases,['ready','destroy']);
});

test('home page renders six keywords, canonical multi-journal filters, citation counts and separate card dates',()=>{
 const f=fixture();f.qa.renderLibrary();const d=f.document;assert(d.querySelector('#ai-assistant'));assert(!d.querySelector('.sidebar [data-nav=api]'));assert(!d.querySelector('.sidebar [data-nav=settings]'));assert(d.querySelector('[data-nav=chat]'));assert(d.querySelector('[data-nav=literature-search]'));assert.equal(d.querySelector('tbody tr .keywords').querySelectorAll('.keyword-chip').length,10);assert.equal(d.querySelector('tbody tr .keywords').querySelectorAll(':scope > .keyword-chip').length,6);assert.match(d.querySelector('tbody tr .paper-authors').textContent,/12/);
 const checks=[...d.querySelectorAll('[data-journal]')];assert.deepEqual(checks.map(c=>c.value),['Nature Communications','Physical Review E']);checks[0].checked=true;checks[0].onchange();assert.equal(d.querySelectorAll('tbody tr').length,1);checks[1].checked=true;checks[1].onchange();assert.equal(d.querySelectorAll('tbody tr').length,3);
 const low=d.querySelector('[data-year-low]');low.value='2021';low.oninput({target:low});assert.equal(d.querySelectorAll('tbody tr').length,1);d.querySelector('[data-year-reset]').onclick();d.querySelector('#grid-view').onclick();assert(d.querySelector('.card-publication>small'));assert(!d.querySelector('.card-foot').textContent.includes('未分类'));assert(d.querySelector('.card-foot .favorite'));assert(d.querySelector('.paper-card .card-publisher-icon'));assert(!d.querySelector('.sidebar').textContent.includes('COLLECTIONS'));
});
test('library search waits for submit and journal controls track all, none and partial selections',()=>{
 const f=fixture();f.qa.renderLibrary();const d=f.document;
 const form=d.querySelector('.library-search'),input=form.querySelector('#search');
 assert(form.querySelector('#ai-search'));
 input.value='no-matching-paper';input.dispatchEvent(new f.window.Event('input',{bubbles:true}));
 assert.equal(d.querySelectorAll('tbody tr').length,3);
 form.onsubmit({preventDefault(){}});assert.equal(d.querySelectorAll('tbody tr').length,0);
 input.value='';form.onsubmit({preventDefault(){}});
 const all=d.querySelector('[data-journal-all]'),checks=[...d.querySelectorAll('[data-journal]')];
 all.checked=false;all.onchange();assert(checks.every(check=>!check.checked));assert.equal(d.querySelectorAll('tbody tr').length,0);
 all.checked=true;all.onchange();assert(checks.every(check=>check.checked));assert.equal(d.querySelectorAll('tbody tr').length,3);
 checks[0].checked=false;checks[0].onchange();assert.equal(all.checked,false);assert.equal(d.querySelectorAll('tbody tr').length,1);
});
test('glass highlight moves between rows and the view picker stays mounted when switching',()=>{
 const f=fixture();f.qa.renderLibrary();const d=f.document;
 d.documentElement.dataset.appearance='glass';
 const results=d.querySelector('#paper-results'),table=d.querySelector('.table-scroll'),rows=d.querySelectorAll('tbody tr');
 const rect=(top,height)=>({top,left:0,right:500,width:500,height});
 results.getBoundingClientRect=table.getBoundingClientRect=()=>rect(0,300);
 rows[0].getBoundingClientRect=()=>rect(50,80);rows[1].getBoundingClientRect=()=>rect(130,100);
 const move=target=>{const event=new f.window.Event('pointermove',{bubbles:true});Object.assign(event,{pointerType:'mouse',clientX:25,clientY:60});target.dispatchEvent(event);};
 move(rows[0]);const highlight=results.querySelector('.paper-glass-highlight');
 assert(highlight.classList.contains('visible'));assert.match(highlight.style.transform,/,50px,/);
 move(rows[1]);assert.equal(results.querySelector('.paper-glass-highlight'),highlight);assert.match(highlight.style.transform,/,130px,/);
 const sidebar=d.querySelector('.sidebar'),nav=sidebar.querySelectorAll('.nav-link');
 sidebar.getBoundingClientRect=()=>rect(0,300);
 nav[0].getBoundingClientRect=()=>rect(20,40);nav[1].getBoundingClientRect=()=>rect(60,40);
 move(nav[0]);const sidebarHighlight=sidebar.querySelector('.sidebar-glass-highlight');
 assert(!highlight.classList.contains('visible'));assert(sidebarHighlight.classList.contains('visible'));
 move(nav[1]);assert.match(sidebarHighlight.style.transform,/,60px,/);
 const picker=d.querySelector('#grid-view');picker.onclick();
 assert.equal(d.querySelector('#grid-view'),picker);assert.equal(picker.getAttribute('aria-pressed'),'true');assert(d.querySelector('.paper-card'));
});
test('phone keyword rendering shows two plus remaining keywords in the expandable list',()=>{
 const f=fixture(390);f.qa.renderLibrary();const keywords=f.document.querySelector('tbody tr .keywords');assert.equal(keywords.querySelectorAll(':scope > .keyword-chip').length,2);assert.equal(keywords.querySelector('summary').textContent,'+8');
 const d=f.document;assert(d.querySelector('.mobile-paper-sort #sort'));assert(d.querySelector('.mobile-paper-sort #sort-direction'));
 const toggle=d.querySelector('.mobile-sidebar-toggle'),scrim=d.querySelector('.mobile-sidebar-scrim');
 toggle.onclick();assert(d.querySelector('.shell').classList.contains('sidebar-open'));assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.equal(scrim.hidden,false);
 scrim.onclick();assert(!d.querySelector('.shell').classList.contains('sidebar-open'));assert.equal(scrim.hidden,true);
});

test('reader keyword action saves added terms and refreshes badges without remounting the PDF',async()=>{
 const f=fixture();await f.qa.renderReader('one',0);const d=f.document,pdf=d.querySelector('#pdf-content');let saved;
 f.context.updatePaper=async(id,patch)=>{saved={id,patch};return patch;};d.querySelector('#edit-keywords').onclick();d.querySelector('#keyword-add').onclick();const row=d.querySelector('[data-keyword-row]:last-child');row.querySelector('[name=zh]').value='新增研究词';row.querySelector('[name=en]').value='new research term';await d.querySelector('#keyword-editor-form').onsubmit({preventDefault(){}});assert.equal(saved.id,'one');assert.equal(saved.patch.keyword_pairs.length,11);assert.match(d.querySelector('[data-research-keywords]').textContent,/新增研究词/);assert.equal(d.querySelector('#pdf-content'),pdf);
});
test('sidebar and paper details remember their layout and the immersive toggle keeps the PDF mounted',async()=>{
 const {document,context,qa}=fixture();
 qa.renderLibrary();
 const sidebar=document.querySelector('.sidebar');
 const workspaceToggle=document.querySelector('.workspace-sidebar-toggle');
 workspaceToggle.onclick();
 assert.equal(workspaceToggle.getAttribute('aria-expanded'),'false');
 assert.equal(document.querySelector('.sidebar'),sidebar);
 assert.equal(context.localStorage.getItem('pa-sidebar'),'collapsed');
 await qa.renderReader('one',0);
 assert.equal(document.querySelector('.workspace-sidebar-toggle').getAttribute('aria-expanded'),'false');
 const reader=document.querySelector('.reader-shell'),info=reader.querySelector('.reader-info'),pdf=reader.querySelector('#pdf-content');
 const divider=reader.querySelector('.reader-divider'),details=reader.querySelector('.reader-info-toggle'),immersive=reader.querySelector('.reader-immersive-toggle');
 divider.onkeydown({key:'ArrowLeft',preventDefault(){}});
 details.onclick();
 assert.equal(details.getAttribute('aria-expanded'),'false');
 assert(info.hasAttribute('inert'));
 immersive.onclick();
 assert(reader.hasAttribute('data-immersive'));
 assert.equal(immersive.getAttribute('aria-pressed'),'true');
 assert.equal(reader.querySelector('#pdf-content'),pdf);
 immersive.onclick();
 assert(!reader.hasAttribute('data-immersive'));
 assert(reader.hasAttribute('data-info-collapsed'));
 details.onclick();
 assert.equal(details.getAttribute('aria-expanded'),'true');
 assert(!info.hasAttribute('inert'));
 assert.equal(divider.getAttribute('aria-valuenow'),'68');
 assert.equal(context.localStorage.getItem('pa-reader-ratio'),'68');
});

test('reader includes continuous viewer and accessible split control; profile contains integrations and password fields',async()=>{
 const f=fixture();await f.qa.renderReader('one',0);assert(f.document.querySelector('.reader-divider[role=separator]'));assert.equal(f.document.querySelector('.reader-divider').getAttribute('aria-valuenow'),'70');assert.equal(f.document.querySelector('#pdf-content').dataset.pdfMounted,'yes');f.context.location.hash='#/profile';await f.qa.render();assert(f.document.querySelector('[data-profile-nav=api]'));assert(f.document.querySelector('[data-profile-nav=settings]'));assert(!f.document.querySelector('#password-form'));assert(!f.document.querySelector('#profile-form'));f.document.querySelector('#open-profile-details').onclick();assert(f.document.querySelector('.dialog #profile-form'));f.document.querySelector('#close-dialog').onclick();f.document.querySelector('#open-password').onclick();const fields=f.document.querySelectorAll('.dialog #password-form input');assert.equal(fields.length,3);assert.equal(fields[0].getAttribute('autocomplete'),'current-password');assert.equal(fields[1].getAttribute('autocomplete'),'new-password');f.document.querySelector('#close-dialog').onclick();
 const glass=f.document.querySelector('[data-appearance-choice=glass]');
 glass.onclick();assert.equal(f.document.documentElement.dataset.appearance,'glass');assert.equal(f.context.localStorage.getItem('pa-appearance'),'glass');assert.equal(glass.getAttribute('aria-pressed'),'true');
 const slider=f.document.querySelector('#glass-transparency');
 assert(!f.document.querySelector('.glass-settings').hidden);assert(!f.document.querySelector('.glass-preview'));
 slider.value='42';slider.oninput();
 assert(Math.abs(Number(f.document.documentElement.style.getPropertyValue('--glass-alpha'))-.58)<.0001);
 assert.equal(f.context.localStorage.getItem('pa-glass-transparency'),'42');
 assert.equal(f.document.querySelector('.glass-settings output').textContent,'42%');
 assert.equal(slider.getAttribute('min'),'0');assert.equal(slider.getAttribute('max'),'100');
 slider.value='100';slider.oninput();assert.equal(f.document.documentElement.style.getPropertyValue('--glass-alpha'),'0');
 slider.value='0';slider.oninput();assert.equal(f.document.documentElement.style.getPropertyValue('--glass-alpha'),'1');
 await f.qa.render();assert.equal(f.document.querySelector('[data-appearance-choice=glass]').getAttribute('aria-pressed'),'true');
 f.document.querySelector('[data-appearance-choice=classic]').onclick();assert.equal(f.document.documentElement.dataset.appearance,'classic');
});
test('network selection supports search, journal/year filtering and persistent checkbox choices',()=>{
 const f=fixture();f.qa.renderNetwork('citations');f.document.querySelector('#choose-scope').onclick();const d=f.document,input=d.querySelector('#scope-query');input.value='First';input.oninput({target:input});assert.equal(d.querySelectorAll('[data-scope-id]').length,1);d.querySelector('#scope-none').onclick();input.value='';input.oninput({target:input});assert.equal(d.querySelector('[data-scope-id=one]').hasAttribute('checked'),false);assert(d.querySelector('[data-filters=scope] [data-year-low]'));d.querySelector('#apply-scope').onclick();assert.equal(f.qa.state.scope.length,2);
});
test('author rankings use group size and relationship facts include journal and date with a compact help tooltip',()=>{
 const f=fixture();f.qa.renderNetwork('authors');const d=f.document;assert(d.querySelector('.authors-layout'));assert.equal(d.querySelector('.rank-count').textContent.trim(),'2 次');assert(d.querySelector('#group-size'));d.querySelector('[data-relation]').onclick();assert(d.querySelector('[role=tooltip]'));assert.match(d.querySelector('.dialog .notice').textContent,/Physical Review E/);assert.match(d.querySelector('.dialog .notice').textContent,/2020-05-01/);assert(!d.querySelector('.dialog').textContent.includes('搜索公开学术资料，并区分'));
});
test('library search defaults to title relevance and still honors an explicit sort',()=>{
 const {document,qa}=fixture();
 qa.state.papers=[
  {...papers[0],title:'Phase Synchronization over Networks',created_at:'2020-01-01'},
  {...papers[1],summary:'Phase synchronization over networks',created_at:'2026-01-01'}
 ];
 qa.renderLibrary();
 const sort=document.querySelector('#sort'),first=()=>document.querySelector('.paper-title[data-open]').dataset.open;
 assert.equal(first(),'two');
 document.querySelector('#search').value='phase synchronization over networks';
 document.querySelector('.library-search').onsubmit({preventDefault(){}});
 assert.equal(first(),'one');
 assert.equal(sort.value,'relevance');
 assert(document.querySelector('#sort-direction').disabled);
 sort.querySelector('[value=recent]').selected=true;
 sort.onchange({target:sort});
 assert.equal(first(),'two');
 assert(!document.querySelector('#sort-direction').disabled);
});

test('desktop filters share the search toolbar and both handles drag on a single track',()=>{
 const f=fixture();f.qa.renderLibrary();const d=f.document;assert(d.querySelector('.library-controls [data-filters=library]'));assert.equal(d.querySelectorAll('[data-filters=library] .range-track').length,1);const track=d.querySelector('.dual-range'),low=d.querySelector('[data-year-low]'),high=d.querySelector('[data-year-high]');track.getBoundingClientRect=()=>({left:0,width:100});
 track.onpointerdown({target:high,clientX:50,pointerId:1,preventDefault(){}});track.onpointerup();assert.deepEqual(Array.from(f.qa.state.years),[2020,2021]);track.onpointerdown({target:low,clientX:90,pointerId:2,preventDefault(){}});track.onpointerup();assert.deepEqual(Array.from(f.qa.state.years),[2021,2021]);track.onpointerdown({target:high,clientX:20,pointerId:3,preventDefault(){}});track.onpointerup();assert.deepEqual(Array.from(f.qa.state.years),[2020,2021]);assert.equal(low.getAttribute('aria-valuemax'),'2021');d.querySelector('[data-year-reset]').onclick();assert.equal(f.qa.state.years,null);
});
test('cooperation counts open all shared-paper links and author clicks locate a graph node',()=>{
 const f=fixture();f.qa.renderNetwork('authors');const d=f.document;assert(!d.querySelector('.page-head .subtitle'));const author=d.querySelector('[data-author-info]');author.onclick();assert.equal(f.context.highlights[0],author.dataset.authorInfo);const count=d.querySelector('[data-cooperation]');assert.equal(count.tagName,'BUTTON');count.onclick();assert(d.querySelector('.collaboration-dialog #close-dialog'));const links=d.querySelectorAll('[data-shared-paper]');assert.equal(links.length,2);assert.match(links[0].getAttribute('href'),/^#\/paper\//);links[0].onclick({preventDefault(){}});assert(/^#?\/paper\//.test(f.context.location.hash));assert(!d.querySelector('.dialog-backdrop'));
});
test('citation-count explanation appears only in the ranking help tooltip',()=>{
 const f=fixture();f.qa.renderNetwork('citations');const d=f.document;assert(!d.querySelector('.page-head .subtitle'));assert.match(d.querySelector('.ranking-title [role=tooltip]').textContent,/Crossref/);assert(!d.querySelector('.network-side>.form-hint'));
});

test('citation rankings highlight on first click and open only when the selected paper is clicked again',()=>{
 const f=fixture();f.qa.renderNetwork('citations');const d=f.document,initial=f.context.location.hash;
 d.querySelector('[data-paper=one]').onclick();assert.equal(f.context.location.hash,initial);assert.equal(f.context.highlights.at(-1),'one');assert.equal(d.querySelector('[data-paper=one]').getAttribute('aria-pressed'),'true');assert(d.querySelector('.incoming-key')&&d.querySelector('.outgoing-key'));
 d.querySelector('[data-paper=two]').onclick();assert.equal(f.context.location.hash,initial);assert.equal(f.context.highlights.at(-1),'two');assert.equal(d.querySelector('[data-paper=one]').getAttribute('aria-pressed'),'false');
 d.querySelector('[data-citation-tab=local]').onclick();assert.equal(d.querySelector('[data-paper=two]').getAttribute('aria-pressed'),'true');d.querySelector('[data-paper=two]').onclick();assert.match(f.context.location.hash,/paper\/two$/);
});
test('literature search renders escaped results and paginates in place instead of opening a new tab',async()=>{
 const f=fixture(),calls=[];f.context.api=async(action,payload)=>{calls.push({action,payload});return {engine:'crossref',query:payload.query,source:'Crossref',offset:payload.offset,page_size:10,total:12,promoted_doi:'10.1234/paper',has_more:payload.offset===0,results:[{title:'<img src=x onerror=bad()> Paper',url:'https://doi.org/10.1234/paper',authors:['Alice'],journal:'Physical Review E',date:'2020-01-01',citation_count:3,source:'Crossref',arxiv_url:'https://arxiv.org/abs/2401.12345'}]};};f.window.open=()=>{throw Error('must not open a window');};f.qa.renderLiteratureSearch();const d=f.document,input=d.querySelector('[name=query]');input.value='networks';input.oninput();await d.querySelector('#literature-search-form').onsubmit({preventDefault(){}});assert.equal(calls[0].action,'literature_search');assert.equal(d.querySelectorAll('.literature-result').length,1);assert.equal(d.querySelector('.arxiv-search-badge').getAttribute('href'),'https://arxiv.org/abs/2401.12345');assert.match(d.querySelector('.literature-result h2').textContent,/<img/);assert.equal(d.querySelectorAll('.literature-result img').length,0);d.querySelector('[data-search-page=next]').click();await new Promise(r=>setImmediate(r));assert.equal(calls[1].payload.offset,10);assert.equal(calls[1].payload.promoted_doi,'10.1234/paper');assert(d.querySelector('[data-search-original=google]').href.includes('networks'));
});

test('SM badge follows citation count in both library views and references precede the AI summary',async()=>{
 const f=fixture(),p=f.qa.state.papers[0];p.supplementary_files=[{name:'Supplement.pdf',path:'owner/sm-example.pdf'}];p.references=[{title:'Referenced paper',doi:'10.1234/example'}];f.qa.renderLibrary();assert(f.document.querySelector('.citation-badge+.sm-badge'));f.document.querySelector('#grid-view').onclick();assert(f.document.querySelector('.paper-card .citation-badge+.sm-badge'));
 await f.qa.renderReader(p.id,0);const info=f.document.querySelector('.reader-info');assert(info.querySelector('[data-sm-add]'));assert(info.querySelector('[data-sm-file]'));assert.equal(info.querySelector('[data-paper-references]'),null);assert(info.querySelector('#edit-references'));assert.match(info.querySelector('[data-references-count]').textContent,/1/);assert(!info.textContent.includes('Referenced paper'));
});
test('paper editor exposes the DOI match button and previews returned metadata before saving',async()=>{
 const f=fixture(),paper=f.qa.state.papers[0],calls=[];f.context.api=async(action,body)=>{calls.push({action,body});return {metadata:{title:'Metadata preview',doi:'10.1234/example',journal:'Physical Review E'}};};await f.qa.renderReader(paper.id,0);f.document.querySelector('#edit-paper').onclick();const form=f.document.querySelector('#edit-form'),input=form.querySelector('[name=doi]'),button=form.querySelector('[data-doi-match]');assert(button);assert.equal(button.parentElement,input.parentElement);input.value='10.1234/example';await button.onclick();assert.equal(calls[0].action,'lookup_doi');assert.equal(calls[0].body.paper_id,paper.id);assert.equal(form.querySelector('[name=title]').value,'Metadata preview');assert.equal(paper.title,'First network paper');
});

test('mobile rail previews one label at a time while a touch moves between buttons',async()=>{
 const f=fixture(390);f.qa.renderLibrary();const d=f.document;
 d.querySelector('.mobile-sidebar-toggle').onclick();
 const sidebar=d.querySelector('.sidebar'),buttons=sidebar.querySelectorAll('.nav-link');
 sidebar.getBoundingClientRect=()=>({left:0,right:64,top:0});
 buttons[0].getBoundingClientRect=()=>({left:6,top:40,width:50,height:40});
 buttons[1].getBoundingClientRect=()=>({left:6,top:80,width:50,height:40});
 d.elementFromPoint=()=>buttons[1];
 const fire=(type,target,y)=>{const event=new f.window.Event(type,{bubbles:true,cancelable:true});Object.assign(event,{isPrimary:true,pointerType:'touch',pointerId:1,clientY:y,button:0});target.dispatchEvent(event);};
 fire('pointerdown',buttons[0],60);
 await new Promise(resolve=>setTimeout(resolve,390));
 const tip=d.querySelector('.mobile-rail-label'),highlight=sidebar.querySelector('.mobile-rail-highlight');
 assert.equal(tip.textContent,'全部文献');assert(!tip.hidden);
 fire('pointermove',buttons[0],100);
 assert.equal(tip.textContent,'我的收藏');assert.match(highlight.style.transform,/,80px,/);
 fire('pointerup',buttons[0],100);assert(tip.hidden);
});

test('network pages open a standalone graph and place citation refresh before the new-tab action',()=>{
 const f=fixture();const d=f.document;let opened;
 f.window.open=url=>{opened=url;};
 f.qa.renderNetwork('citations');
 assert.deepEqual([...d.querySelectorAll('.network-head-actions button')].map(b=>b.id),['refresh-citations','open-network-tab']);
 assert.deepEqual([...d.querySelectorAll('[data-citation-tab]')].map(b=>b.textContent.trim()),['实际被引','库内被引']);
 d.querySelector('#open-network-tab').onclick();
 assert.equal(opened,'/paper-atlas/#/citations?view=graph');
 f.context.location.hash='#/citations?view=graph';f.qa.renderNetwork('citations');
 assert(d.querySelector('.network-fullpage svg.network'));
});

test('core author filtering counts a paper once even when it has several coauthors',()=>{
 const f=fixture(),d=f.document;
 const alice={name:'Alice Smith'},bob={name:'Bob Smith'},charlie={name:'Charlie Smith'};
 f.qa.state.papers=Array.from({length:4},(_,i)=>({id:'coauthored-'+i,title:'Collaboration '+i,authors:[alice,bob,...(i<3?[charlie]:[]),...(i===0?Array.from({length:8},(_,n)=>({name:'Guest '+n})):[])]}));
 f.qa.state.authorCoreOnly=true;
 f.qa.renderNetwork('authors');
 assert.match(d.querySelector('.network-node-count').textContent,/2 个节点 · 1 条关联/);
 assert.equal(d.querySelector('#graph-photos').getAttribute('aria-pressed'),'true');
 assert.equal(d.querySelector('#graph-core-authors').getAttribute('aria-pressed'),'true');
});

test('settings switch styles and open the device cache on a separate page', async()=>{
 const f=fixture(360);
 f.context.location.hash='#/profile';
 await f.qa.render();
 const glass=f.document.querySelector('[data-appearance-choice=glass]');
 glass.onclick();
 assert.equal(f.document.documentElement.dataset.appearance,'glass');
 assert.equal(glass.getAttribute('aria-pressed'),'true');
 const slider=f.document.querySelector('#glass-transparency');
 slider.value='65';
 slider.oninput();
 assert.equal(f.document.querySelector('.settings-range-heading output').textContent,'65%');
 assert.equal(f.document.documentElement.style.getPropertyValue('--glass-alpha'),'0.35');
 f.document.querySelector('[data-appearance-choice=classic]').onclick();
 assert(f.document.querySelector('.glass-settings').hidden);
 assert.equal(f.document.querySelector('[data-device-cache]'),null);
 await f.document.querySelector('[data-profile-nav=device-cache]').onclick();
 assert.equal(f.context.location.hash,'#/device-cache');
 assert.equal(f.document.querySelector('.settings-page h1').textContent,'设备缓存');
 f.context.libraryFiles=libraryFiles;
 f.context.local=f.context.settingsText;
 vm.runInContext(strip('../src/device-files-panel.js'),f.context);
 const data=[{file_path:'owner/a.pdf',file_size:15_000_000,supplementary_files:[{path:'owner/sm.pdf',size:1_400_000}]}];
 const device={keepsAllFiles:()=>false,cachedFilePaths:async()=>new Set(['owner/a.pdf'])};
 const panel=f.context.createDeviceFilesPanel({owner:()=> 'owner',papers:()=>data,deviceFor:()=>device,icon:()=>''});
 const root=f.document.querySelector('[data-device-cache]');
 panel.mount(root);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(root.querySelector('[data-cache-count]').textContent,'已缓存 1/2 个文件');
 assert.doesNotMatch(root.textContent,/剩余约|MB/);
 assert(root.querySelector('[data-cache-import]'));
 assert(root.querySelector('[data-cache-toggle]'));
});

test('traffic statistics open from personal settings with a return control', async()=>{
 const f=fixture();
 f.context.escape=core.escapeHTML;
 vm.runInContext(strip('../src/traffic-usage.js'), f.context);
 f.context.location.hash='#/profile';
 await f.qa.render();
 assert.equal(f.document.querySelector('.sidebar [data-nav=traffic]'),null);
 const entry=f.document.querySelector('[data-profile-nav=traffic]');
 assert.match(entry.textContent,/流量统计/);
 await entry.onclick();
 assert.equal(f.context.location.hash,'#/traffic');
 assert.equal(f.document.querySelector('.settings-page h1').textContent,'流量统计');
 assert(f.document.querySelector('[data-settings-back]'));
 assert.equal(f.document.querySelectorAll('[data-traffic-usage] .traffic-usage-card').length,2);
 assert(f.document.querySelector('.sidebar [data-nav=profile].active'));
});

test('cloud settings and avatar descriptions show the account’s current model provider', async()=>{
 const f=fixture();
 f.context.location.hash='#/settings';
 await f.qa.render();
 const service=f.document.querySelector('[data-model-service]');
 const code=f.document.querySelector('[data-model-settings]');
 assert(code.parentElement.hidden);
 assert.doesNotMatch(service.textContent,/DeepSeek|ChatGPT/);

 f.qa.updateVipStatus(true);
 assert.match(service.textContent,/ChatGPT/);
 assert(!code.parentElement.hidden);
 assert.match(code.textContent,/OPENAI_API_KEY=/);
 assert.doesNotMatch(code.textContent,/deepseek/i);
 assert.equal(f.document.querySelectorAll('[aria-description="VIP · ChatGPT"]').length,2);

 f.qa.updateVipStatus(false);
 assert.match(service.textContent,/DeepSeek/);
 assert.match(code.textContent,/LLM_BASE_URL=https:\/\/api\.deepseek\.com/);
 assert.equal(f.document.querySelectorAll('[data-vip-avatar]').length,0);
});
