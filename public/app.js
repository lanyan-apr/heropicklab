const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STORE='midlane-lab-session-v1';
let catalog, heroes=new Map(), candidateIds=[], ranking=null, detail=null, rankController, guideController, askController;
let rankToken=0,guideToken=0,askToken=0,detailTab='evidence',buildOption=null,asking=false,guideError='';
let analysisState=null,analysisError='',analysisController,analysisToken=0,analysisTimer,analysisContext=null;
let state={lanes:['中路'],selected_lane:null,inspected_lane:null,enemy_ids:[],excluded_ids:[],selected_hero_id:null,inspected_hero_id:null,revision:0,chats:[]};
const context=()=>({lanes:[...state.lanes],enemy_ids:[...state.enemy_ids],excluded_ids:[...state.excluded_ids],revision:state.revision});
const hero=id=>heroes.get(id);
const shortName=h=>h?.name==='元流之子(法师)'?'元流法师':h?.name||'';
function persist(){try{localStorage.setItem(STORE,JSON.stringify(state));}catch{/* Storage is optional. */}}
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').hidden=true,3200);}
function portrait(h,cls='rank-avatar'){return `<span class="${cls}"><span>${esc(shortName(h).slice(0,2))}</span>${h?.avatar?`<img src="${esc(h.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`:''}</span>`;}
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement)e.target.hidden=true;},true);
function playerCopy(text){return String(text||'').replace(/证据包/g,'已收录资料').replace(/分档/g,'分组').replace(/可计分的/g,'已确认的').replace(/(?<![0-9])\d{3}(?![0-9])/g,(id,offset,full)=>{const before=full[offset-1]||'',after=full[offset+id.length]||'';return heroes.has(id)&&/[（(、，, ]/.test(before)&&/[）)、，, ]/.test(after)?hero(id).name:id;});}
function renderedAnswer(text,map={}){return esc(playerCopy(text)).replace(/\[(S\d+)\]/g,(raw,id)=>{const s=map[id];return s&&/^https?:\/\//.test(s.url)?`<a class="inline-citation" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc(s.title)}">[${id.slice(1)}]</a>`:s?`<span class="inline-citation" title="${esc(s.title)}">[${id.slice(1)}]</span>`:raw;});}
function answerContent(message){const notice=message.fallback_reason||message.research?.message;return `${notice?`<p class="answer-notice">${esc(notice)}</p>`:''}<div class="answer-copy">${renderedAnswer(message.content||message.answer||'',message.citation_map)}</div>${message.details?`<details class="answer-details"><summary>展开补充说明</summary><p>${renderedAnswer(message.details,message.citation_map)}</p></details>`:''}`;}
function sourceLinks(sources){return `<details class="source-list"><summary>查看资料来源 ↗</summary>${sources.map(s=>{const kind=s.kind==='official_web'?'官方网页':s.kind==='community_web'?'社区 / 网络资料':s.kind?.startsWith('official')?'官方资料':'资料库';const date=s.published_at?s.published_at.slice(0,10):s.snapshot_date||'';return s.url&&/^https?:\/\//.test(s.url)?`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)} ↗<small>${esc(kind)} · ${esc(date||'发布日期未提供')}</small></a>`:`<p>${esc(s.title)}</p>`;}).join('')}</details>`;}

async function api(path,body,signal){const response=await fetch('/api/v1/'+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal});let payload;try{payload=await response.json();}catch{throw new Error('服务响应异常，请重试。');}if(!response.ok)throw new Error(payload.error?.message||'请求失败，请重试。');return payload;}

