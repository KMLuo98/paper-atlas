import test from 'node:test';import assert from 'node:assert/strict';import {parseHTML} from 'linkedom';
import {academicProfileURL,indexedScholarMetrics,parseAcademicMetrics,orcidPublicationCount,bestAcademicMetrics,academicInformationPatch,discoverAcademicProfiles,wikidataAcademicLinks} from '../supabase/functions/_shared/academic-profiles.js';
test('ResearchGate verifies a first-last profile URL even when search misses and the byline has a middle initial',async()=>{
 const person={english_name:'Louis M. Pecora',aliases:[],original_names:['Louis M. Pecora'],institution:'Naval Research Laboratory, Code 6340, Washington, D.C.',papers:[]};
 const url='https://www.researchgate.net/profile/Louis-Pecora';
 const rows=await discoverAcademicProfiles(person,parseHTML,{resolve:async()=>['8.8.8.8'],fetcher:async value=>value===url?
  new Response('<html><body><h1>Louis Pecora</h1><p>United States Naval Research Laboratory</p><div>166 Publications</div></body></html>'):new Response('',{status:403})});
 assert.equal(academicInformationPatch({},rows).researchgate_url,url);
});
test('Bing HTML can confirm profile links after unrelated results even when the profile blocks reading',async()=>{
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],institution:'Example University',papers:[]};
 const scholar='https://scholar.google.com/citations?user=Alice123';
 const gate='https://www.researchgate.net/profile/Alice-Smith';
 const rows=await discoverAcademicProfiles(person,parseHTML,{resolve:async()=>['8.8.8.8'],fetcher:async value=>{
  const url=new URL(value);
  if(url.hostname!=='www.bing.com'||url.searchParams.get('format')==='rss')return new Response('',{status:403});
  const target=url.searchParams.get('q').toLowerCase().includes('researchgate')?gate:scholar;
  const redirect='https://www.bing.com/ck/a?u=a1'+Buffer.from(target).toString('base64url');
  return new Response('<ol>'+Array.from({length:12},(_,i)=>'<li><a href="https://example.com/'+i+'">Unrelated</a></li>').join('')+
   '<li class="b_algo"><h2><a href="'+redirect+'">Alice Smith</a></h2><p>Example University · 20 Citations</p></li></ol>');
 }});
 assert.equal(academicInformationPatch({},rows).scholar_url,scholar);
 assert.equal(academicInformationPatch({},rows).researchgate_url,gate);
});
test('German Scholar domains and ORCID-linked Wikidata identities resolve without accepting a namesake',()=>{
 assert.equal(academicProfileURL('https://scholar.google.de/citations?user=iwzqdyQAAAAJ').url,'https://scholar.google.com/citations?user=iwzqdyQAAAAJ');
 const value=v=>[{mainsnak:{datavalue:{value:v}}}],entity={labels:{en:{value:'Jürgen Kurths'}},claims:{P496:value('0000-0002-5926-4276'),P1960:value('iwzqdyQAAAAJ')}},person={english_name:'Jürgen Kurths',orcid:'0000-0002-5926-4276'};
 assert.equal(wikidataAcademicLinks(entity,person)[0].provider,'scholar');assert.equal(wikidataAcademicLinks(entity,{...person,orcid:'0000-0001-1111-1111'}).length,0);assert.equal(wikidataAcademicLinks(entity,{...person,orcid:''}).length,0);
});
test('blocked public sources return diagnostics instead of invented h/i10 metrics',async()=>{
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],papers:[],scholar_url:'https://scholar.google.com/citations?user=Alice123'};
 const rows=await discoverAcademicProfiles(person,parseHTML,{resolve:async()=>['8.8.8.8'],fetcher:async()=>new Response('Forbidden',{status:403})});assert(rows.diagnostics.some(row=>row.blocked>0));assert(rows.every(row=>!row.academic?.metrics?.h_index&&!row.academic?.metrics?.i10_index));
});
test('verified author homepage supplies academic links while already complete providers are not fetched',async()=>{
 const scholar='https://scholar.google.com/citations?user=Alice123',rg='https://www.researchgate.net/profile/Alice-Smith',calls=[];
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],institution:'Example University',papers:[],profile_url:'https://example.edu/alice',researchgate_url:rg,academic_metrics:{best:{publications:{value:25},citations:{value:0},h_index:{value:12}}}};
 const rows=await discoverAcademicProfiles(person,parseHTML,{missingOnly:true,resolve:async()=>['8.8.8.8'],fetcher:async value=>{const url=new URL(value);calls.push(url.href);if(url.href===person.profile_url)return new Response('<h1>Alice Smith</h1><a href="'+scholar+'">Scholar</a><a href="'+rg+'">RG</a>');if(url.hostname==='scholar.google.com'&&url.pathname==='/citations')return new Response('<h1>Alice Smith</h1><table id="gsc_rsb_st"><tr><td>i10-index</td><td>18</td></tr></table>');return new Response('<rss></rss>');}});
 assert(!calls.includes(rg));const patch=academicInformationPatch(person,rows,{missingOnly:true});assert.equal(patch.scholar_url,scholar);assert.equal(patch.academic_metrics.best.i10_index.value,18);assert.equal(patch.academic_metrics.best.citations.value,0);assert.equal(patch.researchgate_url,undefined);
});
test('academic URLs identify actual author profiles and discard tracking, publications and spoofed hosts',()=>{
 assert.deepEqual(academicProfileURL('https://scholar.google.com/citations?hl=en&user=abcdEFG'),{provider:'scholar',url:'https://scholar.google.com/citations?user=abcdEFG'});
 assert.equal(academicProfileURL('https://www.researchgate.net/profile/Alice-Smith/').provider,'researchgate');
 assert.equal(academicProfileURL('https://www.researchgate.net/profile/Alice-Smith/stats?ev=prf_overview').url,'https://www.researchgate.net/profile/Alice-Smith');
 for(const url of ['https://scholar.google.com.evil.org/citations?user=abcdEFG','https://www.researchgate.net/publication/123','https://scholar.google.com/citations?view_op=search_authors','http://scholar.google.com/citations?user=abcdEFG'])assert.equal(academicProfileURL(url),null);
});
test('Scholar reads lifetime metrics, not recent years, and refuses a partial publication total',()=>{
 const html='<table id="gsc_rsb_st"><tr><td>Citations</td><td>12,345</td><td>4,321</td></tr><tr><td>h-index</td><td>42</td><td>30</td></tr><tr><td>i10-index</td><td>60</td><td>33</td></tr></table><tr class="gsc_a_tr"></tr>';
 assert.deepEqual(parseAcademicMetrics(html,'scholar',parseHTML),{citations:12345,h_index:42,i10_index:60});
 assert.equal(parseAcademicMetrics(html+'<button id="gsc_bpf_more" disabled></button>','scholar',parseHTML).publications,1);
});
test('RG metrics exclude reads, recommendations and estimated abbreviated numbers',()=>{
 assert.deepEqual(parseAcademicMetrics('<html><body><main>Publications (245) Citations 12,345 h-index 43 Reads 999999</main></body></html>','researchgate',parseHTML),{publications:245,citations:12345,h_index:43});
 assert.deepEqual(parseAcademicMetrics('<main>Reads 9999 Citations 1.2k</main>','researchgate',parseHTML),{});
 assert.equal(orcidPublicationCount({group:[{'work-summary':[{type:'journal-article'},{type:'journal-article'}]},{'work-summary':[{type:'preprint'}]},{'work-summary':[{type:'data-set'}]}]}),2);
});
test('metrics select the maximum per field across verified providers and retain evidence on source outages',()=>{
 const s={provider:'scholar',url:'https://scholar.google.com/citations?user=abcd',checked_at:'2026-10-26',metrics:{citations:100,h_index:10,i10_index:12}},r={provider:'researchgate',url:'https://www.researchgate.net/profile/Alice',checked_at:'2026-10-26',metrics:{publications:30,citations:120,h_index:9}};
 const best=bestAcademicMetrics([s,r]);assert.equal(best.citations.value,120);assert.equal(best.h_index.value,10);assert.equal(best.i10_index.provider,'scholar');assert.equal(best.publications.value,30);
 const patch=academicInformationPatch({scholar_url:'manual',academic_metrics:{sources:[s]}},[{academic:{...s,metrics:{}}},{academic:r}]);assert.equal(patch.scholar_url,undefined);assert.equal(patch.researchgate_url,r.url);assert.equal(patch.academic_metrics.best.h_index.value,10);
 const newer=academicInformationPatch({academic_metrics:{sources:[s]}},[{academic:{...s,metrics:{citations:80},checked_at:'2026-10-27'}}]);assert.equal(newer.academic_metrics.best.citations.value,80);assert.equal(newer.academic_metrics.best.h_index.value,10);
});

