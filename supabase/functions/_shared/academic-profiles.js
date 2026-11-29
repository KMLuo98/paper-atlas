import {authorAffiliations} from './author-affiliations.js';
import {safeFetch,bounded,text,publicPhotoURL} from '../mail-api/photos.js';
import {engineResults,searchNameVariants} from '../mail-api/people-search.js';
import {photoIdentityEvidence,authorPhotoIdentity,authorSearchNames,scholarlyNameMatch} from './author-photos.js';
import {normalizeORCID} from './author-identity.js';
import {discoverAuthorMetricIndexes} from './author-metric-indexes.js';
import {normalizeDOI} from './publication.js';
export function academicProfileURL(value){
 const safe=publicPhotoURL(value);if(!safe)return null;const u=new URL(safe);
 if(['com','com.hk','com.cn','com.tw','com.sg','co.uk','de','fr','es','it','ch','at','nl','ca','com.au','co.in','co.jp','co.kr','com.br'].some(domain=>u.hostname==='scholar.google.'+domain)&&u.pathname==='/citations'&&/^[\w-]{4,80}$/.test(u.searchParams.get('user')||''))return {provider:'scholar',url:'https://scholar.google.com/citations?user='+u.searchParams.get('user')};
 const researchGate=u.pathname.match(/^\/profile\/([^/]+)(?:\/(?:publications|research|stats))?\/?$/i);
 if(/^(?:www\.)?researchgate\.net$/.test(u.hostname)&&researchGate&&!/%2f|%5c/i.test(researchGate[1]))return {provider:'researchgate',url:'https://www.researchgate.net/profile/'+researchGate[1]};
 return null;
}
export function wikidataAcademicLinks(entity,person){
 const orcid=normalizeORCID(person.orcid),claims=entity?.claims||{},values=key=>(claims[key]||[]).filter(c=>c.rank!=='deprecated').map(c=>c.mainsnak?.datavalue?.value).filter(v=>typeof v==='string'),names=Object.values(entity?.labels||{}).map(v=>v.value);
 if(!orcid||!values('P496').some(value=>normalizeORCID(value)===orcid)||!names.some(name=>[person.english_name,...(person.aliases||[])].some(known=>scholarlyNameMatch(known,name))))return [];
 return [...values('P1960').map(id=>academicProfileURL('https://scholar.google.com/citations?user='+encodeURIComponent(id))),...values('P2038').map(id=>academicProfileURL('https://www.researchgate.net/profile/'+encodeURIComponent(id)))].filter(Boolean);
}
const count=value=>{const s=String(value||'').trim().replace(/[,\s\u00a0]/g,'');return /^\d+$/.test(s)&&Number.isSafeInteger(Number(s))&&Number(s)<=1e10?Number(s):null;};
export function indexedScholarMetrics(snippet){
 const metrics={};
 for(const [field,label] of [['citations','Cited by|Citations|被引次数'],['h_index','h[-‐‑– ]?index|h指数'],['i10_index','i10[-‐‑– ]?index|i10指数']]){
  const match=String(snippet||'').match(new RegExp('(?:'+label+')\\s*[:：]?\\s*([\\d,]+)(?=\\s|[;|·—]|$)','i'));
  const value=match?count(match[1]):null;
  if(value!==null)metrics[field]=value;
 }
 return metrics;
}
export function parseAcademicMetrics(html,provider,parseHTML){
 const {document}=parseHTML(html),metrics={};
 if(provider==='scholar'){
  for(const row of document.querySelectorAll('#gsc_rsb_st tr')){const cells=[...row.querySelectorAll('td')],label=cells[0]?.textContent.trim().toLowerCase(),value=count(cells[1]?.textContent);if(value===null)continue;const field=/^citations$|^引用次数$|^引用$/.test(label)?'citations':/^h[-‐‑– ]?index$|^h指数$/.test(label)?'h_index':/^i10[-‐‑– ]?index$|^i10指数$/.test(label)?'i10_index':null;if(field)metrics[field]=value;}
  const rows=document.querySelectorAll('.gsc_a_tr'),more=document.querySelector('#gsc_bpf_more');
  // A partial Google Scholar page is never presented as the total number of papers.
  if(more?.hasAttribute('disabled'))metrics.publications=rows.length;
 }else if(provider==='researchgate'){
  for(const el of document.querySelectorAll('script,style,nav,footer'))el.remove();
  for(const [field,label] of [['publications','publications'],['citations','citations'],['h_index','h[-‐‑– ]?index']]){
   const number='((?:\\d{1,3}(?:,\\d{3})+|\\d+))',pattern=new RegExp('^(?:'+label+'\\s*[:(]?\\s*'+number+'\\s*\\)?|'+number+'\\s*'+label+')$','i');
   for(const el of document.querySelectorAll('a,span,div,li,section')){const value=el.textContent.trim().replace(/\s+/g,' ');if(value.length>100)continue;const found=value.match(pattern);if(found){const n=count(found[1]||found[2]);if(n!==null){metrics[field]=n;break;}}}
  }
  if(Object.keys(metrics).length)return metrics;
  const root=document.querySelector('main')||document.body||document.documentElement;const body=(root.innerText||root.textContent||'').replace(/\s+/g,' ').slice(0,10000);
  const first=body.match(/\b(?:publications|citations|h[-‐‑– ]?index|reads)\b/i),reverse=!!first&&/(?:^|\s)\d[\d,]*\s*$/.test(body.slice(0,first.index));
  for(const [field,label] of [['publications','publications'],['citations','citations'],['h_index','h[-‐‑– ]?index']]){
   const number='((?:\\d{1,3}(?:,\\d{3})+|\\d+))',patterns=[new RegExp('\\b'+label+'\\s*[:(]?\\s*'+number+'(?=\\s*(?:[A-Za-z)]|$))','i'),new RegExp('(?:^|\\s)'+number+'\\s+'+label+'\\b','i')];
   for(const pattern of [patterns[reverse?1:0]]){const found=body.match(pattern),value=found?count(found[1]):null;if(value!==null){metrics[field]=value;break;}}
  }
 }
 return metrics;
}
export function orcidPublicationCount(data){return (data.group||[]).filter(g=>(g['work-summary']||[]).some(w=>['journal-article','conference-paper','preprint','working-paper','dissertation','review'].includes(w.type))).length;}
export function bestAcademicMetrics(sources){const result={};for(const source of sources||[])if(['scholar','researchgate','orcid','OpenAlex','Semantic Scholar'].includes(source.provider))for(const field of ['publications','citations','h_index','i10_index']){const n=source.metrics?.[field];if(Number.isSafeInteger(n)&&n>=0&&(!result[field]||n>result[field].value))result[field]={value:n,provider:source.provider,url:source.url,checked_at:source.metric_dates?.[field]||source.checked_at,method:source.metric_methods?.[field]||'profile_page'};}return result;}
export function academicInformationPatch(base,sources,{missingOnly=false}={}){
 const patch={},observations=sources.map(s=>s.academic).filter(Boolean);
 const invalidURLs=new Set(observations.filter(row=>row.provider==='OpenAlex').flatMap(row=>{
  if(row.identity_status==='ambiguous')return [row.url];
  return row.identity_status==='verified'&&Object.keys(row.metrics||{}).length?row.supersedes||[]:[];
 }));
 const previous=base.academic_metrics?.sources||[],old=previous.filter(row=>!invalidURLs.has(row.url));
 const previousBest=base.academic_metrics?.best||bestAcademicMetrics(previous);
 const retainedBest=Object.fromEntries(Object.entries(previousBest).filter(([,metric])=>!invalidURLs.has(metric?.url)));
 const invalidated=old.length!==previous.length||Object.keys(retainedBest).length!==Object.keys(previousBest).length;
 const byURL=new Map(old.map(row=>[row.url,row]));
 let receivedMetrics=false;
 for(const row of observations){
  if(invalidURLs.has(row.url))continue;
  receivedMetrics||=Object.keys(row.metrics||{}).length>0;
  if(!missingOnly&&['OpenAlex','Semantic Scholar'].includes(row.provider)&&Object.keys(row.metrics||{}).length){
   for(const [url,prior] of byURL)if(url!==row.url&&prior.provider===row.provider)byURL.delete(url);
  }
  const old=byURL.get(row.url);
  const metrics={...old?.metrics},metric_methods={...old?.metric_methods},metric_dates={...old?.metric_dates};
  for(const [field,value] of Object.entries(row.metrics||{})){
   const method=row.metric_methods?.[field]||'profile_page';
   const priorMethod=metric_methods[field]||'profile_page';
   if(Number.isSafeInteger(metrics[field])&&['profile_page','manual_snapshot'].includes(priorMethod)&&method!=='profile_page')continue;
   if(method==='indexed_snippet'&&priorMethod===method&&metrics[field]===value)continue;
   metrics[field]=value;metric_methods[field]=method;metric_dates[field]=row.metric_dates?.[field]||row.checked_at;
  }
  byURL.set(row.url,{...old,...row,metrics,metric_methods,metric_dates});
  const field=row.provider==='scholar'?'scholar_url':row.provider==='researchgate'?'researchgate_url':null;
  if(field&&!base[field]&&academicProfileURL(row.url)?.provider===row.provider)patch[field]=row.url;
 }
 if(receivedMetrics||invalidated){
  const merged=[...byURL.values()];
  if(missingOnly){
   const observedURLs=new Set(observations.map(row=>row.url));
   const additions=merged.filter(row=>observedURLs.has(row.url)).map(row=>({...row,metrics:Object.fromEntries(Object.entries(row.metrics||{}).filter(([field])=>!Number.isSafeInteger(retainedBest[field]?.value)))})).filter(row=>Object.keys(row.metrics).length);
   if(additions.length||invalidated)patch.academic_metrics={sources:[...old,...additions],best:{...bestAcademicMetrics([...old,...additions]),...retainedBest}};
  }else{
   const best=bestAcademicMetrics(merged);
   // Older records may have a verified best value without a corresponding source row.
   if(invalidated)for(const [field,value] of Object.entries(retainedBest))if(!best[field])best[field]=value;
   patch.academic_metrics={sources:merged,best};
  }
 }
 return patch;
}
function matchesPublication(person,content) {
 const key=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const body=key(content);
 const dois=new Set((String(content).match(/\b10\.\d{4,9}\/[-.\w/();:+]+/gi)||[]).map(normalizeDOI));
 return (person.papers||[]).some(paper=>{
  const title=key(paper.title);
  return title.length>=28&&body.includes(title)||dois.has(normalizeDOI(paper.doi));
 });
}

