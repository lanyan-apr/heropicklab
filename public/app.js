const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STORE='midlane-lab-session-v1';
let catalog, heroes=new Map(), midIds=[], ranking=null, detail=null, rankController, guideController, askController;
let rankToken=0,guideToken=0,askToken=0,detailTab='evidence',buildOption=null,asking=false,guideError='';
let state={enemy_ids:[],excluded_ids:[],selected_hero_id:null,inspected_hero_id:null,revision:0,chats:[]};
const context=()=>({lane:'中路',enemy_ids:[...state.enemy_ids],excluded_ids:[...state.excluded_ids],revision:state.revision});
const hero=id=>heroes.get(id);
const shortName=h=>h?.name==='元流之子(法师)'?'元流法师':h?.name||'';
function persist(){try{localStorage.setItem(STORE,JSON.stringify(state));}catch{/* Storage is optional. */}}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,3200);}
function portrait(h,cls='rank-avatar'){return `<span class="${cls}"><span>${esc(shortName(h).slice(0,2))}</span>${h?.avatar?`<img src="${esc(h.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:''}</span>`;}
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement)e.target.hidden=true;},true);
function sourceLinks(sources){return `<details class="source-list"><summary>查看资料来源 ↗</summary>${sources.map(s=>s.url&&s.url.startsWith('https://')?`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)} ↗</a>`:`<p>${esc(s.title)}</p>`).join('')}</details>`;}
async function api(path,body,signal){const response=await fetch('/api/v1/'+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal});let payload;try{payload=await response.json();}catch{throw new Error('服务响应异常，请重试。');}if(!response.ok)throw new Error(payload.error?.message||'请求失败，请重试。');return payload;}

function renderInput(){
  if(!catalog)return;
  $('enemy-count').textContent=state.enemy_ids.length+' / 5';
  $('enemy-slots').innerHTML=Array.from({length:5},(_,i)=>{const id=state.enemy_ids[i],h=hero(id);return id?`<button class="enemy-slot filled" data-remove-enemy="${id}" aria-label="移除敌方${esc(h.name)}">${h.avatar?`<img src="${esc(h.avatar)}" alt="" referrerpolicy="no-referrer">`:''}<span class="slot-name">${esc(shortName(h))}</span><span class="remove-icon" aria-hidden="true">×</span></button>`:`<div class="enemy-slot" aria-label="敌方空位${i+1}"><span>+</span></div>`;}).join('');
  const search=$('enemy-search').value.trim().toLowerCase();
  let pool=catalog.heroes.filter(h=>[h.name,h.slug,...h.aliases].some(n=>n.toLowerCase().includes(search)));
  const priority=['112','169','153','141','142','152','190','109','106','182','110','173'];
  if(!search)pool.sort((a,b)=>(priority.includes(a.hero_id)?priority.indexOf(a.hero_id):-1)-(priority.includes(b.hero_id)?priority.indexOf(b.hero_id):-1));
  // Put frequently useful trial opponents first, then the complete official roster.
  if(!search)pool=[...priority.map(id=>hero(id)).filter(Boolean),...pool.filter(h=>!priority.includes(h.hero_id))];
  $('pool-count').textContent=pool.length;
  $('hero-pool').innerHTML=pool.length?pool.map(h=>{const added=state.enemy_ids.includes(h.hero_id);const unavailable=h.hero_id===state.selected_hero_id||state.excluded_ids.includes(h.hero_id);return `<button class="pool-hero ${added?'is-added':''}" data-add-enemy="${h.hero_id}" ${unavailable?'disabled':''} aria-label="${added?'移除':'添加'}敌方${esc(h.name)}" aria-pressed="${added}">${portrait(h,'portrait')}<span>${esc(shortName(h))}</span></button>`;}).join(''):'<div class="pool-empty">没有找到这个英雄，试试名字或拼音。</div>';
  $('exclude-count').textContent=state.excluded_ids.length;
  $('excluded-chips').innerHTML=state.excluded_ids.map(id=>`<button data-remove-excluded="${id}" aria-label="恢复${esc(hero(id).name)}">${esc(shortName(hero(id)))} ×</button>`).join('');
  const exQuery=$('exclude-search').value.trim().toLowerCase();
  $('exclude-pool').innerHTML=midIds.filter(id=>!state.enemy_ids.includes(id)&&!state.excluded_ids.includes(id)&&id!==state.selected_hero_id).filter(id=>[hero(id).name,hero(id).slug].some(s=>s.toLowerCase().includes(exQuery))).map(id=>`<button data-exclude="${id}">+ ${esc(shortName(hero(id)))}</button>`).join('');
}

