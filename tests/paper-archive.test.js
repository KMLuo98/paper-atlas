import assert from 'node:assert/strict';
import test from 'node:test';
import {archiveReferenceAction,createArchiveDownload,libraryProjectURL,paperArchiveURL} from '../supabase/functions/_shared/paper-archive.js';

const owner='12ca8945-7fe1-494c-ae0d-87a2e9fb5dce';
const paperId='f5862eaa-5b42-4c67-8208-1ed95ed4dfc2';
const filePath=owner+'/'+paperId+'.pdf';
const signedURL=paperArchiveURL+'/storage/v1/object/sign/papers/'+filePath+'?token=fixture';
const authorized={paper_id:paperId,owner_id:owner,path:filePath,filename:'Published paper.pdf'};
const post=token=>new Request(paperArchiveURL+'/functions/v1/archive-paper-download',{
  method:'POST',headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify({paper_id:paperId})
});

test('the archive verifies current ownership and signs only the matching legacy PDF',async()=>{
  const filters=[];
  const service={
    from(table){
      assert.equal(table,'papers');
      return {
        select(){return this;},
        eq(name,value){filters.push([name,value]);return this;},
        async maybeSingle(){return {data:{file_path:filePath}};}
      };
    },
    storage:{from(bucket){
      assert.equal(bucket,'papers');
      return {async createSignedUrl(path,expiry,options){
        assert.equal(path,filePath);
        assert.equal(expiry,300);
        assert.equal(options.download,authorized.filename);
        return {data:{signedUrl:signedURL}};
      }};
    }}
  };
  const handler=createArchiveDownload({service,request:async(url,options)=>{
    assert.equal(url,libraryProjectURL+'/functions/v1/library-api');
    assert.equal(options.headers.Authorization,'Bearer pa_test_token');
    assert.deepEqual(JSON.parse(options.body),{action:archiveReferenceAction,paper_id:paperId});
    return Response.json(authorized);
  }});
  const result=await handler(post('pa_test_token'));
  assert.equal(result.status,200);
  assert.equal((await result.json()).url,signedURL);
  assert.deepEqual(filters,[['id',paperId],['user_id',owner],['file_path',filePath]]);
});

test('missing credentials, denied requests and mismatched archive paths never access stored files',async()=>{
  let checks=0;
  const service={from(){assert.fail('Archive metadata must not be queried');}};
  const rejected=createArchiveDownload({service,request:async()=>{
    checks++;
    return Response.json({error:'private'}, {status:403});
  }});
  assert.equal((await rejected(post(''))).status,401);
  assert.equal(checks,0);
  assert.equal((await rejected(post('test-token'))).status,403);
  const invalid=createArchiveDownload({service,request:async()=>Response.json({...authorized,path:'another-owner/paper.pdf'})});
  assert.equal((await invalid(post('test-token'))).status,404);
});
