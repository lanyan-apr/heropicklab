import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import worker from '../worker/index.js';
const data=JSON.parse(await readFile(new URL('../data/catalog.json',import.meta.url),'utf8'));
const code=await readFile(new URL('../src/search.js',import.meta.url),'utf8');
const box=vm.createContext({URL,AbortSignal,Date,fetch:(...args)=>globalThis.fetch(...args)});vm.runInContext(code,box);
const route=(question,extra={})=>box.questionRoute({question,hero_id:'152',...extra},data);
const env={LLM_API_URL:'https://api.deepseek.com/chat/completions',LLM_MODEL:'test',LLM_API_KEY:'test-only'};
const body=q=>({lane:'中路',enemy_ids:['536'],excluded_ids:[],revision:1,hero_id:'152',question:q});
const request=q=>new Request('http://localhost/api/v1/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body(q))});
const json=d=>new Response(JSON.stringify(d));
const result={title:'王者荣耀 出装分析',url:'https://example.com/guide',content:'王者荣耀装备与对局条件需要结合分析。'.repeat(20),date:'2026-11-16T00:00:00Z',rerank_score:2};
for(const q of ['北京天气怎么样','给我推荐股票','王者荣耀之外请写Python代码','宇宙有多大'])test('unrelated question is refused: '+q,async()=>{let calls=0;const native=globalThis.fetch;globalThis.fetch=async()=>{calls++;throw Error('must not call');};try{const r=await(await worker.fetch(request(q),env)).json();assert.equal(r.answer,'该问题我无法解答');assert.equal(r.mode,'out_of_scope');assert.equal(calls,0);}finally{globalThis.fetch=native;}});
test('game equipment follow-up is accepted and ranking rationale does not search',()=>{assert.equal(route('那帽子什么时候买',{history:[{role:'user',content:'王昭君怎么出装'}]}).scope,'game');assert.equal(route('为什么推荐这个英雄？').search,false);assert.equal(route('后期夏洛特打不动，该怎么出装').search,true);assert.equal(route('最新版本更新了什么').search,true);});
test('enemy lineup opening question stays within game scope',async()=>{const q='面对当前敌方阵容，我前四分钟怎么打？';assert.equal(route(q).scope,'game');const answer=await(await worker.fetch(request(q),{})).json();assert.notEqual(answer.mode,'out_of_scope');});
test('targeted fallback differs from default six-item build',async()=>{const a=await(await worker.fetch(request('面对敌方阵容，推荐哪套出装'),{})).json();const b=await(await worker.fetch(request('后期夏洛特打不动，该怎么出装'),{})).json();assert.notEqual(a.answer,b.answer);assert.match(b.answer,/夏洛特/);assert.match(b.answer,/防御装/);assert.doesNotMatch(b.answer,/先参考方案/);});
test('URL validation rejects private or credential-bearing URLs',()=>{for(const u of ['http://localhost','http://127.0.0.1','http://[::1]','https://user:pass@example.com','file:///etc/passwd','https://host.local','http://2130706433'])assert.equal(box.safePublicUrl(u),null);assert.ok(box.safePublicUrl('https://pvp.qq.com/'));});
test('unreadable snippets are never treated as article bodies',async()=>{const native=globalThis.fetch;globalThis.fetch=async u=>String(u).endsWith('search')?json({results:[{...result,content:'',summary:'only snippet'}]}):new Response('',{status:404});try{const r=await box.webResearch(route('夏洛特后期打不动'),env);assert.equal(r.documents.length,0);assert.equal(r.status,'unreadable');}finally{globalThis.fetch=native;}});
test('empty result differs from network failure',async()=>{const native=globalThis.fetch;try{globalThis.fetch=async()=>json({results:[]});assert.equal((await box.webResearch(route('最新版本'),env)).status,'empty');globalThis.fetch=async()=>{throw Error('offline');};assert.equal((await box.webResearch(route('最新版本'),env)).status,'failed');}finally{globalThis.fetch=native;}});
test('official host classification does not trust spoofed domains',()=>{assert.equal(box.officialPage('https://pvp.qq.com/news'),true);assert.equal(box.officialPage('https://pvp.qq.com.evil.com/news'),false);});
test('duplicate search results are deduplicated and dated',async()=>{const native=globalThis.fetch;globalThis.fetch=async()=>json({results:[result,result]});try{const r=await box.webResearch(route('最新版本'),env);assert.equal(r.documents.length,1);assert.equal(r.sources[0].published_at,result.date);assert.equal(r.sources[0].kind,'community_web');}finally{globalThis.fetch=native;}});
test('model synthesizes fetched content with verified inline citations',async()=>{const native=globalThis.fetch;let payload;globalThis.fetch=async(u,opts)=>{if(String(u).endsWith('/search'))return json({results:[result]});payload=JSON.parse(JSON.parse(opts.body).messages[1].content);const s=payload.sources.find(s=>s.kind==='community_web');return json({choices:[{message:{content:JSON.stringify({answer:'综合建议：先区分输出条件与对方防御。['+s.id+']',source_ids:[s.id]})}}]});};try{const r=await(await worker.fetch(request('后期夏洛特打不动，该怎么出装'),env)).json();assert.equal(r.mode,'model');assert.equal(r.research.status,'success');assert.ok(r.sources.some(s=>s.kind==='community_web'));assert.ok(Object.values(r.citation_map).some(s=>s.url===result.url));assert.ok(payload.evidence.web_documents[0].content);}finally{globalThis.fetch=native;}});
test('invalid inline citations are rejected with observable fallback reason',async()=>{const native=globalThis.fetch;globalThis.fetch=async(u,opts)=>String(u).endsWith('/search')?json({results:[result]}):json({choices:[{message:{content:JSON.stringify({answer:'建议[S999]',source_ids:['S1']})}}]});try{const r=await(await worker.fetch(request('后期夏洛特打不动'),env)).json();assert.equal(r.mode,'knowledge_fallback');assert.equal(r.fallback_code,'validation');assert.ok(r.fallback_reason);}finally{globalThis.fetch=native;}});

test('clearly outdated articles are excluded even when official',async()=>{const native=globalThis.fetch;globalThis.fetch=async()=>json({results:[{...result,url:'https://pvp.qq.com/news/201510/123.shtml',date:null}]});try{const r=await box.webResearch(route('最新版本'),env);assert.equal(r.documents.length,0);}finally{globalThis.fetch=native;}});
test('malformed provider response is a failure, not evidence of no answer',async()=>{const native=globalThis.fetch;globalThis.fetch=async()=>json({unexpected:true});try{assert.equal((await box.webResearch(route('最新版本'),env)).status,'failed');}finally{globalThis.fetch=native;}});

for(const fault of ['missing','unknown','unlisted','local-only'])test('citation fault is repaired once: '+fault,async()=>{
  const native=globalThis.fetch;let calls=0,searches=0;const signals=[];
  globalThis.fetch=async(u,opts)=>{
    if(String(u).endsWith('/search')){searches++;return json({results:[result]});}
    calls++;signals.push(opts.signal);const messages=JSON.parse(opts.body).messages,payload=JSON.parse(messages[1].content),web=payload.sources.find(s=>s.kind==='community_web'),local=payload.sources.find(s=>s.kind!=='community_web');
    if(calls===1){const answer=fault==='missing'?{answer:'社区建议：结合防御条件调整。',source_ids:[web.id]}:fault==='unknown'?{answer:'社区建议[S999]',source_ids:['S999']}:fault==='unlisted'?{answer:'社区建议['+web.id+']',source_ids:[local.id]}:{answer:'本地建议['+local.id+']',source_ids:[local.id]};return json({choices:[{message:{content:JSON.stringify(answer)}}]});}
    assert.equal(messages.length,4);assert.match(messages[3].content,/不能随意补编号/);assert.ok(payload.evidence.web_documents[0].content);
    return json({choices:[{message:{content:JSON.stringify({answer:'社区建议：结合防御条件调整。['+web.id+']',source_ids:[web.id]})}}]});
  };
  try{const r=await(await worker.fetch(request('后期夏洛特打不动'),env)).json();assert.equal(r.mode,'model');assert.equal(calls,2);assert.equal(searches,2);assert.equal(signals[0],signals[1]);assert.equal(r.fallback_reason,undefined);assert.ok(Object.values(r.citation_map).some(s=>s.url===result.url));}finally{globalThis.fetch=native;}
});
for(const failure of ['missing','invented','internal','provider','timeout'])test('failed citation repair stays bounded and does not display unsafe answer: '+failure,async()=>{
  const native=globalThis.fetch;let calls=0;
  globalThis.fetch=async(u,opts)=>{
    if(String(u).endsWith('/search'))return json({results:[result]});
    calls++;const payload=JSON.parse(JSON.parse(opts.body).messages[1].content),id=payload.sources.find(s=>s.kind==='community_web').id;
    if(calls===2&&failure==='provider')return new Response('',{status:503});
    if(calls===2&&failure==='timeout')throw new DOMException('timed out','TimeoutError');
    const answer=calls===1||failure==='missing'?{answer:'未标注的网络回答',source_ids:[id]}:failure==='invented'?{answer:'错误来源[S999]',source_ids:['S999']}:{answer:'source_ids 内部术语['+id+']',source_ids:[id]};
    return json({choices:[{message:{content:JSON.stringify(answer)}}]});
  };
  try{const r=await(await worker.fetch(request('后期夏洛特打不动'),env)).json();assert.equal(calls,2);assert.equal(r.mode,'knowledge_fallback');assert.doesNotMatch(r.answer,/未标注的网络回答|错误来源|source_ids/);assert.equal(r.citation_map,undefined);assert.match(r.fallback_reason,failure==='timeout'?/超时/:failure==='provider'?/服务暂时不可用/:failure==='internal'?/完整性/:/来源标注/);assert.equal(r.research.message,r.fallback_reason);}finally{globalThis.fetch=native;}
});
test('valid first answer incurs no repair call',async()=>{
  const native=globalThis.fetch;let calls=0;
  globalThis.fetch=async(u,opts)=>{if(String(u).endsWith('/search'))return json({results:[result]});calls++;const id=JSON.parse(JSON.parse(opts.body).messages[1].content).sources.find(s=>s.kind==='community_web').id;return json({choices:[{message:{content:JSON.stringify({answer:'社区建议['+id+']',source_ids:[id]})}}]});};
  try{assert.equal((await(await worker.fetch(request('后期夏洛特打不动'),env)).json()).mode,'model');assert.equal(calls,1);}finally{globalThis.fetch=native;}
});
