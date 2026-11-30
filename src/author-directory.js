import {cachedAuthorPhotos,cacheUploadedAuthorPhoto,clearAuthorPhotoCache} from './author-photo-cache.js';
import {sameAuthor} from '../supabase/functions/_shared/author-identity.js';
import {authorAffiliations,recentAuthorAffiliations,countryName} from '../supabase/functions/_shared/author-affiliations.js';
import {db, api, ensureStorageSpace} from './cloud.js';
import {cachedNetwork} from './network-cache.js';
import {escapeHTML as e, journalFull, safeURL, searchPapers} from './core.js';
import {buildAuthorDirectory, filterAuthors, formattedAuthorName, publishedPaper, authorInstitutions, authorIndexValue, authorSortValue, authorEnrichmentTasks, researchPapers, searchAuthorPapers} from '../supabase/functions/_shared/author-directory.js';
import {openPhotoInput} from '../mail/src/photo-input.js';
import {getLanguage} from './i18n.js';
import './author-directory.css';
const l = (zh, en) => getLanguage() === 'en' ? en : zh;
const formats = () => [['given_family', 'First Last'], ['family_given', 'Last, First'], ['initial_family', 'F. Last']];
const sorts = () => [['name',l('姓名首字母','Name A–Z')],['papers',l('库内论文数量','Library paper count')],['public-papers',l('公开论文数','Public paper count')],['public-citations',l('公开被引数','Public citation count')],['library-citations',l('库内被引数','Library citation count')]];
function authorIndexStops(groups,limit=10) {
  const entries=[...groups];
  if(entries.length<=limit)return entries;
  const unknown=entries.at(-1)[0]==='—'?entries.pop():null;
  const count=limit-Number(!!unknown);
  const stops=Array.from({length:count},(_,i)=>entries[Math.round(i*(entries.length-1)/(count-1))]);
  if(unknown)stops.push(unknown);
  return stops;
}
export function createAuthorDirectory({state, shell, icon, modal, busy, toast, go, goBack=()=>go('author-directory'), uiIcons}) {
  let owner = '', profiles = [], photos = new Map(), loadedAt = 0, loading = null, revision = 0;
  let maintenance=null, maintenanceTimer=null, repaintTimer=null, rescan=false, paused=false, listPaint=null, pendingRequest=null;
  const newPaperIds=new Set();
  let mergeMode=false, mergeSource='', listPhotoObserver=null;
  let preferences = {view: 'cards', sort: 'name', format: 'given_family'}, query = '';
  let directoryStamp='',directoryRows=[],affiliationCache=new WeakMap();
  const ownerId = () => state.user?.id || 'demo';
  function switchOwner() {
    if (owner === ownerId()) return;
    clearAuthorPhotoCache(owner,{forget:true});stopWatchingPhotos();if(maintenance)maintenance.stopped=true;maintenance=null;paused=false;pendingRequest=null;rescan=false;newPaperIds.clear();owner = ownerId(); profiles = []; photos.clear(); loadedAt = 0; loading = null; query = '';directoryStamp='';directoryRows=[];affiliationCache=new WeakMap();
    try {preferences = {...{view: 'cards', sort: 'name', format: 'given_family'}, ...JSON.parse(localStorage.getItem('pa-author-view-' + owner) || '{}')};} catch {}
  }
  function persist() {try {localStorage.setItem('pa-author-view-' + owner, JSON.stringify(preferences));} catch {}}
  async function cachePhotoURLs(paths) {
    if(!paths.length)return;
    const id=owner;
    const urls=await cachedAuthorPhotos(db,id,paths);
    if(id===ownerId())for(const [path,url] of urls)photos.set(path,url);
  }

  async function hydratePhotos(root,nodes=[...root.querySelectorAll('[data-author-photo]')]) {
    const id=owner;
    await cachePhotoURLs(nodes.map(node=>node.dataset.authorPhoto).filter(Boolean));
    if(id!==ownerId()||!root.isConnected)return;
    for(const node of nodes){
      const url=photos.get(node.dataset.authorPhoto);
      if(!url||!node.isConnected)continue;
      const img=node.querySelector('img');
      if(!img)node.innerHTML='<img src="'+e(url)+'" alt="" loading="lazy" referrerpolicy="no-referrer">';
      else if(img.getAttribute('src')!==url){
        img.src=url;
      }
    }
    for(const preview of root.querySelectorAll('[data-author-photo-preview]'))syncPhotoPreview(preview);
  }

  function stopWatchingPhotos() {
    listPhotoObserver?.disconnect();
    listPhotoObserver=null;
  }

  function watchListPhotos(root) {
    stopWatchingPhotos();
    if (typeof IntersectionObserver !== 'function') {
      hydratePhotos(root).catch(()=>{});
      return;
    }
    const observer=new IntersectionObserver(entries=>{
      if (!root.isConnected) {observer.disconnect();return;}
      const visible=entries.filter(entry=>entry.isIntersecting).map(entry=>entry.target);
      visible.forEach(node=>observer.unobserve(node));
      if(visible.length)hydratePhotos(root,visible).catch(()=>{});
    },{rootMargin:'120px'});
    listPhotoObserver=observer;
    for (const node of root.querySelectorAll('[data-author-photo]')){
      if(node.dataset.authorPhoto&&!node.querySelector('img'))observer.observe(node);
    }
  }

  async function load(force = false) {
    switchOwner(); if (state.demo) return;
    if (!force && loadedAt) {if(Date.now()-loadedAt>300000&&!loading)load(true).then(()=>{if(document.querySelector('#authors-results'))listPaint?.();}).catch(()=>{});return;}
    if (loading) return loading;
    const id = owner;
    loading = (async () => {
      const rows = [];
      for (let start = 0; ; start += 250) {
        const r = await db.from('author_profiles').select('*').eq('user_id', id).order('id').range(start, start + 249);
        if (r.error) throw r.error; rows.push(...r.data); if (r.data.length < 250) break;
      }
      if (ownerId() !== id) return;
      profiles = rows; loadedAt = Date.now();
    })();
    try {await loading;} finally {if (owner === id) loading = null;}
  }
  const people = () => {const stamp=JSON.stringify([state.papers.map(p=>[p.id,p.updated_at,p.deleted_at,p.title,p.authors,p.published_at,p.arxiv_date,p.status,p.journal,p.summary,p.keyword_pairs]),profiles]);if(stamp!==directoryStamp){directoryRows=buildAuthorDirectory(state.papers,profiles);directoryStamp=stamp;affiliationCache=new WeakMap();}return directoryRows;};
  const nameOf = person => formattedAuthorName(person, preferences.format) || l('英文名待补充', 'English name needed');
  const routeFor = person => 'author/' + encodeURIComponent(person.key);
  function mountPaperAuthors(root,paper,isCurrent=()=>true){
    switchOwner();const id=ownerId();let stopped=false;const active=()=>!stopped&&id===ownerId()&&root?.isConnected&&isCurrent();
    const resolve=()=>{const directory=people();return (paper.authors||[]).map(value=>{const author=typeof value==='string'?{name:value}:value,candidates=directory.filter(person=>person.papers.some(p=>p.id===paper.id)&&sameAuthor(author,{name:person.english_name,aliases:person.aliases,orcid:person.orcid}));return {author,person:candidates.length===1?candidates[0]:null};});};
    const paint=()=>{if(!active())return;root.innerHTML=resolve().map(({author,person})=>{const content=`${person&&photos.has(person.photo_path)?photo(person):''}<span class="reader-author-copy"><span class="reader-author-name" data-user-content>${e(author.name||'')}</span><small data-user-content>${e(author.institution||l('机构待补充','Institution unavailable'))}${author.email?' · '+e(author.email):''}</small></span>`;return `<div class="reader-author-row">${person?`<a class="reader-author-link" href="#/${routeFor(person)}" aria-label="${e(l('查看作者详情：','View author: ')+(author.name||''))}">${content}</a>`:`<span class="reader-author-link">${content}</span>`}</div>`;}).join('')||e(l('等待解析','Awaiting analysis'));root.querySelectorAll('img').forEach(img=>img.onerror=()=>img.closest('.author-avatar')?.remove());};
    paint();load().then(async()=>{
      if(!active())return;
      paint();
      await cachePhotoURLs(resolve().map(row=>row.person?.photo_path).filter(Boolean));
      if(active())paint();
    }).catch(()=>{});
    return()=>{stopped=true;};
  }
  const initialsOf=person=>[person.first_name,person.last_name].filter(Boolean).map(n=>[...n][0]).join('').toUpperCase()||'?';
  function photo(person, large = false) {
    const url = photos.get(person.photo_path);
    return `<span class="author-avatar ${large ? 'large' : ''}" data-author-photo="${e(person.photo_path||'')}">${url ? `<img src="${e(url)}" alt="${e(nameOf(person))}" loading="lazy" referrerpolicy="no-referrer">` : e(initialsOf(person))}</span>`;
  }
  function photoPreview(person,id) {
    const hasPhoto=!!person.photo_path;
    return `<button type="button" class="author-photo-preview" id="${id}" data-author-photo-preview aria-label="${l('查看作者照片','View author photo')}" ${hasPhoto?'':'hidden'}>${person.photo_path?photo(person,true):''}</button><span class="author-avatar large author-photo-placeholder" aria-hidden="true" ${hasPhoto?'hidden':''}>${e(initialsOf(person))}</span>`;
  }
  function bindPhotoPreview(preview,getPerson) {
    preview.onclick=async()=>{
      const person=getPerson(),id=ownerId(),path=person.photo_path;
      if(!path)return;
      const dialog=modal(l('作者照片','Author photo'),'<div data-avatar-original role="status">'+l('正在加载大图…','Loading full image…')+'</div>',{wide:true});
      const result=await cachedAuthorPhotos(db,id,[path],{variant:'original'});
      if(id!==ownerId()||!dialog.el.isConnected)return;
      const target=dialog.el.querySelector('[data-avatar-original]'),url=result.get(path);
      if(url)target.innerHTML='<img class="author-photo-full" src="'+e(url)+'" alt="'+e(nameOf(person))+'">';
      else target.textContent=l('大图暂时无法读取。','The full image is currently unavailable.');
    };
    syncPhotoPreview(preview);
  }
  function syncPhotoPreview(preview) {
    const portrait=preview.querySelector('[data-author-photo]');
    const placeholder=preview.nextElementSibling;
    const hasPhoto=!!portrait?.dataset.authorPhoto;
    preview.hidden=!hasPhoto;
    placeholder.hidden=hasPhoto;
    const image=portrait?.querySelector('img');
    if(image)image.onerror=()=>{
      if(portrait.contains(image))portrait.textContent=placeholder.textContent;
    };
  }
  function academicStats(person){const best=person.academic_metrics?.best||{};return '<div class="author-academic-stats">'+[['publications',l('公开论文数','Public papers')],['citations',l('引用数','Citations')],['h_index','h-index'],['i10_index','i10-index']].map(([key,label])=>{const m=best[key],value=Number.isSafeInteger(m?.value)?m.value:'—',source=m?({scholar:'Google Scholar',researchgate:'ResearchGate',orcid:'ORCID'}[m.provider]||m.provider)+(m.method==='indexed_snippet'||m.method==='public_snapshot'?' · '+l('检索摘录','Search excerpt'):'')+' · '+(m.checked_at||'').slice(0,10):'',url=safeURL(m?.url);return '<div><span>'+label+'</span><strong>'+e(value)+'</strong>'+(url?'<a href="'+e(url)+'" target="_blank" rel="noopener" title="'+e(source)+'">'+e(source)+'</a>':'')+'</div>';}).join('')+'</div>';}
  function formatOptions(value, allowDefault = false) {return `${allowDefault ? `<option value="default" ${value === 'default' ? 'selected' : ''}>${l('跟随作者库设置', 'Use directory setting')}</option>` : ''}${formats().map(([id, label]) => `<option value="${id}" ${value === id ? 'selected' : ''}>${label}</option>`).join('')}`;}
  function institutionMarkup(person,{detail=false}={}) {
    let all=affiliationCache.get(person);if(!all){all=authorAffiliations(person);affiliationCache.set(person,all);}const rows=detail?all:all.slice(0,3),language=getLanguage();
    if(!rows.length)return e(l('未识别','Unidentified'));
    const month=date=>date?date.slice(0,7).replace('-','.'):l('日期未标注','Date unknown');
    return rows.map(row=>{const label=[row.school,countryName(row.country,language)].filter(Boolean).join(' · '),range=row.first_seen&&row.first_seen!==row.last_seen?month(row.first_seen)+' – '+month(row.last_seen):month(row.last_seen),title=row.manual?l('手动补充，未指定论文时间','Manual addition; publication date unspecified'):l('论文署名记录：','Paper affiliation records: ')+range;
      if(!detail)return `<span class="author-institution-line ${row.historical?'historical':''}" title="${e(title)}">${row.last_seen&&row.last_seen===rows[0].last_seen?`<strong>${e(row.school)}</strong>${countryName(row.country,language)?' · '+e(countryName(row.country,language)):''}`:e(label)}</span>`;
      return `<div class="author-affiliation-record ${row.historical?'historical':''}"><span class="author-institution-line">${e(label)}</span><small class="author-affiliation-dates">${row.manual?l('手动补充 · 日期未标注','Manual addition · date unknown'):e(range)}</small>${row.records.length?`<details><summary>${l('论文依据','Source papers')} (${row.records.length})</summary><ul>${row.records.map(r=>`<li><time>${e(month(r.date))}</time> · <a href="#/paper/${encodeURIComponent(r.paper_id)}" data-user-content>${e(r.title)}</a><small data-user-content>${e(r.raw)}</small></li>`).join('')}</ul></details>`:''}</div>`;
    }).join('');
  }
  function rankedAuthors(authors, search) {
    if (preferences.sort === 'library-citations') {
      const incoming = new Map();
      const graph = cachedNetwork('citations',state.papers.filter(p => !p.deleted_at),ownerId());
      for (const {target} of graph.edges) incoming.set(target,(incoming.get(target) || 0) + 1);
      authors = authors.map(person => ({...person,library_citations:person.papers.reduce((sum,paper) => sum + (incoming.get(paper.id) || 0),0)}));
    }
    return filterAuthors(authors,search,preferences.sort,preferences.format);
  }
  function cards(authors) {
    const rows=rankedAuthors(authors,query),list=preferences.view==='list',groups=new Map();
    const metric=preferences.sort==='name'?'papers':preferences.sort;
    const metricLabel=sorts().find(([id])=>id===metric)?.[1] || l('库内论文数量','Library paper count');
    const items=rows.map(person=>{const group=authorIndexValue(person,preferences.sort,preferences.format);let anchor='';if(!groups.has(group)){anchor='author-index-'+groups.size;groups.set(group,anchor);}return `<article ${anchor?`id="${anchor}"`:''} class="author-card-wrapper" data-author-card="${e(person.key)}"><a class="author-entry" draggable="${mergeMode}" href="#/${routeFor(person)}">${photo(person)}<h2 data-user-content>${e(nameOf(person))}</h2><p class="author-institution" data-user-content>${institutionMarkup(person)}</p><div class="author-paper-count"><strong aria-label="${metricLabel}" title="${metricLabel}">${authorSortValue(person,metric) ?? '—'}</strong></div></a><button type="button" class="author-card-edit" data-author-card-edit="${e(person.key)}" aria-label="${l('编辑作者信息','Edit author profile')}：${e(nameOf(person))}" title="${l('编辑信息','Edit profile')}">${icon('square-pen')}</button></article>`;}).join('');
    return `<div class="author-results-count">${rows.length} ${l('位作者','authors')}</div><div class="author-browser"><div class="author-entries ${list?'is-list':''}">${list&&rows.length?`<div class="author-list-head"><span></span><span>${l('姓名','Name')}</span><span>${l('机构','Institution')}</span><span>${metric==='papers'?l('论文数','Papers'):metricLabel}</span></div>`:''}${items||`<div class="notice">${l('没有匹配的作者。','No matching authors.')}</div>`}</div><nav class="author-index" aria-label="${l('作者索引','Author index')}">${authorIndexStops(groups).map(([label,anchor])=>`<button data-author-index="${anchor}" type="button">${e(label)}</button>`).join('')}</nav></div>`;
  }
  async function renderList(isCurrent = () => true) {
    const version = ++revision; switchOwner();mergeMode=false;mergeSource='';
    shell(l('作者库', 'Author directory'), `<div class="content"><p role="status">${l('正在读取作者资料…', 'Loading authors…')}</p></div>`);
    await load(); if (!isCurrent() || revision !== version) return;
    const authors = people();
    shell(l('作者库', 'Author directory'), `<div class="content author-directory"><div class="row page-head"><div><h1 class="page-title">${l('作者库', 'Author directory')}.</h1></div><button id="authors-refresh" data-mobile-icon aria-label="${l('刷新', 'Refresh')}">${icon('refresh-cw')} <span class="mobile-control-label">${l('刷新', 'Refresh')}</span></button><button id="authors-merge" data-mobile-icon aria-label="${l('合并作者','Merge authors')}" aria-pressed="false">${icon('users-round')} <span class="mobile-control-label">${l('合并作者','Merge authors')}</span></button><button id="authors-match-all" data-mobile-icon aria-label="${l('匹配作者信息','Match author information')}">${icon('sparkles')} <span class="mobile-control-label">${l('匹配作者信息','Match author information')}</span></button></div><div class="author-toolbar"><div class="search-wrap">${icon('search')}<input id="authors-search" type="search" placeholder="${l('搜索姓名、别名、机构或邮箱…', 'Search names, aliases, institutions or email…')}" aria-label="${l('搜索作者', 'Search authors')}" value="${e(query)}"></div><label class="author-mobile-select"><span class="mobile-control-label">${l('排序', 'Sort')}</span><span class="mobile-filter-icon" aria-hidden="true">⇅</span><select id="authors-sort" aria-label="${l('排序', 'Sort')}">${sorts().map(([id,label])=>`<option value="${id}" ${preferences.sort===id?'selected':''}>${label}</option>`).join('')}</select></label><label class="author-mobile-select"><span class="mobile-control-label">${l('姓名格式', 'Name format')}</span><span class="mobile-filter-icon" aria-hidden="true">Aa</span><select id="authors-format" aria-label="${l('姓名格式', 'Name format')}">${formatOptions(preferences.format)}</select></label><div class="view-switch"><button id="authors-cards" aria-label="${l('卡片视图', 'Card view')}" class="${preferences.view === 'cards' ? 'active' : ''}">${icon('layout-grid')}</button><button id="authors-list" aria-label="${l('列表视图', 'List view')}" class="${preferences.view === 'list' ? 'active' : ''}">${icon('list')}</button></div></div><p class="author-merge-hint" hidden>${l('把来源作者拖到要保留的作者上，也可以依次点击两条记录。','Drag the source onto the author you want to retain, or select the two records in order.')}</p><div id="authors-results">${cards(authors)}</div></div>`);
    const paint = () => {
      const root=document.querySelector('#authors-results');
      if(!root)return;
      mergeSource='';
      root.innerHTML=cards(people());
      bindIndex();bindCardActions();
      watchListPhotos(root);
    };
    listPaint=paint;bindIndex();bindCardActions();
    watchListPhotos(document.querySelector('#authors-results'));
    document.querySelector('#authors-search').oninput = event => {query = event.target.value; paint();};
    document.querySelector('#authors-sort').onchange = event => {preferences.sort = event.target.value; persist(); paint();};
    document.querySelector('#authors-format').onchange = event => {preferences.format = event.target.value; persist(); paint();};
    for (const [id, value] of [['authors-cards', 'cards'], ['authors-list', 'list']]) document.querySelector('#' + id).onclick = () => {preferences.view = value; persist(); document.querySelector('#authors-cards').classList.toggle('active', value === 'cards'); document.querySelector('#authors-list').classList.toggle('active', value === 'list'); paint();};
    document.querySelector('#authors-merge').onclick = event => {
      mergeMode=!mergeMode;mergeSource='';
      event.currentTarget.setAttribute('aria-pressed',String(mergeMode));
      const label=mergeMode?l('退出合并','Exit merge mode'):l('合并作者','Merge authors');event.currentTarget.setAttribute('aria-label',label);event.currentTarget.querySelector('.mobile-control-label').textContent=label;
      document.querySelector('.author-merge-hint').hidden=!mergeMode;
      paint();
    };
    bindCardDrag(document.querySelector('#authors-results'));
    document.querySelector('#authors-match-all').onclick = () => matchDialog();
    document.querySelector('#authors-refresh').onclick = event => busy(event.currentTarget, async () => {await load(true); await renderList(isCurrent);}); uiIcons();
  }
  function matchDialog() {
    const selected=new Set(),authors=people(),d=modal(l('匹配作者信息','Match author information'),`<input id="author-match-search" type="search" placeholder="${l('搜索姓名、机构或邮箱','Search names, institutions or email')}"><div class="row"><button id="author-match-select">${l('全选搜索结果','Select search results')}</button><span id="author-match-count"></span></div><div id="author-match-list" style="max-height:50vh;overflow:auto"></div><div class="actions"><button id="author-match-selected">${l('匹配选定作者','Match selected')}</button><button id="author-match-everyone" class="primary">${l('匹配所有作者','Match all authors')}</button></div>`,{wide:true});
    const results=()=>rankedAuthors(authors,d.el.querySelector('#author-match-search').value);
    const paint=()=>{d.el.querySelector('#author-match-count').textContent=l('已选择 ','Selected: ')+selected.size;d.el.querySelector('#author-match-selected').disabled=!selected.size;d.el.querySelector('#author-match-list').innerHTML=results().map(p=>`<label style="display:flex;gap:12px;padding:10px"><input type="checkbox" data-match-author="${e(p.key)}" ${selected.has(p.key)?'checked':''}><span data-user-content>${e(nameOf(p))}<small style="display:block">${e(p.institution)}</small></span></label>`).join('');d.el.querySelectorAll('[data-match-author]').forEach(input=>input.onchange=()=>{input.checked?selected.add(input.dataset.matchAuthor):selected.delete(input.dataset.matchAuthor);paint();});};
    d.el.querySelector('#author-match-search').oninput=paint;d.el.querySelector('#author-match-select').onclick=()=>{results().forEach(p=>selected.add(p.key));paint();};
    const run=keys=>{d.close();return startMaintenance({information:true,force:true,authorKeys:keys}).catch(error=>toast(error.message));};
    d.el.querySelector('#author-match-selected').onclick=()=>run([...selected]);d.el.querySelector('#author-match-everyone').onclick=()=>run(authors.map(p=>p.key));paint();
  }
  function mergeDialog(sourceKey,targetKey){
    const authors=people(),source=authors.find(p=>p.key===sourceKey),target=authors.find(p=>p.key===targetKey);
    if(!source||!target||source===target)return;
    const conflict=source.orcid&&target.orcid&&source.orcid!==target.orcid;
    const count=new Set([...source.papers,...target.papers].map(p=>p.id)).size;
    const d=modal(l('合并作者','Merge authors'),`<p data-user-content><strong>${e(nameOf(source))}</strong> → <strong>${e(nameOf(target))}</strong></p><p>${conflict?l('两条记录的 ORCID 不同，请核对身份。','These records have different ORCID IDs. Verify their identity.'):l('确认属于同一人后，保留右侧作者。合并后的库内论文数：','Confirm these are the same person. The author on the right is retained. Distinct library papers: ')+count}</p><div class="actions"><button data-merge-cancel>${l('取消','Cancel')}</button><button data-merge-confirm class="primary" ${conflict?'disabled':''}>${l('确认合并','Confirm merge')}</button></div>`);
    const confirm=d.el.querySelector('[data-merge-confirm]');
    d.el.querySelector('[data-merge-cancel]').onclick=()=>d.close();
    confirm.onclick=()=>busy(confirm,async()=>{
      const id=ownerId(),result=await api('author_merge',{author_key:targetKey,source_key:sourceKey});
      if(id!==ownerId())return;
      await updateProfile(result);d.close();listPaint?.();toast(l('作者已合并','Authors merged'));
    });
  }
  function bindCardDrag(root){
    let source='',target=null,frame=0,velocity=0;
    root.addEventListener('click',event=>{
      const entry=event.target.closest('.author-entry');
      if(!mergeMode||!entry)return;
      event.preventDefault();
      const card=entry.closest('[data-author-card]'),key=card.dataset.authorCard;
      root.querySelector('.author-merge-source')?.classList.remove('author-merge-source');
      if(mergeSource&&mergeSource!==key){const previous=mergeSource;mergeSource='';mergeDialog(previous,key);}
      else {mergeSource=mergeSource?'':key;card.classList.toggle('author-merge-source',!!mergeSource);}
    });
    const stop=()=>{if(frame)cancelAnimationFrame(frame);frame=0;velocity=0;target?.classList.remove('author-merge-target');target=null;source='';};
    const scroll=()=>{if(!root.isConnected||!source){stop();return;}window.scrollBy(0,velocity);frame=velocity?requestAnimationFrame(scroll):0;};
    root.addEventListener('dragstart',event=>{
      const card=event.target.closest('[data-author-card]');
      if(!mergeMode||!card||state.demo||event.target.closest('button')){event.preventDefault();return;}
      mergeSource='';root.querySelector('.author-merge-source')?.classList.remove('author-merge-source');source=card.dataset.authorCard;if(!event.dataTransfer){stop();return;}event.dataTransfer.setData('text/plain',source);event.dataTransfer.effectAllowed='move';
    });
    root.ondragover=event=>{
      if(!source)return;event.preventDefault();
      const card=event.target.closest('[data-author-card]');
      if(card!==target){target?.classList.remove('author-merge-target');target=card;target?.classList.toggle('author-merge-target',target.dataset.authorCard!==source);}
      event.dataTransfer.dropEffect=card&&card.dataset.authorCard!==source?'move':'none';
    };
    root.ondrop=event=>{if(!source)return;event.preventDefault();const key=source,destination=event.target.closest('[data-author-card]')?.dataset.authorCard;stop();if(destination&&key!==destination)mergeDialog(key,destination);};
    root.ondragend=stop;
    root.addEventListener('dragstart',()=>{
      if(!source)return;
      const track=event=>{
        const y=event.clientY,height=window.innerHeight,zone=Math.min(105,height/4);
        velocity=y<zone?-Math.ceil(22*(zone-y)/zone):y>height-zone?Math.ceil(22*(y-height+zone)/zone):0;
        if(velocity&&!frame)frame=requestAnimationFrame(scroll);
      };
      const cleanup=()=>{document.removeEventListener('dragover',track);document.removeEventListener('dragend',cleanup);document.removeEventListener('drop',cleanup);stop();};
      document.addEventListener('dragover',track);document.addEventListener('dragend',cleanup);document.addEventListener('drop',cleanup);
    });
  }
  async function updateProfile(result) {
    if (result.profile.user_id !== ownerId()) throw Error(l('账号已切换，请重试', 'Account changed; retry'));
    const index = profiles.findIndex(p => p.id === result.profile.id);
    if (index >= 0) profiles[index] = result.profile; else profiles.push(result.profile);
    const path=result.profile.photo_path;
    if(path)await cachePhotoURLs([path]).catch(()=>{});
    loadedAt = Date.now();
    return people().find(p => p.profile?.id === result.profile.id);
  }
  async function savePerson(person, extra = {}) {
    if (state.demo) throw Error(l('请登录后编辑作者资料', 'Sign in to edit authors'));
    const profile = {first_name: person.first_name, last_name: person.last_name, institution: person.institution, email: person.email, aliases: person.aliases, orcid: person.orcid, profile_url: person.profile_url,scholar_url:person.scholar_url,researchgate_url:person.researchgate_url, name_format: person.name_format, ...extra};
    const result = await api('author_save', {author_key: person.key, profile});const updated=await updateProfile(result);paused=false;scheduleAutomatic();return updated;
  }
  async function renderDetail(key, isCurrent = () => true) {
    const version = ++revision; switchOwner();
    shell(l('作者资料', 'Author profile'), `<div class="content"><p role="status">${l('正在读取作者资料…', 'Loading author…')}</p></div>`);
    await load(); if (!isCurrent() || revision !== version) return;
    let person = people().find(p => p.key === key || p.identity_keys.includes(key));
    if (!person) {shell(l('作者资料', 'Author profile'), `<div class="content"><a href="#/author-directory" data-author-back>← ${l('返回上一页', 'Back')}</a><p>${l('当前文献库中未找到这位作者。', 'This author is not in the current library.')}</p></div>`); return;}
    const currentPapers = researchPapers(person).map(p => p.id).sort(), keywordStale = person.keywords_generated_at && JSON.stringify(currentPapers) !== JSON.stringify([...person.keywords_paper_ids].sort());
    shell(l('作者资料', 'Author profile'), `<div class="content author-detail"><div class="row page-head"><div><a class="author-back" href="#/author-directory" data-author-back>← ${l('返回上一页', 'Back')}</a><h1 class="page-title" data-user-content>${e(nameOf(person))}</h1></div><button id="author-edit">${icon('square-pen')} ${l('编辑信息', 'Edit profile')}</button></div><div class="author-detail-grid"><section class="author-papers"><div class="row"><h2>${l('库内论文', 'Library papers')} <small>${person.paper_count}</small></h2></div><div class="author-paper-tools"><input id="author-paper-search" type="search" placeholder="${l('搜索这位作者的论文…', 'Search this author’s papers…')}" aria-label="${l('搜索作者论文', 'Search author papers')}"><select id="author-paper-journal" aria-label="${l('筛选期刊','Filter journals')}"><option value="">${l('全部期刊','All journals')}</option>${[...new Set(person.papers.map(p=>journalFull(p)||l('未发表 / 待确认','Unpublished / unconfirmed')))].sort((a,b)=>a.localeCompare(b,'en')).map(j=>`<option value="${e(j)}">${e(j)}</option>`).join('')}</select><select id="author-paper-filter"><option value="all">${l('全部论文', 'All papers')}</option><option value="published">${l('已发表', 'Published')}</option><option value="other">${l('预印本 / 待确认', 'Preprints / unconfirmed')}</option></select></div><div id="author-papers"></div></section><aside class="author-information"><section class="author-info-card">${photoPreview(person,'author-photo-preview')}${person.photo_source_url ? `<a class="author-photo-source" href="${e(safeURL(person.photo_source_url))}" target="_blank" rel="noopener">${l('照片来源', 'Photo source')} ↗</a>` : ''}<dl><dt>${l('姓名', 'Name')}</dt><dd data-user-content>${e(nameOf(person))}</dd><dt>${l('机构', 'Institution')}</dt><dd data-user-content>${institutionMarkup(person,{detail:true})}</dd><dt>${l('邮箱', 'Email')}</dt><dd data-user-content>${person.email ? `<a href="mailto:${e(person.email)}">${e(person.email)}</a>` : '—'}</dd><dt>ORCID</dt><dd>${person.orcid ? `<a href="https://orcid.org/${e(person.orcid)}" target="_blank" rel="noopener">${e(person.orcid)}</a>` : '—'}</dd>${person.profile_url ? `<dt>${l('主页', 'Homepage')}</dt><dd><a href="${e(safeURL(person.profile_url))}" target="_blank" rel="noopener">${l('作者主页', 'Author homepage')} ↗</a></dd>` : ''}<dt>Google Scholar</dt><dd>${person.scholar_url?`<a href="${e(safeURL(person.scholar_url))}" target="_blank" rel="noopener">Google Scholar ↗</a>`:'—'}</dd><dt>ResearchGate</dt><dd>${person.researchgate_url?`<a href="${e(safeURL(person.researchgate_url))}" target="_blank" rel="noopener">ResearchGate ↗</a>`:'—'}</dd></dl><section class="author-metrics-panel"><button type="button" class="icon ghost" id="author-refresh-metrics" title="${l('更新学术指标','Refresh academic metrics')}" aria-label="${l('更新学术指标','Refresh academic metrics')}">${icon('refresh-cw')}</button>${academicStats(person)}</section><details><summary>${l('其他姓名写法', 'Other names')} (${person.aliases.length})</summary><ul class="author-aliases" data-user-content>${person.aliases.map(n => `<li>${e(n)}</li>`).join('')}</ul></details></section><section class="author-info-card"><div class="row"><h2>${l('学者画像', 'Researcher profile')}</h2><button type="button" id="author-view-network">${l('在作者网络里查看','View in author network')}</button></div><div class="author-keywords">${person.keywords.map(k => `<span class="badge" title="${e(k.en)}" data-user-content>${e(getLanguage() === 'en' && k.en ? k.en : k.zh)}</span>`).join('') || ''}</div>${person.research_summary ? `<p class="author-research-summary" data-user-content>${e(person.research_summary)}</p>` : ''}${person.keywords_generated_at ? `<small>${l('依据 ', 'Based on ')}${person.keywords_paper_ids.length} ${l('篇库内论文（含 arXiv）', 'library papers (including arXiv)')}${keywordStale ? ' · ' + l('文献已更新，可重新生成', 'Library changed; regenerate to update') : ''}</small>` : ''}<button id="author-keywords" class="primary">${icon('sparkles')} ${person.keywords.length ? l('重新生成画像', 'Regenerate profile') : l('生成学者画像', 'Generate researcher profile')}</button></section></aside></div></div>`);
    const paperResults = () => {
      const q = document.querySelector('#author-paper-search').value.trim().toLowerCase(), mode = document.querySelector('#author-paper-filter').value;
      const journal=document.querySelector('#author-paper-journal').value;const rows = searchAuthorPapers(person.papers,q).filter(p => (mode === 'all' || (mode === 'published') === publishedPaper(p)) && (!journal||(journalFull(p)||l('未发表 / 待确认','Unpublished / unconfirmed'))===journal));
      document.querySelector('#author-papers').innerHTML = rows.map(p => `<a class="author-paper" href="#/paper/${encodeURIComponent(p.id)}"><h3 data-user-content>${e(p.title)}</h3><p class="author-paper-authors" data-user-content>${e((p.authors || []).map(a => typeof a === 'string' ? a : a.name || '').filter(Boolean).join('; ') || l('作者待确认', 'Authors unconfirmed'))}</p><p>${e(journalFull(p) || l('预印本 / 待确认', 'Preprint / unconfirmed'))} · ${e(p.published_at || p.arxiv_date || '—')} <span class="citation-badge" data-user-content title="${e(p.citation_source || 'Crossref')}">${l('被引', 'Cited by')} ${Number.isSafeInteger(p.citation_count) ? p.citation_count : '—'}</span></p>${(p.keyword_pairs || []).slice(0, 4).map(k => `<span class="badge" data-user-content>${e(getLanguage() === 'en' && k.en ? k.en : k.zh)}</span>`).join('')}</a>`).join('') || `<p class="notice">${l('没有匹配的论文。', 'No matching papers.')}</p>`;
    };
    document.querySelector('#author-paper-journal').onchange=paperResults;document.querySelector('#author-paper-search').oninput = paperResults; document.querySelector('#author-paper-filter').onchange = paperResults; paperResults();
    const detailPreview=document.querySelector('#author-photo-preview');
    document.querySelector('#author-edit').onclick = () => editPerson(person,updated=>{
      person=updated;if(detailPreview.isConnected)paintPhotoPreview(detailPreview,updated);
    });
    document.querySelector('#author-view-network').onclick=()=>{
      state.scope=null;
      state.authorCoreOnly=false;
      state.focusAuthorKey=person.key;
      go('authors');
    };
    const refreshMetrics=document.querySelector('#author-refresh-metrics');
    refreshMetrics.onclick=event=>busy(event.currentTarget,async()=>{
      const id=ownerId();
      const result=await api('author_match_information',{author_key:person.key,refresh_metrics:true});
      if(id!==ownerId())return;
      const updated=await updateProfile(result)||person;
      if(isCurrent())await renderDetail(updated.key,isCurrent);
      const status=result.information_metrics_refreshed
        ? l('已重新核对学术指标，显示各来源中可验证的最大值。','Metrics checked again. Highest verified values are shown.')
        : l('本次没有取得新的可核实指标，请查看各项数据的来源和日期。','No new verifiable metrics were available. Check the source and date shown for each value.');
      toast(status);
    });
    bindPhotoPreview(detailPreview,()=>person);
    hydratePhotos(detailPreview.parentElement).catch(()=>{});
    document.querySelector('#author-keywords').onclick = event => busy(event.currentTarget, async () => {const id = ownerId();const result = await api('author_keywords', {author_key: person.key});if(result.in_progress){toast(l('正在生成关键词，请稍候','Keywords are being generated'));return;}if (id !== ownerId()) return; const updated = await updateProfile(result);if (isCurrent()) go(routeFor(updated),{replace:location.hash.startsWith('#/author/')});toast(l('学者画像已保存', 'Researcher profile saved'));}); uiIcons();
  }
  function paintPhotoPreview(preview,person) {
    preview.innerHTML=person.photo_path?photo(person,true):'';
    preview.nextElementSibling.textContent=initialsOf(person);
    bindPhotoPreview(preview,()=>person);
  }
  function editPerson(person,onPhotoUpdated) {
    const d = modal(l('编辑作者信息', 'Edit author profile'), `<form id="author-edit-form">${photoPreview(person,'author-edit-photo-preview')}<details class="author-photo-menu"><summary>${l('照片设置', 'Photo options')}</summary><div class="author-photo-actions"><button type="button" id="author-photo-match">${l('一键匹配照片','Match photo')}</button><button type="button" id="author-photo-auto">${l('查看候选','Review candidates')}</button><button type="button" id="author-photo-manual">${l('选择照片', 'Choose photo')}</button></div></details><div class="author-edit-fields"><label>${l('名 / Given name', 'Given name')}<input name="first_name" maxlength="200" value="${e(person.first_name)}"></label><label>${l('姓 / Family name', 'Family name')}<input name="last_name" maxlength="200" value="${e(person.last_name)}"></label><label>${l('姓名格式', 'Name format')}<select name="name_format">${formatOptions(person.name_format, true)}</select></label><label>ORCID<input name="orcid" value="${e(person.orcid)}" placeholder="0000-0000-0000-0000"></label></div><label>${l('其他姓名写法（一行一个）', 'Other names (one per line)')}<textarea name="aliases" rows="5">${e(person.aliases.join('\n'))}</textarea></label><label>${l('机构', 'Institution')}<textarea name="institution" rows="2" maxlength="1500">${e(person.institution)}</textarea></label><label>${l('邮箱', 'Email')}<input name="email" type="email" value="${e(person.email)}"></label><label>${l('作者主页', 'Homepage')}<input name="profile_url" type="url" value="${e(person.profile_url)}"></label><label>Google Scholar<input name="scholar_url" type="url" value="${e(person.scholar_url||'')}" placeholder="https://scholar.google.com/citations?user=…"></label><label>ResearchGate<input name="researchgate_url" type="url" value="${e(person.researchgate_url||'')}" placeholder="https://www.researchgate.net/profile/…"></label><label>${l('学术关键词（一行一个，可填写 中文 | English）', 'Research keywords (one per line; Chinese | English)')}<textarea name="research_keywords" rows="5">${e(person.keywords.map(k => k.zh + (k.en ? ' | ' + k.en : '')).join('\n'))}</textarea></label><div class="actions"><button id="author-edit-match" type="button">${l('自动匹配信息','Match information')}</button><button class="primary" type="submit">${l('保存作者信息', 'Save profile')}</button></div></form>`, {wide: true});
    const preview=d.el.querySelector('#author-edit-photo-preview');
    bindPhotoPreview(preview,()=>person);
    hydratePhotos(d.el).catch(()=>{});
    const updatePhotoPreview=updated=>{person=updated;paintPhotoPreview(preview,person);onPhotoUpdated?.(person);listPaint?.();};
    d.el.querySelector('#author-photo-match').onclick=event=>busy(event.currentTarget,async()=>{
      const id=ownerId();
      const result=await api('author_match_photo',{author_key:person.key});
      if(id!==ownerId()||!d.el.isConnected)return;
      if(result.in_progress){toast(l('正在匹配照片，请稍候','Photo matching is in progress'));return;}
      updatePhotoPreview(await updateProfile(result)||person);
      toast(person.photo_path?l('作者照片已保存','Author photo saved'):l('没有找到可确认的照片，可查看候选或手动上传','No verified match; review candidates or upload a photo'));
    });
    d.el.querySelector('#author-photo-manual').onclick=()=>manualPhoto(person,updatePhotoPreview);
    d.el.querySelector('#author-photo-auto').onclick=()=>photoCandidates(person,updatePhotoPreview);
    const academicPanel=document.createElement('section');academicPanel.id='author-edit-academic';const paintAcademic=()=>{academicPanel.innerHTML=`<h3>${l('学术主页与指标','Academic profiles and metrics')}</h3><div>${['scholar_url','researchgate_url'].map(field=>{const url=safeURL(person[field]);return `<p>${field==='scholar_url'?'Google Scholar':'ResearchGate'}: ${url?`<a href="${e(url)}" target="_blank" rel="noopener">${l('打开主页','Open profile')} ↗</a>`:'—'}</p>`;}).join('')}</div>${academicStats(person)}<p id="author-edit-match-status" role="status"></p>`;};d.el.querySelector('.actions').before(academicPanel);paintAcademic();
    d.el.querySelector('#author-edit-match').onclick=event=>busy(event.currentTarget,async()=>{
      d.el.querySelector('#author-edit-match-status').textContent=l('正在查询免费公开来源和核对各项指标…','Searching free public sources and verifying metrics…');
      const id=ownerId();let result=await api('author_match_information',{author_key:person.key,automatic:false,refresh_metrics:true});if(id!==ownerId())return;person=await updateProfile(result)||person;if((result.information_fields||[]).some(field=>['aliases','orcid'].includes(field))){result=await api('author_match_information',{author_key:person.key,automatic:false,refresh_metrics:true});if(id!==ownerId())return;person=await updateProfile(result)||person;}
      if(!person.keywords?.length&&researchPapers(person).length){const r=await api('author_keywords',{author_key:person.key,automatic:true}).catch(()=>null);if(id!==ownerId())return;if(r?.profile)person=await updateProfile(r)||person;}if(!person.photo_path){const r=await api('author_match_photo',{author_key:person.key,automatic:true}).catch(()=>null);if(id!==ownerId())return;if(r?.profile)person=await updateProfile(r)||person;}
      updatePhotoPreview(person);const form=d.el.querySelector('form');for(const field of ['first_name','last_name','institution','email','orcid','profile_url','scholar_url','researchgate_url']){const input=form.querySelector('[name='+field+']');if(input&&!input.value)input.value=person[field]||'';}const aliases=form.querySelector('[name=aliases]');if(!aliases.value.trim())aliases.value=person.aliases.join('\n');const keywords=form.querySelector('[name=research_keywords]');if(!keywords.value.trim())keywords.value=person.keywords.map(k=>k.zh+(k.en?' | '+k.en:'')).join('\n');paintAcademic();const missing=['scholar_url','researchgate_url'].filter(f=>!person[f]).length+['publications','citations','h_index','i10_index'].filter(f=>!Number.isSafeInteger(person.academic_metrics?.best?.[f]?.value)).length;d.el.querySelector('#author-edit-match-status').textContent=missing?l('已补全可核实的空缺；仍有 ','Filled verifiable gaps; ')+missing+l(' 项学术主页或指标未取得可靠来源，保持空白。',' academic profile or metric fields remain without a verified source.'):l('已重新核对学术指标，学术主页与指标已齐全。','Academic profiles and metrics are complete after checking again.');if(missing&&(result.information_diagnostics||[]).some(source=>source.blocked||source.failed))d.el.querySelector('#author-edit-match-status').append(document.createTextNode(getLanguage()==='en'?' Some public sources could not be read; this does not mean the author has no metrics.':' 部分公开来源无法读取，不代表作者没有这些指标。'));toast(l('空缺信息匹配已完成','Missing information lookup complete'));
    });
    d.el.querySelector('form').onsubmit = event => {event.preventDefault();return busy(event.currentTarget.querySelector('[type=submit]'), async () => {
      const data = Object.fromEntries(new FormData(event.currentTarget));data.aliases = data.aliases.split(/\r?\n/).map(n => n.trim()).filter(Boolean);data.keywords = data.research_keywords.split(/\r?\n/).map(line => {const [zh, ...en] = line.split('|');return {zh: zh.trim(), en: en.join('|').trim()};}).filter(k => k.zh);delete data.research_keywords;
      const id = ownerId(), updated = await savePerson(person, data);if (id !== ownerId()) return;d.close();go(routeFor(updated),{replace:location.hash.startsWith('#/author/')});toast(l('作者资料已保存', 'Author profile saved'));
    });};
  }
  async function uploadPhoto(person, blob, source = 'manual', sourceURL = '', onSaved) {
    const id = ownerId(), bitmap = await createImageBitmap(blob), scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height)), canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));canvas.height = Math.max(1, Math.round(bitmap.height * scale));canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);bitmap.close();
    const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));if (!photo || photo.size > 2000000) throw Error(l('照片过大，请裁剪后重试', 'Photo too large; crop it and retry'));
    if (id !== ownerId()) throw Error(l('账号已切换，请重试', 'Account changed; retry'));await ensureStorageSpace(photo.size);
    const path = id + '/' + crypto.randomUUID() + '.jpg', uploaded = await db.storage.from('avatars').upload(path, photo, {contentType: 'image/jpeg'});if (uploaded.error) throw uploaded.error;
    if(id!==ownerId())return;
    cacheUploadedAuthorPhoto(id,path,photo);
    const updated = await savePerson(person, {photo_path: path, photo_source: source, photo_source_url: sourceURL});if (id !== ownerId()) return;if(onSaved)onSaved(updated);else go(routeFor(updated),{replace:location.hash.startsWith('#/author/')});toast(l('作者照片已保存', 'Author photo saved'));
  }
  function manualPhoto(person,onSaved) {
    let dialog;
    openPhotoInput({overlay: (title, html) => {dialog = modal(title, html, {wide: true});dialog.el.id = 'review-overlay';}, close: () => dialog?.close(), onAutoMatch: () => {dialog?.close();photoCandidates(person,onSaved);}, onChoose: file => uploadPhoto(person,file,'manual','',onSaved), onError: error => toast(error.message)});
  }
  function photoCandidates(person,onSaved) {
    const d = modal(l('自动匹配作者照片', 'Find an author photo'), `<div class="author-photo-review-tools"><label><input type="checkbox" id="author-photo-expand">${l('扩大到仅按姓名搜索', 'Expand to name-only search')}</label><span class="help-tooltip" tabindex="0">?<span role="tooltip">${l('使用作者姓名、机构与作者主页查找公开照片；不发送论文全文或账户数据。姓名相同不代表同一人，请核对来源与机构后选择。', 'Search public photos using the author’s name, institution and homepage. Paper full text and account data are not sent. Verify identity and affiliation before selecting.')}</span></span></div><div id="author-photo-results" role="status"></div><div class="actions"><button id="author-photo-next">${l('换一组 / 重试', 'More results / retry')}</button><button id="author-photo-local">${l('手动上传与裁剪', 'Upload and crop')}</button></div>`, {wide: true});
    let exclude = [], candidates = [];
    const search = () => busy(d.el.querySelector('#author-photo-next'), async () => {
      const resultRoot = d.el.querySelector('#author-photo-results');resultRoot.textContent = l('正在搜索公开照片…', 'Searching public photos…');const id = ownerId();
      const result = await api('author_photo_candidates', {author_key: person.key, expand: d.el.querySelector('#author-photo-expand').checked, exclude});if (id !== ownerId() || !d.el.isConnected) return;
      candidates = result.candidates || [];exclude.push(...candidates.map(c => c.key));exclude = exclude.slice(-50);
      resultRoot.innerHTML = `<div class="author-photo-candidates">${candidates.map((c, i) => `<article><img src="${e(c.image)}" alt="${e(c.title || nameOf(person))}" loading="lazy"><p data-user-content>${e(c.title || c.provider || '')}</p><small>${e(c.provider || '')}</small>${safeURL(c.source) ? `<a href="${e(c.source)}" target="_blank" rel="noopener">${l('查看来源', 'View source')} ↗</a>` : ''}<small>${c.exact ? l('姓名与机构等线索匹配，仍请核对', 'Name and identity clues match; please verify') : l('候选照片，请人工核对身份', 'Candidate photo; verify identity')}</small><button data-author-photo-pick="${i}" class="primary">${l('使用此照片', 'Use this photo')}</button></article>`).join('') || `<p>${result.unavailable ? l('部分公开来源暂不可用，可稍后重试或手动上传。', 'Some sources are unavailable. Retry later or upload a photo.') : l('没有找到可核实的照片，可扩大搜索或手动上传。', 'No verifiable photo found. Expand the search or upload a photo.')}</p>`}</div>`;
      resultRoot.querySelectorAll('[data-author-photo-pick]').forEach(button => button.onclick = event => busy(event.currentTarget, async () => {const candidate = candidates[+button.dataset.authorPhotoPick];const blob = await (await fetch(candidate.image)).blob();await uploadPhoto(person, blob, 'auto', candidate.source,onSaved);d.close();}));
    });
    d.el.querySelector('#author-photo-next').onclick = search;d.el.querySelector('#author-photo-expand').onchange = () => {exclude = [];search();};d.el.querySelector('#author-photo-local').onclick = () => {d.close();manualPhoto(person,onSaved);};search();
  }
  function bindCardActions(){document.querySelectorAll('[data-author-card-edit]').forEach(button=>button.onclick=event=>{event.preventDefault();event.stopPropagation();const person=people().find(p=>p.key===button.dataset.authorCardEdit||p.identity_keys.includes(button.dataset.authorCardEdit));if(person)editPerson(person);});uiIcons();}
  function bindIndex(){document.querySelectorAll('[data-author-index]').forEach(button=>button.onclick=()=>{const target=document.getElementById(button.dataset.authorIndex);target?.scrollIntoView?.({behavior:'smooth',block:'start'});document.querySelectorAll('[data-author-index]').forEach(b=>b.classList.toggle('active',b===button));});}
  function paintMaintenance(){
    let banner=document.querySelector('#author-maintenance-status');
    if(!maintenance?.running){banner?.remove();return;}
    if(!banner){banner=document.createElement('div');banner.id='author-maintenance-status';banner.setAttribute('role','status');document.body.append(banner);}
    banner.innerHTML=`<strong>${l('作者资料自动补全','Updating author profiles')} · ${maintenance.completed}/${maintenance.total}</strong><span>${l('资料已补全 ','Profiles updated: ')}${maintenance.information} · ${l('照片已匹配 ','Photos matched: ')}${maintenance.found} · ${l('关键词已完成 ','Keywords: ')}${maintenance.keywords}${maintenance.errors?' · '+l('未完成 ','Incomplete: ')+maintenance.errors:''}</span><button>${l('停止','Stop')}</button>`;
    banner.querySelector('button').onclick=stop;
  }
  function stop(){pendingRequest=null;paused=true;if(maintenance)maintenance.stopped=true;clearTimeout(maintenanceTimer);clearTimeout(repaintTimer);paintMaintenance();}
  function mergeBackground(result){
    if(result.profile?.user_id!==ownerId())return;
    const profile=result.profile,index=profiles.findIndex(p=>p.id===profile.id);if(index<0)profiles.push(profile);else if(!profile.updated_at||!profiles[index].updated_at||Date.parse(profile.updated_at)>=Date.parse(profiles[index].updated_at))profiles[index]=profile;
    clearTimeout(repaintTimer);repaintTimer=setTimeout(()=>{if(document.querySelector('#authors-results'))listPaint?.();else if(location.hash.startsWith('#/author/')&&!document.querySelector('.dialog-backdrop')&&!document.activeElement?.matches('input,textarea,select')){const key=decodeURIComponent(location.hash.slice('#/author/'.length));if(key==='profile:'+profile.id||profile.identity_keys?.includes(key))renderDetail(key,()=>location.hash==='#/author/'+encodeURIComponent(key)).catch(error=>toast(error.message));}},500);
  }
  async function startMaintenance({photosOnly=false,information=false,force=false,authorKeys=null}={}){
    if(!state.user||state.demo||state.isAdmin||paused&&!force)return;
    switchOwner();
    const id=ownerId(), prior=JSON.stringify(profiles.map(p=>[p.id,p.updated_at]));
    await load();
    if(id!==ownerId()||!state.user||paused&&!force)return;
    if(maintenance?.running){
      if(force&&(photosOnly||information)){
        pendingRequest={photosOnly,information,force,authorKeys};
        maintenance.stopped=true;
      }else if(maintenance.automatic&&newPaperIds.size){
        maintenance.restart=true;
      }
      rescan=true;
      return;
    }
    paused=false;
    if(prior!==JSON.stringify(profiles.map(p=>[p.id,p.updated_at]))){
      if(document.querySelector('#authors-results'))listPaint?.();
      else if(location.hash.startsWith('#/author/')&&!document.querySelector('.dialog-backdrop')){
        const route=location.hash,key=decodeURIComponent(route.slice('#/author/'.length));
        renderDetail(key,()=>location.hash===route).catch(error=>toast(error.message));
      }
    }
    const urgent=person=>person.papers.some(paper=>newPaperIds.has(paper.id));
    const recent=person=>person.papers.reduce((latest,paper)=>paper.created_at>latest?paper.created_at:latest,'');
    const selectedPeople=people().filter(p=>!authorKeys||authorKeys.includes(p.key))
      .map(person=>({person,urgent:urgent(person),recent:recent(person)}))
      .sort((a,b)=>Number(b.urgent)-Number(a.urgent)||b.recent.localeCompare(a.recent))
      .map(row=>row.person);
    if(!force)newPaperIds.clear();
    const tasks=authorEnrichmentTasks(selectedPeople,{photosOnly,force:force&&!information,forceInformation:information&&force});
    if(!tasks.length){
      if(profiles.some(p=>p.photo_lookup_status==='running'||p.keywords_lookup_status==='running')){
        maintenanceTimer=setTimeout(()=>startMaintenance().catch(error=>toast(error.message)),10000);
      }
      return;
    }
    const groups=new Map();
    for(const task of tasks){
      if(!groups.has(task.author_key))groups.set(task.author_key,[]);
      groups.get(task.author_key).push(task);
    }
    const work=[...groups.values()];
    const job={running:true,stopped:false,restart:false,automatic:!force,total:tasks.length,completed:0,found:0,information:0,keywords:0,errors:0};
    maintenance=job;
    paintMaintenance();
    let next=0,resumeAt=0;
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const currentJob=()=>!job.stopped&&id===ownerId();
    const actions={information:'author_match_information',photo:'author_match_photo',keywords:'author_keywords'};
    async function worker(){
      while(next<work.length&&currentJob()&&!job.restart){
        while(state.batchBusy&&currentJob()&&!job.restart)await wait(1200);
        if(!currentJob()||job.restart)break;
        for(const task of work[next++]){
          for(let attempt=0;currentJob();attempt++){
            while(resumeAt>Date.now()&&currentJob())await wait(Math.min(1200,resumeAt-Date.now()));
            if(!currentJob())break;
            try{
              const person=people().find(p=>p.key===task.author_key||p.identity_keys.some(key=>task.identity_keys.includes(key)));
              if(!person)break;
              const result=await api(actions[task.kind],{author_key:person.key,automatic:!force});
              if(id!==ownerId())return;
              mergeBackground(result);
              if(task.kind==='information'&&!result.skipped&&result.information_status==='updated'){
                job.information++;
                rescan=true;
              }
              if(task.kind==='photo'&&result.profile?.photo_path)job.found++;
              if(task.kind==='keywords'&&!result.skipped)job.keywords++;
              break;
            }catch(error){
              if(error.status===429&&attempt<3){
                resumeAt=Math.max(resumeAt,Date.now()+(error.retryAfter||61)*1000);
                continue;
              }
              job.errors++;
              break;
            }
          }
          if(!currentJob())break;
          job.completed++;
          paintMaintenance();
        }
      }
    }
    try{
      await Promise.all([worker(),worker()]);
    }finally{
      job.running=false;
      paintMaintenance();
      if(id===ownerId()){
        if(force&&!job.stopped)toast(information?l('作者信息匹配已完成','Author information matching complete'):l('照片匹配已完成：','Photo matching complete: ')+job.found);
        if(pendingRequest){
          const request=pendingRequest;
          pendingRequest=null;
          await startMaintenance(request);
        }else if(rescan&&!paused){
          rescan=false;
          scheduleAutomatic();
        }
      }
    }
  }
  function scheduleAutomatic(){if(!state.user||state.demo||state.isAdmin)return;clearTimeout(maintenanceTimer);maintenanceTimer=setTimeout(()=>startMaintenance().catch(error=>toast(error.message)),1400);}
  document.addEventListener('click',event=>{const back=event.target.closest?.('[data-author-back]');if(!back||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();goBack('author-directory');});
  document.addEventListener('pa-authors-changed',event=>{
    switchOwner();
    if(event.detail?.paperId)newPaperIds.add(event.detail.paperId);
    paused=false;
    scheduleAutomatic();
  });
  return {async networkProfiles(){await load();return profiles;},renderList, renderDetail,mountPaperAuthors, scheduleAutomatic, stop,stopWatchingPhotos,reset(){stop();stopWatchingPhotos();for(const id of new Set([owner,ownerId()]))clearAuthorPhotoCache(id,{forget:true});photos.clear();owner='';paused=false;}};
}
