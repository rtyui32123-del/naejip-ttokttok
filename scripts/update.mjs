// 두껍아 새집다오 공고 갱신기
// 공공데이터포털 "한국부동산원_청약홈 분양정보 조회 서비스"에서 서울·경기·인천 공고를 받아
// data/listings.json 을 다시 씁니다. 접수가 끝난 공고는 빼고, 사람이 직접 넣은 공고(manual:true)와
// 기존에 적어 둔 조건 설명은 유지합니다.
// 사용: DATA_GO_KR_KEY=<인증키> node scripts/update.mjs
import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('../data/listings.json', import.meta.url);
const RESULTS = new URL('../data/results.json', import.meta.url);
const BASE = 'https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1';
// 경쟁률·당첨 가점은 따로 활용신청해야 하는 서비스입니다(공공데이터포털 15098905). 신청 전이면 건너뜁니다.
const CMPET = 'https://api.odcloud.kr/api/ApplyhomeInfoCmpetRtSvc/v1';
const AREAS = ['서울', '경기', '인천'];
const KEY = process.env.DATA_GO_KR_KEY || '';

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const day = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '');
const pick = (o, ...names) => { for (const n of names) if (o[n] != null && o[n] !== '') return o[n]; return ''; };
const norm = (s) => String(s || '').replace(/[\s()·,.\-]/g, '').replace(/주택|아파트/g, '').toLowerCase();
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function call(op, cond, base = BASE) {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const u = new URL(`${base}/${op}`);
    u.searchParams.set('page', page);
    u.searchParams.set('perPage', 200);
    u.searchParams.set('serviceKey', KEY);
    for (const [k, v] of Object.entries(cond)) u.searchParams.set(`cond[${k}]`, v);
    const r = await fetch(u);
    if (!r.ok) throw new Error(`${op} ${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    const data = Array.isArray(j.data) ? j.data : [];
    out.push(...data);
    if (out.length >= (j.matchCount ?? j.totalCount ?? 0) || data.length === 0) break;
  }
  return out;
}

function district(area, addr) {
  const a = String(addr || '');
  if (area === '서울') return (a.match(/([가-힣]+구)(?=\s|$)/) || [])[1] || '';
  const parts = a.split(/\s+/);
  return parts.find((p, i) => i > 0 && /(시|군|구)$/.test(p)) || '';
}
function dong(addr) { return (String(addr || '').match(/([가-힣0-9]+(동|가|읍|면))(?=\s|$)/) || [])[1] || ''; }

export function mapApt(d, mdl, kindHint) {
  const area = pick(d, 'SUBSCRPT_AREA_CODE_NM');
  const start = day(pick(d, 'RCEPT_BGNDE', 'SUBSCRPT_RCEPT_BGNDE', 'GNRL_RCEPT_BGNDE'));
  const end = day(pick(d, 'RCEPT_ENDDE', 'SUBSCRPT_RCEPT_ENDDE', 'GNRL_RCEPT_ENDDE'));
  const sched = [];
  const add = (date, label, e) => { const dd = day(date); if (dd) sched.push(e && day(e) && day(e) !== dd ? { date: dd, end: day(e), label } : { date: dd, label }); };
  add(pick(d, 'RCRIT_PBLANC_DE'), '입주자모집공고');
  add(pick(d, 'SPSPLY_RCEPT_BGNDE'), '특별공급', pick(d, 'SPSPLY_RCEPT_ENDDE'));
  add(pick(d, 'GNRL_RNK1_CRSPAREA_RCEPT_PD', 'GNRL_RNK1_CRSPAREA_RCPTDE'), '일반공급 1순위 해당지역', pick(d, 'GNRL_RNK1_CRSPAREA_ENDDE'));
  add(pick(d, 'GNRL_RNK1_ETC_GG_RCPTDE_PD', 'GNRL_RNK1_ETC_GG_RCPTDE'), '일반공급 1순위 경기지역', pick(d, 'GNRL_RNK1_ETC_GG_ENDDE'));
  add(pick(d, 'GNRL_RNK1_ETC_AREA_RCPTDE_PD', 'GNRL_RNK1_ETC_AREA_RCPTDE'), '일반공급 1순위 기타지역', pick(d, 'GNRL_RNK1_ETC_AREA_ENDDE'));
  add(pick(d, 'GNRL_RNK2_CRSPAREA_RCEPT_PD', 'GNRL_RNK2_CRSPAREA_RCPTDE'), '일반공급 2순위', pick(d, 'GNRL_RNK2_CRSPAREA_ENDDE'));
  if (kindHint && start) add(start, '접수', end);
  add(pick(d, 'PRZWNER_PRESNATN_DE'), '당첨자 발표');
  add(pick(d, 'CNTRCT_CNCLS_BGNDE'), '계약', pick(d, 'CNTRCT_CNCLS_ENDDE'));
  sched.sort((a, b) => a.date.localeCompare(b.date));

  const prices = mdl.map((m) => Number(String(m.LTTOT_TOP_AMOUNT || '').replace(/,/g, ''))).filter((n) => n > 0);
  const gen = mdl.reduce((s, m) => s + (Number(m.SUPLY_HSHLDCO) || 0), 0);
  const sp = mdl.reduce((s, m) => s + (Number(m.SPSPLY_HSHLDCO) || 0), 0);
  const areas = mdl.map((m) => parseFloat(String(m.HOUSE_TY || ''))).filter((n) => n > 0);
  const tags = [];
  if (pick(d, 'PARCPRC_ULS_AT') === 'Y') tags.push('분양가상한제');
  if (pick(d, 'SPECLT_RDN_EARTH_AT') === 'Y') tags.push('투기과열지구');
  if (pick(d, 'IMPRMN_BSNS_AT') === 'Y') tags.push('정비사업');
  const secd = pick(d, 'HOUSE_DTL_SECD_NM', 'HOUSE_SECD_NM');
  const rent = /임대/.test(pick(d, 'RENT_SECD_NM'));
  const kind = kindHint || (rent ? '민간임대' : /국민/.test(secd) ? '공공 분양' : '민영 분양');
  // 무순위 공고의 TOT_SUPLY_HSHLDCO 는 단지 전체 세대수일 수 있어 주택형별 합계만 믿습니다.
  const total = kindHint ? gen + sp : Number(pick(d, 'TOT_SUPLY_HSHLDCO')) || gen + sp || 0;
  const url = String(pick(d, 'PBLANC_URL', 'HMPG_ADRES'));
  const mv = String(pick(d, 'MVN_PREARNGE_YM'));
  const conditions = [];
  if (mv.length >= 6) conditions.push(`입주 예정 ${mv.slice(0, 4)}년 ${Number(mv.slice(4, 6))}월`);
  conditions.push('통장 가입 기간·예치금·거주 요건과 계약금 비율은 공고문에서 확인');
  const o = {
    id: `${kindHint ? 'rm' : 'apt'}-${pick(d, 'HOUSE_MANAGE_NO')}`,
    name: String(pick(d, 'HOUSE_NM')), region: area, district: district(area, pick(d, 'HSSPLY_ADRES')), dong: dong(pick(d, 'HSSPLY_ADRES')),
    builder: String(pick(d, 'CNSTRCT_ENTRPS_NM', 'BSNS_MBY_NM')), phone: String(pick(d, 'MDHS_TELNO')),
    kind, tags, site: 'applyhome', start, end, winner: day(pick(d, 'PRZWNER_PRESNATN_DE')), announce: day(pick(d, 'RCRIT_PBLANC_DE')),
    schedule: sched, conditions, source: '한국부동산원 청약홈 공공데이터',
  };
  if (prices.length) { o.priceMin = Math.min(...prices); o.priceMax = Math.max(...prices); }
  // 주택형별 최고 분양가. 같은 면적·금액은 하나로 모읍니다.
  const types = [];
  for (const m of mdl) {
    const price = Number(String(m.LTTOT_TOP_AMOUNT || '').replace(/,/g, '')), ty = String(m.HOUSE_TY || '').trim(), ar = parseFloat(ty);
    if (!(price > 0) || !(ar > 0)) continue;
    const name = `전용 ${Math.floor(ar)}㎡${ty.replace(/^[\d.\s]+/, '')}`;
    if (!types.some((q) => q.name === name && q.price === price)) types.push({ name, price });
  }
  if (types.length > 1) o.types = types.sort((p, q) => p.price - q.price);
  if (areas.length) o.priceNote = `전용 ${Math.floor(Math.min(...areas))}${Math.floor(Math.min(...areas)) !== Math.floor(Math.max(...areas)) ? '~' + Math.floor(Math.max(...areas)) : ''}㎡${prices.length ? ' · 주택형별 최고가 기준' : ''}`;
  if (total) o.units = total;
  if (sp + gen && total && sp + gen !== total) o.unitsNote = `유형별 집계 ${(sp + gen).toLocaleString('ko-KR')}세대, 나머지는 공고문 확인`;
  else if (sp || gen) o.unitsNote = sp && gen === 0 ? `특별공급 ${sp.toLocaleString('ko-KR')}` : sp ? `특별 ${sp.toLocaleString('ko-KR')} · 일반 ${gen.toLocaleString('ko-KR')}` : '일반공급만';
  if (/^https:\/\//.test(url)) o.url = url;
  return o;
}

export function merge(oldList, fresh, t) {
  const alive = (x) => isDate(x.start) && isDate(x.end) && x.end >= t;
  const byName = new Map(oldList.map((x) => [norm(x.name), x]));
  const out = [];
  const used = new Set();
  for (const n of fresh.filter(alive)) {
    const o = byName.get(norm(n.name));
    if (o && !o.manual) {
      used.add(o.id);
      // 일정·금액은 공식 데이터로 덮고, 사람이 적어 둔 조건과 꼬리표는 살립니다.
      if (n.priceMin && Array.isArray(o.conditions)) o.conditions = o.conditions.filter((c) => !/분양가.*공고문에서 확인/.test(c));
      const keepCond = Array.isArray(o.conditions) && o.conditions.length > n.conditions.length;
      out.push({ ...n, id: o.id, conditions: keepCond ? o.conditions : n.conditions, tags: [...new Set([...(o.tags || []), ...n.tags])], source: keepCond ? [...new Set(`${n.source}, ${o.source || ''}`.split(',').map(s => s.trim()).filter(Boolean))].join(', ') : n.source });
    } else if (!o) out.push(n);
  }
  for (const o of oldList) if (o.manual && alive(o)) out.push(o);
  // API 조회 범위 밖이라 못 찾았지만 아직 접수 전·중인 기존 공고는 남겨 둡니다.
  for (const o of oldList) if (!o.manual && !used.has(o.id) && alive(o) && !out.some((x) => x.id === o.id)) out.push(o);
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

const typeName = (ty) => { const s = String(ty || '').trim(), a = parseFloat(s); return a > 0 ? `전용 ${Math.floor(a)}㎡${s.replace(/^[\d.\s]+/, '')}` : ''; };
const num = (v) => { const s = String(v ?? '').replace(/,/g, '').trim(); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
const local = (r) => /해당/.test(String(r.RESIDE_SENM || '')) || (!r.RESIDE_SENM && String(r.RESIDE_SECD) === '01');

// 주택형별 1순위 해당지역 경쟁률과 당첨 가점(해당지역). 값은 공식 데이터 그대로이고 없는 값은 넣지 않습니다.
export function mapResult(d, comp, score) {
  const types = new Map();
  const at = (r) => { const k = String(r.MODEL_NO || r.HOUSE_TY || ''); const n = typeName(r.HOUSE_TY); if (!k || !n) return null; if (!types.has(k)) types.set(k, { name: n }); return types.get(k); };
  for (const r of comp) {
    if (String(r.SUBSCRPT_RANK_CODE) !== '1' || !local(r)) continue;
    const x = at(r); if (!x) continue;
    const u = num(r.SUPLY_HSHLDCO), q = num(r.REQ_CNT), c = num(r.CMPET_RATE);
    if (u != null) x.units = u;
    if (q != null) x.req = q;
    if (c != null) x.rate = c;
  }
  for (const r of score) {
    if (!local(r)) continue;
    const lo = num(r.LWET_SCORE), av = num(r.AVRG_SCORE), hi = num(r.TOP_SCORE);
    if (!(lo > 0)) continue;
    const x = at(r); if (!x) continue;
    x.low = lo; if (av > 0) x.avg = av; if (hi > 0) x.high = hi;
  }
  const list = [...types.values()].filter((x) => x.rate != null || x.req != null || x.low != null);
  if (!list.length) return null;
  const area = pick(d, 'SUBSCRPT_AREA_CODE_NM');
  return { id: `apt-${pick(d, 'HOUSE_MANAGE_NO')}`, name: String(pick(d, 'HOUSE_NM')), region: area, district: district(area, pick(d, 'HSSPLY_ADRES')), end: day(pick(d, 'RCEPT_ENDDE')), winner: day(pick(d, 'PRZWNER_PRESNATN_DE')), types: list };
}

async function updateResults(details, t) {
  let old = [];
  try { old = JSON.parse(await readFile(RESULTS, 'utf8')).results || []; } catch { /* 처음이면 파일이 없음 */ }
  const kept = new Map(old.filter((x) => isDate(x.end) && x.end >= shift(t, -180)).map((x) => [x.id, x]));
  const todo = details.filter((d) => { const e = day(pick(d, 'RCEPT_ENDDE')); return e && e < t; });
  let got = 0;
  for (const d of todo) {
    const o = kept.get(`apt-${pick(d, 'HOUSE_MANAGE_NO')}`), w = day(pick(d, 'PRZWNER_PRESNATN_DE'));
    // 발표 뒤 일주일이 지나고 가점까지 받은 공고는 다시 묻지 않습니다.
    if (o && o.types.some((x) => x.low) && w && shift(w, 7) < t) continue;
    const cond = { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO };
    const comp = await call('getAPTLttotPblancCmpet', cond, CMPET);
    const score = w && w <= t ? await call('getAptLttotPblancScore', cond, CMPET) : [];
    const r = mapResult(d, comp, score);
    if (r) { kept.set(r.id, r); got++; }
  }
  const results = [...kept.values()].sort((a, b) => b.end.localeCompare(a.end) || a.name.localeCompare(b.name));
  if (JSON.stringify(results) !== JSON.stringify(old)) await writeFile(RESULTS, JSON.stringify({ updatedAt: t, results }, null, 1) + '\n');
  console.log(`청약 결과: 새로 확인 ${got}건, 전체 ${results.length}건`);
}

async function main() {
  const t = today();
  const cur = JSON.parse(await readFile(FILE, 'utf8'));
  const old = Array.isArray(cur.listings) ? cur.listings : [];
  let fresh = [];
  if (!KEY) {
    console.log('DATA_GO_KR_KEY 가 없어 새 공고는 받지 않고, 끝난 공고만 정리합니다.');
  } else {
    const since = shift(t, -75);
    const details = (await call('getAPTLttotPblancDetail', { 'RCRIT_PBLANC_DE::GTE': since })).filter((d) => AREAS.includes(d.SUBSCRPT_AREA_CODE_NM));
    for (const d of details) {
      if (day(pick(d, 'RCEPT_ENDDE')) < t) continue;
      const mdl = await call('getAPTLttotPblancMdl', { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO }).catch(() => []);
      fresh.push(mapApt(d, mdl));
    }
    try { await updateResults(details, t); } catch (e) {
      console.log(/ (401|403) /.test(e.message) ? '경쟁률·당첨 가점은 활용신청 전이라 건너뜁니다 (공공데이터포털 15098905).' : `경쟁률·당첨 가점은 건너뜁니다: ${e.message}`);
    }
    try {
      const rem = (await call('getRemndrLttotPblancDetail', { 'RCRIT_PBLANC_DE::GTE': shift(t, -30) })).filter((d) => AREAS.includes(d.SUBSCRPT_AREA_CODE_NM));
      for (const d of rem) {
        if (day(pick(d, 'SUBSCRPT_RCEPT_ENDDE', 'RCEPT_ENDDE')) < t) continue;
        const mdl = await call('getRemndrLttotPblancMdl', { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO }).catch(() => []);
        fresh.push(mapApt(d, mdl, '무순위'));
      }
    } catch (e) { console.log('무순위 공고는 건너뜁니다:', e.message); }
    console.log(`공식 데이터에서 접수 전·중 공고 ${fresh.length}건`);
  }
  const listings = merge(old, fresh, t);
  const changed = JSON.stringify(listings) !== JSON.stringify(old);
  if (changed || (KEY && cur.updatedAt !== t)) {
    await writeFile(FILE, JSON.stringify({ updatedAt: KEY ? t : cur.updatedAt, listings }, null, 1) + '\n');
    console.log(`저장: ${listings.length}건 (이전 ${old.length}건)`);
  } else console.log('변동 없음');
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main().catch((e) => { console.error(e); process.exit(1); });
if (KEY) for (const [a, b] of [['getUrbtyOfctlLttotPblancDetail', 'getUrbtyOfctlLttotPblancMdl'], ['getPblPvtRentLttotPblancDetail', 'getPblPvtRentLttotPblancMdl'], ['getOPTLttotPblancDetail', 'getOPTLttotPblancMdl']]) {
  try {
    const l = (await call(a, { 'RCRIT_PBLANC_DE::GTE': shift(today(), -60) })).filter((d) => AREAS.includes(d.SUBSCRPT_AREA_CODE_NM));
    console.log('PROBE', a, l.length, JSON.stringify(l.map((d) => [d.HOUSE_NM, d.HOUSE_SECD_NM, d.HOUSE_DTL_SECD_NM, d.SEARCH_HOUSE_SECD, d.SUBSCRPT_RCEPT_BGNDE, d.SUBSCRPT_RCEPT_ENDDE])));
    const s = l.find((d) => d.SUBSCRPT_RCEPT_ENDDE >= today()) || l[0];
    if (s) console.log('PROBE1', JSON.stringify(s), JSON.stringify((await call(b, { 'HOUSE_MANAGE_NO::EQ': s.HOUSE_MANAGE_NO })).slice(0, 3)));
  } catch (e) { console.log('PROBE ERR', a, e.message); }
}
