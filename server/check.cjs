'use strict';
// MIT software | NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const version='4.0.0';
const root=path.resolve(__dirname,'..');
const bundle=fs.readFileSync(path.join(root,'bundle',version+'.aesgcm'));
assert(bundle.subarray(0,12).equals(Buffer.from('UESTC:'+version+'\n')));
const createSearch=require('../assets/search.js');
if(process.argv.includes('--public')) {
  assert(fs.readFileSync(path.join(root,'assets/edition.js'),'utf8').includes("const version='"+version+"'"));
  console.log('Edition header OK');process.exit(0);
}
const key=fs.readFileSync(path.join(root,'../uestc-private-v3/release/public-'+version+'.bin'));
const calls=[];
const read=vm.runInNewContext(fs.readFileSync(path.join(root,'assets/edition.js'),'utf8')+'\nloadEdition',{
  location:{hostname:'alloverzyt.github.io'},crypto:require('node:crypto').webcrypto,TextEncoder,Blob,Response,DecompressionStream,
  fetch:async url=>{calls.push(url);return new Response(url.startsWith('bundle/')?bundle:key);}
});
(async()=>{
  const data=await read();
  assert.deepEqual(JSON.parse(JSON.stringify(data)),require('./public-data.cjs')(require('./vault.cjs').load('db')));
  const {teachers,courses,meta}=data.db;
  assert.equal(teachers.length,meta.teacherCount);assert.equal(courses.length,meta.courseCount);
  assert.equal(teachers.flatMap(t=>t.entries).length,meta.entryCount);assert.equal(data.db.notes.length,meta.noteCount);
  const query=createSearch(data.db),search=q=>query({q,courseTag:'',tags:[],offset:0});
  assert.equal(search('').items.length,40);assert.equal(search('lihong').items[0].name,'李红');
  const lihong = teachers.find(t=>t.name==='李红');
  assert(lihong.courseTags.includes('微积分') && lihong.courseTags.includes('微积分Ⅰ') && lihong.courseTags.includes('微积分Ⅱ'));
  assert.equal(query.filterEntriesByCourse(lihong.entries,'微积分').all.length, lihong.entries.length);
  assert.equal(search('微积分：高建、李红\n体育：马强、梁媛').batch.count,4);
  assert.equal(data.faculty.faculty['何军华'].slug,'hejunhua');
  assert.equal(calls.length,2);assert.equal(calls.filter(x=>x.startsWith('https:')).length,1);
  console.log('Browser data checks OK',meta.version,teachers.length,meta.entryCount,meta.noteCount);
})();
