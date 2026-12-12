import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyObservation,automaticTrackingLink,candidateMail,canonicalJournal,canonicalNumber,
  manuscriptKey,publisherForJournal,reconcileManuscripts,ruleExtract,statistics,submissionRound
} from '../../supabase/functions/manuscripts-api/core.js';
import {IEEE_DASHBOARD,ieeeTracking} from '../../supabase/functions/manuscripts-api/ieee.js';
import {fetchStatusPage} from '../../supabase/functions/manuscripts-api/publishers.js';
import {submissionDate} from '../src/submission-date.js';

const journal='IEEE Transactions on Circuits and Systems I: Regular Papers';
const title='A synthetic network with adaptive circuits';
const number='TCAS-I-01234-2026';
const portal={from_name:journal,from_email:'no-reply@researchexchange.com',subject:'Manuscript submitted to '+journal};
const confirmation='Your manuscript entitled "'+title+'" has been successfully submitted online through the IEEE Publishing Portal.\nYou will receive a follow-up email with your Manuscript ID and any other relevant information.';
const initial=ruleExtract(portal,confirmation);
const scholar=(subject,body)=>ruleExtract({from_email:'onbehalfof@manuscriptcentral.com',from_name:'IEEE TCAS-I',subject},body);
const notice=scholar('Manuscript ID '+number,'Your manuscript entitled "'+title+'" has been successfully submitted.\nAuthors: A. Researcher, B. Researcher');
const event=(r,day)=>({...r,source:'email',source_id:'id-'+day,date:'2026-10-0'+day+'T09:20:00Z'});
const empty=()=>({manuscripts:[],stats_offsets:{},tombstones:[]});

