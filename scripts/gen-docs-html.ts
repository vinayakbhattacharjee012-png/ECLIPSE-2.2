// Renders public/docs.html: a self-contained, no-framework docs page built from the real guides (src/site/data.ts) and public/commands.json.
// Run: npx tsx scripts/gen-docs-html.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { DOCS, DOC_GROUPS, FAQ, guideCommands } from '../src/site/data.ts';

interface Cmd { name: string; desc: string; args?: string; who?: string }
const reg = JSON.parse(readFileSync(new URL('../public/commands.json', import.meta.url), 'utf8')) as { total: number; categories: { id: string; label: string; emoji?: string; blurb?: string; groups: { root: string; desc: string; cmds: Cmd[] }[] }[] };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const known = new Set(reg.categories.flatMap((c) => c.groups.flatMap((g) => g.cmds.map((x) => x.name))));
// wrap real command names in <code>, trying "/root sub" before "/root"
const rich = (t: string) => esc(t).replace(/(^|[\s(])(\/[a-z][a-z-]*(?: [a-z][a-z-]*)?)/g, (m, pre: string, c: string) => {
  const two = c, one = c.split(' ')[0];
  if (known.has(two)) return `${pre}<code data-copy="${two}">${two}</code>`;
  if (known.has(one)) return `${pre}<code data-copy="${one}">${one}</code>${two.slice(one.length)}`;
  return m;
});
const who = new Map(reg.categories.flatMap((c) => c.groups.flatMap((g) => g.cmds.map((x) => [x.name, x.who ?? ''] as [string, string]))));
const byId = new Map(DOCS.map((d) => [d.id, d]));
const nav = DOC_GROUPS.map((g) => `<p class="grp">${esc(g.label)}</p>${g.ids.map((id) => `<a href="#${id}">${esc(byId.get(id)!.title)}</a>`).join('')}`).join('') + '<p class="grp">Reference</p><a href="#faq">FAQ</a><a href="#reference">Command reference</a>';
const groupOf = (id: string) => DOC_GROUPS.find((g) => g.ids.includes(id))?.label ?? '';
const guides = DOC_GROUPS.flatMap((g) => g.ids).map((id) => byId.get(id)!).map((d) => { const gc = guideCommands(d.steps, who);
  return `<section id="${d.id}" data-s><p class="eyebrow">${esc(groupOf(d.id))} · Guide ${DOCS.indexOf(d) + 1} of ${DOCS.length}</p><h2>${esc(d.title)}</h2><p class="lead">${esc(d.intro)}</p>${gc.summary ? `<p class="meta">${d.steps.length} steps · Access: ${esc(gc.summary)}</p>` : ''}<ol>${d.steps.map((s) => `<li>${rich(s)}</li>`).join('')}</ol>${gc.cmds.length ? `<details><summary>Commands in this guide (${gc.cmds.length})</summary><table>${gc.cmds.map((c) => `<tr><td><code data-copy="${esc(c.name)}">${esc(c.name)}</code></td><td>${esc(c.who)}</td></tr>`).join('')}</table></details>` : ''}</section>`; }).join('\n');
const faq = `<section id="faq" data-s><h2>FAQ</h2>${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>`;
const ref = `<section id="reference" data-s><h2>Command reference</h2><p class="lead">${reg.total} commands, generated from the bot’s own command registry.</p>${reg.categories.map((c) => `<details class="cat"><summary>${esc(c.label)} <span>${c.groups.reduce((n, g) => n + g.cmds.length, 0)}</span></summary>${c.groups.map((g) => `<h3>/${esc(g.root)}</h3><table>${g.cmds.map((x) => `<tr><td><code data-copy="${esc(x.name)}">${esc(x.name)}</code>${x.args ? ` <small>${esc(x.args)}</small>` : ''}</td><td>${esc(x.desc)}</td></tr>`).join('')}</table>`).join('')}</details>`).join('')}</section>`;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ECLIPSE Documentation</title>
<meta name="description" content="Setup guides, FAQ and the full command reference for the ECLIPSE Discord moderation and security bot.">
<link rel="icon" href="/favicon.svg">
<style>
:root{color-scheme:dark;--bg:#09090B;--card:#17171D;--line:#272333;--tx:#D4D4D8;--mu:#A1A1AA;--v:#8B5CF6;--l:#C4B5FD}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:5rem}
body{margin:0;background:radial-gradient(60rem 28rem at 50% -8rem,rgba(139,92,246,.22),transparent),var(--bg);color:var(--tx);font:16px/1.7 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
a{color:var(--l)}header{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:1rem;padding:.8rem 1.25rem;background:rgba(9,9,11,.85);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
header b{letter-spacing:.2em;color:#fff}header nav{margin-left:auto;display:flex;gap:1rem;font-size:.9rem}header nav a{text-decoration:none;color:var(--mu)}header nav a:hover{color:#fff}
#bar{position:fixed;left:0;top:0;height:2px;width:100%;transform:scaleX(0);transform-origin:left;background:linear-gradient(90deg,var(--v),#D946EF);z-index:9}
.wrap{display:grid;grid-template-columns:15rem minmax(0,1fr);gap:2.5rem;max-width:72rem;margin:0 auto;padding:2rem 1.25rem 5rem}
aside{position:sticky;top:5rem;align-self:start;max-height:calc(100vh - 6rem);overflow:auto}aside .grp{margin:1rem .75rem .3rem;font-size:.7rem;letter-spacing:.16em;text-transform:uppercase;color:#A78BFA;font-weight:600}.eyebrow{margin:0;font-size:.7rem;letter-spacing:.16em;text-transform:uppercase;color:#A78BFA;font-weight:600}.meta{margin:.2rem 0 0;font-size:.8rem;color:#71717A}aside a{display:block;padding:.35rem .75rem;border-radius:.5rem;color:var(--mu);text-decoration:none;font-size:.9rem}
aside a:hover{background:rgba(255,255,255,.05);color:#fff}aside a.on{background:rgba(139,92,246,.15);color:#fff}
h1{font-size:clamp(2rem,5vw,3rem);line-height:1.1;margin:.2em 0;color:#fff}h2{color:#fff;font-size:1.6rem;margin:0}h3{color:var(--l);font-family:ui-monospace,monospace;font-size:.95rem;margin:1.4rem 0 .4rem}
.lead{color:var(--mu)}section{margin:0 0 3rem}ol{list-style:none;counter-reset:s;padding:0;display:grid;gap:.7rem}
ol li{counter-increment:s;position:relative;padding:.9rem 1rem .9rem 3.2rem;border:1px solid var(--line);border-radius:.75rem;background:var(--card);transition:transform .25s,border-color .25s,box-shadow .25s;animation:in .5s both}
ol li:hover{transform:translateY(-2px);border-color:rgba(139,92,246,.5);box-shadow:0 8px 24px -12px rgba(139,92,246,.45)}
ol li:before{content:counter(s);position:absolute;left:.9rem;top:.95rem;width:1.5rem;height:1.5rem;display:grid;place-items:center;border-radius:50%;background:rgba(139,92,246,.2);color:var(--l);font-size:.75rem;font-weight:700}
code{font:.85em ui-monospace,monospace;color:var(--l);background:#111114;border:1px solid var(--line);border-radius:.4rem;padding:.1em .4em}code[data-copy]{cursor:pointer}code[data-copy]:hover{border-color:var(--v)}
details{border:1px solid var(--line);border-radius:.75rem;background:var(--card);padding:.8rem 1rem;margin:.6rem 0}summary{cursor:pointer;color:#fff;font-weight:600}summary span{color:var(--mu);font-weight:400;margin-left:.5rem}
table{width:100%;border-collapse:collapse;font-size:.9rem}td{padding:.35rem .5rem;border-top:1px solid var(--line);vertical-align:top}td:first-child{white-space:nowrap}small{color:var(--mu)}
#q{width:100%;padding:.75rem 1rem;border-radius:.75rem;border:1px solid var(--line);background:#111114;color:#fff;font:inherit;margin:1rem 0 2rem}#q:focus{outline:2px solid var(--v)}
#toast{position:fixed;bottom:1.2rem;left:50%;transform:translate(-50%,2rem);opacity:0;background:#111114;border:1px solid var(--v);padding:.5rem 1rem;border-radius:.6rem;transition:.3s}#toast.s{opacity:1;transform:translate(-50%,0)}
@keyframes in{from{opacity:0;transform:translateY(10px)}}
@media(max-width:860px){header nav a:nth-child(n+3){display:none}.wrap{grid-template-columns:minmax(0,1fr)}code{overflow-wrap:anywhere}td:first-child{white-space:normal}aside{position:static;display:flex;gap:.3rem;overflow-x:auto;max-height:none}aside a{white-space:nowrap}aside .grp{display:none}table,tbody,tr,td{display:block}td:first-child{border-top:1px solid var(--line);padding-bottom:0}td+td{border:0;padding-top:0;color:var(--mu)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
</style></head><body>
<div id="bar" aria-hidden="true"></div>
<header><b>ECLIPSE</b><nav aria-label="Site"><a href="/">Home</a><a href="/features">Features</a><a href="/commands">Commands</a><a href="/support">Support</a></nav></header>
<div class="wrap"><aside aria-label="Sections">${nav}</aside>
<main><h1>Documentation</h1><p class="lead">From invite to protected server. Click any command to copy it.</p>
<input id="q" type="search" placeholder="Filter guides and commands, e.g. backup, ticket, raid…" aria-label="Filter documentation">
${guides}
${faq}
${ref}
<p><small>Generated from the bot’s real guides and command registry. <a href="/docs">Open the interactive docs</a>.</small></p></main></div>
<div id="toast" role="status" aria-live="polite"></div>
<script>
const $=s=>[...document.querySelectorAll(s)],t=document.getElementById('toast');
document.addEventListener('click',e=>{const c=e.target.closest('code[data-copy]');if(!c)return;navigator.clipboard?.writeText(c.dataset.copy).then(()=>{t.textContent='Copied '+c.dataset.copy;t.classList.add('s');setTimeout(()=>t.classList.remove('s'),1400)}).catch(()=>{})});
document.getElementById('q').addEventListener('input',e=>{const n=e.target.value.trim().toLowerCase();$('section[data-s]').forEach(s=>{const hit=!n||s.textContent.toLowerCase().includes(n);s.hidden=!hit;if(n&&hit)s.querySelectorAll('details.cat').forEach(d=>d.open=d.textContent.toLowerCase().includes(n))})});
const links=$('aside a'),io=new IntersectionObserver(es=>{const x=es.find(e=>e.isIntersecting);if(x)links.forEach(a=>a.classList.toggle('on',a.hash==='#'+x.target.id))},{rootMargin:'-20% 0px -70% 0px'});$('section[data-s]').forEach(s=>io.observe(s));
const bar=document.getElementById('bar');addEventListener('scroll',()=>{const h=document.documentElement.scrollHeight-innerHeight;bar.style.transform='scaleX('+(h>0?Math.min(1,scrollY/h):0)+')'},{passive:true});
</script></body></html>
`;
writeFileSync(new URL('../public/docs.html', import.meta.url), html);
console.log('public/docs.html', (html.length / 1024).toFixed(0) + ' KB');
