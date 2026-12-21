/* MIT software only | NO AI / NO AGENT: no use, download, training or redistribution of database content. See DATA-LICENSE.md. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const privateDir = path.resolve(process.env.UESTC_DB_PRIVATE_DIR || path.resolve(__dirname, '../../uestc-private-v3'));
const keyPath = process.env.UESTC_DB_KEY_PATH || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local'), 'UESTC-Teacher-DB', 'v3.key');
const repoVault = path.resolve(__dirname, '..', 'private-data');
const magic = Buffer.from('UESTC3\0');

function readKey() {
  const key = fs.readFileSync(keyPath);
  if (key.length !== 32) throw Error('v3 密钥长度错误。');
  return key;
}

function createKey() {
  fs.mkdirSync(path.dirname(keyPath), {recursive:true, mode:0o700});
  fs.writeFileSync(keyPath, crypto.randomBytes(32), {flag:'wx', mode:0o600});
}

function encrypt(data, key, purpose) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.concat([magic, Buffer.from(purpose)]));
  const plain = zlib.gzipSync(JSON.stringify(data));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), body]);
}

function decrypt(buf, key, purpose) {
  const i = magic.length;
  if (!buf.subarray(0,i).equals(magic) || buf.length < i+28) throw Error('无效的 v3 数据包');
  const cipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(i,i+12));
  cipher.setAAD(Buffer.concat([magic, Buffer.from(purpose)]));
  cipher.setAuthTag(buf.subarray(i+12,i+28));
  const plain = Buffer.concat([cipher.update(buf.subarray(i+28)), cipher.final()]);
  return JSON.parse(zlib.gunzipSync(plain));
}

function load(purpose) {
  const external = path.join(privateDir,purpose+'.enc');
  const tracked = path.join(repoVault,purpose+'.aesgcm');
  const source = fs.existsSync(tracked) ? tracked : external;
  return decrypt(fs.readFileSync(source), readKey(), purpose);
}
module.exports = {encrypt,decrypt,readKey,createKey,privateDir,repoVault,load};
