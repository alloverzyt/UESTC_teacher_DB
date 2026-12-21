'use strict';
const assert = require('node:assert/strict');
const {load,encrypt,decrypt} = require('./vault.cjs');
const {randomBytes} = require('node:crypto');
const service = require('./start.cjs');
const key=randomBytes(32), bytes=encrypt({ok:true},key,'test');
assert.deepEqual(decrypt(bytes,key,'test'),{ok:true});
assert.throws(()=>decrypt(bytes,randomBytes(32),'test'));
bytes[bytes.length-1]^=1;
assert.throws(()=>decrypt(bytes,key,'test'));
const data=load('db');
const {teachers,courses,meta}=data.db;
const entries=teachers.flatMap(t=>t.entries);
assert.equal(teachers.length,meta.teacherCount);
assert.equal(courses.length,meta.courseCount);
assert.equal(entries.length,meta.entryCount);
assert.equal(data.db.notes.length,meta.noteCount);
for (const item of entries.concat(data.db.notes)) {
  if(item.sources.includes('2026-2027选课指南.pdf')) {
    assert(item.pages['2026-2027选课指南.pdf'].every(n=>Number.isInteger(n) && n>=3 && n<=65));
  }
}
for(const s of meta.sources) {
  const count=s.kind==='catalog' ? teachers.flatMap(t=>Object.values(t.courseSources)).filter(a=>a.includes(s.name)).length : entries.filter(e=>e.sources.includes(s.name)).length;
  assert.equal(count,s.count);
}
const server=service(data);
server.listen(0,'127.0.0.1',async()=>{
  const origin='http://127.0.0.1:'+server.address().port;
  const post=async(name,body={})=>{
    const r=await fetch(origin+'/api/'+name,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal(r.status,200); return r.json();
  };
  try {
    const m=await post('meta'); assert.equal(m.meta.version,'3.1.0');
    assert((await post('search',{q:'微积分2：高中喜、李红'})).batch.groups[0][1].rows.some(r=>r.entries.length));
    const notes=await post('notes'); assert.equal(notes.total,m.meta.noteCount); assert(notes.items.length<=10);
    const first=await post('search'); assert.equal(first.items.length,40);
    assert(!first.items.some(t=>'entries' in t));
    assert.equal((await post('search',{q:'lihong'})).items[0].name,'李红');
    assert.equal((await post('search',{q:'微积分：高建、李红\n体育：马强、梁媛'})).batch.count,4);
    assert.equal((await post('teacher',{name:'何军华'})).teacher.name,'何军华');
    if (process.env.PAGES_URL) {
      const pages=new URL(process.env.PAGES_URL).origin;
      const headers={origin:pages,'access-control-request-method':'POST','access-control-request-headers':'content-type'};
      const cors=await fetch(origin+'/api/meta',{method:'OPTIONS',headers});
      assert.equal(cors.status,204);
      assert.equal(cors.headers.get('access-control-allow-origin'),pages);
      const r=await fetch(origin+'/api/meta',{method:'POST',headers:{origin:pages,'content-type':'application/json'},body:'{}'});
      assert.equal((await r.json()).meta.version,meta.version);
    }
    assert((await post('search',{category:'人类文明'})).total>0);
    console.log('v3 校验通过',meta.teacherCount,meta.courseCount,meta.entryCount,m.reviewedCount);
  } finally { server.close(); }
});
