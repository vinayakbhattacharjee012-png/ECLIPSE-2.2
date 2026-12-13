// Smart Staff Application System: automated panels, intelligent question generation by account age, review workflows.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits as P, TextInputBuilder, TextInputStyle, type Guild } from 'discord.js';
import { audit } from '../../core/audit.ts';
import type { Deps, Handler, Module } from '../../core/types.ts';
import { COLOR, sig } from '../../ui/theme.ts';
import { editFor, panel } from '../../ui/componentsV2.ts';
import { eph } from '../util.ts';

export interface StaffAppCfg {
  channel: string;
  reviewChannel: string;
  role?: string;
}

export interface Application {
  id: string;
  gid: string;
  uid: string;
  tag: string;
  accountAgeDays: number;
  questionCount: number;
  answers: { question: string; answer: string }[];
  status: 'pending' | 'approved' | 'rejected';
  reviewer?: string;
  notes?: string;
  ts: number;
}

const QUESTION_BANK = [
  // Moderation Experience
  { cat: 'Moderation Experience', q: 'Have you previously moderated a Discord server?' },
  { cat: 'Moderation Experience', q: 'What moderation responsibilities have you handled?' },
  { cat: 'Moderation Experience', q: 'How would you handle repeated rule violations?' },
  { cat: 'Moderation Experience', q: 'How would you respond to someone abusing their permissions?' },
  // Situational Judgment
  { cat: 'Situational Judgment', q: 'Two members are arguing. What would you do?' },
  { cat: 'Situational Judgment', q: 'A popular member breaks the rules. Would you treat them differently?' },
  { cat: 'Situational Judgment', q: 'Someone falsely reports another member. How would you investigate?' },
  { cat: 'Situational Judgment', q: 'A moderator is abusing their authority. What would you do?' },
  // Availability
  { cat: 'Availability', q: 'How much time can you dedicate to moderation?' },
  { cat: 'Availability', q: 'What timezone are you in?' },
  { cat: 'Availability', q: 'When are you generally available?' },
  // Personal Qualities
  { cat: 'Personal Qualities', q: 'Why do you want to join our moderation team?' },
  { cat: 'Personal Qualities', q: 'What makes you suitable for this position?' },
  { cat: 'Personal Qualities', q: 'How would you maintain a friendly community?' },
];

export function getQuestionsForAccount(accountAgeDays: number) {
  // Newer accounts (< 90 days): 8 questions; Established (90-365): 10 questions; Older (> 365): 12 questions.
  const count = accountAgeDays < 90 ? 8 : accountAgeDays <= 365 ? 10 : 12;
  return QUESTION_BANK.slice(0, count);
}

const cfgOf = (s: Deps['store'], gid: string) => s.get<StaffAppCfg>('cfg:staffapp', gid);
const appKey = (gid: string, id: string) => `${gid}:${id}`;

/** Review card for one staff application (Components V2, Approve/Reject inside). */
export function appCard(app: Application, g: Pick<Guild, 'name'>) {
  const statusColor = app.status === 'approved' ? COLOR.success : app.status === 'rejected' ? COLOR.danger : COLOR.brand;
  const statusEmoji = app.status === 'approved' ? '✅ Approved' : app.status === 'rejected' ? '❌ Rejected' : '⏳ Pending Review';
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`staffapp:approve:${app.id}`).setLabel('Approve').setStyle(ButtonStyle.Success).setDisabled(app.status !== 'pending'),
    new ButtonBuilder().setCustomId(`staffapp:reject:${app.id}`).setLabel('Reject').setStyle(ButtonStyle.Danger).setDisabled(app.status !== 'pending'),
  );
  return panel({
    title: `📋 Staff Application #${app.id} — ${app.tag}`, badge: statusEmoji, accent: statusColor, dividers: true, controls: [row],
    body: [`• **Applicant** · <@${app.uid}> (\`${app.uid}\`)\n• **Account age** · ~${app.accountAgeDays} days\n• **Submitted** · <t:${Math.floor(app.ts / 1000)}:R>${app.reviewer ? `\n• **Reviewed by** · <@${app.reviewer}>` : ''}`,
      app.answers.slice(0, 8).map((ans, idx) => `**${idx + 1}. ${ans.question}**\n${ans.answer.slice(0, 400) || '—'}`).join('\n\n').slice(0, 3000) || '-# No answers.'],
    footer: sig(`Staff Applications · ${g.name}`.slice(0, 80)),
  });
}
const note = (tone: 'brand' | 'success', title: string, desc: string, foot: string) => panel({ title, accent: COLOR[tone], thumbnail: false, body: [desc], footer: sig(foot) });

