import moderation from './moderation.js';
import cases from './cases.js';
import appeals from './appeals.js';
import modDm from './modDm.js';
import automod from './automod.js';
import security from './security.js';
import verify from './verify.js';
import honeypot from './honeypot.js';
import quarantine from './quarantine.js';
import arrest from './arrest.js';
import hardmute from './hardmute.js';
import raidProtection from './raidProtection.js';
import joinGates from './joinGates.js';

import welcome from './welcome.js';
import goodbye from './goodbye.js';
import greet from './greet.js';
import reactionRoles from './reactionRoles.js';
import autoRoles from './autoRoles.js';
import infoChannel from './infoChannel.js';
import invites from './invites.js';
import afk from './afk.js';
import border from './border.js';

import levels from './levels.js';
import clan from './clan.js';
import achievements from './achievements.js';
import starboard from './starboard.js';
import economy from './economy.js';
import polls from './polls.js';
import giveaways from './giveaways.js';
import birthdays from './birthdays.js';
import suggestions from './suggestions.js';
import boosts from './boosts.js';

import tickets from './tickets.js';
import forms from './forms.js';
import tempVoice from './tempVoice.js';

import automations from './automations.js';
import autoresponder from './autoresponder.js';
import tempRoles from './tempRoles.js';
import memberCounter from './memberCounter.js';
import prefixCommands from './prefixCommands.js';
import customCommands from './customCommands.js';
import embeds from './embeds.js';
import embedStudio from './embedStudio.js';
import botProfile from './botProfile.js';
import sticky from './sticky.js';
import tags from './tags.js';
import reminders from './reminders.js';
import emojiBuilder from './emojiBuilder.js';
import backups from './backups.js';

import stats from './stats.js';
import analytics from './analytics.js';
import logging from './logging.js';
import commandInfo from './commandInfo.js';

/**
 * Every feature module. The order is only cosmetic — the loader collects
 * commands, component handlers, jobs and crons from all of them before the
 * client connects, so cross-module client events (orbit:levelUp, orbit:invite…)
 * always have their listeners registered in time.
 */
export const modules = [
  // Moderation
  moderation,
  cases,
  appeals,
  modDm,
  automod,
  security,
  verify,
  honeypot,
  quarantine,
  arrest,
  hardmute,
  raidProtection,
  joinGates,

  // Welcome & Community
  welcome,
  goodbye,
  greet,
  reactionRoles,
  autoRoles,
  infoChannel,
  invites,
  afk,
  border,

  // Engagement
  levels,
  clan,
  achievements,
  starboard,
  economy,
  polls,
  giveaways,
  birthdays,
  suggestions,
  boosts,

  // Support
  tickets,
  forms,
  tempVoice,

  // Automation & Tools
  automations,
  autoresponder,
  tempRoles,
  memberCounter,
  prefixCommands,
  customCommands,
  embeds,
  embedStudio,
  botProfile,
  sticky,
  tags,
  reminders,
  emojiBuilder,
  backups,

  // Insights
  stats,
  analytics,
  logging,
  commandInfo,
];

export default modules;
