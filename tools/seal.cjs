'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {privateDir,repoVault,createKey,readKey,encrypt,decrypt,load} = require('../server/vault.cjs');
const files = ['guide2021.json','guide2024.json','advice.json','fresh.json','catalog.json','sheet.json','word.json','faculty.js','base.xlsx','extra-guide.json','extra-sheet.json','course-notes.json'];
files.push('26a.json','26b.json','26c.json','26d.json');
const file = name => path.join(privateDir,name);
const read = name => fs.readFileSync(file(name),'utf8');
const parse = name => JSON.parse(read(name).split(/^[^=]+?=\s*/)[1].trim().replace(/;$/, ''));

if (process.argv[2] === '--init') {
  if (fs.existsSync(file('db.enc')) || fs.existsSync(file('inputs.enc')) || fs.existsSync(path.join(repoVault,'db.aesgcm'))) throw Error('已有数据，请恢复原密钥。');
  createKey();
} else if (process.argv[2] === '--restore') {
  const originals = load('inputs');
  fs.mkdirSync(privateDir,{recursive:true});
  for (const name of files) {
    if (Object.hasOwn(originals,name) && !fs.existsSync(file(name))) {
      const data = name==='base.xlsx' ? Buffer.from(originals[name],'base64') : originals[name];
      fs.writeFileSync(file(name), data, {flag:'wx',mode:0o600});
    }
  }
} else {
  const key = readKey();
  const db = parse('teachers-v3.js'), faculty = parse('faculty.js');
  assert.equal(db.meta.version,'3.1.0');
  assert.equal(db.teachers.length,db.meta.teacherCount);
  assert.equal(db.teachers.reduce((n,t)=>n+t.entries.length,0),db.meta.entryCount);
  assert.equal(Object.keys(faculty.faculty).length,faculty.meta.count);
  const inputs = Object.fromEntries(files.map(n=>[n,n==='base.xlsx' ? fs.readFileSync(file(n)).toString('base64') : read(n)]));
  fs.mkdirSync(repoVault,{recursive:true});
  for (const [purpose,data] of Object.entries({inputs,db:{db,faculty}})) {
    const bytes = encrypt(data,key,purpose);
    assert.deepEqual(decrypt(bytes,key,purpose),data);
    const dest = file(purpose+'.enc');
    fs.writeFileSync(dest+'.tmp',bytes,{flag:'wx',mode:0o600});
    fs.renameSync(dest+'.tmp',dest);
    fs.writeFileSync(path.join(repoVault,purpose+'.aesgcm.tmp'),bytes);
    fs.renameSync(path.join(repoVault,purpose+'.aesgcm.tmp'),path.join(repoVault,purpose+'.aesgcm'));
  }
  console.log('私有数据包已加密并回读校验。');
}
