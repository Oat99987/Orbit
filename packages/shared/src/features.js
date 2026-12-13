/**
 * Orbit feature registry.
 *
 * Single source of truth for:
 *  - which features exist and their per-guild toggle key
 *  - which settings each feature exposes (drives the dashboard config form)
 *  - which slash commands belong to each feature (drives /help and the docs)
 *
 * A feature's toggle lives at `guild.features[feature.key]` and its settings
 * live at `guild.settings[feature.key][setting.key]`.
 */

export const CATEGORIES = [
  { key: 'moderation', name: 'Moderation', icon: '🛡️' },
  { key: 'community', name: 'Welcome & Community', icon: '👋' },
  { key: 'engagement', name: 'Engagement', icon: '✨' },
  { key: 'support', name: 'Support', icon: '🎫' },
  { key: 'automation', name: 'Automation & Tools', icon: '⚡' },
  { key: 'insights', name: 'Insights', icon: '📊' },
];

// ── setting field helpers ────────────────────────────────────────────────
const B = (key, label, def = true, help = '') => ({ key, label, type: 'boolean', default: def, help });
const T = (key, label, def = '', help = '') => ({ key, label, type: 'text', default: def, help });
const A = (key, label, def = '', help = '') => ({ key, label, type: 'textarea', default: def, help });
const N = (key, label, def = 0, help = '', min = 0, max = 1000000, step = 1) => ({
  key, label, type: 'number', default: def, help, min, max, step,
});
const C = (key, label, help = '') => ({ key, label, type: 'channel', default: null, help });
const CS = (key, label, help = '') => ({ key, label, type: 'channels', default: [], help });
const R = (key, label, help = '') => ({ key, label, type: 'role', default: null, help });
const RS = (key, label, help = '') => ({ key, label, type: 'roles', default: [], help });
const COLOR = (key, label, def = '#22D3EE', help = '') => ({ key, label, type: 'color', default: def, help });
const SEL = (key, label, options, def, help = '') => ({ key, label, type: 'select', options, default: def, help });

/**
 * @typedef {Object} Feature
 * @property {string} key
 * @property {string} name
 * @property {string} category
 * @property {string} description
 * @property {string} icon
 * @property {boolean} defaultEnabled
 * @property {string[]} commands
 * @property {string|null} preview
 * @property {Array<object>} settings
 */

