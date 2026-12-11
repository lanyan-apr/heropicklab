import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createEngine,ApiError} from '../src/engine.js';
import worker from '../worker/index.js';
const data=JSON.parse(await readFile(new URL('../data/catalog.json',import.meta.url),'utf8'));
const engine=createEngine(data),lanes=data.lanes;
const ctx=(patch={})=>({lanes:['中路'],enemy_ids:['112','153','169'],excluded_ids:[],revision:1,...patch});
const req=(path,body)=>new Request('http://localhost/api/v1/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
test('all heroes have explicit lanes and original mid pool stays unchanged',()=>{assert.equal(data.heroes.length,134);assert.equal(data.mid_ids.length,30);for(const h of data.heroes)assert.ok(h.lanes.length&&h.lanes.every(l=>lanes.includes(l)));assert.deepEqual([...data.lane_hero_ids['中路']].sort(),[...data.mid_ids].sort());});
for(let mask=1;mask<32;mask++)test('lane union is deduplicated and scored once: '+mask,()=>{
 const selected=lanes.filter((_,i)=>mask&(1<<i)),r=engine.recommend(ctx({lanes:selected}));
 const union=new Map(selected.flatMap(l=>engine.recommend(ctx({lanes:[l]})).candidates).map(c=>[c.hero_id,c]));
 assert.equal(r.candidates.length,union.size);assert.equal(new Set(r.candidates.map(c=>c.hero_id)).size,r.candidates.length);
 for(const c of r.candidates){assert.equal(c.score,union.get(c.hero_id).score);assert.ok(c.lanes.length&&c.lanes.every(l=>selected.includes(l)));assert.ok(c.positive_count||c.risk_count);}
});
for(const bad of [[],['中路','中路'],['无分路'],'中路',null])test('reject invalid lanes '+JSON.stringify(bad),()=>assert.throws(()=>engine.recommend(ctx({lanes:bad})),ApiError));
test('legacy singular lane remains accepted; explicit lanes take precedence',()=>{const a=engine.recommend({...ctx(),lane:'中路',lanes:undefined});const b=engine.recommend(ctx());assert.deepEqual(a,b);assert.deepEqual(engine.recommend(ctx({lane:'中路',lanes:['打野']})).lanes,['打野']);});
test('every hero-lane combination has resolvable six-slot builds and tactics',()=>{
 const items=new Map(data.items.map(i=>[i.item_id,i]));
 for(const h of data.heroes)for(const lane of h.lanes){const g=engine.guide(ctx({lanes:[lane],hero_id:h.hero_id,hero_lane:lane,enemy_ids:[]}));assert.equal(g.active_lane,lane);assert.ok(g.builds.length);assert.ok(g.skills.length);for(const b of g.builds){assert.equal(b.items.length,6);assert.ok(b.items.every(i=>i.name));if(lane==='中路')continue;const kinds=b.items.map(i=>items.get(i.item_id).category);if(lane==='打野'){assert.ok(kinds.includes('jungle'),h.name);assert.ok(!kinds.includes('support'));}else if(lane==='游走'){assert.ok(kinds.includes('support'),h.name);assert.ok(!kinds.includes('jungle'));}else assert.ok(!kinds.includes('jungle')&&!kinds.includes('support'),h.name);}
 assert.ok(Object.values(g.tactics).every(v=>Array.isArray(v)&&v.length));}
});
test('unreviewed replacements identify project provenance',()=>{const g=engine.guide(ctx({lanes:['游走'],enemy_ids:[],hero_id:'187',hero_lane:'游走'}));assert.equal(g.builds[0].source_kind,'project_reference');assert.match(g.builds[0].source_note,/不是官网推荐/);assert.ok(g.sources.some(s=>s.kind==='project_reference'));});
test('different hero positions return different compatible guides',()=>{const q=ctx({lanes:['中路','游走'],hero_id:'108',enemy_ids:[]});const mid=engine.guide({...q,hero_lane:'中路'}),roam=engine.guide({...q,hero_lane:'游走'});assert.notDeepEqual(mid.builds,roam.builds);assert.deepEqual(roam.available_lanes,['中路','游走']);assert.throws(()=>engine.guide({...q,hero_lane:'打野'}),ApiError);});
test('lane changes are explained even with an unchanged enemy roster',()=>{const c=ctx({lanes:['发育路'],previous_lanes:['中路'],previous_enemy_ids:['112','153','169']});const d=engine.changes(c);assert.equal(d.lanes_changed,true);assert.match(d.summary,/分路改为发育路/);assert.ok(d.left.length||d.entered.length);});
test('enemy mentioned in a tactical question never switches own hero focus',()=>{const r=engine.retrieval(ctx({lanes:['发育路'],hero_id:'111',hero_lane:'发育路',enemy_ids:['536'],question:'夏洛特打不动怎么办'}));assert.equal(r.focus,'孙尚香');assert.equal(r.active_lane,'发育路');});
test('one-build comparison degrades gracefully instead of crashing',()=>{const answer=engine.ask(ctx({lanes:['游走'],hero_id:'187',hero_lane:'游走',enemy_ids:[],question:'两套出装有什么区别'}));assert.match(answer.answer,/仅有一套/);});
test('physical damage fallback does not prescribe mage penetration',()=>{const r=engine.ask(ctx({lanes:['发育路'],hero_id:'111',enemy_ids:['536'],question:'夏洛特打不动怎么出装'}));assert.doesNotMatch(r.answer,/法强|法术穿透/);assert.match(r.answer,/主要伤害类型/);});
test('all lanes API supports select, guide, analysis and question without a key',async()=>{
 for(const lane of lanes){const hero=data.lane_hero_ids[lane].find(id=>!ctx().enemy_ids.includes(id));const c=ctx({lanes:[lane],hero_id:hero,hero_lane:lane});for(const path of ['recommend','guide','analysis','ask']){const r=await worker.fetch(req(path,{...c,question:'团战怎么打？'}),{});assert.equal(r.status,200,lane+path);assert.ok(await r.json());}}
});
test('support compound equipment names pass build validation',async()=>{
 const native=globalThis.fetch;globalThis.fetch=async(u,opts)=>{const payload=JSON.parse(JSON.parse(opts.body).messages[1].content);assert.equal(payload.evidence.active_lane,'游走');const s=payload.sources.find(s=>s.kind==='project_reference');return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({answer:'方案一：近卫·救赎、抵抗之靴、极寒风暴、魔女斗篷、霸者重装、不祥征兆。这是项目参考，待校核。['+s.id+']',source_ids:[s.id]})}}]}));};
 try{const r=await(await worker.fetch(req('ask',ctx({lanes:['游走'],hero_lane:'游走',hero_id:'187',question:'当前应该选什么出装'})),{LLM_API_URL:'https://provider.test/chat/completions',LLM_MODEL:'test',LLM_API_KEY:'test'})).json();assert.equal(r.mode,'model');}finally{globalThis.fetch=native;}
});
test('jungler opening and support question is within game scope',async()=>{const c=ctx({lanes:['打野'],hero_id:'131',hero_lane:'打野',question:'开局怎么发育和支援？'});const r=await(await worker.fetch(req('ask',c),{})).json();assert.notEqual(r.mode,'out_of_scope');assert.match(r.answer,/李白/);});