function renderRanking(){
  if(!catalog)return;
  const list=$('rank-list');
  if(!state.enemy_ids.length){$('rank-status').textContent='等待敌方首个选择';$('result-count').textContent='30 位中路候选';list.innerHTML='<div class="empty-state"><div class="empty-symbol" aria-hidden="true">⌖</div><h3>先看看，对面选了谁</h3><p>添加至少一名敌方英雄，<br>我们会为你整理中路的针对依据与风险。</p><button data-demo>试一组阵容，看看推荐 →</button></div>';return;}
  if(!ranking){list.innerHTML='<div class="loading-line">正在整理这轮阵容的推荐…</div>';return;}
  const query=$('result-search').value.trim().toLowerCase();
  const candidates=ranking.candidates.filter(c=>[c.name,hero(c.hero_id).slug].some(s=>s.toLowerCase().includes(query)));
  $('result-count').textContent=ranking.candidates.length+' 位可选';
  $('rank-status').textContent=`已根据 ${ranking.enemy_count} 名敌方更新`;
  let group=-1;list.innerHTML=candidates.map(c=>{let heading='';if(c.group!==group){group=c.group;heading=`<div class="group-heading">${esc(c.group_label)}<span>${['有直接针对记录','结合收益与风险选择','未列举不等于没有优势','选择前留意应对条件'][c.group]}</span></div>`;}return heading+`<button class="rank-row ${state.inspected_hero_id===c.hero_id?'active':''}" data-inspect="${c.hero_id}" aria-label="查看${esc(c.name)}，${esc(c.group_label)}" aria-pressed="${state.inspected_hero_id===c.hero_id}"><span class="rank-number">${String(c.rank).padStart(2,'0')}${c.tied?'<small>并列</small>':''}</span>${portrait(hero(c.hero_id))}<span class="rank-copy"><span class="rank-name-line"><span class="rank-name">${esc(c.name)}</span>${state.selected_hero_id===c.hero_id?'<span class="rank-tag">已选定</span>':`<span class="rank-tag ${c.group===2?'unknown':c.group===3||c.group===1?'risk':''}">${c.positive_count?c.positive_count+' 项针对':c.risk_count?c.risk_count+' 项风险':'待更多依据'}</span>`}</span><span class="rank-reason">${esc(c.reason)}</span></span><span class="rank-arrow" aria-hidden="true">›</span></button>`;}).join('')||'<div class="empty-state"><h3>暂无匹配的可选英雄</h3><p>可以清除搜索条件，或恢复部分不可选英雄。</p></div>';
}

