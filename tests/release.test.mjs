import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('no implicit production owner',async()=>{
  delete process.env.CLUB_OWNER_EMAIL;
  assert.equal((await import('../lib/owner.mjs?unset')).ownerEmail,null);
  process.env.CLUB_OWNER_EMAIL='  Admin@EXAMPLE.TEST ';
  assert.equal((await import('../lib/owner.mjs?set')).ownerEmail,'admin@example.test');
});
test('configuration template contains no values and covers referenced variables',()=>{
  const sample=read('.env.example');
  for(const line of sample.split('\n').filter(s=>s&&!s.startsWith('#'))) assert.match(line,/^[A-Z0-9_]+=$/);
  for(const dir of ['app','components','lib','scripts']){
    for(const path of readdirSync(dir,{recursive:true}).filter(s=>/\.(tsx?|mjs)$/.test(s))){
      for(const [,key] of read(dir+'/'+path).matchAll(/process\.env\.([A-Z0-9_]+)/g)) assert.match(sample,new RegExp('\\b'+key+'\\b'));
    }
  }
});
test('sample event uses a reserved domain and no attendee seed',()=>{
  const migrations=readdirSync('db').map(name=>read('db/'+name)).join('\n');
  assert.match(migrations,/example\.test/);
  assert.doesNotMatch(migrations,/INSERT\s+INTO\s+club\.(registrations|staff|attendance)\b/i);
});
test('PDF font files have TrueType headers',()=>{
  for(const family of ['Sans','SansArabic','NaskhArabic'])assert.equal(readFileSync('assets/fonts/Noto'+family+'-Bold.ttf').readUInt32BE(),65536);
});
