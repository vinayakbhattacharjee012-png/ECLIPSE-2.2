import { Compass, Flag, Rocket } from 'lucide-react';
import { api } from './api';
import { CHANGELOG } from './changelog';
import { Link } from './router';
import { btnGhost, Container, cx, Reveal, SectionHead, useAsync, useCommands } from './ui';

interface RM { id: string; title: string; body: string; status: string }
// Directions, not dated promises. Dated, specific plans live on the public roadmap below, managed by the operator.
const AIMS: [string, string][] = [
  ['Protection you can trust', 'Keep anti-nuke, anti-raid and auto moderation fast, safe by default and easy to tune.'],
  ['Simpler setup', 'Fewer steps between inviting the bot and having a protected, well-organised server.'],
  ['More control on the web', 'Manage more of ECLIPSE from the dashboard, not only from Discord commands.'],
  ['Open and honest', 'A public roadmap, live status and plain-language policies, with no invented numbers.'],
  ['Shaped by you', 'Feature requests and votes from the community decide what gets built next.'],
];
const dot = 'absolute -left-[2.15rem] top-5 grid h-4 w-4 place-items-center rounded-full border-2 border-[#8B5CF6] bg-[#09090B]';
const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Journey so far (real commit-based changelog), today (real registry counts), and where ECLIPSE is heading (live public roadmap + aims). */
export function Journey() {
  const { data: cmds } = useCommands(), road = useAsync((s) => api<{ roadmap: RM[] }>('/api/public/community', { signal: s, retries: 1 }), []);
  const next = (road.data?.roadmap ?? []).filter((r) => r.status !== 'released').slice(0, 4), past = [...CHANGELOG].reverse();
  return (
    <section className="py-20" aria-labelledby="journey-h"><Container>
      <SectionHead eyebrow="Our journey" title="Where we’ve been and where we’re going" text="Every milestone below comes from real project history. What’s next comes from the public roadmap." />
      <ol className="relative mx-auto max-w-3xl border-l border-[#8B5CF6]/30 pl-8" id="journey-h">
        <div aria-hidden className="pointer-events-none absolute -left-px top-0 h-full w-px bg-gradient-to-b from-[#8B5CF6]/0 via-[#8B5CF6] to-[#D946EF]/0" />
        {past.map((e, i) => (
          <li key={e.date} className="relative pb-8"><Reveal delay={i * 60}>
            <span aria-hidden className={dot}><span className="h-1.5 w-1.5 rounded-full bg-[#8B5CF6]" /></span>
            <div className="rounded-2xl border border-[#272333] bg-[#17171D] p-5 transition-colors hover:border-[#8B5CF6]/50">
              <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#A78BFA]">{fmt(e.date)}</p>
              <h3 className="mt-1 font-display text-lg font-semibold text-white">{e.title}</h3>
              <ul className="mt-2 space-y-1 text-sm text-[#A1A1AA]">{e.items.slice(0, 2).map((t) => <li key={t}>{t}</li>)}</ul>
            </div></Reveal></li>
        ))}
        <li className="relative pb-8"><Reveal>
          <span aria-hidden className={cx(dot, 'border-[#D946EF]')}><span className="h-1.5 w-1.5 animate-ping rounded-full bg-[#D946EF]" /></span>
          <div className="rounded-2xl border border-[#D946EF]/40 bg-gradient-to-br from-[#8B5CF6]/15 to-transparent p-5">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.16em] text-[#E879F9]"><Flag size={13} aria-hidden /> Today</p>
            <h3 className="mt-1 font-display text-lg font-semibold text-white">{cmds ? `${cmds.total} commands across ${cmds.categories.length} feature areas` : 'ECLIPSE today'}</h3>
            <p className="mt-2 text-sm text-[#A1A1AA]">Moderation, security, tickets, leveling, giveaways, logging and a web dashboard, all in one bot.</p>
          </div></Reveal></li>
        <li className="relative pb-8"><Reveal>
          <span aria-hidden className={dot}><Rocket size={9} className="text-[#A78BFA]" /></span>
          <h3 className="mb-3 font-display text-lg font-semibold text-white">Coming up</h3>
          {road.loading ? <p className="text-sm text-[#71717A]">Loading roadmap…</p>
            : next.length ? <ul className="space-y-3">{next.map((r) => <li key={r.id} className="rounded-2xl border border-dashed border-[#8B5CF6]/40 bg-[#17171D] p-4"><p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#A78BFA]">{r.status}</p><p className="mt-1 text-sm font-medium text-white">{r.title}</p>{r.body && <p className="mt-1 text-sm text-[#A1A1AA]">{r.body}</p>}</li>)}</ul>
            : <p className="rounded-2xl border border-dashed border-[#272333] p-4 text-sm text-[#A1A1AA]">Nothing is scheduled right now. Suggest or vote on ideas in the <Link to="/community" className="text-[#A78BFA] underline">community hub</Link>.</p>}
        </Reveal></li>
        <li className="relative"><Reveal>
          <span aria-hidden className={dot}><Compass size={9} className="text-[#A78BFA]" /></span>
          <h3 className="mb-3 font-display text-lg font-semibold text-white">Our aims</h3>
          <ul className="grid gap-3 sm:grid-cols-2">{AIMS.map(([t, d]) => <li key={t} className="rounded-2xl border border-[#272333] bg-[#17171D] p-4 transition-colors hover:border-[#8B5CF6]/50"><p className="text-sm font-semibold text-white">{t}</p><p className="mt-1 text-sm leading-relaxed text-[#A1A1AA]">{d}</p></li>)}</ul>
          <p className="mt-3 text-xs text-[#71717A]">These are directions, not dated promises.</p>
        </Reveal></li>
      </ol>
      <div className="mt-6 text-center"><Link to="/changelog" className={btnGhost}>Full changelog</Link> <Link to="/community" className={btnGhost}>Public roadmap</Link></div>
    </Container></section>
  );
}
