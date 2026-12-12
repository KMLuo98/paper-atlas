// IEEE's portal confirms delivery before ScholarOne assigns a manuscript ID.
// A submissionBoard UUID is a link, never a manuscript number.
export const IEEE_DASHBOARD='https://ieee.atyponrex.com/submission/dashboard';
const circuits='IEEE Transactions on Circuits and Systems ';
const journals=[
  ['TCAS-I',circuits+'I: Regular Papers',/^(?:ieee)?(?:tcas|transactionsoncircuitsandsystems)(?:i|1)(?:regularpapers)?$/],
  ['TCAS-II',circuits+'II: Express Briefs',/^(?:ieee)?(?:tcas|transactionsoncircuitsandsystems)(?:ii|2)(?:expressbriefs)?$/],
  ['TNNLS','IEEE Transactions on Neural Networks and Learning Systems'],
  ['TCYB','IEEE Transactions on Cybernetics'],
  ['TCNS','IEEE Transactions on Control of Network Systems'],
  ['TAC','IEEE Transactions on Automatic Control'],
  ['TNSE','IEEE Transactions on Network Science and Engineering'],
  ['TSP','IEEE Transactions on Signal Processing'],
  ['TPAMI','IEEE Transactions on Pattern Analysis and Machine Intelligence'],
  ['ACCESS','IEEE Access']
];
const compact=value=>String(value||'').toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]/g,'');
export function ieeeJournal(value){
  const key=compact(value);
  return journals.find(([short,name,pattern])=>pattern?.test(key)||key===compact(name)||key==='ieee'+compact(short)||
    (short!=='ACCESS'&&short!=='TAC'&&key===compact(short)))?.[1]||'';
}
export function ieeeShort(name){
  return journals.find(([,full])=>name===full)?.[0]||'';
}
const ieeeName=/\bIEEE\b/i;
const excluded=/\b(?:submission started|draft submission|submission incomplete|incomplete submission|call for papers|invitation to (?:submit|review|referee)|review(?:er)? (?:invitation|reminder|request)|thank you for (?:agreeing to )?reviewing|request to review|review (?:is )?(?:due|overdue)|your review of|invitation to serve)\b/i;
export function isIEEEMail(mail,body=''){
  const sender=[mail.from_email,mail.from_name,mail.subject].join(' ');
  return ieeeName.test(sender)||(/@(?:[\w.-]+\.)?(?:manuscriptcentral|researchexchange|atyponrex)\.com$/i.test(mail.from_email||'')&&
    (ieeeName.test(body.slice(0,3000))||Boolean(ieeeJournal(mail.from_name))))||/\bTCAS-?(?:I{1,2}|[12])-\d/i.test(sender);
}
export function ieeeCandidate(mail){
  if(excluded.test(mail.subject))return false;
  return /manuscript|submission|submitted|paper (?:id|number)|decision|revise|revision|proofs?|early access|under review|(?:TCAS-?I{1,2}|[A-Z]{2,8})-\d{2,}/i.test([mail.subject,mail.text_body?.slice(0,2500)].join(' '));
}
export function ieeeRevision(number){
  // Only a terminal revision marker following a numeric code counts.
  const suffix=String(number||'').match(/\d[._-]?R([1-9]\d?)$/i);
  return suffix?Number(suffix[1]):null;
}
export function ieeeLink(value){
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
    // Strip tracking parameters. Do not follow action, account or invitation URLs.
    if(u.hostname==='ieee.atyponrex.com'&&/^\/(?:submissionBoard\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|submission\/dashboard)\/?$/i.test(u.pathname))return u.origin+u.pathname;
    if(/^mc(?:\.[a-z0-9-]+)?\.manuscriptcentral\.com$/.test(u.hostname)&&/^\/[\w-]+\/?$/.test(u.pathname)&&!u.search&&!/invite|review|accept|decline|login|password/i.test(u.pathname))return u.origin+u.pathname;
    if(u.hostname==='authorgateway.ieee.org'&&u.pathname==='/')return u.origin+'/';
  }catch{}
  return '';
}
export function ieeeTracking(body){
  const links=[...String(body).matchAll(/https:\/\/[^\s<>"']+/gi)].map(m=>ieeeLink(m[0].replace(/[).,]+$/,''))).filter(Boolean);
  return links.find(link=>link.includes('/submissionBoard/'))||links[0]||IEEE_DASHBOARD;
}
function journalFrom(mail,body,number){
  const subject=String(mail.subject||'').replace(/^(?:action recommended:\s*)?(?:view your submission to|(?:revised )?manuscript submitted to|submission (?:to|received by))\s+/i,'');
  const labelled=body.match(/^(?:journal(?: name)?|publication)\s*:\s*(.+)$/im)?.[1];
  const office=body.match(/(?:editorial (?:office of|staff at)|submitted (?:online )?to|for publication in)\s+(IEEE[^\n]{3,140}?)(?= for (?:consideration|possible)|[.\n]|$)/i)?.[1];
  for(const value of [labelled,mail.from_name,subject,office]){
    const name=String(value||'').replace(/\s+/g,' ').replace(/\s+(?:-|–|—|:)\s+(?:decision|manuscript|submission|notification|receipt|acknowledg|paper|proof).*/i,'').replace(/\s+(?:editorial (?:office|staff)|via scholarone.*)$/i,'').replace(/[.,\s]+$/,'').trim();
    if(ieeeJournal(name))return ieeeJournal(name);
    if(/^(?:IEEE(?:\/[\w-]+)? (?:Transactions|Journal|Open Journal|Access|Letters|[A-Za-z -]+ (?:Letters|Journal|Magazine|Transactions))|Proceedings of the IEEE)\b/i.test(name)&&name.length<170)return name;
  }
  const prefix=number.match(/^(TCAS-?(?:I{1,2}|[12])|[A-Z]{2,10})(?=-\d)/i)?.[1];
  return prefix?ieeeJournal('IEEE '+prefix):'';
}
function numberFrom(subject,body){
  const content=(subject+'\n'+body).normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g,'-');
  const labelled=/(?:manuscript|paper|submission|article)\s*(?:id|number|no\.?|#)\s*(?:is\b|[:：#])?\s*["'“(\[]?([a-z0-9][a-z0-9._/-]{3,89})/ig;
  for(const [,token] of content.matchAll(labelled)){
    const code=token.replace(/[.]+$/,'');
    if(/\d{3}/.test(code)&&!/^10\.\d+\//.test(code)&&!/^[a-f\d]{8}-[a-f\d]{4}-/i.test(code))return code;
  }
  // Subject lines often just give the code, e.g. "TCAS-I-01234-2026.R1".
  return content.match(/\b((?:TCAS-?(?:I{1,2}|[12])|[A-Z][A-Z0-9]{1,10})(?:-[A-Z]{1,4})?-\d{2,7}(?:-\d{2,7}){1,3}(?:[._-]?R\d{1,2})?)\b/)?.[1]||'';
}
function ieeeProgress(subject,body,number){
  const field=body.match(/^(?:(?:submission|current|manuscript|paper)\s+)?(?:status|decision)\s*:\s*(.+)$/im)?.[1];
  // Decision letters often quote the original submission or include reviewer suggestions.
  const evidence=[field,subject,body].filter(Boolean);
  const stages=[
    ['rejected',/\b(?:reject(?:ed|ion)?|declined for publication|(?:unable|not able) to accept|cannot (?:be accepted|accept)|not accepted|not suitable for publication|do not recommend .{0,100}for publication)\b/i],
    ['major_revision',/\bmajor revisions?\b/i],
    ['minor_revision',/\bminor revisions?\b/i],
    ['revision_requested',/\b(?:revise and resubmit|revisions? (?:is |are )?(?:required|requested)|(?:invite|ask) you to (?:revise|submit a revision)|please revise your manuscript)\b/i],
    ['withdrawn',/\b(?:has been withdrawn|withdrawal confirmed|^withdrawn$)/i],
    ['published',/\b(?:now (?:available|published) (?:online|in IEEE Xplore)|has been published|^published$|early access publication)\b/i],
    ['proofs',/\b(?:page proofs?|proofs? (?:is |are )?(?:ready|available)|review your proofs?)\b/i],
    ['production',/\b(?:sent to production|in production|entered production)\b/i],
    ['accepted',/^(?:accept(?:ed)?(?: for final submission| \(final files\))?|awaiting final files)$|\b(?:accepted for publication|(?:pleased to|a pleasure to) (?:inform you that .{0,150}accepted|accept your (?:paper|manuscript))|decision\s*[:–-]\s*accept(?:ed)?)\b/i],
    ['decision_pending',/\b(?:awaiting (?:ae |eic |editor )?(?:decision|recommendation)|decision (?:pending|in process))\b/i],
    ['reviews_completed',/\b(?:all reviews (?:are )?(?:completed|received)|required reviews completed)\b/i],
    ['under_review',/\b(?:under (?:peer )?review|awaiting reviewer scores|sent (?:out )?for (?:peer )?review)\b/i],
    ['with_editor',/\b(?:with (?:the )?editor|(?:associate editor|ae|editor) (?:has been )?assigned|awaiting (?:ae|editor|reviewer) (?:selection|assignment)|assigned to (?:an? |the )?(?:associate )?editor)\b/i],
    ['revised_submitted',/\b(?:revised (?:paper|manuscript|version).{0,150}(?:has been (?:successfully )?)?(?:submitted|received)|revision (?:submitted|received)|has been resubmitted|resubmission received)\b/i],
    ['submitted',/\b(?:manuscript submitted|submission received|has been (?:successfully )?submitted|we have received your (?:paper|manuscript|submission)|thank you for submitting|^submitted$)\b/i]
  ];
  for(const line of evidence){
    for(const [stage,pattern] of stages){
      const match=line.match(pattern);
      if(!match)continue;
      if(stage==='accepted'&&/(reviewer|invitation|referee).{0,50}accepted/i.test(line))continue;
      if(line===body&&stage==='submitted'&&/decision|revision (?:due|reminder)/i.test(subject))continue;
      const revised=stage==='submitted'&&(ieeeRevision(number)||/\b(?:your revised manuscript|revision of your manuscript)\b/i.test(body));
      return {status:revised?'revised_submitted':stage,raw_status:line===body?match[0]:line.slice(0,300)};
    }
  }
  return {status:'unknown',raw_status:subject.slice(0,300)};
}
export function ieeeExtract(mail,body){
  const subject=String(mail.subject||'').trim();
  const editorial=body.replace(/\r/g,'').split(/\n\s*(?:on .+ wrote:|[- ]*original message[- ]*|reviewer\s*#?\d*\s*(?:comments|reports?)|comments to the author|sincerely\b|best regards\b)/i)[0].slice(0,14000);
  if(excluded.test(subject)||/\b(?:thanks for starting your submission|manuscripts in draft state|invite you to review|you have agreed to review|submit your review report|thank you for (?:agreeing to review|reviewing)|serve as (?:a )?reviewer)\b/i.test(editorial))return null;
  const number=numberFrom(subject,editorial);
  const journal=journalFrom(mail,editorial,number);
  const title=(editorial.match(/^(?:(?:manuscript|paper|article) )?title\s*:\s*(.+)$/im)?.[1]||
    editorial.match(/(?:entitled|titled|(?:your |the )?(?:manuscript|paper|article)(?:\s+[\w.-]+)?)\s*[:,]?\s*["“]([^"”]{5,1000})["”]/i)?.[1]||
    editorial.match(/^\s*["“]([^"”\n]{8,1000})["”]\s*$/m)?.[1]||'').replace(/^["“]|["”]$/g,'').replace(/\s+/g,' ').trim();
  const authors=(editorial.match(/^(?:(?:all |manuscript )?authors?|author list)\s*:\s*(.+)$/im)?.[1]||'').trim().slice(0,2000);
  // Terms such as "rejection" in a paper's title do not describe a decision.
  const stage=ieeeProgress(subject,editorial.replace(title,''),number);
  if(!number&&(!journal||!title||stage.status==='unknown'))return null;
  if(!journal&&!title&&!/manuscript|paper|submission/i.test(subject))return null;
  return {publisher:'IEEE',journal,title,authors,number,...stage,tracking_url:ieeeTracking(body)};
}