export const H: Record<string, Handler> = {
  async 'staffapp.setup'(c) {
    const ch: any = c.a.channel, rev: any = c.a.review_channel;
    if (!ch?.isSendable?.() || !rev?.isSendable?.()) return 'Pick valid text channels for the application panel and review channel.';
    c.store.set('cfg:staffapp', c.guild.id, { channel: ch.id, reviewChannel: rev.id, role: c.a.role?.id } satisfies StaffAppCfg);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('staffapp:apply').setEmoji('📝').setLabel('Apply for Staff').setStyle(ButtonStyle.Primary));
    await ch.send(panel({ title: '📝 Staff Application Program', body: ['Want to join our moderation & support team? Click the button below to start your application.'], controls: [row], footer: sig('Staff Applications') })).catch(() => {});
    return `✅ Staff application panel posted in <#${ch.id}>. Reviews will go to <#${rev.id}>.`;
  },
  async 'staffapp.status'(c) {
    const entries = c.store.entries<Application>('staffapp', `${c.guild.id}:`);
    const pending = entries.filter(([, a]) => a.status === 'pending').length;
    const approved = entries.filter(([, a]) => a.status === 'approved').length;
    const rejected = entries.filter(([, a]) => a.status === 'rejected').length;
    return `📊 **Staff Applications Overview**\n> **Total:** ${entries.length}\n> **Pending:** ${pending}\n> **Approved:** ${approved}\n> **Rejected:** ${rejected}`;
  },
};

export const component: Module['component'] = async (i, d) => {
  const [, action, id] = i.customId.split(':');
  if (action === 'apply') {
    const cfg = cfgOf(d.store, i.guildId); if (!cfg) return void i.reply(eph('Staff applications are not set up on this server.'));
    // Check duplicate pending
    const existing = d.store.entries<Application>('staffapp', `${i.guildId}:`).find(([, a]) => a.uid === i.user.id && a.status === 'pending');
    if (existing) return void i.reply(eph('You already have a pending staff application. Please wait for review.'));

    const createdTimestamp = i.user.createdTimestamp || (Date.now() - 180 * 86400_000);
    const accountAgeDays = Math.max(1, Math.floor((Date.now() - createdTimestamp) / 86400_000));
    const questions = getQuestionsForAccount(accountAgeDays);

    await i.reply({ content: '✅ I have sent you a private DM to conduct your staff application interview. Please check your DMs!', flags: MessageFlags.Ephemeral });

    // Run DM interview asynchronously
    void (async () => {
      try {
        const dm = await i.user.createDM();
        await dm.send(note('brand', '📝 ECLIPSE Staff Interview', `Welcome to the staff interview for **${i.guild.name}**!\n\nBased on your account age (~${accountAgeDays} days), we have prepared **${questions.length} questions** for you.\n\nTake your time and answer each question clearly in this chat. Let's begin!`, 'Staff Application Interview'));

        const answers: { question: string; answer: string }[] = [];
        for (let idx = 0; idx < questions.length; idx++) {
          const q = questions[idx];
          const progress = `[${idx + 1}/${questions.length}]`;
          await dm.send(note('brand', `❓ Question ${progress} (${q.cat})`, `**${q.q}**\n\n-# Type your answer below in this chat. (Timeout: 10 minutes per question)`, 'Staff Application Interview'));
          const collected = await dm.awaitMessages({
            filter: (m: any) => m.author.id === i.user.id,
            max: 1,
            time: 600_000,
            errors: ['time'],
          }).catch(() => null);

          if (!collected || collected.size === 0) {
            await dm.send('⚠️ Interview timed out due to inactivity. Your application was not submitted. Feel free to restart anytime from the server.');
            return;
          }

          const responseMsg = collected.first();
          const answerText = responseMsg?.content?.trim() || 'No answer provided';
          answers.push({ question: q.q, answer: answerText });
        }

        const appId = Math.random().toString(36).slice(2, 8).toUpperCase();
        const app: Application = {
          id: appId,
          gid: i.guildId,
          uid: i.user.id,
          tag: i.user.tag,
          accountAgeDays,
          questionCount: questions.length,
          answers,
          status: 'pending',
          ts: Date.now(),
        };
        d.store.set('staffapp', appKey(i.guildId, appId), app);

        const revCh: any = i.guild.channels.cache.get(cfg.reviewChannel);
        if (revCh?.isSendable?.()) {
          await revCh.send(appCard(app, i.guild)).catch(() => {});
        }

        audit(d.store, d.client as any, { guildId: i.guildId, userId: i.user.id, feature: 'staffapp.submit', phase: 'ok', detail: `#${appId}` });
        await dm.send(note('success', '🎉 Interview Completed & Submitted!', `Your staff application (**#${appId}**) has been recorded and sent to the review team for **${i.guild.name}**.\n\nWe will notify you here in DMs once a decision is made.`, 'Staff Applications'));
      } catch (err) {
        console.error('[staffapp dm interview]', err);
        await i.user.send('⚠️ Unable to complete your DM interview. Please ensure your DMs are open and try again.').catch(() => {});
      }
    })();
    return;
  }
  if (action === 'approve' || action === 'reject') {
    if (!i.member?.permissions?.has(P.ManageGuild)) return void i.reply(eph('Only administrators can review staff applications.'));
    const app = d.store.get<Application>('staffapp', appKey(i.guildId, id));
    if (!app) return void i.reply(eph('Application not found.'));
    app.status = action === 'approve' ? 'approved' : 'rejected';
    app.reviewer = i.user.id;
    d.store.set('staffapp', appKey(i.guildId, id), app);

    await i.update(editFor(i.message, appCard(app, i.guild))).catch(() => {});
    audit(d.store, d.client as any, { guildId: i.guildId, userId: i.user.id, feature: `staffapp.${action}`, phase: 'ok', detail: `#${app.id}` });
    
    // Notify applicant
    await (await i.client.users.fetch(app.uid).catch(() => null))?.send(`Your staff application **#${app.id}** in **${i.guild.name}** was **${app.status.toUpperCase()}**.`);
  }
};
