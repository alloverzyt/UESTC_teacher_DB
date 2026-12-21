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

function service({db,faculty}) {
  const search = createSearch(db);
  const byName = new Map(db.teachers.map(t=>[t.name,t]));
  const tagTeacherCount = Object.create(null);
  for (const t of db.teachers) for (const tag of t.tags) tagTeacherCount[tag]=(tagTeacherCount[tag]||0)+1;
  const boot = {meta:db.meta,facultyMeta:faculty.meta,tagTeacherCount,
    reviewedCount:db.teachers.filter(t=>t.entries.length).length};
  const publicOrigin = process.env.PUBLIC_ORIGIN;
  const clients = new Map();
  const bot = /claude|anthropic|gptbot|chatgpt|oai-searchbot|perplexity|bytespider|ccbot|amazonbot|google-extended|deepseek|cohere|meta-external|ai2bot|diffbot|youbot/i;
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
    res.setHeader('X-Robots-Tag','noai, noimageai, noarchive, nosnippet');
    const origin = req.headers.host === host ? 'http://'+host : publicOrigin;
    if (!origin || new URL(origin).host !== req.headers.host || (req.headers.origin && req.headers.origin !== origin)) return send(403);
    let url = req.url.split('?')[0];
    if (url === '/') url='/index.html';
    if (url!=='/robots.txt' && url!=='/DATA-LICENSE.md' && bot.test(req.headers['user-agent']||'')) return send(403);
    if (req.method==='GET' && assets.has(url)) {
      res.setHeader('Content-Type',types[path.extname(url)]);
      return fs.createReadStream(path.join(__dirname,'..',url)).on('error',()=>res.destroy()).pipe(res);
    }
    if (req.method!=='POST' || !['/api/meta','/api/teacher','/api/search','/api/notes'].includes(url)) return send(404);
    if (req.headers['content-type']!=='application/json' || req.headers.origin!==origin) return send(403);
    // Only the local HTTPS gateway may append the last forwarding address.
    const client = publicOrigin ? (req.headers['x-forwarded-for']||'').split(',').at(-1).trim() : 'local';
    const now=Date.now();
    if(clients.size>5000) for(const [id,b] of clients) if(b.reset<=now) clients.delete(id);
    if(clients.size>10000 && !clients.has(client)) return send(429);
    if(!clients.has(client)||clients.get(client).reset<=now) clients.set(client,{reset:now+60000,left:150});
    const budget=clients.get(client);
    if (--budget.left<0) return send(429);
    try {
      let raw='';
      req.setEncoding('utf8');
      for await (const chunk of req) { raw+=chunk; if(raw.length>4096) return send(413); }
      const body=JSON.parse(raw);
      if (url==='/api/meta') return send(200,boot);
      if (url==='/api/teacher') {
        const teacher=byName.get(body.name);
        if (!teacher) return send(200,{teacher:null});
        if ((budget.left-=3)<0) return send(429);
        return send(200,{teacher,faculty:faculty.faculty[teacher.name] || null});
      }
      const {q='',tags=[],category='',offset=0,onlyReviewed=false}=body;
      if(typeof q!=='string' || q.length>1000 || !Array.isArray(tags) || tags.length>20 ||
         !tags.every(tag=>typeof tag==='string') || typeof category!=='string' || typeof onlyReviewed!=='boolean' ||
         !Number.isSafeInteger(offset) || offset<0) return send(200,{error:'请检查查询内容，长名单请分批输入。'});
      if (url==='/api/notes') {
        if ((budget.left-=4)<0) return send(429);
        const term=q.normalize('NFKC').toLowerCase().trim();
        const notes=db.notes.filter(n=>n.course.normalize('NFKC').toLowerCase().includes(term));
        return send(200,{total:notes.length,items:notes.slice(offset,offset+10)});
      }
      const result=search({q,tags,category,offset,onlyReviewed});
      if (result.batch && (budget.left-=3*result.batch.count)<0) return send(429);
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
