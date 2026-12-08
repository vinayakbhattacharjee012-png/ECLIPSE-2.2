/**
 * ECLIPSE legal text. This file is the single source for /terms and /privacy: edit the wording here.
 * Inline links: [[support]] → Support page, [[terms]] → Terms, [[privacy]] → Privacy Policy.
 * A string is a paragraph; { list: [...] } is a bulleted list.
 */
export const LEGAL_UPDATED = '8 December 2026';
export const LEGAL_EFFECTIVE = '8 December 2026';
/** Set to an email address to show it in the Contact sections. Left empty, contact goes through the support server. */
export const LEGAL_CONTACT_EMAIL = 'vini.offical.netops@gmail.com';

export type Block = string | { list: string[] };
export interface LegalSection { id: string; title: string; body: Block[] }

const CONTACT_LINE = LEGAL_CONTACT_EMAIL
  ? `Email ${LEGAL_CONTACT_EMAIL}, or use the support server linked on the [[support]].`
  : 'Use the support server linked on the [[support]].';

export const TERMS_INTRO = 'The rules for inviting, configuring and using ECLIPSE and this website.';
export const TERMS: LegalSection[] = [
  { id: 'acceptance', title: 'Acceptance of terms', body: [
    'Welcome to ECLIPSE.',
    'By inviting, accessing, configuring or using ECLIPSE, you agree to these Terms of Service.',
    'If you do not agree with these terms, stop using the service.',
  ] },
  { id: 'service', title: 'Service description', body: [
    'ECLIPSE provides Discord server management and community protection, including:',
    { list: ['Moderation and staff management.', 'Advanced AutoMod.', 'Anti-Nuke and Anti-Raid protection.', 'Security monitoring and alerts.', 'Verification and onboarding.', 'Leveling and virtual economy systems.', 'Ticket management.', 'Giveaways, polls and community utilities.', 'Dashboard-based server configuration.', 'AI-powered functionality where the operator has enabled it.'] },
    'Features may change, be improved, or become temporarily unavailable.',
  ] },
  { id: 'acceptable-use', title: 'Acceptable use', body: [
    'Users and server administrators agree not to:',
    { list: ['Exploit or intentionally abuse bot functionality.', 'Attempt unauthorised access to ECLIPSE infrastructure.', 'Interfere with platform operations.', 'Abuse commands or automated systems.', 'Use the service to facilitate harassment or malicious activity.', 'Attempt to bypass security restrictions.', 'Abuse dashboard permissions or administrative functionality.'] },
  ] },
  { id: 'administrators', title: 'Server administrator responsibilities', body: [
    'Server owners and authorised administrators are responsible for:',
    { list: ['Configuring permissions correctly.', 'Assigning appropriate staff roles.', 'Reviewing moderation settings.', 'Maintaining secure administrative access.', 'Using the bot in accordance with Discord’s policies.', 'Ensuring that server activities comply with applicable laws.'] },
    'ECLIPSE cannot guarantee that every server configuration is correct or that every threat will be detected.',
  ] },
  { id: 'security-moderation', title: 'Security and moderation', body: [
    'ECLIPSE provides security and moderation tools designed to help protect Discord communities. These may include automated threat detection, anti-raid measures, anti-nuke protection, spam prevention and moderation enforcement.',
    'However:',
    { list: ['Detection systems may produce false positives.', 'Some malicious activity may go undetected.', 'Automated responses depend on server configuration.', 'ECLIPSE cannot guarantee complete protection against every attack or security incident.'] },
    'Server administrators remain responsible for reviewing important moderation and security decisions.',
  ] },
  { id: 'availability', title: 'Availability and reliability', body: [
    'We aim to keep the services stable and reliable, but we do not guarantee uninterrupted availability.',
    'Temporary interruptions may occur because of infrastructure maintenance, Discord API changes or outages, database or hosting issues, unexpected technical failures, or security-related maintenance.',
    'We may modify or temporarily suspend functionality when necessary.',
  ] },
  { id: 'data-backups', title: 'Data and backups', body: [
    'ECLIPSE may keep operational records, server configurations, moderation information and backups. Do not assume that information is permanently recoverable. We are not responsible for data loss caused by circumstances outside our reasonable control.',
  ] },
  { id: 'ai', title: 'AI-powered features', body: [
    'Some ECLIPSE features may use artificial intelligence to assist with moderation, automation or other functions. AI-generated results can occasionally be inaccurate. Review important decisions rather than relying only on automated output.',
  ] },
  { id: 'ip', title: 'Intellectual property', body: [
    'ECLIPSE branding, original interface designs, software and related materials belong to their respective owners. Do not reproduce, redistribute or commercially exploit protected ECLIPSE materials without authorisation.',
  ] },
  { id: 'termination', title: 'Suspension and termination', body: [
    'We may restrict or stop access to ECLIPSE where necessary to protect the platform, investigate abuse, address security concerns or comply with applicable law.',
    'Server administrators may remove ECLIPSE from their Discord servers at any time.',
  ] },
  { id: 'third-parties', title: 'Third-party platforms', body: [
    'ECLIPSE runs on Discord and depends on external infrastructure providers. Discord and other third-party services operate independently and are governed by their own terms and policies.',
    'ECLIPSE is not affiliated with or officially endorsed by Discord.',
  ] },
  { id: 'liability', title: 'Limitation of liability', body: [
    'To the extent permitted by applicable law, ECLIPSE is not responsible for indirect or consequential losses arising from service interruptions, inaccurate automated moderation, unauthorised server configurations or third-party service failures.',
    'Nothing in these terms excludes liability that cannot legally be excluded.',
  ] },
  { id: 'changes', title: 'Changes to these terms', body: [
    'We may revise these Terms as ECLIPSE evolves. Updated terms are published on this website. Continued use after an update takes effect means you accept it, where the law allows.',
  ] },
  { id: 'governing-law', title: 'Governing law', body: [
    'These terms are subject to applicable laws and regulations. The governing jurisdiction and dispute-resolution arrangements will be specified by the service operator.',
  ] },
  { id: 'contact', title: 'Contact', body: [
    'Service: ECLIPSE Discord Bot.',
    CONTACT_LINE,
    'Never send your bot token or any password.',
  ] },
];

