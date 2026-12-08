import type { ReactNode } from 'react';
import { PageHeader, Container } from './ui';
import { Link } from './router';

const UPDATED = '30 November 2026';
const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-[#272333] bg-[#17171D] p-6"><h2 className="font-display text-lg font-semibold text-white">{title}</h2><div className="mt-3 space-y-3 text-sm leading-relaxed text-[#A1A1AA]">{children}</div></section>
);
const Page = ({ title, children }: { title: string; children: ReactNode }) => (
  <><PageHeader eyebrow="Legal" title={title} text={`Last updated ${UPDATED}`} /><Container className="max-w-3xl space-y-4 py-12">{children}</Container></>
);

export function Terms() {
  return (
    <Page title="Terms of Service">
      <Section title="1. Acceptance"><p>By adding ECLIPSE ("the Bot") to a server or using its commands or website, you agree to these Terms and to the Discord Terms of Service and Community Guidelines. If you do not agree, remove the Bot and stop using it.</p></Section>
      <Section title="2. Who may use it"><p>You must be old enough to use Discord in your country (at least 13) and, to add the Bot to a server, hold the Manage Server permission there. Server owners are responsible for how the Bot is configured and used in their server.</p></Section>
      <Section title="3. Acceptable use"><p>You agree not to use the Bot to harass, threaten or discriminate against anyone, to break the law or Discord's rules, to spam or raid, to attempt to overload, reverse-engineer or exploit it, or to bypass its permission and rank checks. Moderation and security actions must be used in good faith.</p></Section>
      <Section title="4. Moderation and automated actions"><p>ECLIPSE can ban, kick, time out, quarantine, lock channels, delete messages and restore or recreate roles and channels. These actions run automatically according to settings chosen by your server's staff. You are responsible for those settings and for reviewing the actions taken. Automated detection can make mistakes, so keep appeals and manual review available to your members.</p></Section>
      <Section title="5. Your content and data"><p>You keep ownership of your content. You give the Bot permission to process it only as needed to provide its features. How data is handled is described in the <Link className="text-[#A78BFA] underline" to="/privacy">Privacy Policy</Link>.</p></Section>
      <Section title="6. Availability and changes"><p>The Bot is provided free of charge and may change, pause or stop at any time. Features can be added or removed, and downtime, data loss caused by third-party hosts, or delays in scheduled actions may occur. Keep your own backups of anything important.</p></Section>
      <Section title="7. Termination"><p>You can stop at any time by removing the Bot. We may block a server or user who breaks these Terms, abuses the Bot or puts its users at risk.</p></Section>
      <Section title="8. Disclaimer and liability"><p>The Bot is provided "as is" and "as available" with no warranty of any kind. To the fullest extent allowed by law, its operators are not liable for indirect or consequential loss, lost data, lost members, or damage resulting from automated actions or downtime.</p></Section>
      <Section title="9. Changes to these Terms"><p>We may update these Terms. Continued use after an update means you accept it. The date at the top shows the latest revision.</p></Section>
      <Section title="10. Contact"><p>Questions or reports: use the support server linked from the <Link className="text-[#A78BFA] underline" to="/support">Support page</Link>.</p></Section>
      <p className="text-xs text-[#71717A]">These terms are a general template for a hobby Discord bot and are not legal advice. Have them reviewed if you operate commercially.</p>
    </Page>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy Policy">
      <Section title="What we store"><ul className="list-disc space-y-1 pl-5">
        <li>Server settings: module toggles, prefix, thresholds, role and channel IDs you configure.</li>
        <li>Moderation records: case numbers, warnings, notes, jail and quarantine records, with the user ID, moderator ID, reason and time.</li>
        <li>Feature data: giveaway entries, ticket records and transcripts, appeals, verification progress, AFK status, backups of your roles and channels, and scheduled jobs.</li>
        <li>Audit entries for risky actions (who ran what, and when).</li></ul></Section>
      <Section title="What we do not store"><p>Message content is read in memory only to run AutoMod, AutoResponder, the anti-scam filter and prefix commands, and is then discarded. ECLIPSE does not keep a general message archive. Ticket transcripts and any logs you enable are saved or posted only where you configure them.</p></Section>
      <Section title="Why"><p>Data is used only to provide the features you turn on: protecting and moderating your server, running giveaways and tickets, and showing history to your staff.</p></Section>
      <Section title="Where it lives"><p>Data is stored by the Bot's host, in a database (such as Supabase) or a local file. It is not sold, rented or shared for advertising. It may be shared only where the law requires it.</p></Section>
      <Section title="How long we keep it"><p>Data is kept while the Bot is in your server. After the Bot is removed, a cleanup job deletes that server's data after about 14 days. Expired giveaways and old records are also pruned automatically.</p></Section>
      <Section title="Your choices"><ul className="list-disc space-y-1 pl-5"><li>Server staff can edit or clear most records with the Bot's commands (for example clearing warnings or cases).</li><li>To have your data removed, remove the Bot or ask in the support server and include your server or user ID.</li><li>Members can ask server staff what the Bot has recorded about them.</li></ul></Section>
      <Section title="Dashboard sign-in"><p>Signing in to the dashboard uses Discord OAuth2 with the identify scope only. A session cookie keeps you signed in; it is removed when you sign out.</p></Section>
      <Section title="Children"><p>ECLIPSE is for Discord users who meet Discord's minimum age. We do not knowingly collect data from children under 13.</p></Section>
      <Section title="Security"><p>Secrets are kept in the host's environment and never shown in commands or this website. No system is perfectly secure, so keep your own backups and review your staff list regularly.</p></Section>
      <Section title="Changes"><p>This policy may be updated. The date at the top shows the latest revision.</p></Section>
      <p className="text-xs text-[#71717A]">This is a general template for a hobby Discord bot and is not legal advice. Have it reviewed if you operate commercially.</p>
    </Page>
  );
}
