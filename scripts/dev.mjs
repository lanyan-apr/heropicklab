import http from 'node:http';
import worker from '../worker/index.js';
const port=Number(process.env.PORT||4173);
const server=http.createServer(async(req,res)=>{
  try {
    const chunks=[];let bytes=0;
    for await(const c of req){bytes+=c.length;if(bytes>40000){res.writeHead(413,{'content-type':'application/json'});res.end(JSON.stringify({error:{code:'PAYLOAD_TOO_LARGE',message:'请求内容过长。'}}));return;}chunks.push(c);}
    const body=Buffer.concat(chunks);
    const request=new Request(`http://${req.headers.host}${req.url}`,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body})});
    const response=await worker.fetch(request,process.env,{});
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end('Internal server error');}
});
server.listen(port,'127.0.0.1',()=>console.log(`Local: http://127.0.0.1:${port}`));
