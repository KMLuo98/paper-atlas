import {authorNetwork, normalize, searchPapers} from './core.js';
import {sameAuthor, normalizeORCID, authorNameKeys} from './author-identity.js';
const unique = values => [...new Set(values.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim()))];
export function publishedPaper(p) {
  if (p.publication_status === 'unpublished' || /^arxiv$/i.test(p.journal || '')) return false;
  return p.publication_status === 'published' || !!(p.journal && p.published_at);
}
export function englishName(names) {
  return unique(names).filter(n => /\p{Script=Latin}/u.test(n) && !/\p{Script=Han}/u.test(n))
    .sort((a, b) => b.replace(/[^\p{L}]/gu, '').length - a.replace(/[^\p{L}]/gu, '').length)[0] || '';
}
export function splitAuthorName(name) {
  name = String(name || '').trim().replace(/\s+/g, ' ');
  if (name.includes(',')) {const [last, ...first] = name.split(','); return {first_name: first.join(' ').trim(), last_name: last.trim()};}
  const parts = name.split(' '); return {first_name: parts.length > 1 ? parts.slice(0, -1).join(' ') : '', last_name: parts.at(-1) || ''};
}
export function formattedAuthorName(author, format = 'given_family') {
  const first = author.first_name || '', last = author.last_name || '';
  if (!first && !last) return author.english_name || '';
  format = author.name_format && author.name_format !== 'default' ? author.name_format : format;
  if (format === 'family_given') return [last, first].filter(Boolean).join(', ');
  if (format === 'initial_family') return [first.split(/\s+/).filter(Boolean).map(part => part.split('-').map(n => [...n][0]?.toUpperCase() + '.').join('-')).join(' '), last].filter(Boolean).join(' ');
  return [first, last].filter(Boolean).join(' ');
}
export function buildAuthorDirectory(papers, profiles = []) {
  papers = [...new Map(papers.filter(p => !p.deleted_at).map(p => [p.id, p])).values()];
  const raw = authorNetwork(papers,{includeEdges:false}), paperMap = new Map(papers.map(p => [p.id, p])), grouped = new Map();
  // A merged profile keeps the former profile links, while the original rows remain intact.
  const superseded=new Set(profiles.flatMap(p=>(p.identity_keys||[]).filter(key=>key.startsWith('profile:')&&key!=='profile:'+p.id)));
  profiles=profiles.filter(p=>!superseded.has('profile:'+p.id));
  const identityIndex=new Map(),orcidIndex=new Map(),nameIndex=new Map();
  const index=(map,key,profile)=>{if(!key)return;if(!map.has(key))map.set(key,new Set());map.get(key).add(profile);};
  for(const profile of profiles){for(const key of profile.identity_keys||[])index(identityIndex,key,profile);index(orcidIndex,normalizeORCID(profile.orcid),profile);for(const key of authorNameKeys({name:[profile.first_name,profile.last_name].filter(Boolean).join(' '),aliases:profile.aliases||[]}))index(nameIndex,key,profile);}
  for (const person of raw.nodes) {
    const pool=new Set([...(identityIndex.get(person.id)||[]),...(orcidIndex.get(normalizeORCID(person.orcid))||[]),...authorNameKeys(person).flatMap(key=>[...(nameIndex.get(key)||[])])]);
    const candidates = [...pool].filter(p => {
      if (person.orcid && p.orcid && normalizeORCID(person.orcid) !== normalizeORCID(p.orcid)) return false;
      return p.identity_keys?.includes(person.id) || sameAuthor(person, {name: [p.first_name, p.last_name].filter(Boolean).join(' '), orcid: p.orcid, aliases: p.aliases || []});
    });
    const explicit = candidates.filter(p => p.identity_keys?.includes(person.id));
    let eligible = explicit.length ? explicit : candidates;
    const known = new Set(eligible.map(p => normalizeORCID(p.orcid)).filter(Boolean));
    if (known.size > 1) eligible = explicit.length === 1 ? explicit : [];
    const profile = [...eligible].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || a.id.localeCompare(b.id))[0];
    const key = profile ? 'profile:' + profile.id : person.id;
    if (!grouped.has(key)) grouped.set(key, {key, profile: profile || null, records: []});
    grouped.get(key).records.push(person);
  }
  return [...grouped.values()].map(({key, profile, records}) => {
    const names = unique(records.flatMap(r => [r.name, ...(r.aliases || [])]));
    const inferred = splitAuthorName(englishName(names)), first_name = profile?.first_name || inferred.first_name, last_name = profile?.last_name || inferred.last_name;
    const aliases = unique([...names, ...(profile?.aliases || []), [first_name, last_name].filter(Boolean).join(' ')]);
    const ownPapers = unique(records.flatMap(r => r.papers || [])).map(id => paperMap.get(id)).filter(Boolean).sort((a, b) => String(b.published_at || b.created_at || '').localeCompare(String(a.published_at || a.created_at || '')));
    const institutions = unique(records.flatMap(r => r.institutions || [r.institution]));
    return {key, profile, identity_keys: unique([...records.map(r => r.id), ...(profile?.identity_keys || [])]), first_name, last_name, english_name: [first_name, last_name].filter(Boolean).join(' '),
      name_format: profile?.name_format || 'default', aliases, original_names: names, institution: profile?.institution || institutions[0] || '', institutions,
      email: profile?.email || records.find(r => r.email)?.email || '', orcid: profile?.orcid || records.find(r => r.orcid)?.orcid || '', profile_url: profile?.profile_url || '',scholar_url:profile?.scholar_url||'',researchgate_url:profile?.researchgate_url||'',academic_metrics:profile?.academic_metrics||{sources:[],best:{}},
      papers: ownPapers, paper_count: ownPapers.length, published_count: ownPapers.filter(publishedPaper).length,
      photo_path: profile?.photo_path || '', photo_source: profile?.photo_source || '', photo_source_url: profile?.photo_source_url || '',
      keywords: profile?.keywords || [], research_summary: profile?.research_summary || '', keywords_paper_ids: profile?.keywords_paper_ids || [], keywords_generated_at: profile?.keywords_generated_at || null};
  });
}
export function profiledAuthorNetwork(papers, profiles, scopedPapers=papers) {
  if (!profiles.length) return authorNetwork(scopedPapers);
  const scope=new Set(scopedPapers.map(p=>p.id)),byPaper=new Map(),pairs=new Map(),nodes=[];
  for(const person of buildAuthorDirectory(papers,profiles)){
    const ids=person.papers.map(p=>p.id).filter(id=>scope.has(id));
    if(!ids.length)continue;
    const identities=person.identity_keys.filter(key=>!key.startsWith('profile:')).sort();
    const id=identities.includes(person.profile?.source_key)?person.profile.source_key:identities[0]||person.key;
    const name=person.english_name||person.original_names[0];
    nodes.push({id,identityKeys:identities,profileKey:person.key,label:name,name,aliases:person.aliases,orcid:person.orcid,institution:person.institution,institutions:person.institutions,email:person.email,papers:ids});
    for(const paper of ids){if(!byPaper.has(paper))byPaper.set(paper,[]);byPaper.get(paper).push(id);}
  }
  for(const [paper,ids] of byPaper){
    ids.sort();
    for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
      const source=ids[i],target=ids[j],key=JSON.stringify([source,target]);
      if(!pairs.has(key))pairs.set(key,{source,target,weight:0,papers:[]});
      const edge=pairs.get(key);edge.weight++;edge.papers.push(paper);
    }
  }
  return {nodes,edges:[...pairs.values()].sort((a,b)=>b.weight-a.weight)};
}
export function authorSortValue(person, sort) {
  switch (sort) {
    case 'papers': return person.paper_count;
    case 'public-papers': return person.academic_metrics?.best?.publications?.value;
    case 'public-citations': return person.academic_metrics?.best?.citations?.value;
    case 'library-citations': return person.library_citations;
  }
}
export function filterAuthors(authors, query = '', sort = 'name', format = 'given_family') {
  const fold=value=>normalize(String(value||'').normalize('NFKD').replace(/\p{M}/gu,''));
  const words = fold(query).split(' ').filter(Boolean);
  return authors.filter(a => {const names=[a.english_name,...a.aliases],text = fold([...names,...names.map(n=>n.replace(/[-.]/g,'')), a.institution, ...a.institutions, a.email, a.orcid].join(' '));const tokens=text.split(' ');return words.every(w => text.includes(w) || tokens.some(token => fuzzyAuthorWord(w, token)));})
    .sort((a, b) => ((authorSortValue(b, sort) ?? -1) - (authorSortValue(a, sort) ?? -1)) || formattedAuthorName(a, format).localeCompare(formattedAuthorName(b, format), 'en', {sensitivity: 'base'}) || a.key.localeCompare(b.key));
}