/** @type {Feature[]} */
export const FEATURES = [
  // ── Moderation ─────────────────────────────────────────────────────────
  {
    key: 'moderation',
    name: 'Moderation',
    category: 'moderation',
    icon: '🔨',
    description: 'Warn, timeout, kick, ban, unban, purge, slowmode and channel lock/unlock with reasons, DMs and full audit trails.',
    defaultEnabled: true,
    commands: ['warn', 'timeout', 'kick', 'ban', 'unban', 'purge', 'slowmode', 'lock', 'unlock', 'case', 'cases'],
    settings: [
      B('dmOnAction', 'DM the member on action', true, 'Sends a friendly DM describing the action and reason.'),
      B('requireReason', 'Require a reason', true),
      C('caseLogChannelId', 'Case log channel', 'Every moderation action is posted here.'),
      R('moderatorRoleId', 'Moderator role', 'Members with this role can use moderation commands.'),
      N('purgeMax', 'Max messages per purge', 100, '', 1, 1000),
    ],
  },
  {
    key: 'cases',
    name: 'Case History',
    category: 'moderation',
    icon: '📁',
    description: 'Every warning and action is stored per user with moderator, reason and timestamp. Browse and search from the dashboard or /cases.',
    defaultEnabled: true,
    commands: ['case', 'cases'],
    settings: [
      C('caseLogChannelId', 'Case log channel', 'Defaults to the moderation case log if empty.'),
      N('pageSize', 'Cases per page', 10, '', 5, 50),
    ],
  },
  {
    key: 'appeals',
    name: 'Appeals',
    category: 'moderation',
    icon: '⚖️',
    description: 'Give members a secure page to appeal warnings, timeouts, kicks and bans. Staff review every appeal from the dashboard or with /appeal, respond in one click and optionally unban automatically.',
    defaultEnabled: true,
    commands: ['appeal'],
    settings: [
      C('reviewChannelId', 'Appeals review channel', 'New appeals and decisions are posted here. Falls back to the moderation case log.'),
      R('reviewRoleId', 'Appeals reviewer role', 'Pinged when a new appeal arrives so staff can review it quickly.'),
      B('allowWarnAppeals', 'Allow appeals for warnings', true),
      B('allowTimeoutAppeals', 'Allow appeals for timeouts', true),
      B('allowKickAppeals', 'Allow appeals for kicks', true),
      B('allowBanAppeals', 'Allow appeals for bans', true),
      N('cooldownHours', 'Appeal cooldown (hours)', 24, 'How long a member must wait between appeals.', 0, 8760),
      N('maxOpenAppeals', 'Max open appeals per member', 2, '', 1, 20),
      N('autoCloseDays', 'Auto-close unanswered appeals after (days)', 14, 'Set 0 to keep appeals open indefinitely.', 0, 365),
      B('autoUnbanOnApprove', 'Unban automatically when a ban appeal is approved', true),
      B('dmDecisions', 'DM the member when their appeal is decided', true),
      C('decisionLogChannelId', 'Decision log channel', 'Optional extra channel for approved/denied outcomes.'),
    ],
  },
  {
    key: 'modDm',
    name: 'Moderation DMs',
    category: 'moderation',
    icon: '✉️',
    description: 'DM every member who receives a warning, timeout, kick or ban with the reason, case number and a direct link to your appeals page.',
    defaultEnabled: true,
    commands: [],
    settings: [
      B('includeAppealLink', 'Include an appeals link', true, 'Only added when the Appeals feature is enabled and the action is appealable.'),
      T('extraNote', 'Extra note in every DM', 'Optional line appended to each moderation DM.'),
      B('dmWarn', 'DM on warnings', true),
      B('dmTimeout', 'DM on timeouts', true),
      B('dmKick', 'DM on kicks', true),
      B('dmBan', 'DM on bans', true),
      B('dmUnban', 'DM when a ban is removed', false),
    ],
  },
  {
    key: 'automod',
    name: 'Auto Moderation',
    category: 'moderation',
    icon: '🤖',
    description: 'Filters spam, caps, links, invites, mass mentions and bad words. Choose an action per filter and exempt roles/channels.',
    defaultEnabled: true,
    commands: ['automod'],
    settings: [
      SEL('action', 'Default action', [
        { value: 'delete', label: 'Delete message' },
        { value: 'warn', label: 'Warn member' },
        { value: 'timeout', label: 'Timeout member' },
        { value: 'kick', label: 'Kick member' },
        { value: 'ban', label: 'Ban member' },
      ], 'delete'),
      B('antiSpam', 'Anti-spam', true),
      N('spamThreshold', 'Messages per window', 5, '', 2, 30),
      N('spamWindowSeconds', 'Spam window (seconds)', 5, '', 2, 60),
      B('antiCaps', 'Anti-caps', true),
      N('capsThreshold', 'Caps percentage', 70, '', 30, 100),
      B('antiLinks', 'Block links', false),
      B('antiInvites', 'Block Discord invites', true),
      B('antiMentions', 'Block mass mentions', true),
      N('mentionThreshold', 'Max mentions', 5, '', 2, 30),
      A('badWords', 'Bad words', 'Comma separated, case-insensitive.'),
      RS('exemptRoles', 'Exempt roles'),
      CS('exemptChannels', 'Exempt channels'),
      N('timeoutMinutes', 'Timeout length (minutes)', 10, '', 1, 1440),
      C('logChannelId', 'Auto-mod log channel'),
    ],
  },
  {
    key: 'security',
    name: 'Security',
    category: 'moderation',
    icon: '🚨',
    description: 'Anti-raid join-rate detection, minimum account age, lockdown mode and anti-nuke monitoring for mass channel/role deletion.',
    defaultEnabled: true,
    commands: ['lockdown', 'security'],
    settings: [
      B('antiRaid', 'Anti-raid', true),
      N('joinRateCount', 'Max joins', 8, '', 2, 100),
      N('joinRateWindowSeconds', 'Join window (seconds)', 60, '', 10, 600),
      B('accountAgeCheck', 'Require minimum account age', true),
      N('minAccountAgeDays', 'Minimum account age (days)', 7, '', 0, 365),
      SEL('raidAction', 'Raid action', [
        { value: 'lockdown', label: 'Enable lockdown' },
        { value: 'kick', label: 'Kick new joins' },
        { value: 'ban', label: 'Ban new joins' },
      ], 'lockdown'),
      B('antiNuke', 'Anti-nuke', true),
      N('nukeThreshold', 'Destructive actions before alert', 3, '', 2, 20),
      N('nukeWindowSeconds', 'Anti-nuke window (seconds)', 60, '', 10, 600),
      C('alertChannelId', 'Security alerts channel'),
    ],
  },
  {
    key: 'verify',
    name: 'Verification',
    category: 'moderation',
    icon: '✅',
    description: 'Members verify with a button, a captcha modal or a reaction, and automatically receive the verified role.',
    defaultEnabled: true,
    commands: ['verify'],
    settings: [
      SEL('mode', 'Verification method', [
        { value: 'button', label: 'Button' },
        { value: 'captcha', label: 'Captcha' },
        { value: 'reaction', label: 'Reaction' },
      ], 'button'),
      R('roleId', 'Role to grant'),
      C('channelId', 'Verification channel'),
      T('title', 'Panel title', 'Verify to get access'),
      A('message', 'Panel message', 'Click the button below to verify and unlock the server.'),
      T('reactionEmoji', 'Reaction emoji', '✅'),
      N('captchaLength', 'Captcha length', 5, '', 3, 8),
    ],
  },

  // ── Welcome & Community ────────────────────────────────────────────────
  {
    key: 'welcome',
    name: 'Welcome & Goodbye',
    category: 'community',
    icon: '👋',
    description: 'Custom welcome and goodbye messages with placeholders, generated welcome card images, and optional DMs.',
    defaultEnabled: true,
    commands: ['welcome'],
    preview: 'welcome',
    settings: [
      B('welcomeEnabled', 'Welcome messages', true),
      C('welcomeChannelId', 'Welcome channel'),
      A('welcomeMessage', 'Welcome message', 'Welcome {user} to **{server}**! You are member #{membercount}.'),
      B('welcomeDm', 'DM new members', false),
      A('welcomeDmMessage', 'Welcome DM', 'Thanks for joining {server}, {user}!'),
      B('welcomeCard', 'Generate welcome card image', true),
      T('welcomeCardTitle', 'Card title', 'Welcome to {server}'),
      T('welcomeCardSubtitle', 'Card subtitle', 'Member #{membercount}'),
      COLOR('welcomeCardBg', 'Card background', '#0F172A'),
      COLOR('welcomeCardAccent', 'Card accent', '#22D3EE'),
      B('goodbyeEnabled', 'Goodbye messages', true),
      C('goodbyeChannelId', 'Goodbye channel'),
      A('goodbyeMessage', 'Goodbye message', '**{username}** left {server}. We now have {membercount} members.'),
    ],
  },
  {
    key: 'greet',
    name: 'Greet Messages',
    category: 'community',
    icon: '📣',
    description: 'Ping a specific user or tag a random active member when someone joins.',
    defaultEnabled: false,
    commands: ['greet'],
    settings: [
      C('channelId', 'Greet channel'),
      SEL('mode', 'Greet target', [
        { value: 'user', label: 'A specific user' },
        { value: 'random', label: 'A random member' },
      ], 'random'),
      T('userId', 'User ID to ping', '', 'Used when mode is "A specific user".'),
      A('message', 'Greet message', 'Hey {target}, say hi to {user}!'),
    ],
  },
  {
    key: 'reactionRoles',
    name: 'Reaction Roles',
    category: 'community',
    icon: '🎭',
    description: 'Let members self-assign roles with emoji reactions or buttons on a panel message.',
    defaultEnabled: true,
    commands: ['reactionrole'],
    settings: [
      B('allowMultiple', 'Allow multiple roles per member', true),
      B('removeOnUnreact', 'Remove role when reaction removed', true),
    ],
  },
  {
    key: 'autoRoles',
    name: 'Auto Roles',
    category: 'community',
    icon: '🏷️',
    description: 'Automatically grant roles to new members, with optional delays and separate roles for bots.',
    defaultEnabled: true,
    commands: ['autorole'],
    settings: [
      RS('roleIds', 'Roles for humans'),
      RS('botRoleIds', 'Roles for bots'),
      N('delaySeconds', 'Delay (seconds)', 0, 'Give Discord a moment to settle before assigning.', 0, 3600),
    ],
  },
  {
    key: 'infoChannel',
    name: 'Information Channel',
    category: 'community',
    icon: '📌',
    description: 'Posts and keeps an updated rules, info or FAQ embed in a channel.',
    defaultEnabled: true,
    commands: ['infochannel'],
    settings: [
      C('channelId', 'Info channel'),
      T('title', 'Embed title', 'Server Information'),
      A('content', 'Embed content', 'Welcome to the server! Please read the rules and enjoy your stay.'),
      COLOR('color', 'Embed color', '#22D3EE'),
      B('autoUpdate', 'Auto-update on save', true),
    ],
  },
  {
    key: 'invites',
    name: 'Invite Tracking',
    category: 'community',
    icon: '🔗',
    description: 'Tracks who invited each new member, with invite counts, join history and a leaderboard.',
    defaultEnabled: true,
    commands: ['invites'],
    settings: [
      C('logChannelId', 'Invite log channel'),
      N('leaderboardSize', 'Leaderboard size', 10, '', 3, 25),
      B('announceJoins', 'Announce joins in log channel', true),
    ],
  },

  {
    key: 'afk',
    name: 'AFK Status',
    category: 'community',
    icon: '💤',
    description: 'Members can set an AFK note with /afk. Orbit tells anyone who mentions them, clears the status when they speak again and can expire stale AFK notes automatically.',
    defaultEnabled: true,
    commands: ['afk'],
    settings: [
      T('defaultMessage', 'Default AFK message', 'is AFK right now.'),
      N('maxLength', 'Max AFK message length', 160, '', 20, 500),
      B('replyOnMention', 'Reply when someone mentions an AFK member', true),
      N('replyCooldownMinutes', 'Mention reply cooldown (minutes)', 5, 'Prevents repeated replies in a busy channel.', 0, 1440),
      B('clearOnMessage', 'Clear AFK when the member speaks again', true),
      N('autoClearHours', 'Auto-clear AFK after (hours, 0 = never)', 24, '', 0, 8760),
    ],
  },

  // ── Engagement ─────────────────────────────────────────────────────────
  {
    key: 'levels',
    name: 'Levels & XP',
    category: 'engagement',
    icon: '📈',
    description: 'XP from messages and voice, role rewards, level-up announcements, a leaderboard and generated rank cards.',
    defaultEnabled: true,
    commands: ['rank', 'leaderboard', 'xp', 'levelreward'],
    preview: 'rank',
    settings: [
      N('xpPerMessage', 'XP per message', 15, '', 1, 200),
      N('messageCooldownSeconds', 'Message XP cooldown (s)', 60, '', 0, 3600),
      N('xpPerMinuteVoice', 'Voice XP per minute', 8, '', 0, 200),
      N('xpMultiplier', 'Global XP multiplier', 1, '', 0.1, 10, 0.1),
      C('announceChannelId', 'Level-up channel', 'Leave empty to announce in the same channel.'),
      A('announceMessage', 'Level-up message', '🎉 {user} just reached level **{level}**!'),
      B('stackRewards', 'Grant every role reward up to the level', true),
      RS('noXpRoles', 'Roles that earn no XP'),
      RS('noXpChannels', 'Channels that grant no XP'),
      COLOR('cardAccent', 'Rank card accent', '#22D3EE'),
    ],
  },
  {
    key: 'clan',
    name: 'Clan & Ranks',
    category: 'engagement',
    icon: '🛡️',
    description: 'Run a real clan: levels, role-backed ranks, auto-promotions, medals, daily streaks, weekly quests, timed wars, a treasury with perks, inactivity demotions, analytics and a member roster.',
    defaultEnabled: true,
    commands: ['clan'],
    settings: [
      C('rosterChannelId', 'Roster & announcement channel', 'Promotions, medals, quests, wars and the weekly digest are posted here.'),
      R('recruitRoleId', 'Recruit role', 'Given to new members when they join the clan.'),
      N('xpPerMessage', 'Clan XP per message', 3, '', 0, 100),
      N('pointsPerMessage', 'Clan points per message', 1, '', 0, 50),
      N('messageCooldownSeconds', 'Message XP cooldown (s)', 60, '', 0, 3600),
      N('xpPerVoiceMinute', 'Clan XP per voice minute', 1, '', 0, 100),
      N('promotionBonus', 'Clan points per promotion', 25, '', 0, 1000),
      B('autoPromote', 'Auto-promote members who meet a rank requirement', true),
      B('autoDemoteInactive', 'Demote members who go inactive', false),
      N('inactiveDays', 'Inactivity threshold (days)', 30, '', 3, 365),
      B('stackRankRoles', 'Keep previous rank roles', false),
      B('announcePromotions', 'Announce promotions and medals', true),
      B('medalsEnabled', 'Enable medals', true),
      N('weeklyGoal', 'Weekly clan point goal', 500, '', 0, 1000000),
      N('goalReward', 'Treasury reward when the weekly goal is met', 250, '', 0, 1000000),
      B('streakBonuses', 'Enable daily streak bonuses', true),
      N('streakStepPercent', 'Streak bonus per consecutive day (%)', 5, 'The first day is always 1x. The multiplier caps at 1.5x (higher with the Streak Guard perk).', 0, 25),
      N('treasuryShare', 'Share of earned points added to the treasury (%)', 10, '', 0, 100),
      B('perksEnabled', 'Enable the clan treasury and perks', true),
      B('questsEnabled', 'Enable rotating weekly clan quests', true),
      B('warsEnabled', 'Enable clan wars', true),
      B('autoWar', 'Start a clan war automatically every week', false),
      N('warTarget', 'Default war target score', 3000, 'Each message counts 1, each voice minute counts 2 by default.', 100, 1000000),
      N('warDurationHours', 'Default war duration (hours)', 72, '', 1, 720),
      B('weeklyDigest', 'Post a weekly clan digest', true),
    ],
  },
  {
    key: 'achievements',
    name: 'Achievements',
    category: 'engagement',
    icon: '🏆',
    description: 'Custom milestones for messages sent, levels reached, invites and balance, with announcements and badges.',
    defaultEnabled: true,
    commands: ['achievements', 'achievement'],
    settings: [
      C('announceChannelId', 'Achievement channel'),
      B('announce', 'Announce unlocked achievements', true),
    ],
  },
  {
    key: 'starboard',
    name: 'Starboard',
    category: 'engagement',
    icon: '⭐',
    description: 'Forward messages that reach a reaction threshold into a starboard channel, and remove them if stars drop.',
    defaultEnabled: true,
    commands: ['starboard'],
    settings: [
      C('channelId', 'Starboard channel'),
      T('emoji', 'Reaction emoji', '⭐'),
      N('threshold', 'Stars required', 3, '', 1, 100),
      B('ignoreBots', 'Ignore bot messages', true),
      B('allowSelfStar', 'Allow self-starring', false),
    ],
  },
  {
    key: 'economy',
    name: 'Economy',
    category: 'engagement',
    icon: '🪙',
    description: 'A per-server currency with balances, daily rewards, work, gambling, a configurable shop and inventory.',
    defaultEnabled: true,
    commands: ['balance', 'daily', 'work', 'gamble', 'pay', 'shop', 'buy', 'inventory', 'eco'],
    settings: [
      T('currencyName', 'Currency name', 'coins'),
      T('currencySymbol', 'Currency symbol', '🪙'),
      N('dailyAmount', 'Daily reward', 100, '', 1, 100000),
      N('workMin', 'Work payout (min)', 20, '', 1, 100000),
      N('workMax', 'Work payout (max)', 60, '', 1, 100000),
      N('workCooldownHours', 'Work cooldown (hours)', 1, '', 1, 168),
      N('gambleMax', 'Max gamble bet', 1000, '', 10, 1000000),
      N('startingBalance', 'Starting balance', 0, '', 0, 100000),
    ],
  },
  {
    key: 'polls',
    name: 'Polls',
    category: 'engagement',
    icon: '📊',
    description: 'Single or multi-choice polls with buttons, optional time limits and live results.',
    defaultEnabled: true,
    commands: ['poll'],
    settings: [
      N('defaultDurationMinutes', 'Default duration (minutes)', 60, '0 means the poll never expires.', 0, 10080),
      B('allowMulti', 'Allow multi-choice by default', false),
      B('showLiveResults', 'Show live results', true),
    ],
  },
  {
    key: 'giveaways',
    name: 'Giveaways',
    category: 'engagement',
    icon: '🎁',
    description: 'Timed giveaways with a join button, automatic winner selection and rerolls.',
    defaultEnabled: true,
    commands: ['giveaway'],
    settings: [
      N('defaultDurationMinutes', 'Default duration (minutes)', 1440, '', 1, 525600),
      N('defaultWinners', 'Default winner count', 1, '', 1, 50),
      T('emoji', 'Button emoji', '🎉'),
      R('pingRoleId', 'Role to ping on start'),
    ],
  },
  {
    key: 'birthdays',
    name: 'Birthdays',
    category: 'engagement',
    icon: '🎂',
    description: 'Members save their birthday, the bot announces it each year and can grant a birthday role for the day.',
    defaultEnabled: true,
    commands: ['birthday'],
    settings: [
      C('announceChannelId', 'Announcement channel'),
      R('roleId', 'Birthday role'),
      A('message', 'Birthday message', '🎂 Happy birthday {user}! Have a wonderful day.'),
      T('timezone', 'Timezone (IANA)', 'UTC', 'Used to decide which day it is, e.g. Europe/London.'),
    ],
  },
  {
    key: 'suggestions',
    name: 'Suggestions',
    category: 'engagement',
    icon: '💡',
    description: 'Members submit ideas, everyone votes, and staff approve or deny with an optional note.',
    defaultEnabled: true,
    commands: ['suggest', 'suggestion'],
    settings: [
      C('channelId', 'Suggestions channel'),
      C('reviewChannelId', 'Staff review channel'),
      C('approvedChannelId', 'Approved suggestions channel'),
      A('upvoteEmoji', 'Upvote emoji', '👍'),
      A('downvoteEmoji', 'Downvote emoji', '👎'),
    ],
  },
  {
    key: 'boosts',
    name: 'Boost Messages & Roles',
    category: 'engagement',
    icon: '🚀',
    description: 'Thank members when they boost, and keep booster-only roles in sync.',
    defaultEnabled: true,
    commands: ['boost'],
    settings: [
      C('channelId', 'Boost announcement channel'),
      A('message', 'Boost message', '🚀 {user} just boosted **{server}**! Thank you!'),
      R('boosterRoleId', 'Booster role'),
      B('removeOnUnboost', 'Remove booster role when boost ends', false),
    ],
  },

  // ── Support ────────────────────────────────────────────────────────────
  {
    key: 'tickets',
    name: 'Ticketing',
    category: 'support',
    icon: '🎫',
    description: 'Button panel that opens private ticket channels, with categories, claiming, closing, transcripts and staff roles.',
    defaultEnabled: true,
    commands: ['ticket'],
    settings: [
      C('panelChannelId', 'Panel channel'),
      C('categoryId', 'Ticket category', 'New ticket channels are created here.'),
      C('transcriptChannelId', 'Transcript channel'),
      RS('staffRoleIds', 'Staff roles'),
      T('panelTitle', 'Panel title', 'Need help?'),
      A('panelDescription', 'Panel description', 'Open a ticket and a member of staff will be with you shortly.'),
      N('maxOpenPerUser', 'Max open tickets per user', 1, '', 1, 10),
      B('pingStaff', 'Ping staff on open', true),
    ],
  },
  {
    key: 'forms',
    name: 'Forms',
    category: 'support',
    icon: '📝',
    description: 'Custom application and feedback forms with required fields. Responses are posted to a review channel.',
    defaultEnabled: true,
    commands: ['form'],
    settings: [
      C('reviewChannelId', 'Review channel'),
      A('confirmationMessage', 'Confirmation message', '✅ Your response was submitted. Thank you!'),
    ],
  },
  {
    key: 'tempVoice',
    name: 'Temporary Voice',
    category: 'support',
    icon: '🔊',
    description: 'Join-to-create voice channels with owner controls for rename, user limit and lock. Empty channels are deleted.',
    defaultEnabled: true,
    commands: ['voice'],
    settings: [
      C('generatorChannelId', 'Join-to-create channel'),
      C('categoryId', 'Category for new channels'),
      N('defaultLimit', 'Default user limit', 0, '0 means unlimited.', 0, 99),
      T('namingTemplate', 'Channel name', "🔊 {username}'s channel", 'Supports {username} and {user}.'),
      B('deleteWhenEmpty', 'Delete when empty', true),
    ],
  },

  // ── Automation & Tools ─────────────────────────────────────────────────
  {
    key: 'prefixCommands',
    name: 'Prefix Commands',
    category: 'automation',
    icon: '⌨',
    description: 'Classic text commands such as !help. Choose the prefix per server; slash commands remain available for every enabled module.',
    defaultEnabled: true,
    commands: [],
    settings: [
      {
        key: 'prefix',
        label: 'Command prefix',
        type: 'text',
        default: '!',
        maxLength: 5,
        help: 'Used at the start of a message, for example !help. Up to 5 characters, no spaces.',
      },
      B('deleteInvocation', 'Delete the command message', false, 'Removes the invoking message after Orbit handles it.'),
    ],
  },
  {
    key: 'autoresponder',
    name: 'Auto Responder',
    category: 'automation',
    icon: '💬',
    description: 'Reply automatically when a message contains a trigger phrase. Manage rules with /autoresponder, with per-user cooldowns and placeholder support.',
    defaultEnabled: false,
    commands: ['autoresponder'],
    settings: [
      N('cooldownSeconds', 'Per-user cooldown (seconds)', 30, 'How often one member can trigger the same rule.', 0, 86400),
      N('maxRepliesPerMessage', 'Max auto-replies per message', 1, '', 1, 5),
      N('minTriggerLength', 'Minimum trigger length', 2, '', 1, 50),
      B('caseSensitive', 'Case-sensitive matching', false),
      B('replyInThreads', 'Reply inside threads', true),
    ],
  },
  {
    key: 'tempRoles',
    name: 'Temporary Roles',
    category: 'automation',
    icon: '⏳',
    description: 'Give members a role for a set number of hours. Orbit removes it automatically when the timer ends and can DM the member.',
    defaultEnabled: false,
    commands: ['temprole'],
    settings: [
      N('defaultDurationHours', 'Default duration (hours)', 24, '', 1, 8760),
      N('maxDurationDays', 'Maximum duration (days)', 30, '', 1, 365),
      B('dmOnExpire', 'DM the member when their role expires', true),
    ],
  },
  {
    key: 'memberCounter',
    name: 'Member Counter',
    category: 'automation',
    icon: '🔢',
    description: 'Keeps a voice channel name in sync with your member count. Use {count}, {online} and {server} in the template.',
    defaultEnabled: false,
    commands: ['membercounter'],
    settings: [
      C('channelId', 'Counter voice channel', 'A voice channel. Members cannot join it; only the name is updated.'),
      T('template', 'Channel name template', '👥 Members: {count}', 'Supports {count}, {online} and {server}. Discord caps channel names at 100 characters.'),
      B('includeBots', 'Include bots in the count', false),
      B('showOnline', 'Track online members', true, 'Requires the Presence intent; otherwise {online} falls back to the member count.'),
      N('updateMinutes', 'Update every (minutes)', 10, 'Discord rate-limits channel renames, so 5 minutes is the practical minimum.', 5, 60),
    ],
  },
  {
    key: 'automations',
    name: 'Automations',
    category: 'automation',
    icon: '⚙️',
    description: 'Trigger → action rules for joins, role changes, message keywords, reactions and schedules.',
    defaultEnabled: true,
    commands: ['automation'],
    settings: [
      B('allowScheduleTriggers', 'Allow schedule triggers', true),
    ],
  },
  {
    key: 'customCommands',
    name: 'Custom Commands',
    category: 'automation',
    icon: '💬',
    description: 'Server-specific text or embed responses triggered by a keyword, with an optional prefix.',
    defaultEnabled: true,
    commands: ['customcommand'],
    settings: [
      T('prefix', 'Command prefix', '!'),
      B('requirePrefix', 'Require the prefix', true),
      B('ignoreBots', 'Ignore bots', true),
    ],
  },
  {
    key: 'embeds',
    name: 'Embed Builder',
    category: 'automation',
    icon: '🖼️',
    description: 'Build embeds visually with colors, fields, images, footers and timestamps, then send or save as a template.',
    defaultEnabled: true,
    commands: ['embed'],
    preview: 'embed',
    settings: [
      C('defaultChannelId', 'Default send channel'),
      COLOR('defaultColor', 'Default embed color', '#22D3EE'),
    ],
  },
  {
    key: 'embedStudio',
    name: 'Embed Studio',
    category: 'automation',
    icon: '🧩',
    description: 'A Discohook-style studio: compose multi-embed messages, import and export JSON, save templates and send or edit them from the dashboard.',
    defaultEnabled: true,
    commands: ['embedstudio'],
    settings: [
      C('defaultChannelId', 'Default send channel'),
      COLOR('defaultColor', 'Default accent colour', '#22D3EE'),
      B('ephemeralPreview', 'Keep slash previews private', false),
    ],
  },
  {
    key: 'botProfile',
    name: 'Bot Profile',
    category: 'automation',
    icon: '🖼️',
    description: 'Give the bot a custom per-server profile picture, banner, nickname and bio, managed by server admins from the dashboard.',
    defaultEnabled: true,
    commands: [],
    settings: [
      B('allowAvatar', 'Allow a per-server bot avatar', true),
      B('allowBanner', 'Allow a per-server bot banner', true),
      B('allowNickname', 'Allow a per-server bot nickname', true),
      B('allowBio', 'Allow a per-server bot bio', true),
    ],
  },
  {
    key: 'sticky',
    name: 'Sticky Messages',
    category: 'automation',
    icon: '📎',
    description: 'Keep an important message at the bottom of a channel by automatically reposting it.',
    defaultEnabled: true,
    commands: ['sticky'],
    settings: [
      N('cooldownSeconds', 'Repost cooldown (seconds)', 5, '', 3, 300),
    ],
  },
  {
    key: 'tags',
    name: 'Tags',
    category: 'automation',
    icon: '🔖',
    description: 'Saved snippets members can recall with a short tag.',
    defaultEnabled: true,
    commands: ['tag'],
    settings: [
      B('allowMemberCreate', 'Allow members to create tags', false),
      N('maxTags', 'Maximum tags', 100, '', 1, 500),
    ],
  },
  {
    key: 'reminders',
    name: 'Reminders',
    category: 'automation',
    icon: '⏰',
    description: 'Personal and server reminders with natural language times like “in 2 hours” or “tomorrow at 9am”.',
    defaultEnabled: true,
    commands: ['remind'],
    settings: [
      N('maxPerUser', 'Max reminders per user', 25, '', 1, 200),
      B('dmByDefault', 'DM reminders by default', true),
    ],
  },
  {
    key: 'emojiBuilder',
    name: 'Emoji Builder',
    category: 'automation',
    icon: '😄',
    description: 'Upload images to create guild emojis with automatic resizing, and manage existing emojis.',
    defaultEnabled: true,
    commands: ['emoji'],
    settings: [
      N('maxWidth', 'Max width (px)', 128, '', 32, 256),
      N('maxHeight', 'Max height (px)', 128, '', 32, 256),
    ],
  },
  {
    key: 'backups',
    name: 'Backups',
    category: 'automation',
    icon: '💾',
    description: 'Scheduled and manual snapshots of roles, channels and settings, with one-click restore behind a confirmation step.',
    defaultEnabled: true,
    commands: ['backup'],
    settings: [
      B('scheduled', 'Enable scheduled backups', true),
      T('schedule', 'Schedule (cron)', '0 4 * * *', 'Default: every day at 04:00 UTC.'),
      N('keep', 'Snapshots to keep', 10, '', 1, 100),
      B('includeSettings', 'Include settings and features', true),
    ],
  },

  // ── Insights ───────────────────────────────────────────────────────────
  {
    key: 'stats',
    name: 'Statistics',
    category: 'insights',
    icon: '📈',
    description: 'Message counts, active users, growth over time and top channels, with charts in the dashboard.',
    defaultEnabled: true,
    commands: ['stats'],
    settings: [
      B('trackMessages', 'Track messages', true),
      B('trackMembers', 'Track member growth', true),
      B('trackVoice', 'Track voice activity', true),
      N('retentionDays', 'Days of history to keep', 90, '', 7, 365),
    ],
  },
  {
    key: 'analytics',
    name: 'Server Analytics',
    category: 'insights',
    icon: '🔎',
    description: 'Retention, peak activity hours and engagement trends derived from the statistics collector.',
    defaultEnabled: true,
    commands: [],
    settings: [
      B('showRetention', 'Show retention', true),
      B('showPeakHours', 'Show peak activity hours', true),
    ],
  },
  {
    key: 'logging',
    name: 'Advanced Logging',
    category: 'insights',
    icon: '📜',
    description: 'Log message edits/deletes, joins, leaves, bans, role changes, voice activity and moderator actions, each to its own channel.',
    defaultEnabled: true,
    commands: [],
    settings: [
      C('messageChannelId', 'Message events channel'),
      C('memberChannelId', 'Member join/leave channel'),
      C('modChannelId', 'Moderation channel'),
      C('voiceChannelId', 'Voice activity channel'),
      C('serverChannelId', 'Server & channel changes'),
      C('roleChannelId', 'Role changes channel'),
      B('ignoreBots', 'Ignore bot events', true),
    ],
  },
  {
    key: 'commandInfo',
    name: 'Command Info',
    category: 'insights',
    icon: '❓',
    description: 'A searchable /help command and dashboard page listing every command, its usage, permissions and cooldown.',
    defaultEnabled: true,
    commands: ['help', 'ping'],
    settings: [
      B('showFeatureStatus', 'Show feature status in /help', true),
    ],
  },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);

/** @type {Record<string, Feature>} */
export const FEATURE_MAP = Object.fromEntries(FEATURES.map((f) => [f.key, f]));

export function featuresByCategory(category) {
  return FEATURES.filter((f) => f.category === category);
}

export function getFeature(key) {
  return FEATURE_MAP[key] || null;
}

/** Build the default settings object for one feature. */
export function defaultSettings(featureKey) {
  const feature = FEATURE_MAP[featureKey];
  if (!feature) return {};
  const out = {};
  for (const field of feature.settings) {
    out[field.key] = structuredClone(field.default ?? null);
  }
  return out;
}

/** All default settings for every feature. */
export function allDefaultSettings() {
  return Object.fromEntries(FEATURES.map((f) => [f.key, defaultSettings(f.key)]));
}

export function defaultFeatureFlags() {
  return Object.fromEntries(FEATURES.map((f) => [f.key, f.defaultEnabled !== false]));
}
