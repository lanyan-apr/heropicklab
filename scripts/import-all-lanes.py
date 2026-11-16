"""Extend the approved midlane dataset using existing official snapshots.
Lane mapping and fallback builds are project references, never official matchup claims.
"""
import json,re,html,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data/catalog.json';d=json.loads(DATA.read_text());heroes=d['heroes'];byname={h['name']:h for h in heroes};mid=set(d['mid_ids'])
lanes=['对抗路','打野','中路','发育路','游走']
mapping_file=ROOT/'data/lane-mapping.json'
if not mapping_file.exists():
 pools={
 '对抗路':'蚩奼 影 元流之子(坦克) 海诺 亚连 姬小满 狂铁 赵怀真 宫本武藏 梦奇 司空震 夏洛特 蒙恬 廉颇 白起 马超 曜 猪八戒 李信 元歌 铠 芈月 亚瑟 孙策 刘邦 哪吒 雅典娜 杨戬 橘右京 花木兰 程咬金 貂蝉 关羽 老夫子 项羽 达摩 曹操 夏侯惇 吕布 钟无艳',
 '打野':'心魔六耳 元流之子(刺客) 苍 影 元流之子(坦克) 大司命 云中君 赵怀真 宫本武藏 暃 梦奇 云缨 司空震 澜 阿古朵 镜 曜 盘古 猪八戒 嫦娥 裴擒虎 百里玄策 铠 司马懿 孙悟空 刘备 阿轲 诸葛亮 哪吒 雅典娜 杨戬 李元芳 橘右京 娜可露露 兰陵王 韩信 露娜 李白 典韦 曹操 夏侯惇 赵云',
 '中路':' '.join(h['name'] for h in heroes if h['hero_id'] in mid),
 '发育路':'卢雅那 孙权 元流之子(射手) 苍 敖隐 莱西奥 戈娅 艾琳 阿古朵 蒙犽 马可波罗 公孙离 后羿 百里守约 伽罗 狄仁杰 黄忠 虞姬 李元芳 鲁班七号 孙尚香',
 '游走':'大禹 元流之子(辅助) 空空儿 少司缘 元流之子(坦克) 朵莉亚 桑启 廉颇 鲁班大师 瑶 鬼谷子 张良 明世隐 苏烈 盾山 刘邦 东皇太一 大乔 太乙真人 蔡文姬 钟馗 张飞 牛魔 项羽 孙膑 刘禅 庄周 墨子'}
 sets={lane:set(text.split()) for lane,text in pools.items()}
 for names in sets.values(): assert names<=set(byname),names-set(byname)
 rows=[]
 for h in heroes:
  ls=[l for l in lanes if h['name'] in sets[l]];assert ls,h['name']
  rows.append({'hero_id':h['hero_id'],'name':h['name'],'lanes':ls,'review_status':'project_draft','basis':'原30名中路范围沿用用户确认；其他分路为项目初版映射，非官网职业字段直接映射。','source_url':h['source_url']})
 mapping_file.write_text(json.dumps({'lanes':lanes,'records':rows},ensure_ascii=False,indent=2)+'\n')
mapping=json.loads(mapping_file.read_text());maps={r['hero_id']:r for r in mapping['records']}
assert set(maps)=={h['hero_id'] for h in heroes}
assert {i for i,r in maps.items() if '中路' in r['lanes']}==mid
for h in heroes:
 h['lanes']=maps[h['hero_id']]['lanes'];h['lane_review_status']=maps[h['hero_id']]['review_status']
d['lanes']=lanes;d['lane_hero_ids']={l:[h['hero_id'] for h in heroes if l in h['lanes']] for l in lanes}
clean=lambda s:re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]+>','；',s))).strip('； ')
raw_items=json.loads((ROOT.parent/'sources/mid_lane_20261115/item.json').read_text());raw_byid={str(i['item_id']):i for i in raw_items}
items={i['item_id']:i for i in d['items']}
for i in raw_items:
 id=str(i['item_id']);kind='jungle' if i['item_type']==5 else 'support' if i['item_type']==7 else 'general'
 if id not in items:items[id]={'item_id':id,'name':i['item_name'],'aliases':[],'price':i['total_price'],'passive_summary':clean(i.get('des1','')+' '+i.get('des2','')),'review_status':'official_snapshot'}
 items[id]['category']=kind
