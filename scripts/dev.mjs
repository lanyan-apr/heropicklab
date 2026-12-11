import http from 'node:http';
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import worker from '../worker/index.js';
try {
  process.loadEnvFile(fileURLToPath(new URL('../.env.local', import.meta.url)));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const snapshotFile = new URL('../data/hero-stats.json', import.meta.url);
const updateScript = fileURLToPath(new URL('./update-hero-stats.mjs', import.meta.url));
let refreshTimer;
function refreshHeroStats() {
  execFile(process.execPath, [updateScript], {windowsHide:true, timeout:30000}, error => {
    if (error) console.warn('英雄榜单同步失败，将继续使用上次成功的数据。');
    else console.log('英雄榜单同步完成。');
    refreshTimer = setTimeout(refreshHeroStats, 60 * 60 * 1000).unref();
  });
}
const port=Number(process.env.PORT||4173);
const server=http.createServer(async(req,res)=>{
  try {
    const chunks=[];let bytes=0;
    for await(const c of req){bytes+=c.length;if(bytes>40000){res.writeHead(413,{'content-type':'application/json'});res.end(JSON.stringify({error:{code:'PAYLOAD_TOO_LARGE',message:'请求内容过长。'}}));return;}chunks.push(c);}
    const body=Buffer.concat(chunks);
    const request=new Request(`http://${req.headers.host}${req.url}`,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body})});
    if (request.method === 'GET' && new URL(request.url).pathname === '/api/v1/hero-stats') {
      const snapshot = await readFile(snapshotFile);
      res.writeHead(200, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
      res.end(snapshot);
      return;
    }
    const response=await worker.fetch(request,process.env,{});
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end('Internal server error');}
});
server.listen(port,'127.0.0.1',()=>{
  console.log(`Local: http://127.0.0.1:${port}`);
  if (process.env.MUMING_API_KEY) refreshHeroStats();
});
server.on('close',()=>clearTimeout(refreshTimer));