function refreshPool(){candidateIds=catalog.heroes.filter(h=>h.lanes.some(l=>state.lanes.includes(l))).map(h=>h.hero_id);}
function matchingLanes(id){return hero(id)?.lanes.filter(l=>state.lanes.includes(l))||[];}
function renderLanes(){
  $('lane-buttons').innerHTML=catalog.lanes.map(l=>`<button type="button" data-lane="${esc(l)}" class="lane-button ${state.lanes.includes(l)?'active':''}" aria-pressed="${state.lanes.includes(l)}">${esc(l)}<small>${catalog.lane_hero_ids[l].length} 位</small></button>`).join('');
  $('lane-summary').textContent=`已选 ${state.lanes.join('、')} · 合并 ${candidateIds.length} 位英雄；多分路英雄只展示一次。`;
}
function toggleLane(lane){
  if(!catalog.lanes.includes(lane))return;
  if(state.lanes.includes(lane)&&state.lanes.length===1){toast('请至少保留一个分路。');return;}
  state.lanes=catalog.lanes.filter(l=>l===lane?!state.lanes.includes(l):state.lanes.includes(l));refreshPool();
  if(state.selected_hero_id&&!candidateIds.includes(state.selected_hero_id)){state.selected_hero_id=null;state.selected_lane=null;toast('已选英雄不在新的分路范围内，请重新选择。');}
  else if(state.selected_hero_id&&!matchingLanes(state.selected_hero_id).includes(state.selected_lane))state.selected_lane=matchingLanes(state.selected_hero_id)[0];
  if(state.inspected_hero_id&&!candidateIds.includes(state.inspected_hero_id)){state.inspected_hero_id=null;state.inspected_lane=null;detail=null;}
  else if(state.inspected_hero_id&&!matchingLanes(state.inspected_hero_id).includes(state.inspected_lane))state.inspected_lane=matchingLanes(state.inspected_hero_id)[0];
  ranking=null;buildOption=null;changeContext();
}
function chooseHeroLane(lane){
  if(!matchingLanes(state.inspected_hero_id).includes(lane)||lane===state.inspected_lane)return;
  state.inspected_lane=lane;if(state.selected_hero_id===state.inspected_hero_id)state.selected_lane=lane;
  buildOption=null;changeContext();
}

function renderInput(){
  if(!catalog)return;
  renderLanes();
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
  const manualQuery=$('manual-search').value.trim().toLowerCase();
  $('manual-pool').innerHTML=candidateIds.filter(id=>!state.enemy_ids.includes(id)&&!state.excluded_ids.includes(id)).filter(id=>[hero(id).name,hero(id).slug,...hero(id).aliases].some(n=>n.toLowerCase().includes(manualQuery))).map(id=>`<button data-inspect="${id}">${esc(shortName(hero(id)))}</button>`).join('')||'<p>没有找到可选的英雄。</p>';
  const exQuery=$('exclude-search').value.trim().toLowerCase();
  $('exclude-pool').innerHTML=candidateIds.filter(id=>!state.enemy_ids.includes(id)&&!state.excluded_ids.includes(id)&&id!==state.selected_hero_id).filter(id=>[hero(id).name,hero(id).slug].some(s=>s.toLowerCase().includes(exQuery))).map(id=>`<button data-exclude="${id}">+ ${esc(shortName(hero(id)))}</button>`).join('');
}

function heroStatsLabel(id){
  const snapshot=catalog.hero_stats;
  const stats=snapshot?.heroes[id];
  if(!stats)return '<span class="rank-reason">暂无胜率数据</span>';
  return `<span class="rank-reason">${esc(snapshot.scope)}总体胜率 ${(stats.winRate*100).toFixed(2)}% · 登场率 ${(stats.showRate*100).toFixed(2)}% · ${esc(snapshot.date)}</span>`;
}