function profileNameMatches(identity,title) {
 const name=String(title||'').replace(/^\s*(?:Google Scholar|ResearchGate|谷歌学术)\s*[|:：—–-]\s*/i,'')
  .split(/\s*[|｜]\s*|\s+[—–-]\s+/u)[0].trim();
 return [identity.name,...(identity.aliases||[])].some(alias=>scholarlyNameMatch(alias,name));
}

function profileIdentityProof(person,identity,title,snippet) {
 if(!profileNameMatches(identity,title))return 0;
 const content=title+' '+snippet;
 const ids=[...new Set((content.match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/gi)||[]).map(normalizeORCID))];
 const orcid=normalizeORCID(identity.orcid);
 if(orcid&&ids.length===1)return ids[0]===orcid?3:-1;
 if(matchesPublication(person,content))return 2;
 const domain=String(person.email||'').toLowerCase().match(/@([\w.-]+\.(?:edu|ac)(?:\.[a-z]{2})?)$/i)?.[1];
 const verified=String(snippet||'').toLowerCase().match(/\bverified (?:e-?mail )?at ([\w.-]+)/)?.[1]?.replace(/\.+$/,'');
 if(domain&&verified===domain)return 1;
 return photoIdentityEvidence(identity,{headings:[title],text:content,orcids:ids})?1:0;
}

