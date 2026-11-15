import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT.parent
BASE = WORK / 'outputs/mid_lane_draft_20261115_v1_1'
def load(p): return json.loads(p.read_text())
approval = load(BASE / '09_baseline_approval.json')
official = load(WORK / 'outputs/official_relations_20261115/王者荣耀官方克制关系.json')
mid = {r['hero_id'] for r in approval['included_heroes']}
guides = load(BASE / '04_hero_guides.json')['records']
items = load(BASE / '03_item_catalog.json')['records']
aliases = {'142':['火女'],'109':['妲已'],'504':['米莱迪'],'197':['奕星'],'513':['婉儿'],'182':['干将'],'582':['元法','元流法师','元流之子法师'],'106':['乔妹']}
roster = [{
    'hero_id': h['hero_id'], 'name': h['hero_name'], 'slug': h['slug'],
    'aliases': list(dict.fromkeys(h.get('aliases',[]) + aliases.get(h['hero_id'],[]))),
    'role': h['primary_class'], 'avatar': h['avatar_url'],
    'source_url': h['source_url'], 'is_mid': h['hero_id'] in mid
} for h in official['heroes']]
relations = [{
    'id': r['relation_id'], 'from': r['counter_id'], 'to': r['countered_id'],
    'summaries': r['explanation_summaries'], 'urls': r['source_urls'],
    'pending': bool(r['review_flags'] or r['reverse_relation_present']),
    'flags': r['review_flags']
} for r in official['relations']]
data = {'metadata': {
    'data_version': 'mid-approved-prototype-1.0', 'rule_version': 'direct-counter-v1',
    'snapshot_date':'2026-11-15', 'game_version': None, 'approval_id':approval['approval_id'],
    'label': '资料快照 2026-11-15 · 用户已确认首版范围',
    'rule_note':'按官方直接关系分档，优势+2、风险−3；未知不等于安全，分数不代表胜率。'
}, 'heroes': roster, 'mid_ids': sorted(mid,key=int), 'relations': relations,
    'guides': guides, 'items':items}
assert len(mid) == 30 and len(roster) == 133
assert all(any(g['hero_id']==i for g in guides) for i in mid)
item_ids={i['item_id'] for i in items}
for g in guides:
    for b in g.get('build_options',g['official_build_options']):
        assert len(b['item_ids'])==6 and all(i in item_ids for i in b['item_ids'])
(ROOT / 'data').mkdir(exist_ok=True)
(ROOT / 'data/catalog.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
print(f'Imported {len(roster)} heroes, {len(mid)} mid heroes, {len(relations)} relations, {len(guides)} guides.')