function renderRanking(){
  if(!catalog)return;
  const list=$('rank-list');
  if(!state.enemy_ids.length){$('evidence-filter-note').textContent='仅展示有明确推荐依据或风险的英雄。';$('rank-status').textContent='等待敌方首个选择';$('result-count').textContent='等待敌方选择';list.innerHTML='<div class="empty-state"><div class="empty-symbol" aria-hidden="true">⌖</div><h3>先看看，对面选了谁</h3><p>添加至少一名敌方英雄，<br>我们会为所选分路整理针对依据与风险。</p><button data-demo>试一组阵容，看看推荐 →</button></div>';return;}
  if(!ranking){list.innerHTML='<div class="loading-line">正在整理这轮阵容的推荐…</div>';return;}
  const query=$('result-search').value.trim().toLowerCase();
  const candidates=ranking.candidates.filter(c=>[c.name,hero(c.hero_id).slug].some(s=>s.toLowerCase().includes(query)));
  const positive=ranking.candidates.filter(c=>c.positive_count>0).length;
  $('result-count').textContent=`${positive} 位有针对依据 · ${ranking.candidates.length-positive} 位风险提示`;
  $('evidence-filter-note').textContent=`仅展示有明确关系的英雄；${ranking.hidden_count||0} 位暂未命中关系，已隐藏。未上榜不代表不能选。`;
  $('rank-status').textContent=`已根据 ${ranking.enemy_count} 名敌方更新`;
  let group=-1;list.innerHTML=candidates.map(c=>{let heading='';if(c.group!==group){group=c.group;heading=`<div class="group-heading">${esc(c.group_label)}<span>${['有直接针对记录','结合收益与风险选择','未列举不等于没有优势','风险提示，不作为优先推荐'][c.group]}</span></div>`;}return heading+`<button class="rank-row ${state.inspected_hero_id===c.hero_id?'active':''}" data-inspect="${c.hero_id}" aria-label="查看${esc(c.name)}，${esc(c.group_label)}" aria-pressed="${state.inspected_hero_id===c.hero_id}"><span class="rank-number">${String(c.rank).padStart(2,'0')}${c.tied?'<small>并列</small>':''}</span>${portrait(hero(c.hero_id))}<span class="rank-copy"><span class="rank-name-line"><span class="rank-name">${esc(c.name)}</span>${state.selected_hero_id===c.hero_id?'<span class="rank-tag">已选定</span>':`<span class="rank-tag ${c.group===2?'unknown':c.group===3||c.group===1?'risk':''}">${c.positive_count?c.positive_count+' 项针对':c.risk_count?c.risk_count+' 项风险':'待更多依据'}</span>`}</span><span class="lane-tags">${c.lanes.map(esc).join(" · ")}</span>${heroStatsLabel(c.hero_id)}<span class="rank-reason">${esc(c.reason)}</span></span><span class="rank-arrow" aria-hidden="true">›</span></button>`;}).join('')||(query?'<div class="empty-state"><h3>结果中没有这位英雄</h3><p>可以清除搜索，或在「我的选择」中查看其他英雄。</p></div>':'<div class="empty-state"><h3>暂未命中明确的推荐或风险关系</h3><p>继续补充敌方阵容，或在「我的选择」中手动查看英雄。我们不会用缺少依据的结果填满列表。</p></div>');
}

