import assert from 'node:assert/strict';
const base=process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
async function post(path,body){const r=await fetch(base+'/api/v1/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
assert.equal((await fetch(base+'/')).status,200);
for(const asset of ['/app.js','/styles.css'])assert.equal((await fetch(base+asset)).status,200);
const health=await(await fetch(base+'/api/v1/health')).json();assert.equal(health.mid_count,30);
const ctx={lane:'中路',enemy_ids:[],excluded_ids:[],revision:0};
for(const id of ['112','169','153','142','106']){ctx.enemy_ids.push(id);ctx.revision++;const r=await post('recommend',ctx);assert.equal(r.status,200);assert.equal(r.body.enemy_count,ctx.enemy_ids.length);assert.equal(r.body.revision,ctx.revision);}
const sixth=await post('recommend',{...ctx,enemy_ids:[...ctx.enemy_ids,'110']});assert.equal(sixth.status,400);
const g=await post('guide',{...ctx,hero_id:'582'});assert.equal(g.status,200);assert.equal(g.body.builds[0].items[5].name,'虚无法杖');assert.equal(g.body.builds[1].items[5].name,'贤者天书');
const a=await post('ask',{...ctx,hero_id:'582',question:'两套出装有什么区别？'});assert.equal(a.status,200);assert.ok(a.body.answer.includes('贤者天书'));assert.ok(a.body.sources.length);
const v2ctx={lane:'中路',enemy_ids:['110','173','172','188','151'],excluded_ids:[],revision:20};
const filtered=await post('recommend',v2ctx);assert.ok(filtered.body.candidates.every(c=>c.positive_count>0||c.risk_count>0));assert.ok(!filtered.body.candidates.some(c=>c.hero_id==='106'));
const analysis=await post('analysis',{...v2ctx,previous_enemy_ids:['110'],previous_excluded_ids:[]});assert.equal(analysis.status,200);assert.equal(analysis.body.team.coverage,5);assert.equal(analysis.body.changes.added.length,4);
const comparison=await post('ask',{...v2ctx,hero_id:'138',question:'为什么不选择小乔'});assert.match(comparison.body.answer,/小乔/);assert.doesNotMatch(comparison.body.answer,/证据包/);
console.log('HTTP smoke passed: evidence filter, five-enemy analysis, change explanation, unlisted-hero comparison; page, assets, health, 1–5 enemies, sixth rejection, two builds, contextual answer.');
