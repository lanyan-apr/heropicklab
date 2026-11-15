// Explicit opt-in: node --env-file=.env.local scripts/llm-smoke.mjs --live
// Sends five small acceptance requests. Credentials are never logged or saved.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import worker from '../worker/index.js';
if(!process.argv.includes('--live'))throw new Error('Use --live to opt in to model requests.');
if(!process.env.LLM_API_KEY||new URL(process.env.LLM_API_URL).origin!=='https://api.deepseek.com')throw new Error('Expected configured DeepSeek endpoint.');
const nativeFetch=globalThis.fetch;
globalThis.fetch=async(...args)=>{
  const response=await nativeFetch(...args);
  try{
    const body=await response.clone().json(),sent=JSON.parse(JSON.parse(args[1].body).messages[1].content);
    const content=body.choices?.[0]?.message?.content;
    let parsed;try{parsed=JSON.parse(content);}catch{}
    console.log(JSON.stringify({provider_status:response.status,finish_reason:body.choices?.[0]?.finish_reason,parse_ok:!!parsed,answer_length:parsed?.answer?.length,details_type:typeof parsed?.details,details_length:parsed?.details?.length,unknown_sources:parsed?.source_ids?.filter(id=>!sent.sources.some(s=>s.id===id)),content_preview:parsed?undefined:content?.slice(0,160)}));
  }catch{}
  return response;
};
const context={lane:'中路',enemy_ids:['110','173','172','188','151'],excluded_ids:[],revision:2,hero_id:'138'};
const cases=[['analysis',undefined],['ask','针对敌方阵容，我该怎么走位'],['ask','为什么推荐这个英雄？'],['ask','面对本局敌方阵容，我应该选择哪套出装？'],['ask','为什么不选择小乔']];
const results=[];
for(const [endpoint,question] of (process.env.LIVE_CASE==='analysis'?cases.slice(0,1):cases)){
  const start=Date.now();
  const response=await worker.fetch(new Request('http://localhost/api/v1/'+endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...context,...(question?{question}:{previous_enemy_ids:['110','173','172','188'],previous_excluded_ids:[]})})}),process.env,{});
  const d=await response.json();
  const result={endpoint,question,mode:d.mode,status:response.status,elapsed_ms:Date.now()-start,answer:d.answer,details:d.details,sources:d.sources?.map(s=>({title:s.title,url:s.url})),answer_length:d.answer?.length};
  results.push(result);console.log(JSON.stringify(result));
}
await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
await writeFile(new URL('../artifacts/llm-v2-acceptance.json',import.meta.url),JSON.stringify({tested_at:new Date().toISOString(),model:process.env.LLM_MODEL,results},null,2));
for(const r of results){assert.equal(r.status,200);assert.equal(r.mode,'model',r.question||'analysis');assert.ok(r.answer_length<=650);assert.doesNotMatch(r.answer,/证据包|source_ids|110[、，,]173/);}
console.log(`${results.length} live model acceptance requests passed.`);