for i in items.values():i.setdefault('category','general')
d['items']=list(items.values());nameid={i['name']:i['item_id'] for i in d['items']}
profiles={p['hero_id']:p for p in d['profiles']};oldguides={g['hero_id']:g for g in d['guides']};issues=[]
base_tactics={
'对抗路':['优先处理兵线并观察敌方打野位置；支援前确认本路兵线和撤退路线。','根据队友位置选择边线牵制或正面接应，避免单独追进无视野区域。'],
'打野':['开局根据队友支援、敌方入侵与自身状态规划刷野路线，不固定承诺某一路先抓。','争夺中立资源前先观察邻近兵线与队友状态，惩击和关键技能保留到需要时使用。'],
'中路':['先处理兵线，再根据两侧视野决定支援方向。','从能与队友接应的位置使用技能，保留必要的退场空间。'],
'发育路':['优先保证补刀与安全发育，敌方关键位置不明时减少过河追击。','在队友可保护的范围输出，先处理能够安全攻击的目标。'],
'游走':['根据兵线、野区与队友状态选择保护或支援，探视野前确认队友能否接应。','明确这一波以保护还是开团为主，不在队友无法跟进时独自交掉关键技能。']}
def template(h,l):
 magic=h['role']=='法师' or h['name'] in ['露娜','司马懿','艾琳','司空震']
 overrides={
 ('马可波罗','发育路'):['急速战靴','末世','仁者破晓','纯净苍穹','魔女斗篷','名刀·司命'],
 ('公孙离','发育路'):['急速战靴','末世','无尽战刃','仁者破晓','泣血之刃','名刀·司命'],
 ('梦奇','打野'):['贪婪之噬','急速战靴','闪电匕首','无尽战刃','影刃','碎星锤'],
 ('阿古朵','发育路'):['急速战靴','末世','闪电匕首','泣血之刃','仁者破晓','不祥征兆'],
 ('蚩奼','对抗路'):['急速战靴','闪电匕首','末世','血魔之怒','寒霜袭侵','暴烈之甲'],
 ('关羽','对抗路'):['抵抗之靴','暗影战斧','不祥征兆','魔女斗篷','霸者重装','贤者的庇护']}
 if (h['name'],l) in overrides:names=overrides[h['name'],l]
 elif l=='打野' and h['role']=='坦克':names=['巨人之握','抵抗之靴','红莲斗篷','魔女斗篷','霸者重装','不祥征兆']
 elif l=='游走': names=['近卫·救赎','抵抗之靴','极寒风暴','魔女斗篷','霸者重装','不祥征兆']
 elif l=='打野': names=(['符文大剑','抵抗之靴','噬神之书','博学者之怒','虚无法杖','辉月'] if magic else ['贪婪之噬','抵抗之靴','暗影战斧','宗师之力','强者破军','贤者的庇护'])
 elif l=='发育路': names=(['急速战靴','噬神之书','博学者之怒','虚无法杖','贤者天书','辉月'] if magic else ['急速战靴','闪电匕首','无尽战刃','泣血之刃','仁者破晓','名刀·司命'])
 elif magic:names=['抵抗之靴','噬神之书','博学者之怒','虚无法杖','贤者天书','辉月']
 else:names=['抵抗之靴','暗影战斧','不祥征兆','魔女斗篷','霸者重装','贤者的庇护']
 return {'option':1,'item_ids':[nameid[n] for n in names],'source_kind':'project_reference','source_note':'分路基础参考（项目整理，待实战校核；不是官网推荐）'}
def compatible(b,l):
 types={items[i]['category'] for i in b['item_ids']}
 if l=='打野':return 'jungle' in types and 'support' not in types
 if l=='游走':return 'support' in types and 'jungle' not in types
 return not(types&{'jungle','support'})
