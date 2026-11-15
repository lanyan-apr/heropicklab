export class ApiError extends Error {
  constructor(message, status = 400, code = 'INVALID_INPUT') { super(message); this.status = status; this.code = code; }
}

export function createEngine(data) {
  const heroes = new Map(data.heroes.map(h => [h.hero_id, h]));
  const mids = new Set(data.mid_ids);
  const guides = new Map(data.guides.map(g => [g.hero_id, g]));
  const items = new Map(data.items.map(i => [i.item_id, i]));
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
    if (input.lane !== '中路') throw new ApiError('当前试点仅支持中路。');
    if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw new ApiError('revision 必须为非负整数。');
    for (const [key,max] of [['enemy_ids',5],['excluded_ids',133]]) {
      if (!Array.isArray(input[key]) || input[key].length > max) throw new ApiError(key === 'enemy_ids' ? '敌方最多选择5名英雄。' : '不可选列表格式有误。');
      if (new Set(input[key]).size !== input[key].length) throw new ApiError('不能重复添加同一名英雄。');
      if (input[key].some(id => typeof id !== 'string' || !heroes.has(id))) throw new ApiError('存在无法识别的英雄ID。');
    }
    if (input.enemy_ids.some(id => input.excluded_ids.includes(id))) throw new ApiError('敌方与不可选列表不能重复。');
    if (requireHero) {
      if (!mids.has(input.hero_id)) throw new ApiError('请选择首批30名中路英雄之一。');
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
    if (B) reason += `；注意${risks.slice(0,2).map(x=>x.enemy_name).join('、')}的压制`;
    if (C) reason += `；${C}项关系待核`;
    return {hero_id:id, name:heroes.get(id).name, group, group_label:labels[group], score:2*A-3*B, positive_count:A, risk_count:B, pending_count:C, reason, advantages, risks, pending};
  }

  function recommend(input) {
    validate(input);
    const excluded=data.mid_ids.filter(id=>input.enemy_ids.includes(id)||input.excluded_ids.includes(id)).map(id=>({hero_id:id,name:heroes.get(id).name,reason:input.enemy_ids.includes(id)?'敌方已选':'已标记不可选'}));
    if (!input.enemy_ids.length) return {...meta(input.revision),state:'awaiting_enemies',enemy_count:0,candidates:[],excluded};
    const omitted=new Set(excluded.map(h=>h.hero_id));
    const list=data.mid_ids.filter(id=>!omitted.has(id)).map(id=>assessment(id,input.enemy_ids));
    list.sort((a,b)=>a.group-b.group||b.score-a.score||a.risk_count-b.risk_count||Number(a.hero_id)-Number(b.hero_id));
    const tieKey = c => `${c.group}:${c.score}:${c.risk_count}:${c.positive_count}`;
    for (let i=0;i<list.length;i++) {
      list[i].rank=i && tieKey(list[i])===tieKey(list[i-1]) ? list[i-1].rank : i+1;
      list[i].tied=(i>0 && tieKey(list[i])===tieKey(list[i-1])) || (i+1<list.length && tieKey(list[i])===tieKey(list[i+1]));
    }
    return {...meta(input.revision),state:'ready',enemy_count:input.enemy_ids.length,candidates:list,excluded};
  }

  function guide(input) {
    validate(input,true);
    const g=guides.get(input.hero_id);
    if (!g) throw new ApiError('该英雄攻略尚未提供。',404,'GUIDE_NOT_FOUND');
    const builds=(g.build_options || g.official_build_options).map(b=>({option:b.option,label:b.option===1?'方案一':'方案二',items:b.item_ids.map(id=>({item_id:id,name:items.get(id).name,summary:items.get(id).passive_summary})),source_note:b.added_items?.length?'官网基础方案 + 用户审核补充':'官网基础方案，已由用户确认用于原型'}));
    const sources=g.sources.map(s=>({id:s.source_id,title:s.title,url:s.url || null,kind:s.source_type || 'official'}));
    return {...meta(input.revision),hero:heroes.get(input.hero_id),positioning:g.positioning,recommended_option:g.selected_build_option || g.selected_official_build || 1,builds,tactics:g.tactics,assessment:assessment(input.hero_id,input.enemy_ids),sources,
      notes:['出装为对局前参考；当前未输入经济与敌方实时装备。','方案顺序供参考，按对局情况调整购买时机。'],
      conditional_advice:g.adjustments.map(a=>({condition:a.when.reviewed_enemy_tags_any.join('、'),item_name:items.get(a.replace_with)?.name,tradeoff:a.tradeoff,automatic:false}))};
  }

  function ask(input) {
    validate(input,true);
    if (typeof input.question!=='string' || !input.question.trim() || input.question.length>800) throw new ApiError('问题需为1至800个字符。');
    if (input.history !== undefined && (!Array.isArray(input.history)||input.history.length>6||input.history.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>1500))) throw new ApiError('历史消息格式有误。');
    const q=input.question.trim(), g=guide(input), a=g.assessment, name=g.hero.name;
    let answer='', sources=g.sources.filter(s=>s.kind==='official').slice(0,1);
    const relationSources = records => records.flatMap(r=>(r.urls||[]).map((url,i)=>({id:`relation_${r.relation_id || r.relation_ids?.join('_')}_${i}`,title:'官方克制关系依据',url,kind:'official'})));
    const mentioned=data.heroes.filter(h=>mids.has(h.hero_id)&&[h.name,...h.aliases].some(n=>q.includes(n)));
    if (/对比|比较|选谁|选哪个|谁更|怎么选|哪个更|区别/.test(q) && mentioned.some(h=>h.hero_id!==input.hero_id)) {
      const other=mentioned.find(h=>h.hero_id!==input.hero_id), b=assessment(other.hero_id,input.enemy_ids);
      answer=`${name}：${a.reason}。\n${other.name}：${b.reason}。\n`;
      if (input.enemy_ids.includes(other.hero_id)||input.excluded_ids.includes(other.hero_id)) answer+=`${other.name}目前不可选。`;
      else if (a.group===b.group&&a.score===b.score) answer+='两者在当前规则下并列；可结合你更愿意使用的英雄和打法决定。';
      else {const list=recommend(input).candidates; answer+=`按本轮规则，${list.findIndex(x=>x.hero_id===input.hero_id)<list.findIndex(x=>x.hero_id===other.hero_id)?name:other.name}排在前面；这不代表实际胜率更高。`;}
      sources.push(...relationSources([...a.advantages,...a.risks,...b.advantages,...b.risks]),{id:`hero_${other.hero_id}`,title:other.name+'官网资料',url:other.source_url,kind:'official'});
    } else if (/出装|装备|方案|买什么|怎么出|先出|第[一二三四五六1-6]件|法杖|天书|辉月|鞋|圣杯|面具|帽子|梦魇|冷静|回响|噬神/.test(q)) {
      const matched=[...items.values()].find(i=>[i.name,...(i.aliases||[])].some(n=>q.includes(n)));
      if (/两套|区别|对比|比较/.test(q)) {
        const [one,two]=g.builds;
        const onlyOne=one.items.filter(i=>!two.items.some(j=>j.item_id===i.item_id));
        const onlyTwo=two.items.filter(i=>!one.items.some(j=>j.item_id===i.item_id));
        answer=`两套方案的差异主要在这些装备：\n方案一独有：${onlyOne.map(i=>i.name+'（'+i.summary+'）').join('、')||'无'}。\n方案二独有：${onlyTwo.map(i=>i.name+'（'+i.summary+'）').join('、')||'无'}。\n按你面对的主要威胁和输出需求取舍，不把某套固定当成最优。`;
      } else if (matched) answer=`${matched.name}：${matched.passive_summary}\n是否购买取决于本英雄方案与实际威胁，不能只凭英雄名单判断敌方装备。`;
      else answer=`${name}的基础方案一：${g.builds[0].items.map(i=>i.name).join(' → ')}。\n方案二：${g.builds[1].items.map(i=>i.name).join(' → ')}。\n${g.notes.join('\n')}`;
      if (/先|现在|经济|落后/.test(q)) answer+='\n若要判断当前先买哪件，请补充已有装备、金币及主要伤害来源。';
      sources=g.sources;
    } else if (/团战|进场|站位|打团|切入/.test(q)) answer=`${name}的团战参考：\n${g.tactics.teamfight.join('\n')}\n注意：${g.tactics.risks.join(' ')}`;
    else if (/对线|前期|发育|清线|开局|支援/.test(q)) answer=`${name}的前期参考：\n${g.tactics.early_game.join('\n')}\n关键时机：${g.tactics.key_timings.join(' ')}\n当前敌方分路未确认，不假定某位敌人就是对线对象。`;
    else if (/风险|怕谁|被克|危险|注意/.test(q)) {
      answer=a.risks.length ? a.risks.map(r=>`注意${r.enemy_name}：${r.summary}`).join('\n') : '当前已选阵容未命中可计分的官方被压制记录；这不等于没有风险。';
      answer+='\n'+g.tactics.risks.join(' ');sources.push(...relationSources(a.risks));
    } else if (/为什么|依据|推荐|克制|排名|得分|优势/.test(q)) {
      answer=`${name}：${a.reason}。\n${a.advantages.map(r=>`针对${r.enemy_name}：${r.summary}`).join('\n')}`;
      if (a.risks.length) answer+='\n'+a.risks.map(r=>`风险来自${r.enemy_name}：${r.summary}`).join('\n');
      if (a.pending.length) answer+='\n待核关系未参与评分。';
      answer+=`\n本轮得分 ${a.score} = 2×${a.positive_count} − 3×${a.risk_count}，先按优势/风险分档再排序，不是胜率。`;
      sources.push(...relationSources([...a.advantages,...a.risks,...a.pending]));
    } else if (/怎么玩|打法|思路|建议/.test(q)) answer=`${name}：${g.positioning}。\n前期：${g.tactics.early_game.join(' ')}\n团战：${g.tactics.teamfight.join(' ')}\n风险：${g.tactics.risks.join(' ')}`;
    else answer='现有资料还不足以直接回答这个问题。你可以问推荐依据、与另一名中路英雄比较、基础出装、前期或团战思路。涉及当前经济和实时装备时，请先补充条件。';
    const unique=[...new Map(sources.map(s=>[s.url||s.id,s])).values()];
    return {...meta(input.revision),answer:answer.trim(),mode:'knowledge',sources:unique,suggestions:['为什么推荐这个英雄？','这两套出装有什么区别？','团战应该怎么打？']};
  }
  return {validate,recommend,guide,ask,assessment,catalog:()=>({ ...data.metadata,heroes:data.heroes,mid_ids:data.mid_ids,metadata:data.metadata })};
}
