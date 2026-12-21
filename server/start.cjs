'use strict';
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const {load} = require('./vault.cjs');
const createSearch = require('./search.cjs');
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css','.png':'image/png','.mp4':'video/mp4','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'};
const assets = new Set(['/index.html','/assets/style.css','/assets/app.js','/assets/logo.png',
  '/assets/favicon-32.png','/assets/favicon-64.png','/media/uestc-teacher-db.mp4','/robots.txt','/DATA-LICENSE.md']);

function service(data) {
  const {db,faculty}=require('./public-data.cjs')(data);
  const search = createSearch(db);
  const byName = new Map(db.teachers.map(t=>[t.name,t]));
  const tagTeacherCount = Object.create(null);
  for (const t of db.teachers) for (const tag of t.tags) tagTeacherCount[tag]=(tagTeacherCount[tag]||0)+1;
  const boot = {meta:db.meta,facultyMeta:faculty.meta,tagTeacherCount,
    reviewedCount:db.teachers.filter(t=>t.entries.length).length};
  const homepage = {...boot, initial:search({q:'',tags:[],offset:0})};
  const publicOrigin = process.env.PUBLIC_ORIGIN;
  const site = process.env.PAGES_URL && new URL(process.env.PAGES_URL);
  return http.createServer(async (req,res)=>{
    const host = '127.0.0.1:'+req.socket.localPort;
    const send = (status,data={})=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    };
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    const origin = req.headers.host === host ? 'http://'+host : publicOrigin;
    if (!origin || new URL(origin).host !== req.headers.host) return send(403);
    let url = req.url.split('?')[0];
    if (url === '/') url='/index.html';
    if (site && url.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Origin',site.origin);
      res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers','Content-Type');
      res.setHeader('Access-Control-Max-Age','86400');
      if (req.method==='OPTIONS') { res.writeHead(204); return res.end(); }
    }
    if (req.method==='GET' && assets.has(url)) {
      if (site && process.env.API_ONLY === '1') {
        // Avoid reusing the previous cached Pages redirect during migration.
        const target = new URL(url==='/index.html' ? './' : url.slice(1),site);
        target.searchParams.set('v',db.meta.version);
        res.writeHead(302,{Location:target.href});
        return res.end();
      }
      res.setHeader('Content-Type',types[path.extname(url)]);
      return fs.createReadStream(path.join(__dirname,'..',url)).on('error',()=>res.destroy()).pipe(res);
    }
    if (req.method!=='POST' || !['/api/meta','/api/teacher','/api/search','/api/notes'].includes(url)) return send(404);
    if (!['application/json','text/plain'].includes((req.headers['content-type']||'').split(';')[0]) ||
        (req.headers.origin!==origin && (!site || req.headers.origin!==site.origin))) return send(403);
    try {
      let raw='';
      req.setEncoding('utf8');
      for await (const chunk of req) { raw+=chunk; if(raw.length>4096) return send(413); }
      const body=JSON.parse(raw);
      if (url==='/api/meta') return send(200,body.home ? homepage : boot);
      if (url==='/api/teacher') {
        const teacher=byName.get(body.name);
        if (!teacher) return send(200,{teacher:null});
        return send(200,{teacher,faculty:faculty.faculty[teacher.name] || null});
      }
      const {q='',tags=[],category='',offset=0,onlyReviewed=false}=body;
      if(typeof q!=='string' || q.length>1000 || !Array.isArray(tags) || tags.length>20 ||
         !tags.every(tag=>typeof tag==='string') || typeof category!=='string' || typeof onlyReviewed!=='boolean' ||
         !Number.isSafeInteger(offset) || offset<0) return send(200,{error:'请检查查询内容，长名单请分批输入。'});
      if (url==='/api/notes') {
        const term=q.normalize('NFKC').toLowerCase().trim();
        const notes=db.notes.filter(n=>n.course.normalize('NFKC').toLowerCase().includes(term));
        return send(200,{total:notes.length,items:notes.slice(offset,offset+10)});
      }
      const result=search({q,tags,category,offset,onlyReviewed});
      return send(200,result);
    } catch { return send(400); }
  });
}
if (require.main===module) {
  let data;
  try { data=load('db'); } catch { console.error('无法解密：请检查仓库外的数据包及本机 v3 密钥。'); process.exit(1); }
  const server=service(data);
  server.listen(Number(process.env.PORT||8123),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
}
module.exports=service;