function evidenceContent(){
  const a=detail.assessment;
  const block=(key,title,empty)=>`<section class="evidence-section ${key}"><h4><span></span>${title} <span class="small-label">${a[key].length}</span></h4>${a[key].length?a[key].map(r=>`<div class="evidence-entry"><strong>${esc(r.enemy_name)}</strong>${esc(r.summary)}</div>`).join(''):`<p class="muted-note">${empty}</p>`}</section>`;
  const refs=[...detail.sources];for(const r of [...a.advantages,...a.risks,...a.pending])for(const url of r.urls||[])if(!refs.some(s=>s.url===url))refs.push({title:'官方英雄关系',url});
  return block('advantages','可以针对','当前阵容没有已收录的直接针对关系。')+block('risks','留意风险','没有已收录的直接被克制关系；仍需留意技能威胁。')+(a.pending.length?block('pending','尚未确认的信息',''):'')+`<details class="score-box"><summary>查看排序计算方式</summary>本轮规则得分 <strong>${a.score}</strong><br>优势 ${a.positive_count} × 2 − 风险 ${a.risk_count} × 3<br>先分档，再比较得分。分数不代表胜率。</details>`+sourceLinks(refs);
}
function buildsContent(){if(!detail.builds.length)return '<p>当前分路暂无可用的完整出装资料。</p>'+sourceLinks(detail.sources);const b=detail.builds.find(b=>b.option===buildOption)||detail.builds[0];return `<div class="build-switch" role="group" aria-label="出装方案">${detail.builds.map(x=>`<button data-build="${x.option}" class="${x.option===b.option?'active':''}" aria-pressed="${x.option===b.option}">${esc(x.label)}</button>`).join('')}</div><ol class="build-items">${b.items.map((i,j)=>`<li><span class="item-number">${String(j+1).padStart(2,'0')}</span><div class="item-copy"><strong>${esc(i.name)}</strong><p>${esc(i.summary)}</p></div></li>`).join('')}</ol><p class="build-note">${esc(b.source_note)}。${esc(detail.build_selection_note)} ${detail.notes.map(esc).join(' ')}</p>${detail.conditional_advice.length?`<details class="source-list"><summary>按条件考虑调整</summary>${detail.conditional_advice.map(a=>`<p>${esc(a.condition)}时可考虑${esc(a.item_name)}。${esc(a.tradeoff)}</p>`).join('')}<p>需结合实际局势；当前不会自动替换装备。</p></details>`:''}${sourceLinks(detail.sources)}`;}
function tacticsContent(){return [['early_game','对线与发育'],['key_timings','抓住关键时机'],['teamfight','团战怎么打'],['risks','需要注意']].map(([key,label],i)=>`<section class="tactic-block"><h4><span class="tactic-index">0${i+1}</span>${label}</h4>${detail.tactics[key].map(t=>`<p>${esc(t)}</p>`).join('')}</section>`).join('')+`<details class="source-list"><summary>查看英雄技能依据</summary>${(detail.skills||[]).map(s=>`<p><strong>${esc(s.name)}</strong> ${esc(s.description)}</p>`).join('')}</details>`+sourceLinks(detail.sources);}
function chatContent(){
  if(state.selected_hero_id!==detail.hero.hero_id)return '<div class="chat-intro">先选定这位英雄，再围绕本局阵容追问。</div><button class="secondary-button" data-confirm="'+detail.hero.hero_id+'">选定'+esc(detail.hero.name)+'</button>';
  const history=state.chats.filter(m=>m.hero_id===state.selected_hero_id);
  return `<p class="chat-intro">围绕 ${esc(detail.hero.name)}（${esc(state.selected_lane)}）和当前敌方阵容回答。<br>当前使用${$('qa-status').textContent.includes('AI')?'AI 问答，结合本局资料分析':'资料问答'}。</p><div class="suggestions">${['为什么推荐这个英雄？','针对敌方阵容，我该怎么走位？','面对本局阵容，应该选哪套出装？'].map(q=>`<button data-question="${esc(q)}" ${asking?'disabled':''}>${esc(q)}</button>`).join('')}</div><div id="chat-history">${history.map(m=>`<div class="chat-message ${m.role}">${answerContent(m)}${m.role==='assistant'?`<div class="chat-meta">${m.mode==='model'?'AI 综合分析':m.mode==='out_of_scope'?'问题范围提示':'资料参考'} · ${esc(m.enemy_names.join('、')||'敌方未选')}${m.hero_lane?' · '+esc(m.hero_lane):''}${m.revision!==state.revision?'<br><span class="old-context">旧阵容回答（或分路已变），仅供历史参考</span>':''}</div>${m.sources?.length?sourceLinks(m.sources):''}`:''}</div>`).join('')}</div>${asking?'<p class="chat-wait" role="status">正在查询相关资料；需要时会联网补充…</p>':''}<form id="ask-form" class="chat-input"><input id="question" placeholder="问问选人依据、出装或打法…" maxlength="800" aria-label="输入追问" ${asking?'disabled':''}><button type="submit" aria-label="发送追问" ${asking?'disabled':''}>↑</button></form>`;
}
function renderDetail(){
  const area=$('detail-content');$('detail-state').textContent=state.selected_hero_id?'已选 '+shortName(hero(state.selected_hero_id)):'尚未选定';
  if(!state.inspected_hero_id){area.innerHTML='<div class="detail-placeholder"><span class="outline-icon" aria-hidden="true">◇</span><h3>每个选择，都有自己的打法</h3><p>点击推荐列表中的英雄，<br>看看依据、出装和上场思路。</p></div>';return;}
  if(!detail||detail.hero.hero_id!==state.inspected_hero_id){area.innerHTML=guideError?`<div class="inline-error">${esc(guideError)}<button data-retry-guide>重试</button></div>`:'<div class="loading-line">正在读取英雄资料…</div>';return;}
  const selected=state.selected_hero_id===detail.hero.hero_id;
  area.innerHTML=`<div class="detail-hero">${portrait(detail.hero)}<div><h3>${esc(detail.hero.name)}</h3><p>${esc(detail.positioning)}</p></div></div><div class="hero-lane-picker"><span>本局使用分路</span>${detail.available_lanes.map(l=>`<button data-hero-lane="${esc(l)}" aria-pressed="${l===detail.active_lane}" class="${l===detail.active_lane?'active':''}">${esc(l)}</button>`).join('')}</div>${detail.review_note?`<p class="review-note">${esc(detail.review_note)}</p>`:''}<div class="confirm-wrap"><button class="primary-button ${selected?'selected':''}" data-${selected?'unselect':'confirm'}="${detail.hero.hero_id}"><span>${selected?'✓ 已选定 · 撤销选择':'选定 '+esc(detail.hero.name)}</span><span>${selected?'↶':'→'}</span></button><p class="selection-hint">${selected?'继续补齐敌方，已选英雄保持不变':'选择由你决定，排名仅供参考'}</p></div><div class="detail-tabs" role="tablist" aria-label="英雄资料栏目">${[['evidence','选择依据'],['builds','出装'],['tactics','打法'],['chat','追问']].map(([id,label])=>`<button role="tab" aria-selected="${detailTab===id}" class="${detailTab===id?'active':''}" data-tab="${id}">${label}</button>`).join('')}</div><div class="tab-body" role="tabpanel">${detailTab==='evidence'?evidenceContent():detailTab==='builds'?buildsContent():detailTab==='tactics'?tacticsContent():chatContent()}</div>`;
}

