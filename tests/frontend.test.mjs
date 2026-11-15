import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import worker from '../worker/index.js';
const code=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(){for(let i=0;i<12;i++)await tick();}
async function harness({saved=null,delay=null}={}){
  const elements=new Map(),storage=new Map(saved?[['midlane-lab-session-v1',JSON.stringify(saved)]]:[]);
  const get=id=>{if(!elements.has(id))elements.set(id,{id,innerHTML:'',textContent:'',value:'',hidden:true,scrollTop:0,scrollHeight:100,classList:{add(){},remove(){}},addEventListener(){},scrollIntoView(){},focus(){}});return elements.get(id);};
  const ctx=vm.createContext({console,AbortController,HTMLImageElement:class {},innerWidth:1400,
    document:{getElementById:get,addEventListener(){},querySelector:()=>get('tab-body'),activeElement:{tagName:'BODY'}},
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},setTimeout:()=>1,clearTimeout(){},
    fetch:async(path,options={})=>{const req=new Request('http://localhost'+path,options);const response=await worker.fetch(req,{});if(delay)await delay(path,options);return response;}
  });
  vm.runInContext(code,ctx);await settle();
  return {get,storage,run:s=>vm.runInContext(s,ctx),value:s=>JSON.parse(vm.runInContext(`JSON.stringify(${s})`,ctx))};
}
test('frontend initializes an empty draft then renders live rankings',async()=>{const h=await harness();assert.match(h.get('rank-list').innerHTML,/先看看/);h.run("addEnemy('112')");await settle();assert.equal(h.value('state.enemy_ids').length,1);assert.match(h.get('rank-list').innerHTML,/安琪拉/);assert.match(h.get('rank-status').textContent,/1 名敌方/);});
test('frontend supports 1–5 enemies and rejects the sixth without mutation',async()=>{const h=await harness();h.run("['112','169','153','142','106'].forEach(addEnemy)");await settle();assert.equal(h.value('state.enemy_ids').length,5);h.run("addEnemy('110')");assert.equal(h.value('state.enemy_ids').length,5);assert.match(h.get('toast').textContent,/已满5名/);h.run("addEnemy('142')");await settle();assert.equal(h.value('state.enemy_ids').length,4);assert.ok(h.value('ranking.candidates').some(c=>c.hero_id==='142'));});
test('confirmed hero remains selected during enemy edits and cannot be added as enemy',async()=>{const h=await harness();h.run("addEnemy('112');inspect('582')");await settle();h.run("confirm('582')");h.run("addEnemy('169')");await settle();assert.equal(h.value('state.selected_hero_id'),'582');h.run("addEnemy('582')");assert.ok(!h.value('state.enemy_ids').includes('582'));h.run("detailTab='builds';buildOption=2;renderDetail()");assert.match(h.get('detail-content').innerHTML,/贤者天书/);});
test('late recommendation responses cannot overwrite the newest revision',async()=>{const pending=[];const h=await harness({delay:(path,options)=>path.endsWith('/recommend')?new Promise(resolve=>pending.push({resolve,revision:JSON.parse(options.body).revision})):null});h.run("addEnemy('112')");await settle();h.run("addEnemy('169')");await settle();assert.equal(pending.length,2);pending[1].resolve();await settle();assert.equal(h.value('ranking.enemy_count'),2);pending[0].resolve();await settle();assert.equal(h.value('ranking.enemy_count'),2);assert.equal(h.value('ranking.revision'),h.value('state.revision'));});
test('late hero-detail responses cannot replace the current inspection',async()=>{const pending=[];const h=await harness({delay:(path,options)=>path.endsWith('/guide')?new Promise(resolve=>pending.push({resolve,hero:JSON.parse(options.body).hero_id})):null});h.run("inspect('142')");await settle();h.run("inspect('582')");await settle();pending[1].resolve();await settle();pending[0].resolve();await settle();assert.equal(h.value('detail.hero.hero_id'),'582');});
test('answers retain their original context and are marked after roster edits',async()=>{const h=await harness();h.run("addEnemy('112');inspect('142')");await settle();h.run("confirm('142');detailTab='chat';ask('为什么推荐？')");await settle();assert.equal(h.value('state.chats').length,2);assert.match(h.value('state.chats')[1].content,/鲁班/);h.run("addEnemy('153')");await settle();assert.match(h.get('detail-content').innerHTML,/旧阵容回答/);});
test('new round clears selection, enemy state, and conversation',async()=>{const h=await harness();h.run("addEnemy('112');inspect('142')");await settle();h.run("confirm('142');reset()");assert.deepEqual(h.value('state.enemy_ids'),[]);assert.equal(h.value('state.selected_hero_id'),null);assert.deepEqual(h.value('state.chats'),[]);assert.match(h.get('rank-list').innerHTML,/先看看/);});
test('refresh restores valid state and sanitizes invalid IDs',async()=>{const h=await harness({saved:{enemy_ids:['112','112','fake'],excluded_ids:['142'],selected_hero_id:'142',inspected_hero_id:'142',revision:8,chats:[]}});assert.deepEqual(h.value('state.enemy_ids'),['112']);assert.equal(h.value('state.selected_hero_id'),null);assert.equal(h.value('ranking.revision'),8);});