test('indexed Scholar citations remain explicit and RG stat cards are not confused with navigation or reads',()=>{
 assert.deepEqual(indexedScholarMetrics('Alice Smith — Cited by 12,345 — Example University'),{citations:12345});assert.deepEqual(indexedScholarMetrics('Cited by 1.2k'),{});
 const html='<main><div>Publications</div><section><span>9,876</span><span>Citations</span></section><section><span>200</span><span>Publications</span></section><section><span>h-index</span><span>36</span></section><div>999,999 Reads</div></main>';
 assert.deepEqual(parseAcademicMetrics(html,'researchgate',parseHTML),{publications:200,citations:9876,h_index:36});
});

test('ORCID record links fill only missing fields and do not depend on AI extraction',async()=>{
 const {verifiedOrcidFields,authorInformationPatch}=await import('../supabase/functions/_shared/author-information.js');
 const orcid='0000-0002-1825-0097';
 const identity_fields=verifiedOrcidFields({'researcher-urls':{'researcher-url':[
  {'url-name':'Personal homepage',url:{value:'https://www.example.edu/people/researcher'}},
  {'url-name':'Scholar',url:{value:'https://scholar.google.com/citations?user=Example1&hl=en'}},
  {'url-name':'ResearchGate',url:{value:'https://www.researchgate.net/profile/Example-Author'}}
 ]}},orcid);
 const sources=[{url:'https://orcid.org/'+orcid,text:'Verified profile',identity_fields}];
 const patch=authorInformationPatch({},{profile_url:'https://www.example.edu/previous'}, {},sources);
 assert.equal(patch.orcid,orcid);
 assert.equal(patch.scholar_url,'https://scholar.google.com/citations?user=Example1');
 assert.equal(patch.researchgate_url,'https://www.researchgate.net/profile/Example-Author');
 assert.equal(patch.profile_url,undefined);
});