export const PRIVACY_INTRO = 'What ECLIPSE processes, why, where it is kept, and how to ask for changes.';
export const PRIVACY: LegalSection[] = [
  { id: 'introduction', title: 'Introduction', body: [
    'ECLIPSE (“we”, “our” or “the Bot”) is a Discord community management, moderation and security platform for server owners.',
    'We respect your privacy and handle information responsibly, transparently and securely. This policy explains what ECLIPSE processes, how it is used and stored, and how you can exercise your privacy rights.',
  ] },
  { id: 'collect', title: 'Information we process', body: [
    'Depending on which features a Discord server turns on, ECLIPSE may process:',
    { list: ['Discord user IDs, server IDs, channel IDs.', 'Usernames and server display names.', 'Role and permission information.', 'Ban, kick, timeout and warning records.', 'Moderation cases, staff actions and automated moderation events.', 'Security alerts and anti-raid activity.', 'Leveling and XP progress, virtual currency and reward balances.', 'Giveaway and poll participation, verification status, ticket and application records.', 'Bot configuration and preferences, command interaction records, system logs and error information.', 'Dashboard-related information.'] },
    'Message content is processed only where an enabled feature needs it, such as AutoMod, moderation logging or other message-based functions.',
  ] },
  { id: 'website', title: 'Website, cookies and local storage', body: [
    'The public website does not use advertising or analytics trackers. The only cookie we set is the dashboard sign-in cookie (dash_sid), which is HttpOnly, SameSite=Lax and lasts up to seven days. Signing out removes it.',
    'Your browser keeps preferences you choose on this website (such as theme, density and motion settings), recent searches, read notifications and recently opened dashboard items in local storage. This stays on your device and is not sent to us. You can clear it in your browser at any time.',
    'Dashboard sign-in uses Discord OAuth2 with the identify scope only: we receive your Discord user ID, username and avatar.',
  ] },
  { id: 'use', title: 'How we use information', body: [
    'Information is processed to:',
    { list: ['Provide moderation and community management.', 'Detect spam, raids and suspicious activity.', 'Protect Discord servers against malicious actions.', 'Run leveling, rewards and economy systems.', 'Manage tickets, verification and applications.', 'Save server configurations and preferences.', 'Diagnose errors and improve reliability.', 'Maintain platform security and prevent abuse.'] },
  ] },
  { id: 'storage', title: 'Storage and security', body: [
    'ECLIPSE is hosted on Render. Data is stored on the hosting server’s disk, or in a Supabase database when the operator has configured one. Secrets such as the bot token are kept in the host’s environment settings, not in the website.',
    'We use reasonable technical and organisational safeguards to protect stored information from unauthorised access, alteration, loss or misuse. Access to operational information is limited to what administration requires.',
    'No online service can guarantee absolute security.',
  ] },
  { id: 'third-parties', title: 'Third-party services', body: [
    'ECLIPSE works with these services:',
    { list: ['Discord: bot functionality, and account and server identification.', 'Render: hosting and operational infrastructure.', 'Supabase: optional database storage, when configured.', 'An AI provider chosen by the operator: AI-powered features, only where enabled. Requests go to the endpoint the operator configures.', 'Fonts and images: the website loads fonts from Google Fonts and some emoji images from Discord’s CDN, which receive your IP address under their own policies.'] },
    'These providers process information under their own terms and privacy policies. ECLIPSE does not control their independent practices.',
  ] },
  { id: 'retention', title: 'Data retention', body: [
    'We keep information only as long as needed to provide the relevant feature, keep the service secure, meet operational requirements or comply with the law.',
    'When the bot leaves a server, that server’s data is purged after 14 days. Some moderation records, security logs and backups may remain for a limited time after their original purpose ends.',
  ] },
  { id: 'deletion', title: 'Deletion requests', body: [
    'Users and authorised server administrators can ask us to delete eligible stored information. Include your Discord user or server ID, what you want deleted, and enough detail for us to verify the request.',
    'Some records may need to be kept for security, legitimate operational purposes or legal obligations. Server owners can also remove many records themselves with the bot’s commands and the dashboard.',
  ] },
  { id: 'rights', title: 'Your rights', body: [
    'Subject to applicable law, you may have the right to:',
    { list: ['Access the personal information we hold about you.', 'Have inaccurate information corrected.', 'Have eligible information deleted.', 'Withdraw consent where we rely on it.', 'Raise a privacy complaint with your local data protection authority.'] },
    'We do not sell personal information or share it for advertising. We will not treat you differently for using these rights.',
  ] },
  { id: 'children', title: 'Children’s privacy', body: [
    'ECLIPSE is a general-purpose community service and is not designed to collect personal information from children. Users and server administrators should follow the age requirements of Discord and the privacy laws that apply to them.',
  ] },
  { id: 'changes', title: 'Policy updates', body: [
    'We may update this policy as ECLIPSE’s features, infrastructure, security practices or legal requirements change. Updated versions are published on this website.',
  ] },
  { id: 'contact', title: 'Contact', body: [
    'Service: ECLIPSE Discord Bot.',
    LEGAL_CONTACT_EMAIL ? `Privacy questions and data requests: email ${LEGAL_CONTACT_EMAIL}, or use the support server linked on the [[support]].` : 'Privacy questions and data requests: use the support server linked on the [[support]], and include your Discord user or server ID.',
    'Never send your bot token or any password.',
  ] },
];
