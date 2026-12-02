import test from 'node:test';
import assert from 'node:assert/strict';
import {readRemoteFile,restoreRawFile,recoverStoredCopy} from '../../supabase/functions/mail-api/file-recovery.js';

const account={id:'a',user_id:'u',provider:'imap',sync_state:{folders:[{path:'Sent'}]}},message={id:'m',user_id:'u',account_id:'a',remote_id:'INBOX|5:7',remote_folder:'INBOX',message_id:'<expected@example.org>',raw_path:'u/a/m.eml'};
function fixture({valid='5',matches=[8],ids={7:'other',8:'expected'}}={}){
 const calls=[],client={mailbox:{uidValidity:valid},async getMailboxLock(path,options){calls.push(['lock',path,options]);return{release(){calls.push(['release']);}};},async search(query,options){calls.push(['search',query,options]);return matches;},async fetchOne(id,query){calls.push(['fetch',id,query]);return query.size?{size:30}:ids[id]?{source:new TextEncoder().encode(ids[id])}:null;},async logout(){calls.push(['logout']);},close(){calls.push(['close']);}};
 return {client,calls,connect:async()=>client,parse:async raw=>({messageId:'<'+new TextDecoder().decode(raw)+'@example.org>'})};
}

test('recovery reads with a read-only lock and verifies identity before returning a UID',async()=>{
 const f=fixture();const bytes=await readRemoteFile(account,message,{...f,client:undefined});assert.equal(new TextDecoder().decode(bytes),'expected');
 assert.deepEqual(f.calls[0],['lock','INBOX',{readOnly:true}]);assert.deepEqual(f.calls.at(-1),['logout']);
 assert.ok(f.calls.some(c=>c[0]==='fetch'&&c[1]===7));assert.ok(f.calls.some(c=>c[0]==='fetch'&&c[1]===8));
});
test('a stale UIDVALIDITY never fetches the old UID and a local sent copy uses Message-ID search',async()=>{
 const f=fixture({valid:'6'});await readRemoteFile(account,message,f);assert.ok(!f.calls.some(c=>c[0]==='fetch'&&c[1]===7));
 const local=fixture();await readRemoteFile(account,{...message,remote_id:'local:old-send-key'},local);assert.ok(!local.calls.some(c=>c[0]==='fetch'&&c[1]===7));
});
test('missing or mismatched identities cannot be saved, including across accounts',async()=>{
 await assert.rejects(readRemoteFile(account,{...message,user_id:'other'},fixture()),/无权/);
 await assert.rejects(readRemoteFile(account,{...message,message_id:''},fixture()),/Message-ID/);
 await assert.rejects(readRemoteFile(account,message,fixture({matches:[],ids:{7:'other'}})),/未找到/);
});
test('a missing raw file is uploaded once to its owned path without changing mailbox data',async()=>{
 const uploads=[],service={storage:{from(bucket){assert.equal(bucket,'mail-files');return {download:async()=>({error:{statusCode:'404'}}),upload:async(...args)=>{uploads.push(args);return{};}};}}};
 const result=await restoreRawFile({service,message,readRemote:async()=>new Uint8Array([1,2,3])});assert.equal(result.restored,true);assert.equal(uploads.length,1);assert.equal(uploads[0][0],message.raw_path);assert.equal(uploads[0][2].upsert,false);
 await assert.rejects(restoreRawFile({service,message:{...message,raw_path:'other/secret'},readRemote(){throw Error('Should not run');}}),/路径/);
});
test('temporary Storage failure does not re-download from the original mailbox',async()=>{
 const service={storage:{from(){return{download:async()=>({error:{statusCode:'503'}})};}}};await assert.rejects(restoreRawFile({service,message,readRemote(){throw Error('Should not run');}}),/暂时/);
});

test('stored copies must have the same owner, verified Message-ID and attachment layout',async()=>{
 const filters=[],copies=[{...message,id:'other-owner',user_id:'other',raw_path:'other/file'},{...message,id:'wrong-files',raw_path:'u/wrong',attachments:[{filename:'wrong'}]},{...message,id:'safe-copy',raw_path:'u/same'}];
 const query={select(){return query;},eq(...args){filters.push(args);return query;},neq(){return query;},limit:async()=>({data:copies})},downloads=[];
 const service={from(){return query;},storage:{from(){return{download:async path=>{downloads.push(path);return{data:new Blob(['expected'])};}};}}};
 const bytes=await recoverStoredCopy({service,message,parse:fixture().parse});assert.equal(new TextDecoder().decode(bytes),'expected');assert.deepEqual(downloads,['u/same']);assert.deepEqual(filters,[['user_id','u'],['message_id',message.message_id]]);
});