async function updateRanking(){
  const token=++rankToken;rankController?.abort();rankController=new AbortController();
  $('rank-error').hidden=true;
  if(!state.enemy_ids.length){ranking=null;analysisContext=null;$('rank-list').classList.remove('loading');renderRanking();renderAnalysis();return;}
  const ctx=context();$('rank-status').textContent='阵容已变化 · 正在更新';$('rank-list').classList.add('loading');
  if(!ranking)renderRanking();
  try {const r=await api('recommend',ctx,rankController.signal);if(token!==rankToken||r.revision!==state.revision)return;ranking=r;analysisContext=ctx;renderRanking();scheduleAnalysis(ctx);}
  catch(e){if(e.name!=='AbortError'&&token===rankToken){ranking=null;$('rank-list').innerHTML='';$('rank-status').textContent='本轮推荐暂未获取';$('rank-error').hidden=false;$('rank-error').innerHTML=esc(e.message)+'<button data-retry-rank>重试</button>';}}
  finally{if(token===rankToken)$('rank-list').classList.remove('loading');}
}
async function loadDetail(id){
  const token=++guideToken;guideController?.abort();guideController=new AbortController();detail=null;guideError='';renderDetail();
  try{const r=await api('guide',{...context(),hero_id:id,hero_lane:state.inspected_lane||matchingLanes(id)[0]},guideController.signal);if(token!==guideToken||r.revision!==state.revision||id!==state.inspected_hero_id)return;detail=r;if(buildOption===null)buildOption=r.recommended_option;renderDetail();}
  catch(e){if(e.name!=='AbortError'&&token===guideToken){guideError=e.message;renderDetail();}}
}
function invalidateAnalysis(){analysisToken++;analysisController?.abort();clearTimeout(analysisTimer);analysisState=null;analysisError='';}
function renderAnalysis(){
  $('analysis-card').hidden=!state.enemy_ids.length;
  if(!state.enemy_ids.length)return;
  $('analysis-mode').textContent=analysisState?(analysisState.mode==='model'?'AI 分析':'资料参考'):analysisError?'暂未完成':'整理中';
  if(analysisError){$('analysis-content').innerHTML=`<p>${esc(analysisError)}</p><button class="secondary-button" data-retry-analysis>重试分析</button>`;return;}
  if(!analysisState){$('analysis-content').innerHTML='<p class="analysis-wait">正在结合敌方技能整理建议…排序已可使用。</p>';return;}
  const t=analysisState.team;
  $('analysis-content').innerHTML=answerContent(analysisState)+`<p class="analysis-footnote">打法建议基于技能资料，不改变下方官方关系排序。</p><details class="team-facts"><summary>查看 ${t.coverage} / ${t.total} 名敌方的技能依据</summary>${t.enemies.map(e=>`<section><strong>${esc(e.name)}</strong><span>${esc(e.tags.filter(t=>!['magic','physical','true_damage'].includes(t.key)).map(t=>t.label).join(' · ')||'查看技能细节')}</span><details><summary>技能说明</summary>${e.skills.map(s=>`<p><b>${esc(s.name)}</b> ${esc(s.description)}</p>`).join('')}</details></section>`).join('')}</details>`+sourceLinks(analysisState.sources);
}
function scheduleAnalysis(ctx=analysisContext?.revision===state.revision?analysisContext:context()){
  invalidateAnalysis();const token=analysisToken;renderAnalysis();
  if(state.enemy_ids.length)analysisTimer=setTimeout(()=>loadAnalysis(ctx,token),350);
}
async function loadAnalysis(ctx,token=analysisToken){
  const selected=state.selected_hero_id;analysisController=new AbortController();
  try{const r=await api('analysis',{...ctx,...(selected?{hero_id:selected,hero_lane:state.selected_lane}:{})},analysisController.signal);if(token!==analysisToken||r.revision!==state.revision||selected!==state.selected_hero_id)return;analysisState=r;renderAnalysis();}
  catch(e){if(e.name!=='AbortError'&&token===analysisToken){analysisError='本局分析暂未完成，推荐排序仍可使用。';renderAnalysis();}}
}
function changeContext(){
  state.revision++;invalidateAnalysis();askToken++;askController?.abort();asking=false;persist();renderInput();renderAnalysis();updateRanking();
  if(state.inspected_hero_id){if(state.enemy_ids.includes(state.inspected_hero_id)||state.excluded_ids.includes(state.inspected_hero_id)){state.inspected_hero_id=state.selected_hero_id;state.inspected_lane=state.selected_lane;detail=null;persist();}
    if(state.inspected_hero_id)loadDetail(state.inspected_hero_id);else renderDetail();
  }else renderDetail();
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
function inspect(id){if(!candidateIds.includes(id))return;state.inspected_hero_id=id;state.inspected_lane=id===state.selected_hero_id?state.selected_lane:matchingLanes(id)[0];buildOption=null;detailTab='evidence';persist();renderRanking();loadDetail(id);if(innerWidth<1230)$('detail-panel').scrollIntoView({behavior:'smooth',block:'start'});}
function confirm(id){if(!candidateIds.includes(id)||state.enemy_ids.includes(id)||state.excluded_ids.includes(id)){toast('该英雄当前不可选。');return;}if(state.selected_hero_id!==id){askToken++;askController?.abort();asking=false;}state.selected_hero_id=id;state.selected_lane=state.inspected_lane||matchingLanes(id)[0];state.inspected_hero_id=id;detailTab='builds';persist();renderInput();renderRanking();renderDetail();scheduleAnalysis();toast('已选定'+hero(id).name+'，可继续补齐敌方阵容。');}
async function ask(question){
  const q=question.trim();if(!q||asking)return;
  const id=state.selected_hero_id;if(!id){toast('请先选定你的英雄。');return;}
  const ctx=context(),token=++askToken;askController?.abort();askController=new AbortController();
  const enemy_names=ctx.enemy_ids.map(id=>hero(id).name);
  const history=state.chats.filter(m=>m.hero_id===id&&m.revision===ctx.revision).slice(-6).map(m=>({role:m.role,content:m.content.slice(0,1500)}));
  state.chats.push({role:'user',answer_version:2,content:q,hero_id:id,hero_lane:state.selected_lane,revision:ctx.revision,enemy_names});state.chats=state.chats.slice(-30);asking=true;renderDetail();persist();
  try{const result=await api('ask',{...ctx,hero_id:id,hero_lane:state.selected_lane,question:q,history},askController.signal);if(token!==askToken||result.revision!==state.revision||id!==state.selected_hero_id)return;
    state.chats.push({role:'assistant',content:result.answer,mode:result.mode,details:result.details,citation_map:result.citation_map,research:result.research,fallback_reason:result.fallback_reason,answer_version:3,sources:result.sources,hero_id:id,hero_lane:state.selected_lane,revision:ctx.revision,enemy_names});if(result.fallback_reason)toast(result.fallback_reason);
  }catch(e){if(e.name!=='AbortError'&&token===askToken)toast(e.message);}
  finally{if(token===askToken){asking=false;persist();renderDetail();const box=document.querySelector('.tab-body');if(box&&detailTab==='chat')box.scrollTop=box.scrollHeight;}}
}
function reset(){if(!catalog)return;invalidateAnalysis();analysisContext=null;rankToken++;guideToken++;askToken++;rankController?.abort();guideController?.abort();askController?.abort();asking=false;state={lanes:[...state.lanes],selected_lane:null,inspected_lane:null,enemy_ids:[],excluded_ids:[],selected_hero_id:null,inspected_hero_id:null,revision:state.revision+1,chats:[]};ranking=null;detail=null;detailTab='evidence';['enemy-search','exclude-search','result-search','manual-search'].forEach(id=>$(id).value='');$('rank-error').hidden=true;$('rank-list').classList.remove('loading');persist();renderInput();renderRanking();renderDetail();renderAnalysis();toast('已开始新的一局。');}

document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled||!catalog)return;
  const d=b.dataset;
  if(d.lane)toggleLane(d.lane);
  else if(d.heroLane)chooseHeroLane(d.heroLane);
  else if(d.addEnemy)addEnemy(d.addEnemy);
  else if(d.removeEnemy){state.enemy_ids=state.enemy_ids.filter(x=>x!==d.removeEnemy);changeContext();}
  else if(d.exclude){if(d.exclude===state.selected_hero_id)return;state.excluded_ids.push(d.exclude);changeContext();}
  else if(d.removeExcluded){state.excluded_ids=state.excluded_ids.filter(x=>x!==d.removeExcluded);changeContext();}
  else if(d.inspect)inspect(d.inspect);
  else if(d.confirm)confirm(d.confirm);
  else if(d.unselect){state.selected_hero_id=null;state.selected_lane=null;askToken++;askController?.abort();asking=false;persist();renderInput();renderRanking();renderDetail();scheduleAnalysis();}
  else if(d.tab){detailTab=d.tab;renderDetail();}
  else if(d.build){buildOption=Number(d.build);renderDetail();}
  else if(d.question)ask(d.question);
  else if('demo' in d)demo();
  else if('retryAnalysis' in d)scheduleAnalysis();
  else if('retryRank' in d)updateRanking();
  else if('retryGuide' in d)loadDetail(state.inspected_hero_id);
});
document.addEventListener('submit',e=>{if(e.target.id==='ask-form'){e.preventDefault();ask($('question').value);}});
$('manual-search').addEventListener('input',renderInput);
$('enemy-search').addEventListener('input',renderInput);$('exclude-search').addEventListener('input',renderInput);$('result-search').addEventListener('input',renderRanking);
$('demo').addEventListener('click',demo);$('reset').addEventListener('click',reset);
document.addEventListener('keydown',e=>{if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(document.activeElement.tagName)){e.preventDefault();$('enemy-search').focus();}});

