import { MessageFlags } from 'discord.js';
import { defineCommand } from '../core/commands.js';
import { replySuccess } from '../utils/responses.js';

function queueRoles(ctx, member, roleIds, delaySeconds) {
  if (!roleIds?.length) return;
  const apply = async () => {
    for (const roleId of roleIds) {
      const role = member.guild.roles.cache.get(roleId);
      if (!role) continue;
      if (role.position >= member.guild.members.me.roles.highest.position) continue;
      await member.roles.add(roleId, 'Automatic role').catch(() => {});
    }
  };
  if (delaySeconds > 0) {
    const timer = setTimeout(apply, delaySeconds * 1000);
    timer.unref?.();
    ctx.timers.push(timer);
  } else {
    apply();
  }
}

export default {
  key: 'autoRoles',
  events: {
    async guildMemberAdd(ctx, member) {
      const settings = ctx.store.ensure(member.guild.id).settings.autoRoles;
      const roleIds = member.user.bot ? settings.botRoleIds : settings.roleIds;
      queueRoles(ctx, member, roleIds, settings.delaySeconds || 0);
    },
  },
  commands: [
    defineCommand({
      name: 'autorole',
      description: 'Manage roles given to new members',
      category: 'Welcome & Community',
      feature: 'autoRoles',
      permission: 'admin',
      options: (b) => b
        .addSubcommand((s) => s.setName('add').setDescription('Add an auto role')
          .addRoleOption((o) => o.setName('role').setDescription('Role to add').setRequired(true))
          .addBooleanOption((o) => o.setName('bots').setDescription('Apply to bots instead of humans')))
        .addSubcommand((s) => s.setName('remove').setDescription('Remove an auto role')
          .addRoleOption((o) => o.setName('role').setDescription('Role to remove').setRequired(true))
          .addBooleanOption((o) => o.setName('bots').setDescription('Remove from the bot list')))
        .addSubcommand((s) => s.setName('list').setDescription('List auto roles')),
      async run(ctx, interaction) {
        const sub = interaction.options.getSubcommand();
        const key = interaction.options.getBoolean('bots') ? 'botRoleIds' : 'roleIds';
        const data = ctx.store.ensure(interaction.guildId);
        const roles = data.settings.autoRoles[key] || [];

        if (sub === 'list') {
          return interaction.reply({
            content: `**Human roles:** ${roles.map((id) => `<@&${id}>`).join(', ') || 'none'}\n**Bot roles:** ${(data.settings.autoRoles.botRoleIds || []).map((id) => `<@&${id}>`).join(', ') || 'none'}`,
            flags: MessageFlags.Ephemeral,
          });
        }

        const role = interaction.options.getRole('role', true);
        const next = sub === 'add' ? [...new Set([...roles, role.id])] : roles.filter((id) => id !== role.id);
        await ctx.store.updateSettings(interaction.guildId, 'autoRoles', { [key]: next });
        return replySuccess(interaction, sub === 'add' ? `Added ${role} as an auto role.` : `Removed ${role} from auto roles.`);
      },
    }),
  ],
};
