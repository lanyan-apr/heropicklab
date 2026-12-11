// Retrieval helpers: the search provider is fixed; no direct arbitrary-URL fetch.
function questionRoute(input,data){
  const q=input.question.trim();
  const unrelated=/天气|股票|基金|彩票|做饭|菜谱|减肥|诊断|写代码|编程|Python|JavaScript|数学题|翻译英文|旅游|机票|恋爱|历史故事|真实历史|美国总统|宇宙|量子/i;
  if(unrelated.test(q))return {scope:'outside',search:false};
  const game=/王者|英雄|出装|装备|铭文|技能|打野|中路|发育路|对抗路|游走|团战|对线|走位|站位|法术|法防|物防|魔抗|护甲|经济|金币|上分|段位|皮肤|赛季|版本|更新|削弱|加强|排位|匹配|辅助|射手|法师|刺客|兵线|红蓝|buff|峡谷|KPL|战队|赛事|举报|队友|信誉|战令|水晶|点券|钻石|碎片|护卫队|鹰眼|体验服|开局|刷野|反野|发育|支援|惩击|暴君|主宰|连招|伤害|打不动|被秒|续航|帽子|圣杯|面具|辉月|复活甲|怎么买|先买|敌方|阵容|前期|后期|打法|节奏/i;
  const named=data.heroes.some(h=>[h.name,...h.aliases].some(n=>q.includes(n)));
  const follow=/^(那|所以|还有|为什么|怎么|该|这|他|她)|更好|合适|推荐/.test(q)&&input.history?.some(m=>m.role==='user'&&(game.test(m.content)||data.heroes.some(h=>m.content.includes(h.name))));
  const local=/为什么推荐|推荐依据|排序|排名|得分|为什么不选|为何不选|这两套.*区别/.test(q);
  if(!(game.test(q)||named||follow||local))return {scope:'outside',search:false};
  const specific=/后期|打不动|被秒|针对|克制|最新|版本|更新|赛季|削弱|加强|攻略|联网|搜索|皮肤|赛事|段位|上分/.test(q);
  const covered=/出装|装备|方案|团战|走位|站位|前期|对线|技能|推荐|比较|选谁|打法/.test(q);
  const search=!local&&(specific||!covered);
  const current=data.heroes.find(h=>h.hero_id===input.hero_id)?.name||'';
  const previous=[...(input.history||[])].reverse().find(m=>m.role==='user')?.content||'';
  return {scope:'game',search,query:('王者荣耀 '+current+' '+(/出装|打不动|刮痧|装备/.test(q)?'出装 '+(input.hero_lane||''):q)+(follow?' '+previous:'')).replace(/https?:\/\/\S+/g,'').slice(0,100),fresh:/最新|版本|更新|赛季/.test(q)};
}
function safePublicUrl(value){
  try{const u=new URL(value);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||u.hostname==='localhost'||/[:\[\]]/.test(u.hostname)||/^\d+(\.\d+)*$/.test(u.hostname)||/\.(local|internal|test)$/.test(u.hostname))return null;return u.href;}catch{return null;}
}
function officialPage(url){const u=new URL(url);return u.hostname==='pvp.qq.com'||u.hostname.endsWith('.pvp.qq.com');}
async function webResearch(plan,env){
  if(!plan.search)return {status:'not_needed',sources:[],documents:[],message:''};
  if(env.WEB_SEARCH_ENABLED==='false'||!env.LLM_API_KEY||!/^https:\/\/api\.deepseek\.com\//.test(env.LLM_API_URL||''))return {status:'unavailable',sources:[],documents:[],message:'暂时无法联网，以下仅参考已收录资料。'};
  const signal=AbortSignal.timeout(10000);
  const request=async(action,body)=>{
    const r=await fetch('https://api.deepseek.com/v1/tools/'+action,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+env.LLM_API_KEY},body:JSON.stringify(body),signal});
    if(!r.ok)throw new Error('search_http_'+r.status);
    const raw=await r.text();if(raw.length>1500000)throw new Error('search_oversize');const parsed=JSON.parse(raw);if(action==='search'&&!Array.isArray(parsed.results))throw new Error('invalid_search_response');return parsed;
  };
  const searches=await Promise.allSettled([request('search',{query:(plan.query+' site:pvp.qq.com').slice(0,128),count:4,need_content:true}),request('search',{query:plan.query,count:5,need_content:true})]);
  const fulfilled=searches.filter(r=>r.status==='fulfilled');
  if(!fulfilled.length)return {status:'failed',sources:[],documents:[],message:'暂时无法联网，以下仅参考已收录资料。'};
  const seen=new Set();
  const matches=fulfilled.flatMap(r=>Array.isArray(r.value.results)?r.value.results:[]).filter(r=>{
    const url=safePublicUrl(r.url);const dated=Date.parse(r.date)||Date.parse((String(r.url).match(/\/(20\d{2})(0[1-9]|1[0-2])\//)||[]).slice(1).join('-')+'-01');if(dated&&Date.now()-dated>366*86400000)return false;if(!url||seen.has(url))return false;seen.add(url);r.url=url;
    return (r.rerank_score===undefined||r.rerank_score>=1.5)&&(/王者|峡谷/.test((r.title||'')+(r.content||'')+(r.summary||''))||officialPage(url));
  }).sort((a,b)=>Number(officialPage(b.url))-Number(officialPage(a.url))||(Date.parse(b.date)||0)-(Date.parse(a.date)||0)).slice(0,3);
  const docs=await Promise.allSettled(matches.map(async(r,i)=>{
    let content=r.content;
    if(typeof content!=='string'||content.trim().length<100){const page=await request('fetch',{url:r.url});content=page.content;}
    if(typeof content!=='string'||content.trim().length<100)throw new Error('no_body');
    return {id:'web_'+i,title:String(r.title||'网页资料').slice(0,160),url:r.url,kind:officialPage(r.url)?'official_web':'community_web',published_at:typeof r.date==='string'?r.date:null,retrieved_at:new Date().toISOString(),content:content.slice(0,5500)};
  }));
  const documents=docs.filter(r=>r.status==='fulfilled').map(r=>r.value);
  const sources=documents.map(({content,...s})=>s);
  const partial=fulfilled.length<2||docs.some(r=>r.status==='rejected');
  const status=documents.length?(partial?'partial':'success'):(matches.length||partial?'unreadable':'empty');
  return {status,sources,documents,message:documents.length?(partial?'部分网页未能读取，以下仅使用已读取的资料。':'已补充网络资料；攻略观点与官方资料分开展示。'):status==='empty'?'本次搜索未找到足够可靠的相关资料。':'搜索或网页读取未完成，暂不能据此得出网络结论。'};
}