function fuzzyAuthorWord(a, b) {
  if (a.length < 3 || b.length < 3 || !/\p{L}/u.test(a)) return false;
  const limit = a.length >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > limit) return false;
  let prev = Array.from({length:b.length+1},(_,i)=>i),older=null;
  for(let i=1;i<=a.length;i++) {const row=[i];for(let j=1;j<=b.length;j++){row[j]=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])row[j]=Math.min(row[j],older[j-2]+1);}if(Math.min(...row)>limit)return false;older=prev;prev=row;}
  return prev[b.length] <= limit;
}
export function authorInstitutions(person) {
  const lines = value => String(value || '').split(/\r?\n|\s*;\s*|；/).map(v=>v.trim()).filter(Boolean);
  return unique([...(person.institution ? lines(person.institution) : []), ...(person.institutions || []).flatMap(lines)]);
}
export function authorIndexValue(person, sort, format) {
  if (sort !== 'name') return String(authorSortValue(person, sort) ?? '—');
  const initial = [...formattedAuthorName(person, format).normalize('NFKD').replace(/\p{M}/gu,'')][0]?.toUpperCase();
  return /^[A-Z]$/.test(initial || '') ? initial : '#';
}
export function researchPapers(person) {return person.papers.filter(p=>p.status==='ready'||p.summary||p.keyword_pairs?.length);}
function fingerprint(value) {const str=JSON.stringify(value);let a=2166136261,b=5381;for(let i=0;i<str.length;i++){a=Math.imul(a^str.charCodeAt(i),16777619);b=Math.imul(b,33)^str.charCodeAt(i);}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
export function authorEnrichmentKey(person, kind) {
  if(kind==='information'){
    const version=person.scholar_url&&person.researchgate_url?'author-info-v5':'author-info-v6';
    return fingerprint([version,person.first_name,person.last_name,[...(person.aliases||[])].sort(),authorInstitutions(person),person.email||'',person.orcid||'',person.profile_url||'',person.scholar_url||'',person.researchgate_url||'',person.papers.map(p=>[p.id,p.title,p.doi,p.published_at||p.arxiv_date||null]).sort((a,b)=>a[0].localeCompare(b[0]))]);
  }
  if(kind==='photo')return fingerprint(['school-photo-names-v5',person.first_name,person.last_name,person.original_names,authorInstitutions(person),person.profile_url,person.scholar_url,person.researchgate_url,person.orcid,person.papers.map(p=>[p.id,p.published_at||p.arxiv_date||null]).sort((a,b)=>a[0].localeCompare(b[0]))]);
  return fingerprint(researchPapers(person).map(p=>[p.id,p.title,p.summary||'',p.keyword_pairs||p.keywords||[]]).sort((a,b)=>a[0].localeCompare(b[0])));
}
export function authorPhotoInputsChanged(person,patch){
 const fields=['first_name','last_name','institution','email','orcid','profile_url','scholar_url','researchgate_url'];
 if(fields.some(key=>key in patch&&String(patch[key]||'').trim()!==String(person[key]||'').trim()))return true;
 const names=value=>JSON.stringify([...new Set((value||[]).map(n=>String(n).trim()).filter(Boolean))].sort());
 return 'aliases' in patch&&names(patch.aliases)!==names(person.aliases);
}
export function missingAuthorInformation(person) {
  const fields=['first_name','last_name','institution','email','orcid','profile_url','scholar_url','researchgate_url']
    .filter(field=>!String(person[field]||'').trim());
  if(!person.aliases?.length)fields.push('aliases');
  const best=person.academic_metrics?.best||{};
  for(const field of ['publications','citations','h_index','i10_index']){
    if(!Number.isSafeInteger(best[field]?.value))fields.push(field);
  }
  return fields;
}

export function authorInformationDue(person,{force=false,now=Date.now(),key=authorEnrichmentKey(person,'information')}={}) {
  if(!missingAuthorInformation(person).length)return false;
  const profile=person.profile;
  if(force||!profile?.information_lookup_status||profile.information_lookup_key!==key)return true;
  return profile.information_lookup_status==='source_unavailable'&&
    now-Date.parse(profile.information_lookup_at||0)>=30*60*1000;
}

export function authorEnrichmentTasks(authors,{photosOnly=false,force=false,forceInformation=false,now=Date.now()}={}) {
  const tasks=[];
  for(const person of authors){
    const task=kind=>({author_key:person.key,kind,identity_keys:person.identity_keys});
    if(!photosOnly&&authorInformationDue(person,{force:forceInformation,now}))tasks.push(task('information'));
    for(const kind of photosOnly?['photo']:['photo','keywords']){
      const p=person.profile||{},key=authorEnrichmentKey(person,kind),prefix=kind==='photo'?'photo_lookup':'keywords_lookup';
      if(kind==='photo'&&person.photo_path)continue;
      if(kind==='keywords'&&(!researchPapers(person).length||p.keywords_manual||(forceInformation&&person.keywords?.length)))continue;
      if(Date.parse(p[prefix+'_lease_until']||'')>now)continue;
      if(!force&&p[prefix+'_key']===key&&p[prefix+'_status']!=='running')continue;
      tasks.push(task(kind));
    }
  }
  return tasks;
}

export function searchAuthorPapers(papers,query=''){
 const matches=searchPapers(papers,query),words=normalize(query).split(' ').filter(Boolean);
 if(!words.length)return matches;
 const match=p=>{const text=normalize([p.title,p.journal,p.published_at,p.arxiv_date,p.summary,...(p.keywords||[]),...(p.keyword_pairs||[]).flatMap(k=>[k.zh,k.en]),...(p.authors||[]).flatMap(a=>[a.name,a.institution])].join(' ')),tokens=text.split(' ');return words.every(word=>words.length>1&&/^[a-z]{1,2}$/i.test(word)?tokens.includes(word):text.includes(word)||tokens.some(token=>fuzzyAuthorWord(word,token)));};
 const ordered=[...new Map([...matches,...papers.filter(match)].map(p=>[p.id,p])).values()];
 return words.length>1?ordered.filter(match):ordered;
}
