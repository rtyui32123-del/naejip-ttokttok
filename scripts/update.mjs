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
// 공고 종류에 따라 2026-12-28 또는 20261228 로 옵니다.
const day = (s) => { const v = String(s ?? '').trim(); if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10); return /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : ''; };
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

// 특별공급 유형별 세대수(주택형 합계). 키는 화면의 특별공급 유형(SPN)과 같습니다.
const SP = { newlywed: 'NWWDS_HSHLDCO', newborn: 'NWBB_HSHLDCO', first: 'LFE_FRST_HSHLDCO', multi: 'MNYCH_HSHLDCO', parent: 'OLD_PARNTS_SUPORT_HSHLDCO', inst: 'INSTT_RECOMEND_HSHLDCO', youth: 'YGMN_HSHLDCO', move: 'TRANSR_INSTT_ENFSN_HSHLDCO', etc: 'ETC_HSHLDCO' };
export function spOf(mdl) {
  const o = {};
  for (const [k, f] of Object.entries(SP)) { const n = mdl.reduce((s, m) => s + (Number(String(m[f] ?? '').replace(/,/g, '')) || 0), 0); if (n > 0) o[k] = n; }
  return Object.keys(o).length ? o : null;
}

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
  const spk = sp > 0 ? spOf(mdl) : null;
  if (spk) o.sp = spk;
  if (/^https:\/\//.test(url)) o.url = url;
  return o;
}

const won = (m) => { const e = Math.floor(m / 10000), r = m % 10000; return `${e ? `${e}억` : ''}${r ? `${e ? ' ' : ''}${r.toLocaleString('ko-KR')}만` : ''} 원`; };

