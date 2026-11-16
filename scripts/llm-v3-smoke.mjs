import worker from '../worker/index.js';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
if(!process.argv.includes('--live'))throw Error('Explicit --live required');
const d=JSON.parse(await readFile(new URL('../data/catalog.json',import.meta.url),'utf8'));
const id=n=>d.heroes.find(h=>h.name===n).hero_id;
const ctx={lane:'中路',enemy_ids:['小乔','少司缘','苍','夏洛特','马超'].map(id),hero_id:id('王昭君'),excluded_ids:[],revision:1};
const exerciseRepair=process.argv.includes('--exercise-citation-repair');
let injected=false,modelCalls=0;
const nativeFetch=globalThis.fetch;globalThis.fetch=async(...args)=>{
 const r=await nativeFetch(...args);
 if(String(args[0]).includes('chat/completions')){
  modelCalls++;const d=await r.clone().json();
  console.log(JSON.stringify({provider_status:r.status,finish_reason:d.choices?.[0]?.finish_reason,content_length:d.choices?.[0]?.message?.content?.length}));
  // Explicit test-only fault injection: the repair still calls the real provider with the real sources.
  if(exerciseRepair&&!injected&&r.ok){const answer=JSON.parse(d.choices[0].message.content);answer.answer=answer.answer.replace(/\[S\d+\]/g,'');if(answer.details)answer.details=answer.details.replace(/\[S\d+\]/g,'');d.choices[0].message.content=JSON.stringify(answer);injected=true;console.log('Test-only fault injected: removed first response inline citations');return new Response(JSON.stringify(d),{status:r.status,headers:{'content-type':'application/json'}});}
 }
 return r;
};
const results=[];
for(const question of ['后期夏洛特打不动，该怎么出装？','为什么推荐这个英雄？','北京天气怎么样']){
 const t=Date.now();const r=await worker.fetch(new Request('http://local/api/v1/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...ctx,question})}),process.env,{});const a=await r.json();const row={question,status:r.status,mode:a.mode,research:a.research,elapsed_ms:Date.now()-t,answer:a.answer,details:a.details,sources:a.sources,citation_map:a.citation_map,fallback_code:a.fallback_code};results.push(row);console.log(JSON.stringify(row));
}
await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});await writeFile(new URL('../artifacts/v3-live.json',import.meta.url),JSON.stringify(results,null,2));
assert.equal(results[0].mode,'model');assert.ok(['success','partial'].includes(results[0].research.status));assert.ok(results[0].sources.some(s=>s.kind?.endsWith('_web')));assert.equal(results[1].mode,'model');assert.equal(results[2].mode,'out_of_scope');if(exerciseRepair){assert.equal(injected,true);assert.equal(modelCalls,3);}console.log('V3 live acceptance passed'+(exerciseRepair?' including real citation repair':''));
