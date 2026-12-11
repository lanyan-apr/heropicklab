import {readFile, rename, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const dataUrl = new URL('../data/', import.meta.url);
const {heroes} = JSON.parse(await readFile(new URL('catalog.json', dataUrl), 'utf8'));
const key = process.env.MUMING_API_KEY;
const input = process.argv[2];
if (!input && !key) throw new Error('缺少 MUMING_API_KEY');

async function fetchRanking() {
  const url = new URL('https://xiaoapi.cn/v1/wzyd_rank');
  url.search = new URLSearchParams({key, action:'rank', rankid:'0', peak:'0', limit:'0'});
  const response = await fetch(url, {signal:AbortSignal.timeout(15000)}).catch(() => {
    throw new Error('无法连接慕名 API');
  });
  if (!response.ok) throw new Error(`慕名 API HTTP ${response.status}`);
  return response.json();
}

const ranking = input ? JSON.parse(await readFile(input, 'utf8')) : await fetchRanking();
const date = String(ranking.updateTime).match(/^(\d{4})(\d{2})(\d{2})$/);
if (ranking.code !== 0 || !Array.isArray(ranking.list) || !date) {
  throw new Error('英雄榜单响应缺少有效的数据或日期');
}

const localHeroes = new Map(heroes.map(hero => [String(hero.hero_id), hero]));
const stats = {};
const unmatched = [];
for (const {heroId, name, values} of ranking.list) {
  const hero = localHeroes.get(String(heroId));
  if (!hero) {
    unmatched.push(name);
    continue;
  }
  const {winRate, showRate} = values ?? {};
  if (![winRate, showRate].every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 1)) {
    throw new Error(`英雄 ${hero.name} 的胜率或登场率无效`);
  }
  if (stats[heroId]) throw new Error(`英雄 ${hero.name} 的榜单记录重复`);
  stats[heroId] = {winRate, showRate};
}

const matched = Object.keys(stats).length;
if (!matched) throw new Error('没有可匹配的英雄');
const snapshot = {scope:'全段位榜', date:date.slice(1).join('-'), heroes:stats};
const snapshotFile = new URL('hero-stats.json', dataUrl);
let previous;
try {
  previous = JSON.parse(await readFile(snapshotFile, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (previous && snapshot.date < previous.date) throw new Error('榜单日期早于现有快照');
if (previous && Object.keys(previous.heroes).some(id => localHeroes.has(id) && !stats[id])) {
  throw new Error('榜单缺少已有英雄，保留上次快照');
}
if (JSON.stringify(snapshot) !== JSON.stringify(previous)) {
  const tempFile = new URL(`hero-stats-${randomUUID()}.tmp`, dataUrl);
  try {
    await writeFile(tempFile, JSON.stringify(snapshot, null, 2) + '\n');
    await rename(tempFile, snapshotFile);
  } finally {
    await rm(tempFile, {force:true});
  }
}
console.log(JSON.stringify({date:snapshot.date, matched, total:heroes.length, unmatched, missing:heroes.filter(hero => !stats[hero.hero_id]).map(hero => hero.name)}));