async function refreshHeroStats(){
  try{
    const snapshot=await api('hero-stats');
    if(snapshot?.heroes && JSON.stringify(snapshot)!==JSON.stringify(catalog.hero_stats)){
      catalog.hero_stats=snapshot;
      if(ranking)renderRanking();
    }
  }catch{/* Keep the last successful snapshot. */}
  finally{setTimeout(refreshHeroStats,60_000);}
}

async function boot(){
  try{const [c,h]=await Promise.all([api('catalog'),api('health')]);catalog=c;heroes=new Map(c.heroes.map(h=>[h.hero_id,h]));refreshPool();
    try{const old=JSON.parse(localStorage.getItem(STORE));if(old&&Array.isArray(old.enemy_ids)&&Array.isArray(old.excluded_ids)){
      state.lanes=Array.isArray(old.lanes)?c.lanes.filter(l=>old.lanes.includes(l)):['中路'];if(!state.lanes.length)state.lanes=['中路'];refreshPool();
      state.enemy_ids=[...new Set(old.enemy_ids)].filter(id=>heroes.has(id)).slice(0,5);
      state.excluded_ids=[...new Set(old.excluded_ids)].filter(id=>heroes.has(id)&&!state.enemy_ids.includes(id));
      const valid=id=>candidateIds.includes(id)&&!state.enemy_ids.includes(id)&&!state.excluded_ids.includes(id);
      state.selected_hero_id=valid(old.selected_hero_id)?old.selected_hero_id:null;
      state.inspected_hero_id=valid(old.inspected_hero_id)?old.inspected_hero_id:state.selected_hero_id;
      state.selected_lane=matchingLanes(state.selected_hero_id).includes(old.selected_lane)?old.selected_lane:matchingLanes(state.selected_hero_id)[0]||null;
      state.inspected_lane=matchingLanes(state.inspected_hero_id).includes(old.inspected_lane)?old.inspected_lane:matchingLanes(state.inspected_hero_id)[0]||null;
      state.revision=Number.isSafeInteger(old.revision)&&old.revision>=0&&old.revision<Number.MAX_SAFE_INTEGER-100?old.revision:0;
      state.chats=Array.isArray(old.chats)?old.chats.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string'&&m.content.length<=2500&&Array.isArray(m.enemy_names)&&(!m.sources||Array.isArray(m.sources))).slice(-30):[];
    }}catch{/* Invalid persisted state is ignored. */}
    $('qa-status').textContent=h.qa_mode==='model'?'AI 问答已启用':'资料问答';$('data-label').textContent=c.metadata.label;$('roster-label').textContent=`五分路 · ${c.heroes.length} 位英雄`;
    renderInput();renderRanking();renderDetail();updateRanking();if(state.inspected_hero_id)loadDetail(state.inspected_hero_id);
    refreshHeroStats();
  }catch(e){$('boot-error').hidden=false;$('boot-error').textContent='初始化失败：'+e.message+' 请刷新页面重试。';}
}
boot();
