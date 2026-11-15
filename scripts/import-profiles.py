"""Import reproducible skill facts from the existing official HTML snapshot.

Run from the project root. Does not fetch pages or infer new counter relations.
Tags are keyword indexes into skill text, not reviewed matchup conclusions.
"""
import hashlib
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT.parent / 'sources' / 'official_snapshot'
catalog_path = ROOT / 'data' / 'catalog.json'
data = json.loads(catalog_path.read_text())

def clean(value):
    value = re.sub(r'<br\s*/?>', '；', value, flags=re.I)
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', value))).strip()

patterns = {
    'control': ('控制技能', r'击飞|眩晕|晕眩|击退|压制|嘲讽|冰冻|定身|沉默'),
    'mobility': ('位移技能', r'位移|突进|冲锋|瞬移|闪烁|跃向|跳跃|冲向'),
    'stealth': ('隐身机制', r'隐身|伪装'),
    'recovery': ('回复机制', r'回复.{0,12}生命|恢复.{0,12}生命|吸血|治疗'),
    'zone': ('范围影响', r'范围内|范围伤害|路径上|路径的|区域内'),
    'magic': ('法术伤害', r'法术伤害'),
    'physical': ('物理伤害', r'物理伤害'),
    'true_damage': ('真实伤害', r'真实伤害'),
}
profiles = []
for hero in data['heroes']:
    path = SNAPSHOT / (hero['slug'] + '.html')
    if not path.exists():
        path = SNAPSHOT / ('id_' + hero['hero_id'] + '.html')
    raw = path.read_text()
    skills = []
    for name, description in re.findall(r'<p class="skill-name">\s*<b>(.*?)</b>.*?<p class="skill-desc">(.*?)</p>', raw, re.S):
        name, description = clean(name), clean(description)
        if name and description:
            skills.append({'name': name, 'description': description})
    if not skills:
        raise ValueError('Missing skills for ' + hero['name'])
    tags = []
    for key, (label, pattern) in patterns.items():
        matches = []
        for skill in skills:
            # Keep the exact sentence with each match; never claim a tag is an
            # official matchup or a reliable measure of threat strength.
            sentences = [s.strip() for s in re.split(r'[。；]', skill['description']) if re.search(pattern, s)]
            if sentences:
                matches.append({'skill_name': skill['name'], 'evidence': sentences[0]})
        if matches:
            tags.append({'key': key, 'label': label, 'evidence': matches[:2]})
    meta = json.loads(Path(str(path) + '.meta.json').read_text())
    profiles.append({
        'hero_id': hero['hero_id'], 'name': hero['name'], 'skills': skills, 'tags': tags,
        'source': {'id': 'skills_' + hero['hero_id'], 'title': hero['name'] + '·官网技能资料',
                   'url': meta['final_url'], 'kind': 'official_skills', 'snapshot_date': '2026-11-15'},
        'provenance': {'snapshot_file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                       'tag_method': 'keyword_index_v1', 'review_status': 'extracted_not_gameplay_reviewed'},
    })
data['profiles'] = profiles
data['metadata'].update({'data_version': 'mid-assistant-2.0', 'rule_version': 'direct-counter-v2-evidence-only',
                         'label': '官网资料快照 2026-11-15 · 技能分析与官方克制记录分开展示'})
catalog_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'profiles': len(profiles), 'skills': sum(len(p['skills']) for p in profiles)}, ensure_ascii=False))