for h in heroes:
 id=h['hero_id'];p=ROOT.parent/'sources/official_snapshot'/(h['slug']+'.html')
 if not p.exists():p=ROOT.parent/'sources/official_snapshot'/('id_'+id+'.html')
 raw=p.read_text();extracted=re.findall(r'class="equip-list fl" data-item="([^"]*)"',raw)
 official=[]
 for j,s in enumerate(extracted,1):
  ids=s.split('|');missing=[i for i in ids if i not in items]
  if len(ids)!=6 or missing:
   issues.append({'hero':h['name'],'type':'official_build_invalid','detail':f'官网方案{j}：{len(ids)}格；未识别编号 {missing}'});continue
  official.append({'option':j,'item_ids':ids,'source_kind':'official','source_note':'官网英雄基础方案（未确认适用游戏版本）'})
 if id in mid:g=oldguides[id]
 else:g={'hero_id':id,'hero_name':h['name'],'lane':h['lanes'][0],'official_build_options':official,'adjustments':[],'sources':[{'source_id':'hero_'+id,'title':h['name']+'官网英雄详情','url':h['source_url'],'source_type':'official'},{'source_id':'official_items','title':'官网装备资料','url':'https://pvp.qq.com/web201605/js/item.json','source_type':'official'}]}
 variants={}
 for l in h['lanes']:
  if id in mid and l=='中路':continue
  bs=[b for b in official if compatible(b,l)]
  if not bs:
   bs=[template(h,l)];issues.append({'hero':h['name'],'type':'lane_build_reference','detail':l+'无可直接使用的完整官网分路方案，展示项目基础参考，需校核。'})
  skills=profiles[id]['skills'];skill_names='、'.join(s['name'] for s in skills[:2]);tags={t['key'] for t in profiles[id]['tags']}
  tactics={'early_game':[base_tactics[l][0]],'key_timings':['先熟悉'+skill_names+'的触发条件，关键技能可用且队友能配合时再争夺机会。'],'teamfight':[base_tactics[l][1]],'risks':['以下为分路通用思路与技能资料的项目整理，尚未做逐英雄实战校核。']}
  if 'control' in tags:tactics['teamfight'].append('核对控制技能的命中条件与作用目标，配合队友衔接，不把技能标签当作必定命中。')
  variants[l]={'positioning':h['role']+' · '+l,'build_options':bs,'tactics':tactics,'review_note':'新分路映射与打法为项目初版，待实战校核；官网出装适用版本未确认。','review_status':'project_draft'}
 g['lane_variants']=variants
 if id not in mid:
  default=variants[g['lane']];g.update({'positioning':default['positioning'],'build_options':default['build_options'],'tactics':default['tactics'],'review_note':default['review_note']})
 oldguides[id]=g
assert all(h['hero_id'] in oldguides for h in heroes)
d['guides']=list(oldguides.values());d['metadata'].update({'data_version':'all-lanes-4.0','label':'官网资料快照 2026-11-15 · 五分路试用 · 新分路映射与打法待校核'})
DATA.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
report=['# 全分路数据校核清单','', '原30名中路范围与两套出装沿用确认版本；新分路映射是项目维护数据，不能称为官方分路结论。', '', '审核格式：英雄｜分路｜保留/增加/删除｜出装修改（可选）｜理由。可修改 data/lane-mapping.json 后重跑导入脚本。', '', '## 英雄分路','', '|英雄|分路|审核状态|','|---|---|---|']
report += ['|'+h['name']+'|'+'、'.join(h['lanes'])+'|中路沿用确认；其他待校核|' for h in heroes]
report += ['','## 出装数据异常与项目参考','']+['- '+i['hero']+'：'+i['detail'] for i in issues]
report += ['','新增英雄打法以通用分路思路及官网技能依据为起点，尚未逐英雄验证连招、强势期或胜率。不将模板标作已审核攻略。']
(ROOT/'docs/all-lanes-review.md').write_text('\n'.join(report)+'\n')
print(json.dumps({'heroes':len(heroes),'lanes':{l:len(v) for l,v in d['lane_hero_ids'].items()},'guides':len(d['guides']),'items':len(d['items']),'review_issues':len(issues)},ensure_ascii=False))
