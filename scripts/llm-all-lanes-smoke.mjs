import worker from '../worker/index.js';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
if(!process.argv.includes('--live'))throw Error('Explicit --live required');
const data=JSON.parse(await readFile(new URL('../data/catalog.json',import.meta.url),'utf8'));
const id=n=>data.heroes.find(h=>h.name===n).hero_id;
const rows=[];
for(const [lane,name,question] of [['对抗路','吕布','团战应该怎么站位？'],['打野','李白','开局怎么发育和支援？'],['中路','王昭君','为什么推荐这个英雄？'],['发育路','孙尚香','后期夏洛特打不动，该怎么出装？'],['游走','东皇太一','当前应该选什么出装，团战怎么保护队友？']]){
 const input={lanes:[lane],hero_lane:lane,hero_id:id(name),enemy_ids:['小乔','少司缘','苍','夏洛特','马超'].map(id),excluded_ids:[],revision:1,question};
 const t=Date.now();const r=await worker.fetch(new Request('http://local/api/v1/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)}),process.env);const a=await r.json();rows.push({lane,name,question,status:r.status,mode:a.mode,elapsed_ms:Date.now()-t,research:a.research,answer:a.answer,details:a.details,sources:a.sources,fallback_code:a.fallback_code});console.log(JSON.stringify(rows.at(-1)));
}
await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});await writeFile(new URL('../artifacts/all-lanes-live.json',import.meta.url),JSON.stringify(rows,null,2));
for(const r of rows){assert.equal(r.status,200);assert.equal(r.mode,'model',r.lane);}
assert.ok(rows[3].sources.some(s=>s.kind?.endsWith('_web')));assert.match(rows[4].answer+rows[4].details,/参考|校核/);console.log('All five lanes real-model acceptance passed');
