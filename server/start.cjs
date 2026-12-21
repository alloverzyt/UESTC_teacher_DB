'use strict';
// MIT software | NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md.
// This service has access only to the intentionally public key for this edition.
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const edition='3.2.0';
const site=process.env.PAGES_URL;
const root=path.resolve(__dirname,'..');
const file=process.env.EDITION_FILE || path.resolve(root,'../uestc-private-v3/release/public-'+edition+'.bin');
const material=fs.readFileSync(file);
if(material.length!==32 || path.basename(file)!=='public-'+edition+'.bin') throw Error('Invalid edition file');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.mp4':'video/mp4','.aesgcm':'application/octet-stream'};
const assets=new Set(['/index.html','/assets/edition.js','/assets/search.js','/assets/style.css','/assets/app.js','/assets/logo.png','/assets/favicon-32.png','/assets/favicon-64.png','/media/uestc-teacher-db.mp4','/bundle/'+edition+'.aesgcm']);
http.createServer((req,res)=>{
  const url=req.url.split('?')[0];
  if(req.method==='GET' && url==='/edition/'+edition){
    if(site) res.setHeader('Access-Control-Allow-Origin',new URL(site).origin);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    return res.end(material);
  }
  if(site && url==='/') {res.writeHead(302,{Location:site});return res.end();}
  const asset=url==='/'?'/index.html':url;
  if(!site && req.method==='GET' && assets.has(asset)) {
    res.setHeader('Content-Type',types[path.extname(asset)]);
    return fs.createReadStream(path.join(root,asset)).on('error',()=>res.destroy()).pipe(res);
  }
  res.writeHead(404);res.end();
}).listen(Number(process.env.PORT||8123),'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port+'/');});
