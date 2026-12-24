import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Dashboard } from './Dashboard';
import { EIcon } from './components/EIcon';

interface Cmd { name: string; desc: string; args: string; who: string }
interface Group { root: string; desc: string; cmds: Cmd[] }
interface Category { id: string; label: string; emoji: string; blurb: string; groups: Group[] }
interface Overview { total: number; categories: Category[] }

export const PUBLIC_ROUTES = ['#/commands', '#/terms', '#/privacy', '#/features', '#/dashboard', '#/walkthrough'] as const;
const NAV: [string, string][] = [['#/features', 'Features'], ['#/walkthrough', 'Walkthrough'], ['#/dashboard', 'Dashboard'], ['#/commands', 'Commands'], ['#/terms', 'Terms'], ['#/privacy', 'Privacy']];
const UPDATED = '30 November 2026';

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-xl p-6">
    <h2 className="text-lg font-semibold text-slate-100">{title}</h2>
    <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-300">{children}</div>
  </section>
);

function Commands() {
  const [data, setData] = useState<Overview | null>(null), [q, setQ] = useState(''), [cat, setCat] = useState('all'), [err, setErr] = useState(false);
  useEffect(() => { fetch('/api/bot/commands').then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : Promise.reject())).catch(() => fetch('/commands.json').then((r) => r.json())).then(setData).catch(() => setErr(true)); }, []);
  const shown = useMemo(() => {
    if (!data) return [];
    const n = q.trim().toLowerCase();
    return data.categories.filter((c) => cat === 'all' || c.id === cat).map((c) => ({
      ...c, groups: c.groups.map((g) => ({ ...g, cmds: g.cmds.filter((x) => !n || `${x.name} ${x.desc} ${g.desc}`.toLowerCase().includes(n)) })).filter((g) => g.cmds.length),
    })).filter((c) => c.groups.length);
  }, [data, q, cat]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-100">Commands</h1>
        <p className="mt-2 text-sm text-slate-400">{data ? `${data.total} commands` : 'Loading'} · every command works as a slash command and with your server's prefix (default <code className="font-mono">e.</code>).</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search commands, e.g. ban, ticket, backup…" aria-label="Search commands"
          className="w-full rounded-xl border border-white/[0.08] bg-black/30 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-violet-500" />
      </div>
      <div className="flex flex-wrap gap-2">
        {[{ id: 'all', label: 'All', emoji: '📖' }, ...(data?.categories ?? [])].map((c) => (
          <button key={c.id} onClick={() => setCat(c.id)} className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${cat === c.id ? 'border-violet-400 bg-violet-500 text-white' : 'border-white/[0.08] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'}`}>{c.emoji} {c.label}</button>
        ))}
      </div>
      {err && <p className="text-sm text-red-400">Could not load the command list. Try again in a moment.</p>}
      {shown.map((c) => (
        <section key={c.id} className="space-y-3">
          <h2 className="text-xl font-semibold text-slate-100">{c.emoji} {c.label} <span className="ml-1 text-sm font-normal text-slate-400">{c.blurb}</span></h2>
          {c.groups.map((g) => (
            <details key={g.root} className="group rounded-xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-xl open:bg-white/[0.06]" open={!!q.trim()}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span><span className="font-mono text-sm font-semibold text-violet-300">/{g.root}</span> <span className="text-sm text-slate-400">{g.desc}</span></span>
                <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-slate-400">{g.cmds.length}</span>
              </summary>
              <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {g.cmds.map((x) => (
                  <li key={x.name} className="px-4 py-2.5 text-sm">
                    <div className="flex flex-wrap items-baseline gap-x-2"><code className="font-mono text-slate-100">{x.name}</code>{x.args && <code className="font-mono text-xs text-slate-500">{x.args}</code>}
                      <span className="ml-auto rounded-full border border-white/[0.08] px-2 py-0.5 text-[11px] text-slate-400">{x.who}</span></div>
                    <p className="mt-0.5 text-slate-400">{x.desc}</p>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </section>
      ))}
      {data && !shown.length && <p className="text-sm text-slate-400">No commands match "{q}".</p>}
    </div>
  );
}

function Features() {
  const items: [ReactNode, string, string][] = [
    [<EIcon key="s" n="shield" />, 'Anti-Nuke & Anti-Raid', 'Detects mass channel, role, webhook, kick and ban activity, punishes the attacker instantly and can restore your server from the latest backup.'],
    ['🤖', 'AutoMod', 'Spam, duplicate, mention, invite, link, caps, emoji and word filters with strikes that escalate to timeout, kick and ban.'],
    [<EIcon key="a" n="approved" />, 'Verification & Join Gate', 'Captcha or button verification, account-age gate, unverified role, auto-kick and a verification log.'],
    [<EIcon key="b" n="ban" />, 'Moderation & Cases', 'Ban, kick, timeout, warnings with points, jail, notes, mass ban, purge variants and a full case history.'],
    ['🎫', 'Tickets', 'Ticket panels with topics, claiming, priorities and HTML transcripts.'],
    ['🎁', 'Giveaways', 'Giveaways with role, level and account-age requirements, bonus entries, auto-draw and rerolls.'],
    ['🔔', 'AutoResponder', 'Keyword auto-replies with placeholders, sticky messages and auto-slowmode.'],
    ['💾', 'Backups', 'Snapshot your roles and channels, download them as a file and restore anything that goes missing.'],
    [<EIcon key="g" n="gavel" />, 'Appeals', 'Members appeal bans, timeouts, warns and jail with an approve / deny review flow.'],
    ['🔑', 'Command Access', 'Give a role or person exclusive power over a command group without handing out Discord permissions.'],
  ];
  const faq: [string, string][] = [
    ['How do I add Eclipse?', 'Use the invite link from the bot\'s /help page, grant the permissions it asks for, and place its role above the roles it should manage.'],
    ['What prefix does it use?', 'The default is e. and you can change it with /prefix set. Every command also works as a slash command.'],
    ['Does it store my messages?', 'No. Messages are read in memory to run AutoMod, AutoResponder and prefix commands, then discarded. See the Privacy page for the exact list of what is stored.'],
    ['How do I remove my data?', 'Remove the bot from your server and its data is deleted automatically after 14 days, or ask in the support server for immediate removal.'],
  ];
  return (
    <div className="space-y-6">
      <div><h1 className="text-3xl font-bold tracking-tight text-slate-100">Everything your server needs</h1><p className="mt-2 text-sm text-slate-400">Security, moderation, verification, tickets and community tools in one modular bot.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map(([e, t, d]) => <div key={t} className="rounded-xl border border-white/[0.08] bg-white/[0.04] backdrop-blur-xl p-4"><div className="font-semibold text-slate-100">{e} {t}</div><p className="mt-1 text-sm text-slate-400">{d}</p></div>)}
      </div>
      <h2 className="pt-2 text-xl font-semibold text-slate-100">FAQ</h2>
      <div className="space-y-2">{faq.map(([q, a]) => <details key={q} className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 py-3 text-sm"><summary className="cursor-pointer font-medium text-slate-100">{q}</summary><p className="mt-2 text-slate-400">{a}</p></details>)}</div>
    </div>
  );
}


function Walkthrough() {
  return (
    <div className="space-y-7">
      <section className="relative overflow-hidden rounded-3xl border border-violet-400/20 bg-gradient-to-br from-violet-950/70 via-[#111322] to-[#090B14] p-6 sm:p-9">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="relative">
          <span className="inline-flex items-center gap-2 rounded-full border border-violet-300/20 bg-violet-400/10 px-3 py-1 text-xs font-semibold tracking-wide text-violet-200">ECLIPSE · OFFICIAL SHOWCASE</span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">See ECLIPSE in action.</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">Explore the ECLIPSE experience in this video walkthrough, from server protection and moderation to tickets and member verification.</p>
        </div>
      </section>

      <section aria-label="ECLIPSE video walkthrough" className="overflow-hidden rounded-2xl border border-violet-400/20 bg-[#0B0D17] shadow-[0_20px_80px_rgba(91,33,182,0.16)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3 sm:px-5">
          <div>
            <p className="text-sm font-semibold text-slate-100">ECLIPSE — Product walkthrough</p>
            <p className="mt-0.5 text-xs text-slate-500">Video hosted on YouTube</p>
          </div>
          <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">Now playing on demand</span>
        </div>
        <div className="aspect-video w-full bg-black">
          <iframe
            className="h-full w-full"
            src="https://www.youtube-nocookie.com/embed/XMLfdAw5sgk?rel=0"
            title="ECLIPSE official video walkthrough"
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
        <div className="flex flex-col gap-3 border-t border-white/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs leading-5 text-slate-400">For the full viewing experience, open the video directly on YouTube.</p>
          <a
            href="https://youtu.be/XMLfdAw5sgk"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-violet-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-300 focus:ring-offset-2 focus:ring-offset-[#0B0D17]"
          >
            Watch on YouTube <span aria-hidden="true" className="ml-2">↗</span>
          </a>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {[
          ['01', 'Protect', 'See the Anti-Nuke and server-safety experience.'],
          ['02', 'Moderate', 'Explore the tools designed to help staff manage a community.'],
          ['03', 'Support', 'Take a look at the ticket workflow for member assistance.'],
          ['04', 'Verify', 'See how the verification experience helps organize new joins.'],
        ].map(([number, title, description]) => (
          <div key={number} className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4">
            <span className="font-mono text-xs font-semibold text-violet-300">{number} / ECLIPSE</span>
            <h2 className="mt-2 text-base font-semibold text-slate-100">{title}</h2>
            <p className="mt-1 text-sm leading-5 text-slate-400">{description}</p>
          </div>
        ))}
      </section>
      <div className="flex flex-wrap gap-3">
        <a href="#/features" className="rounded-xl border border-white/[0.12] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.06]">Explore features</a>
        <a href="#/commands" className="rounded-xl border border-white/[0.12] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/[0.06]">Browse commands</a>
      </div>
    </div>
  );
}

function Terms() {
  return (
    <div className="space-y-4">
      <div><h1 className="text-3xl font-bold tracking-tight text-slate-100">Terms of Service</h1><p className="mt-2 text-sm text-slate-400">Last updated {UPDATED}</p></div>
      <Section title="1. Acceptance"><p>By adding Eclipse ("the Bot") to a server or using its commands or website, you agree to these Terms and to the Discord Terms of Service and Community Guidelines. If you do not agree, remove the Bot and stop using it.</p></Section>
      <Section title="2. Who may use it"><p>You must be old enough to use Discord in your country (at least 13) and, to add the Bot to a server, hold the Manage Server permission there. Server owners are responsible for how the Bot is configured and used in their server.</p></Section>
      <Section title="3. Acceptable use"><p>You agree not to use the Bot to harass, threaten or discriminate against anyone, to break the law or Discord's rules, to spam or raid, to attempt to overload, reverse-engineer or exploit it, or to bypass its permission and rank checks. Moderation and security actions must be used in good faith.</p></Section>
      <Section title="4. Moderation and automated actions"><p>Eclipse can ban, kick, time out, quarantine, lock channels, delete messages and restore or recreate roles and channels. These actions run automatically according to settings chosen by your server's staff. You are responsible for those settings and for reviewing the actions taken. Automated detection can make mistakes, so keep appeals and manual review available to your members.</p></Section>
      <Section title="5. Your content and data"><p>You keep ownership of your content. You give the Bot permission to process it only as needed to provide its features. How data is handled is described in the <a className="text-violet-300 underline" href="#/privacy">Privacy Policy</a>.</p></Section>
      <Section title="6. Availability and changes"><p>The Bot is provided free of charge and may change, pause or stop at any time. Features can be added or removed, and downtime, data loss caused by third-party hosts, or delays in scheduled actions may occur. Keep your own backups of anything important.</p></Section>
      <Section title="7. Termination"><p>You can stop at any time by removing the Bot. We may block a server or user who breaks these Terms, abuses the Bot or puts its users at risk.</p></Section>
      <Section title="8. Disclaimer and liability"><p>The Bot is provided "as is" and "as available" with no warranty of any kind. To the fullest extent allowed by law, its operators are not liable for indirect or consequential loss, lost data, lost members, or damage resulting from automated actions or downtime.</p></Section>
      <Section title="9. Changes to these Terms"><p>We may update these Terms. Continued use after an update means you accept it. The date at the top shows the latest revision.</p></Section>
      <Section title="10. Contact"><ul className="list-disc space-y-1 pl-5"><li>Data deletion and privacy requests: join our support server, https://discord.gg/GeRXvUnJKe, and include your server ID or user ID.</li><li>Email: vini.official.netops@gmail.com</li><li>Operator Discord user ID: 1447826721716965459</li><li>Other questions or reports: the same support server, linked from the Bot's /help command.</li></ul></Section>
      <p className="text-xs text-slate-500">These terms are a general template for a hobby Discord bot and are not legal advice. Have them reviewed if you operate commercially.</p>
    </div>
  );
}

function Privacy() {
  return (
    <div className="space-y-4">
      <div><h1 className="text-3xl font-bold tracking-tight text-slate-100">Privacy Policy</h1><p className="mt-2 text-sm text-slate-400">Last updated {UPDATED}</p></div>
      <Section title="What we store">
        <ul className="list-disc space-y-1 pl-5">
          <li>Server settings: module toggles, prefix, thresholds, role and channel IDs you configure.</li>
          <li>Moderation records: case numbers, warnings, notes, jail and quarantine records, with the user ID, moderator ID, reason and time.</li>
          <li>Feature data: giveaway entries, ticket records and transcripts, appeals, verification progress, AFK status, backups of your roles and channels, and scheduled jobs.</li>
          <li>Audit entries for risky actions (who ran what, and when).</li>
        </ul>
      </Section>
      <Section title="What we do not store"><p>Message content is read in memory only to run AutoMod, AutoResponder, the anti-scam filter and prefix commands, and is then discarded. Eclipse does not keep a general message archive. Ticket transcripts and any logs you enable are saved or posted only where you configure them.</p></Section>
      <Section title="Why"><p>Data is used only to provide the features you turn on: protecting and moderating your server, running giveaways and tickets, and showing history to your staff.</p></Section>
      <Section title="Where it lives"><p>Data is stored by the Bot's host, in a database (such as Supabase) or a local file. It is not sold, rented or shared for advertising. It may be shared only where the law requires it.</p></Section>
      <Section title="How long we keep it"><p>Data is kept while the Bot is in your server. After the Bot is removed, a cleanup job deletes that server's data after about 14 days. Expired giveaways and old records are also pruned automatically.</p></Section>
      <Section title="Your choices"><ul className="list-disc space-y-1 pl-5"><li>Server staff can edit or clear most records with the Bot's commands (for example clearing warnings or cases).</li><li>To have your data removed, remove the Bot or ask in the support server and include your server or user ID.</li><li>Members can ask server staff what the Bot has recorded about them.</li></ul></Section>
      <Section title="Children"><p>Eclipse is for Discord users who meet Discord's minimum age. We do not knowingly collect data from children under 13.</p></Section>
      <Section title="Security"><p>Secrets are kept in the host's environment and never shown in commands or this website. No system is perfectly secure, so keep your own backups and review your staff list regularly.</p></Section>
      <Section title="Changes"><p>This policy may be updated. The date at the top shows the latest revision.</p></Section>
      <p className="text-xs text-slate-500">This is a general template for a hobby Discord bot and is not legal advice. Have it reviewed if you operate commercially.</p>
    </div>
  );
}

export function PublicSite({ route }: { route: string }) {
  useEffect(() => { document.title = `Eclipse · ${NAV.find(([h]) => h === route)?.[1] ?? 'Eclipse'}`; window.scrollTo(0, 0); }, [route]);
  return (
    <div className="min-h-screen text-slate-100">
      <header className="sticky top-0 z-10 border-b border-white/[0.08] /80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-3">
          <a href="#/features" className="font-bold tracking-tight text-slate-100">Eclipse</a>
          <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Site">
            {NAV.map(([h, l]) => <a key={h} href={h} aria-current={route === h ? 'page' : undefined} className={`rounded-lg px-3 py-1.5 transition-colors ${route === h ? 'bg-violet-500 text-white' : 'text-slate-400 hover:bg-white/[0.06] hover:text-slate-100'}`}>{l}</a>)}
            <a href="#/" className="rounded-lg border border-white/[0.08] px-3 py-1.5 text-slate-300 hover:bg-white/[0.06]">Console</a>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-6 py-10">{route === '#/dashboard' ? <Dashboard /> : route === '#/commands' ? <Commands /> : route === '#/walkthrough' ? <Walkthrough /> : route === '#/terms' ? <Terms /> : route === '#/privacy' ? <Privacy /> : <Features />}</main>
      <footer className="border-t border-white/[0.08] px-6 py-6 text-center text-xs text-slate-500">Eclipse · <a className="underline" href="#/terms">Terms</a> · <a className="underline" href="#/privacy">Privacy</a> · Not affiliated with Discord Inc.</footer>
    </div>
  );
}
