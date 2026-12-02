// ECLIPSE custom emojis: uploaded as application emojis of the Eclipse app. An empty ID means not uploaded yet, so the unicode fallback is used.
// Names match what is on Discord (ec_<name>). Only add IDs here after checking them with the Discord API.
const E = (name: string, id: string, fallback: string) => (id ? `<:${name}:${id}>` : fallback);
const ID = {
  sword: '1577712485543190638', shield: '1577712484029300746', gavel: '1577712464911532273', lock: '1577712471609966632', info: '1577712467700752414',
  warning: '1577712488890503341', noEntry: '1577712480333861004', timeout: '1577712487434944582', kick: '1577712469504294972', ban: '1577712455361110180',
  approved: '1577712452060061867', denied: '1577712462873108652', mutedMic: '1577712477037142146', mutedSpeaker: '1577712478802939985', bot: '1577712457219309679',
  settings: '1577712481923760414', logs: '1577712473484689550', memberShield: '1577712475544092914', database: '1577712460444598432', archive: '1577712453913936003',
};
export const ECLIPSE_EMOJIS = {
  moderation: { sword: E('ec_sword', ID.sword, '⚔️'), gavel: E('ec_gavel', ID.gavel, '🔨'), ban: E('ec_ban', ID.ban, '🔨'), kick: E('ec_kick', ID.kick, '👢'),
    timeout: E('ec_timeout', ID.timeout, '⏳'), purge: '🧹' /* not designed yet */ },
  security: { shield: E('ec_shield', ID.shield, '🛡️'), lock: E('ec_lock', ID.lock, '🔒'), warning: E('ec_warning', ID.warning, '⚠️'), noEntry: E('ec_no_entry', ID.noEntry, '🚫'),
    bot: E('ec_bot', ID.bot, '🤖'), memberShield: E('ec_member_shield', ID.memberShield, '🛡️') },
  information: { info: E('ec_info', ID.info, 'ℹ️'), settings: E('ec_settings', ID.settings, '⚙️'), logs: E('ec_logs', ID.logs, '📋'), database: E('ec_database', ID.database, '🗄️'), archive: E('ec_archive', ID.archive, '🗃️') },
  community: { mutedMic: E('ec_muted_mic', ID.mutedMic, '🎙️'), mutedSpeaker: E('ec_muted_speaker', ID.mutedSpeaker, '🔇'), member: '👤' /* no member icon yet */, ticket: '🎫' /* not designed yet */, verified: E('ec_approved', ID.approved, '✅') },
  system: { check: E('ec_approved', ID.approved, '✅'), x: E('ec_denied', ID.denied, '❌'), warning: E('ec_warning', ID.warning, '⚠️'), timeout: E('ec_timeout', ID.timeout, '⏳'), eclipse: '🌒' /* crescent not uploaded yet */ },
} as const;

/** Swaps a leading status marker in plain-text replies (the ✅ ⛔ ⚠️ ⏳ that handlers already return) for the Eclipse icon. */
const STATUS: [RegExp, string][] = [[/^✅/u, ECLIPSE_EMOJIS.system.check], [/^⛔/u, ECLIPSE_EMOJIS.system.x], [/^⚠️/u, ECLIPSE_EMOJIS.system.warning], [/^⏳/u, ECLIPSE_EMOJIS.system.timeout]];
export const statusify = (text: string) => { for (const [re, rep] of STATUS) if (re.test(text)) return text.replace(re, rep); return text; };
