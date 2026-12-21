/* MIT software only | NO AI / NO AGENT: no use, download, training or redistribution of database content. See DATA-LICENSE.md. */
'use strict';
// One public release key per document, never the maintenance or server vault key.
async function loadEdition() {
  const version='3.2.0';
  const host=location.hostname==='alloverzyt.github.io' ? 'https://alloverzyt-manmu.tail81340d.ts.net:8443' : '';
  async function bytes(url,options) {
    const response=await fetch(url,options);
    if(!response.ok) throw Error('Edition unavailable');
    return new Uint8Array(await response.arrayBuffer());
  }
  const [payload,raw]=await Promise.all([
    bytes('bundle/'+version+'.aesgcm'),
    bytes(host+'/edition/'+version,{cache:'no-store',credentials:'omit'})
  ]);
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  raw.fill(0);
  const header=new TextEncoder().encode('UESTC:'+version+'\n');
  if(!header.every((b,i)=>payload[i]===b)) throw Error('Wrong edition');
  const start=header.length;
  const compressed=await crypto.subtle.decrypt({name:'AES-GCM',iv:payload.slice(start,start+12),additionalData:header},key,payload.slice(start+12));
  const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const text=await new Response(stream).text();
  const data=JSON.parse(text.slice(text.indexOf('\n')+1));
  if(data.db.meta.version!==version) throw Error('Wrong edition');
  return data;
}