test('IEEE confirmation can precede the actual ScholarOne ID, with no fabricated authors',()=>{
  assert.equal(candidateMail({...portal,text_body:'/* CSS reset */'}),true);
  assert.deepEqual([initial.publisher,initial.journal,initial.number,initial.title,initial.authors,initial.status],['IEEE',journal,'',title,'','submitted']);
  assert.equal(initial.tracking_url,IEEE_DASHBOARD);
  assert.equal(automaticTrackingLink({journal:'TCAS-I'}),IEEE_DASHBOARD);
  assert.equal(publisherForJournal('IEEE Access'),'IEEE');
  assert.equal(canonicalJournal('TCAS-I'),journal);
  assert.notEqual(canonicalJournal('TCAS-II'),journal);
  assert.equal(canonicalJournal('Access'),'Access');
});
test('draft, reviewer and solicitation mail do not create submissions',()=>{
  for(const subject of ['Submission started for '+journal,'Invitation to review manuscript '+number,'Reviewer reminder','Call for papers']){
    assert.equal(candidateMail({...portal,subject}),false);
    assert.equal(ruleExtract({...portal,subject},confirmation),null);
  }
  assert.equal(scholar('Manuscript '+number,'We invite you to review this manuscript.'),null);
  assert.equal(scholar('Decision on manuscript '+number,'A reviewer accepted an invitation.' ).status,'unknown');
});
test('one record and one journal total regardless of receipt order and repeats',()=>{
  assert.equal(notice.number,number);
  for(const order of [[1,2],[2,1]]){
    const data=empty();
    for(const day of [...order,...order])applyObservation(data,event(day===1?initial:notice,day));
    reconcileManuscripts(data);
    assert.equal(data.manuscripts.length,1);
    const item=data.manuscripts[0];
    assert.equal(item.events.length,2);assert.equal(item.number,number);
    assert.deepEqual(item.number_history,[number]);assert.equal(item.authors,'A. Researcher, B. Researcher');
    assert.equal(submissionDate(item),'2026-10-01T09:20:00.000Z');
    assert.equal(statistics(data)[0].total,1);
  }
});
test('review decisions, revision receipt and production remain separate stages on one card',()=>{
  const data=empty();
  const item=applyObservation(data,event(initial,1));
  applyObservation(data,event(notice,2));
  for(const [day,body,code,status] of [
    [3,'Status: Awaiting Reviewer Scores',number,'under_review'],
    [4,'Decision: Major Revision\nReviewer Comments:\nReject.',number,'major_revision'],
    [5,'Your revised manuscript has been submitted.',number+'.R1','revised_submitted'],
    [6,'Status: Awaiting AE Recommendation',number+'.R1','decision_pending'],
    [7,'Your manuscript has been accepted for publication.',number+'.R1','accepted'],
    [8,'Your page proofs are ready.',number+'.R1','proofs'],
    [9,'Your article is now available in IEEE Xplore.',number+'.R1','published']
  ]){
    const obs=scholar('IEEE TCAS-I - Manuscript ID '+code,body);
    applyObservation(data,event(obs,day));assert.equal(item.status,status,body);
    assert.equal(submissionRound(item),day<5?1:2);
  }
  assert.equal(data.manuscripts.length,1);assert.equal(statistics(data)[0].accepted,1);
  assert.equal(canonicalNumber('EXR1134','IEEE'),'EXR1134');
  assert.equal(canonicalNumber(number+'.R2','IEEE'),number);
  assert.equal(canonicalNumber('TGRS-2026-01002','IEEE'),'TGRS-2026-01002');
});
test('manual changes, archived records and permanent deletion survive a later ID',()=>{
  const data=empty(),item=applyObservation(data,event(initial,1));
  item.title='Edited title';item.authors='Manual';item.tracking_url='https://example.test/author';item.manual_fields=['title','authors'];item.tracking_mode='manual';
  item.archived_at='2026-10-01';applyObservation(data,event(notice,2));
  assert.equal(data.manuscripts.length,1);assert.equal(item.number,'');
  item.archived_at=null;applyObservation(data,event(notice,2));
  assert.equal(data.manuscripts.length,1);assert.equal(item.number,number);
  assert.equal(item.authors,'Manual');assert.equal(item.title,'Edited title');assert.equal(item.tracking_url,'https://example.test/author');
  const removed=empty();removed.tombstones=[manuscriptKey(initial)];reconcileManuscripts(removed);
  applyObservation(removed,event(initial,1));applyObservation(removed,event(notice,2));assert.equal(removed.manuscripts.length,0);
});
test('same title cannot merge two distinct formal numbers or neighboring journals',()=>{
  const data=empty();
  applyObservation(data,event(initial,1));
  applyObservation(data,event({...initial,journal:'TCAS-II'},2));
  applyObservation(data,event({...initial,title:'An unrelated circuit paper'},3));
  applyObservation(data,event(notice,4));
  applyObservation(data,event({...notice,number:'TCAS-I-99123-2026'},5));
  reconcileManuscripts(data);assert.equal(data.manuscripts.length,4);
});
test('prefer verified portal links, never issue requests to sign-in or emailed actions',async()=>{
  const board='https://ieee.atyponrex.com/submissionBoard/12345678-0000-0000-0000-123456789abc';
  assert.equal(ieeeTracking('https://mc.manuscriptcentral.com/tcas1\n'+board+'?utm_source=mail'),board);
  for(const link of ['https://ieee.atyponrex.com.example.org/submission/dashboard','https://mc.manuscriptcentral.com/tcas1?URL_MASK=token','https://ieee.atyponrex.com/confirm-author','https://malicious.invalid/status']){
    assert.equal(ieeeTracking(link),IEEE_DASHBOARD);
  }
  const data=empty(),item=applyObservation(data,event({...initial,tracking_url:board},1));
  applyObservation(data,event(notice,2));
  assert.equal(item.tracking_url,board);
  assert.deepEqual((await fetchStatusPage({...item,tracking_url:'https://mc.manuscriptcentral.com/tcas1'})).events,[]);
});