function searchMetrics(candidate,parseHTML) {
 const values=new Map();
 for(const hit of candidate.hits){
  if(!hit.proof)continue;
  const escape=value=>String(value||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const metrics=candidate.provider==='scholar'?indexedScholarMetrics(hit.snippet):parseAcademicMetrics('<main>'+escape(hit.snippet)+'</main>',candidate.provider,parseHTML);
  for(const [field,value] of Object.entries(metrics)){
   if(!values.has(field))values.set(field,new Set());
   values.get(field).add(value);
  }
 }
 return Object.fromEntries([...values].filter(([,found])=>found.size===1).map(([field,found])=>[field,[...found][0]]));
}

export async function discoverAcademicProfiles(person,parseHTML,options={}){
 options={deadline:Date.now()+55000,...options};const identity={...(options.identity||authorPhotoIdentity(person)),orcid:person.orcid||''};identity.organization_aliases=[...new Set([...(identity.organization_aliases||[]),...authorAffiliations(person).flatMap(r=>[r.school,...(r.aliases||[])])])];const names=authorSearchNames(identity),candidates=new Map(),rows=[],stamp=new Date().toISOString();
 const remember=(profile,proof={})=>{
  if(!candidates.has(profile.url))candidates.set(profile.url,{...profile,hits:[]});
  return Object.assign(candidates.get(profile.url),proof);
 };
 for(const value of [person.scholar_url,person.researchgate_url,person.profile_url]){
  const profile=academicProfileURL(value);
  if(profile)remember(profile,{explicit:true});
 }
 const diagnostics=new Map();const read=async(url,accept='text/html')=>{const host=new URL(url).hostname,entry=diagnostics.get(host)||{host,readable:0,blocked:0,failed:0};diagnostics.set(host,entry);try{const result=await safeFetch(url,accept,options);if(!result.response.ok){if([401,403,429].includes(result.response.status))entry.blocked++;else entry.failed++;await result.response.body?.cancel();throw Error('Public source unavailable');}const body=text(await bounded(result.response,1800000));if(!body.trim())throw Error('Empty public response');if(/<title[^>]*>[^<]*(?:captcha|access denied|just a moment|temporarily unavailable|sign in)/i.test(body)){entry.blocked++;throw Error('Public source restricted');}entry.readable++;return body;}catch(error){if(!entry.blocked&&!entry.failed)entry.failed++;throw error;}};
 const providers=['scholar','researchgate'];
 const best=person.academic_metrics?.best||{},needsMetric=field=>!options.missingOnly||!Number.isSafeInteger(best[field]?.value);
 const needsMetrics=provider=>(provider==='scholar'?['publications','citations','h_index','i10_index']:['publications','citations','h_index']).some(needsMetric);
 const knownProfile=provider=>academicProfileURL(person[provider==='scholar'?'scholar_url':'researchgate_url'])?.url;
 const needsProvider=provider=>!knownProfile(provider)||needsMetrics(provider);
 const scholarDirectoryTask=(async()=>{
  if(!needsProvider('scholar')||person.scholar_url||!identity.name)return;
  const queries=[...new Set([identity.name,...names])].slice(0,3);
  await Promise.allSettled(queries.map(async name=>{
   const url=new URL('https://scholar.google.com/citations');
   url.search=new URLSearchParams({view_op:'search_authors',mauthors:name,hl:'en'});
   const {document}=parseHTML(await read(url.href));
   for(const result of document.querySelectorAll('.gsc_1usr')){
    const link=result.querySelector('.gs_ai_name a,.gsc_oai_name a');
    if(!link||!photoIdentityEvidence(identity,{headings:[link.textContent],text:result.textContent}))continue;
    const profile=academicProfileURL(new URL(link.getAttribute('href'),url).href);
    if(profile?.provider==='scholar')remember(profile,{author_directory:true});
   }
  }));
 })();
 const homepageTask=(async()=>{
  if(!['scholar','researchgate'].some(needsProvider))return;
  const seen=new Set();
  const follow=async homepage=>{
   if(!publicPhotoURL(homepage)||academicProfileURL(homepage)||seen.has(homepage))return;
   seen.add(homepage);
   const {document}=parseHTML(await read(homepage));
   const headings=[...document.querySelectorAll('h1,h2,title,[itemprop="name"]')].map(el=>el.textContent);
   const body=document.body?.textContent||document.documentElement.textContent||'';
   const verified=homepage===options.orcidHomepage||headings.some(heading=>[identity.name,...identity.aliases].some(name=>scholarlyNameMatch(name,heading)))||
    photoIdentityEvidence(identity,{headings,text:body,orcids:body.match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/gi)||[]});
   if(!verified)return;
   for(const link of document.querySelectorAll('a[href]')){
    let url;try{url=new URL(link.getAttribute('href'),homepage).href;}catch{continue;}
    const profile=academicProfileURL(url);
    if(profile&&needsProvider(profile.provider))remember(profile,{verified_link:true});
   }
  };
  await Promise.allSettled([follow(person.profile_url),follow(options.orcidHomepage),Promise.resolve(options.homepageHint).then(follow)]);
 })();
 const knowledgeTask=(async()=>{if(!person.orcid||!['scholar','researchgate'].some(provider=>!person[provider==='scholar'?'scholar_url':'researchgate_url']))return;try{const u=new URL('https://www.wikidata.org/w/api.php');u.search=new URLSearchParams({action:'wbsearchentities',format:'json',language:'en',search:identity.name,limit:'3'}).toString();const data=JSON.parse(await read(u.href,'application/json'));await Promise.allSettled((data.search||[]).filter(hit=>/^Q\d+$/.test(hit.id)).slice(0,3).map(async hit=>{const data=JSON.parse(await read('https://www.wikidata.org/wiki/Special:EntityData/'+hit.id+'.json','application/json'));for(const p of wikidataAcademicLinks(data.entities?.[hit.id],person)){const existing=person[p.provider==='scholar'?'scholar_url':'researchgate_url'];if(!existing)remember(p,{verified_link:true});}}));}catch{}})();
 let orcidText='';const orcid=normalizeORCID(person.orcid),orcidTask=(async()=>{if(!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid))return;try{const personData=JSON.parse(await read(`https://pub.orcid.org/v3.0/${orcid}/person`,'application/json'));orcidText=JSON.stringify(personData);for(const link of personData['researcher-urls']?.['researcher-url']||[]){const p=academicProfileURL(link.url?.value);if(p)remember(p,{verified_link:true});}}catch{}try{if(!needsMetric('publications'))return;const data=JSON.parse(await read(`https://pub.orcid.org/v3.0/${orcid}/works`,'application/json'));if(Array.isArray(data.group))rows.push({url:'https://orcid.org/'+orcid,title:identity.name,text:identity.name+' '+orcid+' '+orcidText,academic:{provider:'orcid',url:'https://orcid.org/'+orcid,metrics:{publications:orcidPublicationCount(data)},checked_at:stamp}});}catch{}})();
 const variants=[...new Set(names.flatMap(searchNameVariants))].slice(0,5);
 let next=0;
 const worker=async()=>{
  while(next<variants.length){
   const name=variants[next++],chinese=/\p{Script=Han}/u.test(name);
   await Promise.allSettled(providers.filter(needsProvider).flatMap(provider=>{
    const site=provider==='scholar'?'scholar.google.com':'researchgate.net';
    const label=provider==='scholar'?(chinese?'谷歌学术':'Google Scholar'):'ResearchGate';
    const quoted='"'+name.replace(/"/g,'')+'"',platform=quoted+' '+label;
    const domain='site:'+site+' '+name;
    const locale={mkt:chinese?'zh-CN':'en-US',setlang:chinese?'zh-Hans':'en'};
    const acceptProfile=url=>academicProfileURL(url)?.provider===provider;
    return [
     'https://www.bing.com/search?'+new URLSearchParams({q:platform,count:'10',...locale}),
     'https://www.bing.com/search?'+new URLSearchParams({q:domain,format:'rss',...locale}),
     'https://www.google.com/search?'+new URLSearchParams({q:'site:'+site+' '+quoted,num:'8'}),
     ...(chinese?['https://cn.bing.com/search?'+new URLSearchParams({q:domain,count:'10',...locale})]:[])
    ].map(async url=>{
     const html=await read(url,'text/html,application/rss+xml');
     for(const hit of engineResults(html,url,parseHTML,{name,profileResults:true,matchName:()=>true,acceptSearchHost:acceptProfile,acceptResultURL:acceptProfile})){
      const profile=academicProfileURL(hit.url),known=knownProfile(provider);
      if(!profile||known&&profile.url!==known)continue;
      const proof=profileIdentityProof(person,identity,hit.title,hit.snippet);
      if(proof>0){
       const candidate=remember(profile);
       if(!candidate.hits.some(prior=>prior.title===hit.title&&prior.snippet===hit.snippet))candidate.hits.push({...hit,proof});
      }else if(proof===0&&profileNameMatches(identity,hit.title))remember(profile);
     }
    });
   }));
  }
 };
 const indexTask = identity.name && (['publications','citations','h_index','i10_index'].some(needsMetric)||!orcid&&(person.papers||[]).some(paper=>paper.doi))
   ? discoverAuthorMetricIndexes(person,identity,read,stamp).then(found => rows.push(...found)) : null;
 await Promise.allSettled([worker(),worker(),orcidTask,homepageTask,knowledgeTask,scholarDirectoryTask,indexTask]);
 if(needsProvider('researchgate')&&!person.researchgate_url&&![...candidates.values()].some(p=>p.provider==='researchgate'&&(p.hits.length||p.verified_link))){
  const slugs=[...new Set([identity.name,...names].filter(name=>/^[\p{Script=Latin} .’'\-]+$/u.test(name))
   .map(name=>{const parts=name.trim().split(/\s+/);return parts.length>1?[parts[0],parts.at(-1)].join('-'):'';}).filter(Boolean))].slice(0,2);
  for(const slug of slugs){const profile=academicProfileURL('https://www.researchgate.net/profile/'+encodeURIComponent(slug));if(profile)remember(profile);}
 }
 const priority=p=>p.explicit?10:p.verified_link?8:Math.max(p.author_directory?2:0,...p.hits.map(hit=>hit.proof*2));
 const choices=[...candidates.values()].filter(p=>needsProvider(p.provider)).sort((a,b)=>priority(b)-priority(a));
 const verifiedProfiles=[];
 await Promise.allSettled(providers.flatMap(provider=>choices.filter(p=>p.provider===provider).slice(0,4)).map(async p=>{
  // Indexed evidence establishes the URL independently of a live metrics request.
  let confidence=priority(p);
  const indexed=searchMetrics(p,parseHTML);
  const entry={url:p.url,title:identity.name,text:identity.name+' '+p.url,
   academic:{provider:p.provider,url:p.url,metrics:indexed,metric_methods:Object.fromEntries(Object.keys(indexed).map(k=>[k,'indexed_snippet'])),checked_at:stamp}};
  const record=()=>{if(confidence)verifiedProfiles.push({entry,confidence});};
  if(confidence&&!needsMetrics(p.provider)){record();return;}
  try{const page=new URL(p.url);
   if(p.provider==='scholar'){
    page.searchParams.set('hl','en');
    if(needsMetric('publications'))page.searchParams.set('pagesize','100');
   }
   const html=await read(page.href),{document}=parseHTML(html),heading=document.querySelector('#gsc_prf_in,h1')?.textContent||document.querySelector('title')?.textContent||'',body=document.body?.textContent||document.documentElement.textContent||'';

   const diagnostic=diagnostics.get(new URL(p.url).hostname);if(diagnostic){diagnostic.profile_heading=heading.slice(0,160);diagnostic.metrics_table_rows=document.querySelectorAll('#gsc_rsb_st tr').length;}
   if(/captcha|access denied|verify you are human|just a moment/i.test(document.querySelector('title')?.textContent||''))throw Error('Profile unavailable');
   const liveProof=profileIdentityProof(person,identity,heading,body);
   if(liveProof>0||liveProof===0&&confidence&&profileNameMatches(identity,heading)){
    if(liveProof>0)confidence=Math.max(confidence,liveProof*2+1);
    entry.text=heading+'\n'+body.slice(0,18000);
    const direct=parseAcademicMetrics(html,p.provider,parseHTML);
    Object.assign(entry.academic.metrics,direct);
    for(const key of Object.keys(direct))entry.academic.metric_methods[key]='profile_page';
    if(p.provider==='scholar'&&needsMetric('publications')&&!('publications' in entry.academic.metrics)){
     const countPage=doc=>[...doc.querySelectorAll('.gsc_a_tr')].map(row=>row.querySelector('a.gsc_a_at')?.getAttribute('href')||row.textContent.trim()).filter(Boolean),articles=new Set(countPage(document));let offset=document.querySelectorAll('.gsc_a_tr').length;
     // Publish a total only if the entire public list was successfully traversed.
     try{for(let page=0;page<20&&offset;page++){const u=new URL(p.url);u.searchParams.set('cstart',String(offset));u.searchParams.set('pagesize','100');u.searchParams.set('hl','en');const {document:next}=parseHTML(await read(u.href)),items=countPage(next);if(!items.length)break;const before=articles.size;items.forEach(v=>articles.add(v));if(articles.size===before)break;offset+=items.length;if(next.querySelector('#gsc_bpf_more')?.hasAttribute('disabled')){entry.academic.metrics.publications=articles.size;break;}}}catch{/* Retain citation metrics; never store a partial publication count. */}
    }
   }else if(liveProof<0||document.querySelector('#gsc_prf_in'))return;
  }catch{/* Keep verified search results when the provider is unavailable. */}
  record();
 }));
 for(const provider of providers){
  const matches=verifiedProfiles.filter(row=>row.entry.academic.provider===provider).sort((a,b)=>b.confidence-a.confidence);
  if(matches[0]&&matches[0].confidence!==matches[1]?.confidence)rows.push(matches[0].entry);
 }
 rows.diagnostics=[...diagnostics.values()];return rows;
}