// 오피스텔·도시형생활주택·생활숙박시설·민간임대, 공공지원 민간임대. 임대는 금액이 보증금이라 분양가 칸에 넣지 않습니다.
export function mapOther(d, mdl) {
  const area = pick(d, 'SUBSCRPT_AREA_CODE_NM'), no = pick(d, 'HOUSE_MANAGE_NO');
  const kind = String(pick(d, 'HOUSE_DTL_SECD_NM', 'HOUSE_DETAIL_SECD_NM', 'HOUSE_SECD_NM')) || '오피스텔', rent = /임대/.test(kind);
  const start = day(pick(d, 'SUBSCRPT_RCEPT_BGNDE')), end = day(pick(d, 'SUBSCRPT_RCEPT_ENDDE'));
  const sched = [];
  const add = (a, label, b) => { const x = day(a), y = day(b); if (x) sched.push(y && y !== x ? { date: x, end: y, label } : { date: x, label }); };
  add(pick(d, 'RCRIT_PBLANC_DE'), '모집 공고'); add(start, '접수', end); add(pick(d, 'PRZWNER_PRESNATN_DE'), '당첨자 발표'); add(pick(d, 'CNTRCT_CNCLS_BGNDE'), '계약', pick(d, 'CNTRCT_CNCLS_ENDDE'));
  sched.sort((a, b) => a.date.localeCompare(b.date));
  const n = (v) => Number(String(v ?? '').replace(/,/g, '')) || 0;
  const ar = mdl.map((m) => n(m.EXCLUSE_AR)).filter((v) => v > 0), pr = mdl.map((m) => n(m.SUPLY_AMOUNT)).filter((v) => v > 0), req = mdl.map((m) => n(m.SUBSCRPT_REQST_AMOUNT)).filter((v) => v > 0);
  const lo = Math.floor(Math.min(...ar)), hi = Math.floor(Math.max(...ar)), size = ar.length ? `전용 ${lo}${hi !== lo ? `~${hi}` : ''}㎡` : '';
  const mv = String(pick(d, 'MVN_PREARNGE_YM')), conditions = [];
  if (mv.length >= 6) conditions.push(`입주 예정 ${mv.slice(0, 4)}년 ${Number(mv.slice(4, 6))}월`);
  if (req.length) conditions.push(`청약신청금 ${won(Math.min(...req))}${Math.min(...req) !== Math.max(...req) ? `~${won(Math.max(...req))}` : ''} 필요`);
  conditions.push(rent ? '임대 공고의 공급금액은 보통 보증금입니다. 월세, 거주 기간, 무주택·나이 요건은 공고문에서 확인' : '청약통장 없이 신청하며, 거주지 우선 여부와 중복 신청 제한은 공고문에서 확인');
  const o = { id: `${rent ? 'pr' : 'of'}-${no}`, name: String(pick(d, 'HOUSE_NM')), region: area, district: district(area, pick(d, 'HSSPLY_ADRES')), dong: dong(pick(d, 'HSSPLY_ADRES')), builder: String(pick(d, 'BSNS_MBY_NM')), phone: String(pick(d, 'MDHS_TELNO')), kind, tags: [], site: 'applyhome', start, end, winner: day(pick(d, 'PRZWNER_PRESNATN_DE')), announce: day(pick(d, 'RCRIT_PBLANC_DE')), schedule: sched, conditions, source: '한국부동산원 청약홈 공공데이터' };
  if (rent) { o.priceLabel = '공급금액'; o.priceNote = [pr.length ? `${won(Math.min(...pr))}${Math.min(...pr) !== Math.max(...pr) ? ` ~ ${won(Math.max(...pr))}` : ''}` : '', size].filter(Boolean).join(' · '); } else {
    if (pr.length) { o.priceMin = Math.min(...pr); o.priceMax = Math.max(...pr); }
    if (size) o.priceNote = `${size}${pr.length ? ' · 주택형별 최고가 기준' : ''}`;
    const types = [];
    for (const m of mdl) { const p = n(m.SUPLY_AMOUNT), a = n(m.EXCLUSE_AR); if (!p || !a) continue; const name = `전용 ${Math.floor(a)}㎡${String(m.TP || '').trim().replace(/^[\d.\s]+/, '').replace(/^-$/, '')}`; if (!types.some((q) => q.name === name && q.price === p)) types.push({ name, price: p }); }
    if (types.length > 1) o.types = types.sort((a, b) => a.price - b.price);
  }
  const total = n(pick(d, 'TOT_SUPLY_HSHLDCO')) || mdl.reduce((s, m) => s + n(m.SUPLY_HSHLDCO), 0);
  if (total) o.units = total;
  const url = String(pick(d, 'PBLANC_URL', 'HMPG_ADRES')); if (/^https:\/\//.test(url)) o.url = url;
  return o;
}

// 이름이 같아도 아파트·무순위·오피스텔·민간임대는 서로 다른 공고입니다.
const group = (x) => { const k = String(x.kind || ''); return /무순위/.test(k) ? 'rm' : /오피스텔|도시형|숙박/.test(k) ? 'of' : /민간임대/.test(k) ? 'pr' : 'apt'; };

export function merge(oldList, fresh, t) {
  const alive = (x) => isDate(x.start) && isDate(x.end) && x.end >= t;
  const byName = new Map(oldList.map((x) => [`${group(x)}|${norm(x.name)}`, x]));
  const out = [];
  const used = new Set();
  for (const n of fresh.filter(alive)) {
    const o = byName.get(`${group(n)}|${norm(n.name)}`);
    if (o && !o.manual) {
      used.add(o.id);
      // 일정·금액은 공식 데이터로 덮고, 사람이 적어 둔 조건과 꼬리표는 살립니다.
      if (n.priceMin && Array.isArray(o.conditions)) o.conditions = o.conditions.filter((c) => !/분양가.*공고문에서 확인/.test(c));
      const keepCond = Array.isArray(o.conditions) && o.conditions.length > n.conditions.length;
      out.push({ ...n, id: o.id, conditions: keepCond ? o.conditions : n.conditions, tags: [...new Set([...(o.tags || []), ...n.tags])], source: keepCond ? [...new Set(`${n.source}, ${o.source || ''}`.split(',').map(s => s.trim()).filter(Boolean))].join(', ') : n.source, ...(o.fixed ? { fixed: true, schedule: o.schedule, start: o.start, end: o.end, conditions: o.conditions, source: o.source } : {}) }); // fixed: 공공데이터 날짜가 발표와 달라 사람이 고친 공고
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

// 특별공급 유형별 배정 세대(u)와 신청 건수(q, 해당지역·같은 시도·기타지역 합계). 기관추천은 추천 방식이 달라 넣지 않습니다.
const SPQ = { newlywed: ['NWWDS_NMTW_HSHLDCO', 'NWWDS_NMTW_CNT'], newborn: ['NWBB_NWBBSHR_HSHLDCO', 'NWBB_NWBBSHR_CNT'], first: ['LFE_FRST_HSHLDCO', 'LFE_FRST_CNT'], multi: ['MNYCH_HSHLDCO', 'MNYCH_CNT'], parent: ['OLD_PARNTS_SUPORT_HSHLDCO', 'OPS_CNT'], youth: ['YGMN_HSHLDCO', 'YGMN_CNT'] };
export function mapSpResult(rows) {
  const o = {};
  for (const [k, [a, c]] of Object.entries(SPQ)) {
    const u = rows.reduce((s, r) => s + (num(r[a]) || 0), 0), q = rows.reduce((s, r) => s + ['CRSPAREA_', 'CTPRVN_', 'ETC_AREA_'].reduce((z, p) => z + (num(r[p + c]) || 0), 0), 0);
    if (u > 0) o[k] = { u, q };
  }
  return Object.keys(o).length ? o : null;
}

// 주택형별 1순위 공급 세대(u, 특별공급에서 넘어온 물량 포함)와 신청 건수(q)
export function mapRank1(rows) {
  const m = new Map();
  for (const r of rows) {
    if (String(r.SUBSCRPT_RANK_CODE) !== '1') continue;
    const k = String(r.HOUSE_TY || '').trim(), name = typeName(k), u = num(r.SUPLY_HSHLDCO), q = num(r.REQ_CNT);
    if (!name || !(u > 0) || q == null) continue;
    const e = m.get(k) || { name, u: 0, q: 0 };
    e.u = Math.max(e.u, u); e.q += q; m.set(k, e);
  }
  return m.size ? [...m.values()] : null;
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
    if (o && o.sp !== undefined && o.types.some((x) => x.low) && w && shift(w, 7) < t) continue;
    const cond = { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO };
    const comp = await call('getAPTLttotPblancCmpet', cond, CMPET);
    const score = w && w <= t ? await call('getAptLttotPblancScore', cond, CMPET) : [];
    const r = mapResult(d, comp, score);
    if (r) {
      const sp = await call('getAPTSpsplyReqstStus', cond, CMPET).then(mapSpResult).catch(() => undefined);
      if (sp !== undefined) r.sp = sp; else if (o?.sp) r.sp = o.sp;
      kept.set(r.id, r); got++;
    }
  }
  const results = [...kept.values()].sort((a, b) => b.end.localeCompare(a.end) || a.name.localeCompare(b.name));
  if (JSON.stringify(results) !== JSON.stringify(old)) await writeFile(RESULTS, JSON.stringify({ updatedAt: t, results }, null, 1) + '\n');
  console.log(`청약 결과: 새로 확인 ${got}건, 전체 ${results.length}건`);
}

// 마이홈포털 공공임대 모집공고(LH·SH·지방공사). 따로 활용신청해야 하는 서비스입니다(공공데이터포털 15108420).
const MYHOME = 'https://apis.data.go.kr/1613000/HWSPR02/rsdtRcritNtcList';
const REGION = { 서울특별시: '서울', 경기도: '경기', 인천광역시: '인천' };
async function callMyhome() {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const u = new URL(MYHOME);
    for (const [k, v] of Object.entries({ serviceKey: KEY, pageNo: page, numOfRows: 100 })) u.searchParams.set(k, v);
    const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
    const text = await r.text();
    let b; try { b = JSON.parse(text).response; } catch { throw new Error(`마이홈 ${r.status} ${/<returnAuthMsg>([^<]*)/.exec(text)?.[1] || text.slice(0, 60)}`); }
    if (!b?.body || String(b.header?.resultCode) !== '00') throw new Error(`마이홈 ${r.status} ${b?.header?.resultMsg || '형식 오류'}`);
    const it = [].concat(b.body.item || b.body.items?.item || []);
    out.push(...it);
    if (!it.length || out.length >= Number(b.body.totalCount || 0)) break;
  }
  return out;
}

export function mapMyhome(items, t) {
  const by = new Map();
  for (const i of items) { const id = String(i.pblancId || ''); if (/^\d+$/.test(id) && REGION[i.brtcNm]) (by.get(id) || by.set(id, []).get(id)).push(i); }
  const out = [];
  for (const [id, L] of by) {
    const a = L[0], start = day(a.beginDe), end = day(a.endDe), type = String(a.suplyTyNm || '').trim();
    // 한 해 내내 받는 상시 모집과 전세임대는 접수일 안내에 맞지 않아 뺍니다.
    if (!start || !end || end < t || /전세임대/.test(type + a.pblancNm) || Date.parse(end) - Date.parse(start) > 60 * 864e5) continue;
    const org = String(a.suplyInsttNm || ''), site = /LH|한국토지주택/i.test(org) ? 'lh' : /SH|서울주택/i.test(org) ? 'sh' : 'local';
    // 금액은 원 단위로 옵니다.
    const range = (k) => { const v = L.map((i) => Number(String(i[k] ?? '').replace(/,/g, ''))).filter((n) => n > 0); return v.length ? [Math.min(...v), Math.max(...v)] : null; };
    const w = (n) => won(Math.round(n / 10000)), g = range('rentGtn'), m = range('mtRntchrg'), show = (r) => w(r[0]) + (w(r[0]) !== w(r[1]) ? ` ~ ${w(r[1])}` : '');
    const units = L.reduce((s, i) => s + (Number(i.sumSuplyCo) || 0), 0), full = String(a.pblancNm || '').replace(/\s+/g, ' ').trim(), short = full.replace(/\s*(최초\s*|추가\s*)?(예비\s*)?(입주자\s*)?(추가\s*)?모집(\s*공고(문)?)?.*$/, '').trim(), name = short.length > 3 ? short + (/예비/.test(full) ? ' (예비입주자)' : '') : full;
    const sched = []; const add = (d, label, e) => { if (d) sched.push(e && e !== d ? { date: d, end: e, label } : { date: d, label }); };
    const win = day(a.przwnerPresnatnDe); add(day(a.rcritPblancDe), '모집 공고'); add(start, '접수', end); add(win, '당첨자 발표');
    const o = { id: `mh-${id}`, name, region: REGION[a.brtcNm], district: [...new Set(L.map((i) => String(i.signguNm || '').trim()).filter(Boolean))].slice(0, 3).join('·'), builder: org, kind: `공공임대 ${type}`.trim(), tags: [site === 'local' ? org : site.toUpperCase(), ...(/신혼/.test(name) ? ['신혼부부'] : [])], site, start, end, winner: win, announce: day(a.rcritPblancDe), schedule: sched.sort((x, y) => x.date.localeCompare(y.date)), priceLabel: '보증금·월세', priceNote: [g && `보증금 ${show(g)}`, m && `월 약 ${show(m)}`].filter(Boolean).join(', ') || '공고문 확인', conditions: ['소득·자산 기준, 나이와 가족 요건은 공고문에서 확인'], source: '마이홈포털 공공데이터' };
    if (units) o.units = units;
    const url = [a.pcUrl, a.url].map(String).find((s) => /^https:\/\//.test(s)); if (url) o.url = url;
    out.push(o);
  }
  return out;
}
// 사람이 이미 자세히 넣은 공고와 같은 것인지: 신청처와 접수 기간이 같고 이름이 비슷하면 같은 공고로 봅니다.
export function sameNotice(a, b) {
  if (a.site !== b.site || a.start !== b.start || a.end !== b.end) return false;
  const g = (s) => { const v = norm(s).replace(/입주자|모집|공고|블록|bl|예비/g, ''); return new Set([...v].slice(0, -1).map((c, i) => c + v[i + 1])); };
  const x = g(a.name), y = g(b.name), k = [...x].filter((c) => y.has(c)).length;
  return k / Math.max(1, Math.min(x.size, y.size)) >= 0.35;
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
      const o = mapApt(d, mdl), sd = o.schedule.find((s) => s.label === '특별공급');
      // 특별공급 접수가 끝난 공고는 유형별 신청 건수도 받습니다. 못 받으면 지난번 값을 둡니다.
      if (sd && (sd.end || sd.date) < t) {
        const q = await call('getAPTSpsplyReqstStus', { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO }, CMPET).then(mapSpResult).catch(() => null);
        if (q && Object.values(q).some((v) => v.q > 0)) o.spq = q;
        else { const p = old.find((x) => x.name === o.name && x.spq); if (p) o.spq = p.spq; }
      }
      // 1순위 접수가 끝난 공고는 주택형별 1순위 신청 건수(해당지역·기타지역 합계)도 받습니다.
      const r1 = o.schedule.filter((s) => /1순위/.test(s.label)).map((s) => s.end || s.date).sort().pop();
      if (r1 && r1 < t) {
        const q = await call('getAPTLttotPblancCmpet', { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO }, CMPET).then(mapRank1).catch(() => null);
        if (q) o.rk1 = q;
        else { const p = old.find((x) => x.name === o.name && x.rk1); if (p) o.rk1 = p.rk1; }
      }
      fresh.push(o);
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
    for (const [dt, md, label] of [['getUrbtyOfctlLttotPblancDetail', 'getUrbtyOfctlLttotPblancMdl', '오피스텔 등'], ['getPblPvtRentLttotPblancDetail', 'getPblPvtRentLttotPblancMdl', '공공지원 민간임대'], ['getOPTLttotPblancDetail', 'getOPTLttotPblancMdl', '임의공급']]) {
      try {
        // 뒤의 두 가지는 날짜가 숫자 8자리라 서버 쪽 기간 조건이 듣지 않아, 받은 뒤 접수 마감일로 거릅니다.
        const list = (await call(dt, { 'RCRIT_PBLANC_DE::GTE': shift(t, -60) })).filter((d) => AREAS.includes(d.SUBSCRPT_AREA_CODE_NM) && day(pick(d, 'SUBSCRPT_RCEPT_ENDDE')) >= t);
        for (const d of list) {
          const mdl = await call(md, { 'HOUSE_MANAGE_NO::EQ': d.HOUSE_MANAGE_NO }).catch(() => []);
          if (label === '임의공급') { const o = mapApt(d, mdl, '무순위'); o.tags = ['임의공급', ...o.tags]; o.conditions = [...o.conditions.filter((c) => /입주/.test(c)), '청약통장 없이 신청하는 경우가 많고, 자격과 계약금은 공고문에서 확인']; fresh.push(o); } else fresh.push(mapOther(d, mdl));
        }
        console.log(`${label} ${list.length}건`);
      } catch (e) { console.log(`${label} 공고는 건너뜁니다:`, e.message); }
    }
    try {
      const list = mapMyhome(await callMyhome(), t), fresh2 = list.filter((n) => !old.some((o) => o.manual && sameNotice(o, n)));
      console.log(`마이홈 임대 공고 ${list.length}건, 손으로 넣은 것과 겹치지 않는 ${fresh2.length}건`);
      fresh.push(...fresh2);
    } catch (e) { console.log('마이홈 임대 공고는 건너뜁니다:', e.message.split(KEY).join('***')); }
    console.log(`공식 데이터에서 접수 전·중 공고 ${fresh.length}건`);
  }
  const listings = merge(old, fresh, t);
  const changed = JSON.stringify(listings) !== JSON.stringify(old);
  if (changed || (KEY && cur.updatedAt !== t)) {
    await writeFile(FILE, JSON.stringify({ updatedAt: KEY ? t : cur.updatedAt, listings }, null, 1) + '\n');
    console.log(`저장: ${listings.length}건 (이전 ${old.length}건)`);
  } else console.log('변동 없음');
  // 카톡 미리보기용 쪽. 실패해도 공고 갱신은 그대로 둡니다.
  try { const { writePages } = await import('./pages.mjs'); await writePages(listings, t); } catch (e) { console.log('공유용 쪽은 건너뜁니다:', e.message); }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main().catch((e) => { console.error(e); process.exit(1); });
