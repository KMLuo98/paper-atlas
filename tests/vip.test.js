import assert from 'node:assert/strict';
import test from 'node:test';
import {adminAction} from '../supabase/functions/_shared/admin.js';

const member='12345678-1234-1234-1234-123456789012';
const admin='87654321-1234-1234-1234-123456789012';
class HTTPError extends Error {
  constructor(status,message) {
    super(message);
    this.status=status;
  }
}

function fixture({passwordChange=false}={}) {
  const memberships=new Map();
  const profiles=[{id:admin,username:'admin'},{id:member,username:'member'}];
  const service={
    rpc:async()=>({data:[]}),
    from(table){
      let id;
      return {
        select(){return this;},
        eq(key,value){id=value;return this;},
        order(){return this;},
        async range(){return {data:profiles};},
        async in(key,ids){
          assert.equal(table,'account_vip_memberships');
          return {data:ids.filter(id=>memberships.get(id)).map(user_id=>({user_id}))};
        },
        async maybeSingle(){
          if(table==='profiles')return {data:profiles.find(profile=>profile.id===id)};
          if(table==='admin_users')return {data:id===admin?{must_change_password:passwordChange}:null};
          assert.equal(table,'account_vip_memberships');
          return {data:{enabled:memberships.get(id)}};
        },
        async upsert(row){
          assert.equal(table,'account_vip_memberships');
          memberships.set(row.user_id,row.enabled);
          return {};
        }
      };
    }
  };
  return {run:(userId,action,body={})=>adminAction({service,userId,action,body,HTTPError}),memberships};
}

test('only administrators with an updated password can enable or disable VIP',async()=>{
  const f=fixture();
  const payload={user_id:member,enabled:true,is_admin:true};
  await assert.rejects(f.run(member,'admin_set_vip',payload),{status:403});
  await assert.rejects(fixture({passwordChange:true}).run(admin,'admin_set_vip',payload),{status:403});
  await assert.rejects(f.run(admin,'admin_set_vip',{...payload,enabled:'true'}),{status:400});
  assert.equal(f.memberships.size,0);
  assert.deepEqual(await f.run(admin,'admin_set_vip',payload),{ok:true,is_vip:true});
  assert.deepEqual(await f.run(member,'admin_status'),{is_admin:false,must_change_password:false,is_vip:true});
  const {users}=await f.run(admin,'admin_users');
  assert.equal(users.find(user=>user.id===member).is_vip,true);
  assert.equal(users.find(user=>user.id===admin).is_vip,false);
  assert.deepEqual(await f.run(admin,'admin_set_vip',{...payload,enabled:false}),{ok:true,is_vip:false});
  assert.equal((await f.run(member,'admin_status')).is_vip,false);
});
