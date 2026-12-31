// 공유용 쪽: data/g/<공고 id>.html
// 카톡·문자 미리보기는 주소의 # 뒤를 읽지 못해, 공고마다 제목과 접수일이 담긴 작은 쪽을 만들고 열면 앱의 그 공고로 보냅니다.
// 손으로 listings.json을 고쳤을 때는 node scripts/pages.mjs 를 한 번 실행합니다.
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
const HOME = 'https://rtyui32123-del.github.io/naejip-ttokttok/', DIR = 'data/g', KEEP = 60;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8)}(${'일월화수목금토'[new Date(s + 'T00:00:00Z').getUTCDay()]})`;
const won = (v) => { const e = Math.floor(v / 10000), m = v % 10000; return ((e ? e + '억 ' : '') + (m || !e ? m.toLocaleString('ko-KR') + '만' : '')).trim(); };
export function summary(x) {
  const min = Number(x.priceMin), max = Number(x.priceMax);
  const price = min > 0 ? `${won(min)}${max > min ? '~' + won(max) : ''} 원` : x.rent?.d ? `보증금 ${x.rent.d}${x.rent.m ? ', 월세 ' + x.rent.m : ''}` : x.priceNote || '금액은 공고문 확인';
  const when = x.startUnknown ? `${md(x.end)} 마감` : x.start === x.end ? `${md(x.start)} 하루 접수` : `${md(x.start)}~${md(x.end)} 접수`;
  return { where: [x.region, x.district].filter(Boolean).join(' '), price, when, win: isDate(x.winner) ? `발표 ${md(x.winner)}` : '' };
}
export function page(x) {
  const s = summary(x), title = `${x.name} 청약`, desc = [s.when, s.where, x.kind, s.price, s.win].filter(Boolean).join(' · '), app = `${HOME}#g-${x.id}`, self = `${HOME}${DIR}/${x.id}.html`;
  return `<!DOCTYPE html>
<!-- end:${x.end} -->
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | 두껍아 새집다오</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${self}">
<meta property="og:type" content="article"><meta property="og:locale" content="ko_KR"><meta property="og:site_name" content="두껍아 새집다오">
<meta property="og:url" content="${self}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${HOME}store/feature-1024x500.png"><meta property="og:image:width" content="1024"><meta property="og:image:height" content="500">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace('../../#g-${x.id}')</script>
<style>body{font-family:sans-serif;line-height:1.6;max-width:640px;margin:0 auto;padding:24px;background:#fff5e8;color:#3b2a20}a{color:#9c3f0c;font-weight:700}</style></head>
<body><main><h1>${esc(x.name)}</h1><p>${esc(desc)}</p><p><a href="${app}">두껍아 새집다오에서 보기</a></p><p>청약 자격과 금액은 입주자모집공고문이 기준입니다.</p></main></body></html>
`;
}
export async function writePages(listings, today) {
  await mkdir(DIR, { recursive: true });
  let n = 0, gone = 0;
  const ids = new Set();
  for (const x of listings) {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(x.id) || !isDate(x.start) || !isDate(x.end)) continue;
    ids.add(x.id + '.html');
    const f = `${DIR}/${x.id}.html`, body = page(x), old = await readFile(f, 'utf8').catch(() => '');
    if (old !== body) { await writeFile(f, body); n++; }
  }
  // 끝난 공고의 쪽은 두 달 동안 남겨 둡니다. 그 뒤에는 404.html이 앱으로 보냅니다.
  for (const f of await readdir(DIR)) {
    if (ids.has(f) || !f.endsWith('.html')) continue;
    const end = /<!-- end:(\d{4}-\d{2}-\d{2}) -->/.exec(await readFile(`${DIR}/${f}`, 'utf8'));
    if (end && (Date.parse(today) - Date.parse(end[1])) / 864e5 > KEEP) { await unlink(`${DIR}/${f}`); gone++; }
  }
  console.log(`공유용 쪽: 새로 쓰거나 고침 ${n}개, 지움 ${gone}개`);
}
if (process.argv[1] && import.meta.url.endsWith('/' + process.argv[1].split('/').pop())) {
  const j = JSON.parse(await readFile('data/listings.json', 'utf8'));
  await writePages(j.listings, new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10));
}