test('refresh reads verified Scholar hits from HTML and recomputes saved metrics',async()=>{
 const url='https://scholar.google.com/citations?user=Alice123';
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],institution:'Example University',papers:[]};
 const rows=await discoverAcademicProfiles(person,parseHTML,{
  missingOnly:false,resolve:async()=>['8.8.8.8'],fetcher:async address=>{
   const hostname=new URL(address).hostname;
   if(hostname==='www.google.com')return new Response('<div class="g"><a href="'+url+'"><h3>A. Smith</h3></a> Example University</div>');
   if(hostname==='scholar.google.com')return new Response('<html><body><h1>A. Smith</h1><p>Example University</p><table id="gsc_rsb_st"><tr><td>Citations</td><td>21</td></tr><tr><td>i10-index</td><td>3</td></tr></table></body></html>');
   return new Response('<rss></rss>');
  }
 });
 const old={provider:'scholar',url,checked_at:'2026-01-01',metrics:{citations:27},metric_methods:{citations:'indexed_snippet'}};
 const patch=academicInformationPatch({academic_metrics:{sources:[old]}},rows);
 assert.equal(patch.scholar_url,url);
 assert.equal(patch.academic_metrics.best.citations.value,21);
 assert.equal(patch.academic_metrics.best.i10_index.value,3);
});


test('an ORCID-linked lab homepage supplies both profiles even with a generic title and a blocked ResearchGate page',async()=>{
 const {discoverAuthorInformation,authorInformationPatch}=await import('../supabase/functions/_shared/author-information.js');
 const orcid='0000-0002-1825-0097',homepage='https://faculty.example.edu/quantum-research';
 const scholar='https://scholar.google.com/citations?user=Alice123',gate='https://www.researchgate.net/profile/Alice-Smith';
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],institution:'Example University',orcid,papers:[]};
 const rows=await discoverAuthorInformation(person,parseHTML,{resolve:async()=>['8.8.8.8'],fetcher:async address=>{
  const url=new URL(address);
  if(url.hostname==='pub.orcid.org'&&url.pathname.endsWith('/person'))return Response.json({'researcher-urls':{'researcher-url':[
   {'url-name':'Lab homepage',url:{value:homepage}}
  ]}});
  if(url.href===homepage)return new Response('<title>Quantum lab</title><a href="'+scholar+'">Google Scholar</a><a href="'+gate+'">ResearchGate</a>');
  if(url.hostname==='scholar.google.com'&&url.searchParams.get('user')==='Alice123'){
   assert.equal(url.searchParams.get('hl'),'en');
   return new Response('<div id="gsc_prf_in">Alice Smith (王丽)</div><table id="gsc_rsb_st"><tr><td>Citations</td><td>314</td></tr><tr><td>h-index</td><td>9</td></tr><tr><td>i10-index</td><td>12</td></tr></table>');
  }
  return new Response('',{status:403});
 }});
 const patch=authorInformationPatch(person,{}, {},rows);
 assert.equal(patch.profile_url,homepage);
 assert.equal(patch.scholar_url,scholar);
 assert.equal(patch.researchgate_url,gate);
 assert.equal(patch.academic_metrics.best.citations.value,314);
 assert.equal(patch.academic_metrics.best.h_index.value,9);
 assert.equal(patch.academic_metrics.best.i10_index.value,12);
});