function evidenceContent(){
  const a=detail.assessment;
  const block=(key,title,empty)=>`<section class="evidence-section ${key}"><h4><span></span>${title} <span class="small-label">${a[key].length}</span></h4>${a[key].length?a[key].map(r=>`<div class="evidence-entry"><strong>${esc(r.enemy_name)}</strong>${esc(r.summary)}</div>`).join(''):`<p class="muted-note">${empty}</p>`}</section>`;
  const refs=[...detail.sources];for(const r of [...a.advantages,...a.risks,...a.pending])for(const url of r.urls||[])if(!refs.some(s=>s.url===url))refs.push({title:'官方英雄关系',url});
  return block('advantages','可以针对','当前阵容没有命中可计分的官方针对记录。')+block('risks','留意风险','暂无可计分的官方被压制记录；这不等于安全。')+(a.pending.length?block('pending','关系待核',''):'')+`<div class="score-box">本轮规则得分 <strong>${a.score}</strong><br>优势 ${a.positive_count} × 2 − 风险 ${a.risk_count} × 3<br>先分档，再比较得分。没有把分数当作胜率。</div>`+sourceLinks(refs);
}
function buildsContent(){const b=detail.builds.find(b=>b.option===buildOption)||detail.builds[0];return `<div class="build-switch" role="group" aria-label="出装方案">${detail.builds.map(x=>`<button data-build="${x.option}" class="${x.option===b.option?'active':''}" aria-pressed="${x.option===b.option}">${esc(x.label)}</button>`).join('')}</div><ol class="build-items">${b.items.map((i,j)=>`<li><span class="item-number">${String(j+1).padStart(2,'0')}</span><div class="item-copy"><strong>${esc(i.name)}</strong><p>${esc(i.summary)}</p></div></li>`).join('')}</ol><p class="build-note">${esc(b.source_note)}。${detail.notes.map(esc).join(' ')}</p>${detail.conditional_advice.length?`<details class="source-list"><summary>按条件考虑调整</summary>${detail.conditional_advice.map(a=>`<p>${esc(a.condition)}时可考虑${esc(a.item_name)}。${esc(a.tradeoff)}</p>`).join('')}<p>需结合实际局势；当前不会自动替换装备。</p></details>`:''}${sourceLinks(detail.sources)}`;}
function tacticsContent(){return [['early_game','对线与发育'],['key_timings','抓住关键时机'],['teamfight','团战怎么打'],['risks','需要注意']].map(([key,label],i)=>`<section class="tactic-block"><h4><span class="tactic-index">0${i+1}</span>${label}</h4>${detail.tactics[key].map(t=>`<p>${esc(t)}</p>`).join('')}</section>`).join('')+sourceLinks(detail.sources);}
function chatContent(){
  if(state.selected_hero_id!==detail.hero.hero_id)return '<div class="chat-intro">先选定这位英雄，再围绕本局阵容追问。</div><button class="secondary-button" data-confirm="'+detail.hero.hero_id+'">选定'+esc(detail.hero.name)+'</button>';
  const history=state.chats.filter(m=>m.hero_id===state.selected_hero_id);
  return `<p class="chat-intro">围绕 ${esc(detail.hero.name)} 和当前敌方阵容回答。<br>当前使用${$('qa-status').textContent.includes('模型')?'大模型增强，可回退资料问答':'资料问答，答案来自已整理资料'}。</p><div class="suggestions">${['为什么推荐这个英雄？','这两套出装有什么区别？','团战应该怎么打？'].map(q=>`<button data-question="${esc(q)}" ${asking?'disabled':''}>${esc(q)}</button>`).join('')}</div><div id="chat-history">${history.map(m=>`<div class="chat-message ${m.role}">${esc(m.content)}${m.role==='assistant'?`<div class="chat-meta">${m.mode==='model'?'模型回答':'资料回答'} · ${esc(m.enemy_names.join('、')||'敌方未选')}${m.revision!==state.revision?'<br><span class="old-context">旧阵容回答，仅供历史参考</span>':''}</div>${m.sources?.length?sourceLinks(m.sources):''}`:''}</div>`).join('')}</div>${asking?'<p class="chat-wait" role="status">正在查阅本轮资料…</p>':''}<form id="ask-form" class="chat-input"><input id="question" placeholder="问问选人依据、出装或打法…" maxlength="800" aria-label="输入追问" ${asking?'disabled':''}><button type="submit" aria-label="发送追问" ${asking?'disabled':''}>↑</button></form>`;
}
function renderDetail(){
  const area=$('detail-content');$('detail-state').textContent=state.selected_hero_id?'已选 '+shortName(hero(state.selected_hero_id)):'尚未选定';
  if(!state.inspected_hero_id){area.innerHTML='<div class="detail-placeholder"><span class="outline-icon" aria-hidden="true">◇</span><h3>每个选择，都有自己的打法</h3><p>点击推荐列表中的英雄，<br>看看依据、出装和上场思路。</p></div>';return;}
  if(!detail||detail.hero.hero_id!==state.inspected_hero_id){area.innerHTML=guideError?`<div class="inline-error">${esc(guideError)}<button data-retry-guide>重试</button></div>`:'<div class="loading-line">正在读取英雄资料…</div>';return;}
  const selected=state.selected_hero_id===detail.hero.hero_id;
  area.innerHTML=`<div class="detail-hero">${portrait(detail.hero)}<div><h3>${esc(detail.hero.name)}</h3><p>${esc(detail.positioning)}</p></div></div><div class="confirm-wrap"><button class="primary-button ${selected?'selected':''}" data-${selected?'unselect':'confirm'}="${detail.hero.hero_id}"><span>${selected?'✓ 已选定 · 撤销选择':'选定 '+esc(detail.hero.name)}</span><span>${selected?'↶':'→'}</span></button><p class="selection-hint">${selected?'继续补齐敌方，已选英雄保持不变':'选择由你决定，排名仅供参考'}</p></div><div class="detail-tabs" role="tablist" aria-label="英雄资料栏目">${[['evidence','选择依据'],['builds','出装'],['tactics','打法'],['chat','追问']].map(([id,label])=>`<button role="tab" aria-selected="${detailTab===id}" class="${detailTab===id?'active':''}" data-tab="${id}">${label}</button>`).join('')}</div><div class="tab-body" role="tabpanel">${detailTab==='evidence'?evidenceContent():detailTab==='builds'?buildsContent():detailTab==='tactics'?tacticsContent():chatContent()}</div>`;
}

