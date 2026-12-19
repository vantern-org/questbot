// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { t } from '#lib/i18n.js';
import { isChannelLocked, isChannelLockedDown, unlockChannel } from '#lib/lockdown.js';
import { logger } from '#lib/logger.js';
import { logEmbed } from '#lib/logging.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class UnlockCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('unlock')
				.setDescription('Unlock the current channel.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
		);
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		if (!interaction.inCachedGuild()) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:serverOnly'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const channel = interaction.channel;

		if (!channel || channel.isThread() || !('permissionOverwrites' in channel)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/unlock:cannotUnlock'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/unlock:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (await isChannelLockedDown(channel.id)) {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/unlock:lockedByLockdown'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!(await isChannelLocked(channel.id))) {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/unlock:notLocked'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const unlocked = await unlockChannel(channel, t('commands/unlock:auditReason', { tag: interaction.user.tag }));

			if (!unlocked) {
				await interaction.editReply({
					embeds: [errorEmbed(t('commands/unlock:failed'))],
				});
				return;
			}

			const logEntry = new EmbedBuilder()
				.setTitle(t('logs:titles.channelUnlocked'))
				.setColor(0x77dd76)
				.addFields(
					{ name: t('logs:fields.moderator'), value: `<@${interaction.user.id}>`, inline: true },
					{ name: t('logs:fields.channel'), value: `<#${channel.id}>`, inline: true },
				)
				.setTimestamp();

			await logEmbed(interaction.guild, logEntry);

			await interaction.editReply({ embeds: [successEmbed(t('commands/unlock:success'))] });
		} catch (error) {
			logger.error(error);
			await interaction.editReply({
				embeds: [errorEmbed(t('commands/unlock:failed'))],
			});
		}
	}
}
