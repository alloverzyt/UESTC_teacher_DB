'use strict';
// 通过 SSH 标准输入传输运行数据，在目标主机用独立密钥封装，不落盘明文。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {readKey, encrypt, decrypt, repoVault}=require('../server/vault.cjs');
const data=require('../server/public-data.cjs')(JSON.parse(fs.readFileSync(0,'utf8')));
assert.equal(data.db.meta.version,'3.1.1');
assert.equal(data.db.teachers.length,data.db.meta.teacherCount);
const key=readKey(), sealed=encrypt(data,key,'db');
assert.deepEqual(decrypt(sealed,key,'db'),data);
fs.mkdirSync(repoVault,{recursive:true,mode:0o700});
fs.writeFileSync(repoVault+'/db.tmp',sealed,{flag:'wx',mode:0o600});
fs.renameSync(repoVault+'/db.tmp',repoVault+'/db.aesgcm');
