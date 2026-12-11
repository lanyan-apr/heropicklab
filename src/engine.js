export class ApiError extends Error {
  constructor(message, status = 400, code = 'INVALID_INPUT') { super(message); this.status = status; this.code = code; }
}

export function createEngine(data) {
  const heroes = new Map(data.heroes.map(h => [h.hero_id, h]));
  const lanes=data.lanes||['中路'];
  const heroLanes=id=>heroes.get(id)?.lanes||(data.mid_ids.includes(id)?['中路']:[]);
  const selectedLanes=input=>input.lanes===undefined?[input.lane]:input.lanes;
  const pool=input=>data.heroes.filter(h=>heroLanes(h.hero_id).some(l=>selectedLanes(input).includes(l))).map(h=>h.hero_id);
  const activeLane=(input,id)=>input.hero_lane||heroLanes(id).find(l=>selectedLanes(input).includes(l));
  const guides = new Map(data.guides.map(g => [g.hero_id, g]));
  const items = new Map(data.items.map(i => [i.item_id, i]));
  const profiles = new Map((data.profiles || []).map(p => [p.hero_id, p]));
  const relations = new Map();
  for (const r of data.relations) {
    const key = `${r.from}>${r.to}`;
    const prev = relations.get(key);
    relations.set(key, prev ? { ...prev, pending: prev.pending || r.pending, urls: [...new Set([...prev.urls,...r.urls])] } : r);
  }
  for (const [key,r] of relations) if (relations.has(`${r.to}>${r.from}`)) r.pending = true;
  const meta = revision => ({...data.metadata, revision});
  const names = ids => ids.map(id => heroes.get(id)?.name || id);
  const labels = ['有针对依据','优劣并存','依据不足','有明确风险'];

  function validate(input, requireHero = false) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError('请输入有效的请求对象。');
    const chosen=selectedLanes(input);
    if(!Array.isArray(chosen)||!chosen.length||chosen.length>lanes.length||new Set(chosen).size!==chosen.length||chosen.some(l=>!lanes.includes(l)))throw new ApiError('请选择1至5个不重复的有效分路。');
    if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw new ApiError('本轮阵容版本无效，请刷新后重试。');
    for (const [key,max] of [['enemy_ids',5],['excluded_ids',heroes.size]]) {
      if (!Array.isArray(input[key]) || input[key].length > max) throw new ApiError(key === 'enemy_ids' ? '敌方最多选择5名英雄。' : '不可选列表格式有误。');
      if (new Set(input[key]).size !== input[key].length) throw new ApiError('不能重复添加同一名英雄。');
      if (input[key].some(id => typeof id !== 'string' || !heroes.has(id))) throw new ApiError('存在无法识别的英雄，请重新选择。');
    }
    if (input.enemy_ids.some(id => input.excluded_ids.includes(id))) throw new ApiError('敌方与不可选列表不能重复。');
    if (requireHero) {
      if (!pool(input).includes(input.hero_id)) throw new ApiError('请选择当前分路范围内的英雄。');
      if(input.hero_lane!==undefined&&(!chosen.includes(input.hero_lane)||!heroLanes(input.hero_id).includes(input.hero_lane)))throw new ApiError('英雄实际分路与当前选择不匹配。');
      if (input.enemy_ids.includes(input.hero_id) || input.excluded_ids.includes(input.hero_id)) throw new ApiError('该英雄已被占用或标记为不可选。');
    }
    return input;
  }

  function assessment(id, enemies) {
    const advantages=[], risks=[], pending=[];
    for (const eid of enemies) {
      const positive=relations.get(`${id}>${eid}`), negative=relations.get(`${eid}>${id}`);
      const make = r => ({relation_id:r.id, enemy_id:eid, enemy_name:heroes.get(eid).name, summary:r.summaries?.[0] || '官网记录了该方向的直接压制关系。', urls:r.urls});
      if (positive?.pending || negative?.pending) {
        const records=[positive,negative].filter(Boolean);
        pending.push({enemy_id:eid, enemy_name:heroes.get(eid).name, summary:'关系含复核标记或方向冲突，本次不计分。', relation_ids:records.map(r=>r.id), urls:[...new Set(records.flatMap(r=>r.urls))]});
      } else {
        if (positive) advantages.push(make(positive));
        if (negative) risks.push(make(negative));
      }
    }
    const A=advantages.length, B=risks.length, C=pending.length;
    const group = A ? (B ? 1 : 0) : (B ? 3 : 2);
    let reason = A ? `可针对${advantages.slice(0,2).map(x=>x.enemy_name).join('、')}${A>2?'等':''}` : '当前阵容暂无足够的官方针对依据';
    if (B) reason = (A?reason+'；':'')+`注意${risks.slice(0,2).map(x=>x.enemy_name).join('、')}的压制`;
    if (C) reason += `；${C}项关系待核`;
    return {hero_id:id, name:heroes.get(id).name, group, group_label:labels[group], score:2*A-3*B, positive_count:A, risk_count:B, pending_count:C, reason, advantages, risks, pending};
  }

  function recommend(input) {
    validate(input);
    const ids=pool(input),chosen=selectedLanes(input);
    const scope={lanes:chosen,pool_count:ids.length};
    const excluded=ids.filter(id=>input.enemy_ids.includes(id)||input.excluded_ids.includes(id)).map(id=>({hero_id:id,name:heroes.get(id).name,reason:input.enemy_ids.includes(id)?'敌方已选':'已标记不可选'}));
    if (!input.enemy_ids.length) return {...meta(input.revision),...scope,state:'awaiting_enemies',enemy_count:0,candidates:[],excluded,hidden_count:0};
    const omitted=new Set(excluded.map(h=>h.hero_id));
    const all=ids.filter(id=>!omitted.has(id)).map(id=>({...assessment(id,input.enemy_ids),lanes:heroLanes(id).filter(l=>chosen.includes(l))}));
    // Only confirmed direct evidence qualifies for the visible list. A score of
    // zero is not an exclusion rule: mixed advantages/risks may cancel out.
    const list=all.filter(c=>c.positive_count>0 || c.risk_count>0);
    list.sort((a,b)=>a.group-b.group||b.score-a.score||a.risk_count-b.risk_count||Number(a.hero_id)-Number(b.hero_id));
    const tieKey = c => `${c.group}:${c.score}:${c.risk_count}:${c.positive_count}`;
    for (let i=0;i<list.length;i++) {
      list[i].rank=i && tieKey(list[i])===tieKey(list[i-1]) ? list[i-1].rank : i+1;
      list[i].tied=(i>0 && tieKey(list[i])===tieKey(list[i-1])) || (i+1<list.length && tieKey(list[i])===tieKey(list[i+1]));
    }
    return {...meta(input.revision),...scope,state:list.length?'ready':'no_evidence',enemy_count:input.enemy_ids.length,candidates:list,excluded,hidden_count:all.length-list.length};
  }

  function guide(input) {
    validate(input,true);
    return {...guideFor(input.hero_id,input.enemy_ids,input.revision,activeLane(input,input.hero_id)),available_lanes:heroLanes(input.hero_id).filter(l=>selectedLanes(input).includes(l))};
  }
  function guideFor(id,enemies,revision,lane=heroLanes(id)[0]) {
    const input={hero_id:id,enemy_ids:enemies,revision};
    const base=guides.get(input.hero_id);
    const g=base?{...base,...base.lane_variants?.[lane]}:null;
    if (!g) throw new ApiError('该英雄攻略尚未提供。',404,'GUIDE_NOT_FOUND');
    const builds=(g.build_options || g.official_build_options).map(b=>({option:b.option,label:b.option===1?'方案一':'方案二',items:b.item_ids.map(id=>({item_id:id,name:items.get(id).name,summary:items.get(id).passive_summary})),source_kind:b.source_kind||'official',source_note:b.source_note||(b.added_items?.length?'官网基础方案，含已确认补充':'官网基础方案')}));
    const sources=g.sources.map(s=>({id:s.source_id,title:s.title,url:s.url || null,kind:s.source_type || 'official'}));
    if(g.review_note)sources.push({id:'project_guide_'+id+'_'+lane,title:heroes.get(id).name+'·'+lane+'项目基础参考（待校核）',url:null,kind:'project_reference'});
    return {...meta(input.revision),hero:heroes.get(input.hero_id),active_lane:lane,available_lanes:heroLanes(id),review_note:g.review_note||'',skills:profiles.get(id)?.skills||[],positioning:g.positioning,recommended_option:g.selected_build_option || g.selected_official_build || 1,builds,tactics:g.tactics,assessment:assessment(input.hero_id,input.enemy_ids),sources,
      notes:['出装为对局前参考；当前未输入经济与敌方实时装备。','方案顺序供参考，按对局情况调整购买时机。'],
      conditional_advice:g.adjustments.map(a=>({condition:a.when.reviewed_enemy_tags_any.join('、'),item_name:items.get(a.replace_with)?.name,tradeoff:a.tradeoff,automatic:false})),
      build_selection_note:builds.some(b=>b.source_kind==='project_reference')?'这是待校核的分路基础参考，不是官方最优出装；结合实际技能和对局调整。':'先参考基础方案；结合本局主要威胁调整，不代表对整套阵容最优。'};
  }

  function uniqueSources(sources) {
    return [...new Map(sources.filter(Boolean).map(s=>[s.id,s])).values()];
  }
  function relationSources(records) {
    return records.flatMap(r=>(r.urls||[]).map((url,i)=>({id:`relation_${r.relation_id || r.relation_ids?.join('_')}_${i}`,title:'官方克制关系',url,kind:'official_relation'})));
  }
  function profile(id) {
    const p=profiles.get(id);
    return {hero_id:id,name:heroes.get(id).name,skills:p?.skills || [],tags:p?.tags || [],source:p?.source || {id:'hero_'+id,title:heroes.get(id).name+'·官网资料',url:heroes.get(id).source_url,kind:'official'}};
  }
  function mentionedHeroes(text) {
    return data.heroes.filter(h=>[h.name,...(h.aliases||[])].some(n=>n && text.includes(n))).map(h=>h.hero_id);
  }
  function resolveQuestion(input) {
    let mentioned=mentionedHeroes(input.question);
    if(!mentioned.length && /她|他|这两个|这两位|刚才那|那个英雄/.test(input.question)) {
      const previous=[...(input.history||[])].reverse().find(m=>m.role==='user'&&mentionedHeroes(m.content).length);
      if(previous)mentioned=mentionedHeroes(previous.content);
    }
    const others=mentioned.filter(id=>heroes.has(id)&&id!==input.hero_id&&!input.enemy_ids.includes(id));
    const comparison=others.length>0 && /对比|比较|选谁|选哪个|谁更|怎么选|哪个更|区别|为什么.*选|为啥.*选|不选|不推荐|能选|可以选|换成|换小|还是|呢[？?]?$/.test(input.question);
    const focus=!comparison&&others.length===1?others[0]:input.hero_id;
    return {mentioned,comparison,focus};
  }
  function teamAnalysis(input) {
    const enemies=input.enemy_ids.map(profile);
    const definitions=[
      ['control','留意控制','留出躲避空间，等关键控制交出后再靠近。'],
      ['stealth','留意视野','没有确认敌方位置时，避免独自走入无视野区域。'],
      ['mobility','留意接近路线','转线时靠近能接应的队友，预留撤退路线。'],
      ['zone','留意技能覆盖范围','避免多人长时间停留在同一片技能区域。'],
      ['recovery','留意回复条件','先确认回复是否形成主要压力，再考虑团队的限制回复手段。']
    ];
    const concerns=definitions.map(([key,title,advice])=>({key,title,advice,heroes:enemies.filter(p=>p.tags.some(t=>t.key===key)).map(p=>({name:p.name,skill_name:p.tags.find(t=>t.key===key).evidence[0].skill_name,source_id:p.source.id}))})).filter(c=>c.heroes.length).sort((a,b)=>b.heroes.length-a.heroes.length).slice(0,3);
    return {enemies,concerns,coverage:enemies.filter(p=>p.skills.length).length,total:enemies.length,note:'技能特点用于打法参考；官方克制记录单独决定排序。'};
  }
  function changes(input) {
    if(input.previous_enemy_ids===undefined)return null;
    const before={lanes:input.previous_lanes??selectedLanes(input),enemy_ids:input.previous_enemy_ids,excluded_ids:input.previous_excluded_ids??[],revision:input.revision};
    validate(before);
    const previous=recommend(before),next=recommend(input);
    const added=input.enemy_ids.filter(id=>!before.enemy_ids.includes(id));
    const removed=before.enemy_ids.filter(id=>!input.enemy_ids.includes(id));
    const lanesChanged=JSON.stringify([...selectedLanes(before)].sort())!==JSON.stringify([...selectedLanes(input)].sort());
    const availableChanged=JSON.stringify([...before.excluded_ids].sort())!==JSON.stringify([...input.excluded_ids].sort());
    if(!added.length&&!removed.length&&!availableChanged&&!lanesChanged)return null;
    const previousIds=new Set(previous.candidates.map(c=>c.hero_id)), nextIds=new Set(next.candidates.map(c=>c.hero_id));
    const entered=next.candidates.filter(c=>!previousIds.has(c.hero_id));
    const left=previous.candidates.filter(c=>!nextIds.has(c.hero_id));
    const movements=next.candidates.filter(c=>previousIds.has(c.hero_id)).flatMap(c=>{
      const old=previous.candidates.find(x=>x.hero_id===c.hero_id);
      const relationKeys=x=>[...x.advantages.map(a=>'a:'+a.enemy_id),...x.risks.map(a=>'r:'+a.enemy_id)].sort().join('|');
      return old.rank!==c.rank||relationKeys(old)!==relationKeys(c)?[{name:c.name,before_rank:old.rank,after_rank:c.rank,reason:c.reason}]:[];
    });
    const leaders=r=>r.candidates.filter(c=>c.rank===1&&c.positive_count>0).map(c=>c.name);
    const oldLeaders=leaders(previous),newLeaders=leaders(next);
    const intro=[added.length?'新增'+names(added).join('、'):'',removed.length?'移除'+names(removed).join('、'):'',availableChanged?'可选范围已调整':'',lanesChanged?'分路改为'+selectedLanes(input).join('、'):''].filter(Boolean).join('；');
    const changedLeader=JSON.stringify(oldLeaders)!==JSON.stringify(newLeaders);
    let summary=intro+'。';
    if(changedLeader)summary+=newLeaders.length?'当前优先参考：'+newLeaders.join('、')+'。':'当前没有命中明确的推荐依据。';
    else summary+=newLeaders.length?'优先参考的英雄未变。':'目前仍未命中明确的推荐依据。';
    if(entered.length)summary+=`${entered.length} 位英雄进入当前范围内的推荐或风险列表。`;
    if(left.length)summary+=`${left.length} 位英雄因分路、关系或可选范围变化移出列表。`;
    if(!entered.length&&!left.length&&!movements.length)summary+='推荐列表未变化。';
    return {summary,previous_lanes:selectedLanes(before),lanes:selectedLanes(input),lanes_changed:lanesChanged,added:names(added),removed:names(removed),entered:entered.map(c=>({name:c.name,reason:c.reason})),left:left.map(c=>({name:c.name,reason:!pool(input).includes(c.hero_id)?'不在当前所选分路':input.enemy_ids.includes(c.hero_id)||input.excluded_ids.includes(c.hero_id)?'当前不可选':'本轮没有已确认的直接关系'})),movements,old_leaders:oldLeaders,new_leaders:newLeaders};
  }
  function analysis(input) {
    validate(input,!!input.hero_id);
    const team=teamAnalysis(input),delta=changes(input);
    const own=input.hero_id?assessment(input.hero_id,input.enemy_ids):null;
    const ranked=recommend(input);
    const leading=ranked.candidates.filter(c=>c.positive_count>0).slice(0,2);
    const lines=[];
    if(!input.enemy_ids.length)lines.push('添加敌方英雄后，查看本局需要关注的技能与选人变化。');
    else {
      lines.push(leading.length?'选人参考：'+leading.map(c=>c.name+'（'+c.reason+'）').join('；')+'。':'选人参考：当前没有命中明确的推荐依据；有风险的英雄会单独提示。');
      for(const c of team.concerns.slice(0,2))lines.push(c.title+'：'+c.heroes.map(h=>h.name).join('、')+'的相关技能值得注意。'+c.advice);
      if(own)lines.push('你的选择：'+own.name+'，'+own.reason+'。');
    }
    const sources=uniqueSources([...team.enemies.map(p=>p.source),...relationSources(leading.flatMap(c=>[...c.advantages,...c.risks])),...(own?relationSources([...own.advantages,...own.risks]):[])]);
    return {...meta(input.revision),answer:lines.join('\n'),mode:'knowledge',sources,team,changes:delta,answer_version:2};
  }
  function retrieval(input,purpose='ask') {
    const resolved=purpose==='ask'?resolveQuestion(input):{mentioned:[],comparison:false,focus:input.hero_id};
    const relevant=[...new Set([input.hero_id,...resolved.mentioned].filter(Boolean))];
    const ranked=recommend(input),team=teamAnalysis(input);
    const candidates=ranked.candidates;
    const comparisons=relevant.filter(id=>heroes.has(id)).map(id=>{
      const a=assessment(id,input.enemy_ids),g=guides.has(id)?guideFor(id,input.enemy_ids,input.revision,heroLanes(id).includes(input.hero_lane)?input.hero_lane:heroLanes(id).find(l=>selectedLanes(input).includes(l))||heroLanes(id)[0]):null;
      return {name:heroes.get(id).name,available:pool(input).includes(id)&&!input.enemy_ids.includes(id)&&!input.excluded_ids.includes(id),listed:candidates.some(c=>c.hero_id===id),rank:candidates.find(c=>c.hero_id===id)?.rank??null,assessment:a,guide:g,profile:profile(id)};
    });
    const facts=uniqueSources([...team.enemies.map(p=>p.source),...relevant.map(id=>profile(id).source),...comparisons.flatMap(c=>[...(c.guide?.sources||[]),...relationSources([...c.assessment.advantages,...c.assessment.risks])]),...relationSources(candidates.slice(0,5).flatMap(c=>[...c.advantages,...c.risks]))]);
    const previous=changes(input);
    return {selected_lanes:selectedLanes(input),active_lane:input.hero_id?activeLane(input,input.hero_id):null,intent:resolved.comparison?'hero_comparison':purpose,focus:heroes.get(resolved.focus)?.name||null,enemies:team.enemies,team_concerns:team.concerns,related_heroes:comparisons,mentioned_outside_lanes:relevant.filter(id=>!pool(input).includes(id)).map(profile),ranking:candidates.map(c=>({name:c.name,rank:c.rank,reason:c.reason,advantages:c.advantages,risks:c.risks})),changes:previous,sources:facts};
  }
  function ask(input) {
    validate(input,true);
    if (typeof input.question!=='string' || !input.question.trim() || input.question.length>800) throw new ApiError('问题需为1至800个字符。');
    if (input.history !== undefined && (!Array.isArray(input.history)||input.history.length>6||input.history.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>1500))) throw new ApiError('历史消息格式有误。');
    const q=input.question.trim(), resolved=resolveQuestion(input), g=guideFor(resolved.focus,input.enemy_ids,input.revision,heroLanes(resolved.focus).includes(input.hero_lane)?input.hero_lane:heroLanes(resolved.focus).find(l=>selectedLanes(input).includes(l))||heroLanes(resolved.focus)[0]),a=g.assessment,name=g.hero.name;
    const evidence=retrieval(input),team=teamAnalysis(input);
    let answer='';
    const assessmentText=c=>c.positive_count||c.risk_count?c.reason:'未命中已收录的推荐或风险关系，所以不在结果列表中；不代表不能选';
    if(/打不动|刮痧|伤害不够|被秒/.test(q)) {
      const target=resolved.mentioned.map(id=>heroes.get(id).name).join('、')||'对方';
      answer=`针对${target}，先区分是伤害不足，还是输出前就被控制或击败。\n• 先确认对方防御类型、减伤与自己的主要伤害类型，再考虑对应穿透或调整输出时机；不要只堆攻击属性。\n• 先用安全距离消耗并配合队友控制，不把当前六件基础装直接当作解决方案。\n你现在已有哪几件装备？对方主要出了什么防御装？`;
    } else if(resolved.comparison) {
      const choices=evidence.related_heroes;
      answer=choices.map(c=>`${c.name}：${c.available?assessmentText(c.assessment):'当前不可选'}。`).join('\n');
      const usable=choices.filter(c=>c.available),positive=usable.filter(c=>c.assessment.positive_count>0).sort((a,b)=>a.assessment.group-b.assessment.group||b.assessment.score-a.assessment.score);
      if(positive.length){const first=positive[0],ties=positive.filter(c=>c.assessment.group===first.assessment.group&&c.assessment.score===first.assessment.score&&c.assessment.risk_count===first.assessment.risk_count);answer+='\n'+(ties.length>1?'这些英雄在当前规则下并列：'+ties.map(c=>c.name).join('、'):'按已收录的直接关系，优先参考'+first.name)+'。';}
      else answer+='\n现有直接关系不足以支持在这几位中优先推荐一位，可以继续比较技能与打法取舍。';
    } else if (/出装|装备|方案|买什么|怎么出|先出|法杖|天书|辉月|鞋|圣杯|面具|帽子|梦魇|冷静|回响|噬神/.test(q)) {
      const matched=[...items.values()].find(i=>[i.name,...(i.aliases||[])].some(n=>q.includes(n)));
      const one=g.builds[0],two=g.builds[1];
      const only=b=>(b?.items||[]).filter(i=>!(g.builds.find(x=>x.option!==b.option)?.items||[]).some(j=>j.item_id===i.item_id));
      if(/两套|区别|对比|比较/.test(q)&&!two)answer='当前仅有一套可用于'+g.active_lane+'的基础参考，尚无第二套可比较。';
      else if(/两套|区别|对比|比较/.test(q))answer=`两套方案的主要差异：\n方案一独有：${only(one).map(i=>i.name+'（'+i.summary+'）').join('、')||'无'}。\n方案二独有：${only(two).map(i=>i.name+'（'+i.summary+'）').join('、')||'无'}。`;
      else if(matched)answer=`${matched.name}：${matched.passive_summary}\n结合主要威胁与这两套基础方案取舍，不根据英雄名单猜测敌方已经购买的装备。`;
      else {const b=g.builds.find(b=>b.option===g.recommended_option)||one;answer=`先参考方案${b.option===1?'一':'二'}：${b.items.map(i=>i.name).join(' → ')}。\n${b.source_note}。${two?'另一套的主要变化是'+(only(g.builds.find(x=>x.option!==b.option)).map(i=>i.name).join('、')||'装备组合')+'。':'当前仅提供这一套参考。'}`;if(team.concerns[0])answer+='\n本局留意'+team.concerns[0].heroes.map(h=>h.name).join('、')+'的'+team.concerns[0].title.replace('留意','')+'，结合装备提供的防护、输出与续航取舍。';}
      if(/现在|金币|经济|下一件|先买/.test(q))answer+='\n若要决定此刻先买哪件，请补充已有装备、金币和当前主要威胁。';
    } else if (/团战|进场|站位|走位|打团|切入/.test(q)) {
      answer=`${name}的站位重点：${g.tactics.teamfight[0]}\n`+team.concerns.slice(0,2).map(c=>`面对${c.heroes.map(h=>h.name).join('、')}：${c.advice}`).join('\n');
      if(g.tactics.risks[0])answer+='\n注意：'+g.tactics.risks[0];
    } else if (/对线|前期|发育|清线|开局|支援/.test(q))answer=`${name}：${g.tactics.early_game.join(' ')}\n关键时机：${g.tactics.key_timings.join(' ')}\n对线对象尚未确认，先按上述通用思路准备。`;
    else if (/阵容|威胁/.test(q))answer=analysis(input).answer;
    else if (/风险|怕谁|被克|危险|注意/.test(q))answer=(a.risks.length?a.risks.map(r=>`注意${r.enemy_name}：${r.summary}`).join('\n'):'没有收录到本局的直接被克制关系，不代表没有风险。')+'\n'+g.tactics.risks.join(' ');
    else if (/为什么|依据|推荐|克制|排名|得分|优势/.test(q)) {
      answer=`${name}：${assessmentText(a)}。\n${a.advantages.map(r=>`针对${r.enemy_name}：${r.summary}`).join('\n')}`;
      if(a.risks.length)answer+='\n'+a.risks.map(r=>`风险来自${r.enemy_name}：${r.summary}`).join('\n');
      if(/得分|分数|计算/.test(q))answer+=`\n本轮得分 ${a.score} = 2×${a.positive_count} − 3×${a.risk_count}，不是胜率。`;
    } else if (/怎么玩|打法|思路|建议/.test(q))answer=`${name}：${g.positioning}。\n前期：${g.tactics.early_game.join(' ')}\n团战：${g.tactics.teamfight.join(' ')}\n注意：${g.tactics.risks[0]}`;
    else answer='现有资料还不足以回答这个问题。可以继续问英雄比较、阵容威胁、出装或打法。';
    return {...meta(input.revision),answer:answer.trim(),mode:'knowledge',sources:evidence.sources,answer_version:2,suggestions:['为什么推荐这个英雄？','针对敌方阵容，我该怎么走位？','面对本局阵容，应该选哪套出装？']};
  }
  return {validate,recommend,guide,ask,assessment,analysis,retrieval,changes,catalog:()=>({ ...data.metadata,heroes:data.heroes,lanes,lane_hero_ids:data.lane_hero_ids,mid_ids:data.mid_ids,metadata:data.metadata,hero_stats:data.hero_stats })};
}
