import assert from 'node:assert/strict';

export async function acceptance({origin,client}) {
  assert.equal(new URL(origin).hostname,'127.0.0.1');
  const {rows}=await client.query("SELECT slug,state,domains FROM club.events");
  assert.deepEqual(rows,[{slug:'sample-event',state:'draft',domains:['example.test']}]);
  for(const route of ['/api/admin/events','/api/desk/events','/api/worker']){
    const response=await fetch(origin+route,{redirect:'manual'});
    assert.ok([401,403].includes(response.status),route+' returned '+response.status);
  }
  console.log('Local draft and anonymous access checks passed.');
}
