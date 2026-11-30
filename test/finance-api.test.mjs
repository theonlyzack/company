import assert from 'node:assert/strict';
import test from 'node:test';
import {changeRecord,memberRows} from '../server/finance.mjs';
import {limitMember} from '../server/tools.mjs';
const owner='00000000-0000-4000-9000-000000000001';
const key='00000000-0000-4000-9000-000000000002';
const requireValue=(value,message)=>{if(!value)throw Error(message);};

test('Finance operations scope mutations to the verified owner and reject ownership overrides',async()=>{
  const calls=[];
  const db=async(path,options)=>{calls.push({path,...options});return [{id:key}];};
  await changeRecord(db,owner,{table:'transactions',operation:'create',values:{name:'Rent',amount:250,currency:'MAD'}},requireValue);
  assert.equal(calls[0].data.user_id,owner);
  await changeRecord(db,owner,{table:'transactions',operation:'update',id:key,values:{amount:150}},requireValue);
  assert.ok(calls[1].path.endsWith('id=eq.'+key+'&user_id=eq.'+owner));
  for(const input of [{table:'tool_subscriptions',operation:'create',values:{plan:'pro'}},{table:'transactions',operation:'update',id:key,values:{user_id:key}},{table:'transactions',operation:'delete',id:'invalid'}]){
    await assert.rejects(changeRecord(db,owner,input,requireValue));
  }
  assert.equal(calls.length,2);
});
test('Financial data collection continues past a database page limit',async()=>{
  const records=Array.from({length:12},(_,i)=>({id:i}));
  const db=async(path)=>{
    const params=new URL(path,'https://db.test').searchParams;
    assert.equal(params.get('user_id'),'eq.'+owner);
    const start=Number(params.get('offset'));
    return records.slice(start,start+Math.min(5,Number(params.get('limit'))));
  };
  assert.deepEqual(await memberRows(db,'transactions',owner),records);
});
test('Member write burst limit resets without blocking another account',()=>{
  for(let i=0;i<120;i++) assert.equal(limitMember(owner,1),true);
  assert.equal(limitMember(owner,1),false);
  assert.equal(limitMember(key,1),true);
  assert.equal(limitMember(owner,60002),true);
});