test('search results can verify both homepage URLs from an ORCID and a library paper without fetching the profile pages',async()=>{
 const scholar='https://scholar.google.com/citations?user=Alice123',gate='https://www.researchgate.net/profile/Alice-Smith';
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],orcid:'0000-0002-1825-0097',
  institution:'Example University',papers:[{title:'Characterizing Learning Outcomes in Networked Communities'}],
  academic_metrics:{best:Object.fromEntries(['publications','citations','h_index','i10_index'].map(field=>[field,{value:20}]))}};
 const requestedProfiles=[];
 const rows=await discoverAcademicProfiles(person,parseHTML,{missingOnly:true,resolve:async()=>['8.8.8.8'],fetcher:async input=>{
  const url=new URL(input);
  if(academicProfileURL(input)){requestedProfiles.push(input);return new Response('',{status:403});}
  if(url.hostname!=='www.bing.com')return new Response('',{status:403});
  const query=url.searchParams.get('q').toLowerCase();
  const hit=(href,title,snippet,cite='')=>'<li class="b_algo"><h2><a href="'+href+'">'+title+'</a></h2><cite>'+cite+'</cite><div class="b_caption"><p>'+snippet+'</p></div></li>';
  if(query.includes('researchgate'))return new Response('<ul>'+hit('/ck/a?opaque=1','Alice Smith | Research profile',person.papers[0].title,'researchgate.net › profile › Alice-Smith')+
   hit('https://www.researchgate.net/profile/Other-Alice-Smith','Alice Smith | ResearchGate','Example University')+'</ul>');
  return new Response('<ul>'+hit(scholar,'Alice Smith - Google Scholar','ORCID '+person.orcid)+
   hit('https://scholar.google.com/citations?user=Wrong987','Alice Smith - Google Scholar','Example University · ORCID 0000-0001-2345-6789')+'</ul>');
 }});
 const patch=academicInformationPatch(person,rows,{missingOnly:true});
 assert.equal(patch.scholar_url,scholar);
 assert.equal(patch.researchgate_url,gate);
 assert.deepEqual(requestedProfiles,[]);
 assert.equal(patch.academic_metrics,undefined);
});

test('inconsistent citation counts in indexed excerpts keep the verified link without guessing a count',async()=>{
 const gate='https://www.researchgate.net/profile/Alice-Smith';
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],institution:'Example University',papers:[]};
 const rows=await discoverAcademicProfiles(person,parseHTML,{resolve:async()=>['8.8.8.8'],fetcher:async input=>{
  const url=new URL(input);
  const query=url.searchParams.get('q')?.toLowerCase();
  if(!query?.includes('researchgate'))return new Response('',{status:403});
  const count=url.hostname==='www.google.com'?110:100;
  return new Response('<article class="b_algo"><h2><a href="'+gate+'">Alice Smith | ResearchGate</a></h2><div class="b_caption"><p>Example University · '+count+' Citations · 9 h-index</p></div></article>');
 }});
 const patch=academicInformationPatch(person,rows);
 assert.equal(patch.researchgate_url,gate);
 assert.equal(patch.academic_metrics.best.citations,undefined);
 assert.equal(patch.academic_metrics.best.h_index.value,9);
 assert.equal(patch.academic_metrics.best.h_index.method,'indexed_snippet');
});


test('a duplicate Google Scholar snippet in a second search retains the verified profile record',async()=>{
 const {discoverAuthorInformation,authorInformationPatch}=await import('../supabase/functions/_shared/author-information.js');
 const scholar='https://scholar.google.com/citations?user=Alice123';
 const person={english_name:'Alice Smith',aliases:['Alice Smith'],original_names:['Alice Smith'],institution:'Example University',papers:[]};
 const rows=await discoverAuthorInformation(person,parseHTML,{resolve:async()=>['8.8.8.8'],fetcher:async input=>{
  const url=new URL(input),query=url.searchParams.get('q');
  if(url.hostname!=='www.google.com'||!query?.includes('Google Scholar')&&!query?.includes('site:scholar'))return new Response('',{status:403});
  const snippet=query.includes('h-index')?'Example University':'Example University - Cited by 213';
  return new Response('<div class="g"><a href="'+scholar+'"><h3>Alice Smith - Google Scholar</h3></a><div class="VwiC3b">'+snippet+'</div></div>');
 }});
 const patch=authorInformationPatch(person,{}, {},rows);
 assert.equal(patch.scholar_url,scholar);
 assert.equal(patch.academic_metrics.best.citations.value,213);
 assert.equal(patch.academic_metrics.best.citations.method,'indexed_snippet');
});