async function updateRanking(){
  const token=++rankToken;rankController?.abort();rankController=new AbortController();
  $('rank-error').hidden=true;
  if(!state.enemy_ids.length){ranking=null;$('rank-list').classList.remove('loading');renderRanking();return;}
  const ctx=context();$('rank-status').textContent='阵容已变化 · 正在更新';$('rank-list').classList.add('loading');
  if(!ranking)renderRanking();
  try {const r=await api('recommend',ctx,rankController.signal);if(token!==rankToken||r.revision!==state.revision)return;ranking=r;renderRanking();}
  catch(e){if(e.name!=='AbortError'&&token===rankToken){ranking=null;$('rank-list').innerHTML='';$('rank-status').textContent='本轮推荐暂未获取';$('rank-error').hidden=false;$('rank-error').innerHTML=esc(e.message)+'<button data-retry-rank>重试</button>';}}
  finally{if(token===rankToken)$('rank-list').classList.remove('loading');}
}
async function loadDetail(id){
  const token=++guideToken;guideController?.abort();guideController=new AbortController();detail=null;guideError='';renderDetail();
  try{const r=await api('guide',{...context(),hero_id:id},guideController.signal);if(token!==guideToken||r.revision!==state.revision||id!==state.inspected_hero_id)return;detail=r;if(buildOption===null)buildOption=r.recommended_option;renderDetail();}
  catch(e){if(e.name!=='AbortError'&&token===guideToken){guideError=e.message;renderDetail();}}
}
function changeContext(){
  state.revision++;askToken++;askController?.abort();asking=false;persist();renderInput();updateRanking();
  if(state.inspected_hero_id){if(state.enemy_ids.includes(state.inspected_hero_id)||state.excluded_ids.includes(state.inspected_hero_id)){state.inspected_hero_id=state.selected_hero_id;detail=null;persist();}
    if(state.inspected_hero_id)loadDetail(state.inspected_hero_id);else renderDetail();
  }
}
function addEnemy(id){
  if(state.enemy_ids.includes(id)){state.enemy_ids=state.enemy_ids.filter(x=>x!==id);changeContext();return;}
  if(state.enemy_ids.length>=5){toast('敌方已满5名，先移除一名再添加。');return;}
  if(id===state.selected_hero_id){toast('这是你已选定的英雄，请先撤销己方选择。');return;}
  if(state.excluded_ids.includes(id)){toast('请先从不可选列表恢复该英雄。');return;}
  state.enemy_ids.push(id);changeContext();
}
function demo(){
  if(!catalog)return;
  const list=['112','169','153'].filter(id=>id!==state.selected_hero_id&&!state.excluded_ids.includes(id));
  state.enemy_ids=list;changeContext();toast('已载入示例：'+list.map(id=>hero(id).name).join('、'));
}
function inspect(id){state.inspected_hero_id=id;buildOption=null;detailTab='evidence';persist();renderRanking();loadDetail(id);if(innerWidth<1230)$('detail-panel').scrollIntoView({behavior:'smooth',block:'start'});}
function confirm(id){if(state.enemy_ids.includes(id)||state.excluded_ids.includes(id)){toast('该英雄当前不可选。');return;}if(state.selected_hero_id!==id){askToken++;askController?.abort();asking=false;}state.selected_hero_id=id;state.inspected_hero_id=id;detailTab='builds';persist();renderInput();renderRanking();renderDetail();toast('已选定'+hero(id).name+'，可继续补齐敌方阵容。');}
async function ask(question){
  const q=question.trim();if(!q||asking)return;
  const id=state.selected_hero_id;if(!id){toast('请先选定你的英雄。');return;}
  const ctx=context(),token=++askToken;askController?.abort();askController=new AbortController();
  const enemy_names=ctx.enemy_ids.map(id=>hero(id).name);
  const history=state.chats.filter(m=>m.hero_id===id&&m.revision===ctx.revision).slice(-6).map(m=>({role:m.role,content:m.content.slice(0,1500)}));
  state.chats.push({role:'user',content:q,hero_id:id,revision:ctx.revision,enemy_names});state.chats=state.chats.slice(-30);asking=true;renderDetail();persist();
  try{const result=await api('ask',{...ctx,hero_id:id,question:q,history},askController.signal);if(token!==askToken||result.revision!==state.revision||id!==state.selected_hero_id)return;
    state.chats.push({role:'assistant',content:result.answer,mode:result.mode,sources:result.sources,hero_id:id,revision:ctx.revision,enemy_names});if(result.fallback_reason)toast(result.fallback_reason);
  }catch(e){if(e.name!=='AbortError'&&token===askToken)toast(e.message);}
  finally{if(token===askToken){asking=false;persist();renderDetail();const box=document.querySelector('.tab-body');if(box&&detailTab==='chat')box.scrollTop=box.scrollHeight;}}
}
function reset(){if(!catalog)return;rankToken++;guideToken++;askToken++;rankController?.abort();guideController?.abort();askController?.abort();asking=false;state={enemy_ids:[],excluded_ids:[],selected_hero_id:null,inspected_hero_id:null,revision:state.revision+1,chats:[]};ranking=null;detail=null;detailTab='evidence';['enemy-search','exclude-search','result-search'].forEach(id=>$(id).value='');$('rank-error').hidden=true;$('rank-list').classList.remove('loading');persist();renderInput();renderRanking();renderDetail();toast('已开始新的一局。');}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled||!catalog)return;
  const d=b.dataset;
  if(d.addEnemy)addEnemy(d.addEnemy);
  else if(d.removeEnemy){state.enemy_ids=state.enemy_ids.filter(x=>x!==d.removeEnemy);changeContext();}
  else if(d.exclude){if(d.exclude===state.selected_hero_id)return;state.excluded_ids.push(d.exclude);changeContext();}
  else if(d.removeExcluded){state.excluded_ids=state.excluded_ids.filter(x=>x!==d.removeExcluded);changeContext();}
  else if(d.inspect)inspect(d.inspect);
  else if(d.confirm)confirm(d.confirm);
  else if(d.unselect){state.selected_hero_id=null;askToken++;askController?.abort();asking=false;persist();renderInput();renderRanking();renderDetail();}
  else if(d.tab){detailTab=d.tab;renderDetail();}
  else if(d.build){buildOption=Number(d.build);renderDetail();}
  else if(d.question)ask(d.question);
  else if('demo' in d)demo();
  else if('retryRank' in d)updateRanking();
  else if('retryGuide' in d)loadDetail(state.inspected_hero_id);
});
document.addEventListener('submit',e=>{if(e.target.id==='ask-form'){e.preventDefault();ask($('question').value);}});
$('enemy-search').addEventListener('input',renderInput);$('exclude-search').addEventListener('input',renderInput);$('result-search').addEventListener('input',renderRanking);
$('demo').addEventListener('click',demo);$('reset').addEventListener('click',reset);
document.addEventListener('keydown',e=>{if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(document.activeElement.tagName)){e.preventDefault();$('enemy-search').focus();}});

