import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createEngine} from '../src/engine.js';
import worker from '../worker/index.js';
const data=JSON.parse(await readFile(new URL('../data/catalog.json',import.meta.url),'utf8'));
const engine=createEngine(data);
const input=(extra={})=>({lane:'中路',enemy_ids:['110','173','172','188','151'],excluded_ids:[],revision:2,hero_id:'138',...extra});
const request=(path,body)=>new Request('http://localhost/api/v1/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const edge=(from,to,pending=false)=>({id:from+'>'+to,from,to,pending,summaries:['已收录关系'],urls:['https://pvp.qq.com/']});
const fixture=edges=>createEngine({metadata:{},heroes:['1','2','3','4','5','6'].map(hero_id=>({hero_id,name:'英雄'+hero_id,aliases:[]})),mid_ids:['1','2','3'],relations:edges,guides:[],items:[]});

test('recommendation excludes unknown and pending-only heroes while retaining risk-only heroes',()=>{
  const e=fixture([edge('1','4',true),edge('4','3')]);const r=e.recommend(input({enemy_ids:['4'],hero_id:undefined}));
  assert.deepEqual(r.candidates.map(c=>c.hero_id),['3']);assert.equal(r.hidden_count,2);assert.equal(r.candidates[0].group,3);
});
test('mixed evidence with net zero score still qualifies',()=>{
  const e=fixture([edge('1','4'),edge('1','5'),edge('1','6'),edge('2','1'),edge('3','1')]);
  const r=e.recommend(input({enemy_ids:['2','3','4','5','6'],hero_id:undefined}));
  assert.equal(r.candidates.length,1);assert.equal(r.candidates[0].score,0);assert.equal(r.candidates[0].positive_count,3);assert.equal(r.candidates[0].risk_count,2);
});
test('no matching evidence produces a distinct empty state without filler candidates',()=>{
  const r=fixture([]).recommend(input({enemy_ids:['4'],hero_id:undefined}));assert.equal(r.state,'no_evidence');assert.deepEqual(r.candidates,[]);assert.equal(r.hidden_count,3);
});
test('all 134 enemy profiles retain skill descriptions and traceable official provenance',()=>{
  assert.equal(data.profiles.length,134);assert.equal(new Set(data.profiles.map(p=>p.hero_id)).size,134);
  for(const p of data.profiles){assert.ok(p.skills.length>=3,p.name);assert.match(p.source.url,/^https:\/\/pvp\.qq\.com\//);assert.match(p.provenance.sha256,/^[a-f0-9]{64}$/);for(const tag of p.tags)for(const evidence of tag.evidence)assert.ok(p.skills.some(s=>s.name===evidence.skill_name&&s.description.includes(evidence.evidence)),p.name);}
});
test('screenshot question retrieves unlisted Xiaoqiao with her own guide and exact assessment',()=>{
  const i=input({question:'为什么不选择小乔'}),r=engine.retrieval(i),a=engine.ask(i);
  assert.equal(r.intent,'hero_comparison');const x=r.related_heroes.find(h=>h.name==='小乔');assert.ok(x);assert.equal(x.listed,false);assert.equal(x.assessment.positive_count,0);assert.equal(x.assessment.risk_count,0);assert.ok(x.guide.builds.length);assert.ok(x.profile.skills.length);assert.match(a.answer,/小乔/);assert.match(a.answer,/不代表不能选/);
});
test('a named hero outside the result list gets a guide and can be selected manually',()=>{
  const i=input({hero_id:'106',question:'小乔怎么出装'});assert.ok(!engine.recommend(i).candidates.some(c=>c.hero_id==='106'));assert.equal(engine.guide(i).hero.name,'小乔');assert.equal(engine.retrieval(i).focus,'小乔');assert.match(engine.ask(i).answer,/方案/);
});
test('follow-up pronoun resolves the recent user-mentioned hero',()=>{
  const r=engine.retrieval(input({question:'那她怎么出装？',history:[{role:'user',content:'为什么不选择小乔'}]}));assert.equal(r.focus,'小乔');assert.ok(r.related_heroes.some(h=>h.name==='小乔'));
});
test('enemy profiles include all five enemies, not only those with direct counter relations',()=>{
  const r=engine.retrieval(input({question:'针对敌方阵容，我该怎么走位'}));assert.deepEqual(r.enemies.map(h=>h.name),['嬴政','李元芳','蚩奼','大禹','孙权']);assert.ok(r.enemies.every(h=>h.skills.length));
});
test('risk-only results are not described as priority recommendations',()=>{
  const i=input({enemy_ids:['153'],hero_id:'142'});const r=engine.analysis(i);if(!engine.recommend(i).candidates.some(c=>c.positive_count))assert.match(r.answer,/没有命中明确的推荐依据/);
});
test('added and removed enemies explain real changes with names',()=>{
  const i=input({enemy_ids:['112','153'],previous_enemy_ids:['112'],previous_excluded_ids:[],hero_id:'142'});const d=engine.changes(i);
  assert.deepEqual(d.added,['兰陵王']);assert.match(d.summary,/兰陵王/);assert.ok(d.movements.some(m=>m.name==='安琪拉'&&m.reason.includes('兰陵王')));
  const removed=engine.changes({...i,enemy_ids:['112'],previous_enemy_ids:['112','153']});assert.deepEqual(removed.removed,['兰陵王']);assert.equal(engine.changes({...i,previous_enemy_ids:i.enemy_ids}),null);
});
test('previous draft validation cannot bypass size and hero checks',()=>{
  assert.throws(()=>engine.analysis(input({previous_enemy_ids:['fake']})));
  assert.throws(()=>engine.analysis(input({previous_enemy_ids:['112','169','153','142','106','110']})));
});
test('empty analysis is useful without asking the model',async()=>{
  const r=await(await worker.fetch(request('analysis',input({enemy_ids:[],hero_id:undefined})),{})).json();assert.equal(r.mode,'knowledge');assert.equal(r.team.total,0);assert.match(r.answer,/添加敌方英雄/);
});
test('analysis API responds with team sources and a revision, without changing ranking',async()=>{
  const before=engine.recommend(input()).candidates;const r=await(await worker.fetch(request('analysis',input()),{})).json();assert.equal(r.revision,2);assert.equal(r.team.coverage,5);assert.equal(r.answer_version,2);assert.ok(r.sources.length>=5);assert.deepEqual(engine.recommend(input()).candidates,before);
});
test('equipment baseline does not demand current gold for a pre-game plan',()=>{
  const a=engine.ask(input({question:'面对本局阵容，应该选哪套出装？'}));assert.match(a.answer,/基础方案/);assert.doesNotMatch(a.answer,/请补充/);
});
test('model receives target hero retrieval and sanitized answers preserve citations',async()=>{
  const original=globalThis.fetch;let seen;
  try{globalThis.fetch=async(url,options)=>{const request=JSON.parse(options.body);seen=JSON.parse(request.messages[1].content);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({answer:'小乔可以选。\n• 证据包未记录本局直接关系。',details:'结合打法取舍。',source_ids:[seen.sources.find(s=>s.title==='小乔·官网技能资料').id]})}}]}));};
    const r=await(await worker.fetch(request('ask',input({question:'为什么不选择小乔'})),{LLM_API_URL:'https://provider.test/chat/completions',LLM_MODEL:'test',LLM_API_KEY:'test-only'})).json();assert.equal(r.mode,'model');assert.doesNotMatch(r.answer,/证据包/);assert.equal(r.sources[0].id,'skills_106');assert.equal(seen.evidence.enemies.length,5);assert.ok(seen.evidence.related_heroes.find(h=>h.name==='小乔').guide);
  }finally{globalThis.fetch=original;}
});
test('model output leaking numeric hero IDs falls back to readable knowledge answer',async()=>{
  const original=globalThis.fetch;
  try{globalThis.fetch=async(url,options)=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({answer:'敌方110、173机制未知。',source_ids:[JSON.parse(JSON.parse(options.body).messages[1].content).sources[0].id]})}}]}));const r=await(await worker.fetch(request('ask',input({question:'为什么不选择小乔'})),{LLM_API_URL:'https://provider.test/chat/completions',LLM_MODEL:'test',LLM_API_KEY:'test-only'})).json();assert.equal(r.mode,'knowledge_fallback');assert.doesNotMatch(r.answer,/110、173/);
  }finally{globalThis.fetch=original;}
});