async function boot(){
  try{const [c,h]=await Promise.all([api('catalog'),api('health')]);catalog=c;heroes=new Map(c.heroes.map(h=>[h.hero_id,h]));midIds=c.mid_ids;
    try{const old=JSON.parse(localStorage.getItem(STORE));if(old&&Array.isArray(old.enemy_ids)&&Array.isArray(old.excluded_ids)){
      state.enemy_ids=[...new Set(old.enemy_ids)].filter(id=>heroes.has(id)).slice(0,5);
      state.excluded_ids=[...new Set(old.excluded_ids)].filter(id=>midIds.includes(id)&&!state.enemy_ids.includes(id));
      const valid=id=>midIds.includes(id)&&!state.enemy_ids.includes(id)&&!state.excluded_ids.includes(id);
      state.selected_hero_id=valid(old.selected_hero_id)?old.selected_hero_id:null;
      state.inspected_hero_id=valid(old.inspected_hero_id)?old.inspected_hero_id:state.selected_hero_id;
      state.revision=Number.isSafeInteger(old.revision)&&old.revision>=0&&old.revision<Number.MAX_SAFE_INTEGER-100?old.revision:0;
      state.chats=Array.isArray(old.chats)?old.chats.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string'&&m.content.length<=2500&&Array.isArray(m.enemy_names)&&(!m.sources||Array.isArray(m.sources))).slice(-30):[];
    }}catch{/* Invalid persisted state is ignored. */}
    $('qa-status').textContent=h.qa_mode==='model'?'模型增强问答':'资料问答 · 无需模型密钥';$('data-label').textContent=c.metadata.label;
    renderInput();renderRanking();renderDetail();updateRanking();if(state.inspected_hero_id)loadDetail(state.inspected_hero_id);
  }catch(e){$('boot-error').hidden=false;$('boot-error').textContent='初始化失败：'+e.message+' 请刷新页面重试。';}
}
boot();
