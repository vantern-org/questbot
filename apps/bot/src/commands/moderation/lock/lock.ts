// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { t } from '#lib/i18n.js';
import { isChannelLocked, isChannelLockedDown, lockChannel } from '#lib/lockdown.js';
import { logger } from '#lib/logger.js';
import { logEmbed } from '#lib/logging.js';
import { getSettings } from '#lib/settings.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class LockCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('lock')
				.setDescription('Lock the current channel, preventing everyone from speaking in it.')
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
				embeds: [errorEmbed(t('commands/lock:cannotLock'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/lock:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const settings = await getSettings(interaction.guildId);
		if (channel.id === settings.honeypotChannelId) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/lock:cannotLock'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (await isChannelLockedDown(channel.id)) {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/lock:lockedByLockdown'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (await isChannelLocked(channel.id)) {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/lock:alreadyLocked'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const locked = await lockChannel(channel, t('commands/lock:auditReason', { tag: interaction.user.tag }));

			if (!locked) {
				await interaction.editReply({
					embeds: [errorEmbed(t('commands/lock:failed'))],
				});
				return;
			}

			const logEntry = new EmbedBuilder()
				.setTitle(t('logs:titles.channelLocked'))
				.setColor(0x000000)
				.addFields(
					{ name: t('logs:fields.moderator'), value: `<@${interaction.user.id}>`, inline: true },
					{ name: t('logs:fields.channel'), value: `<#${channel.id}>`, inline: true },
				)
				.setTimestamp();

			await logEmbed(interaction.guild, logEntry);

			await interaction.editReply({ embeds: [successEmbed(t('commands/lock:success'))] });
		} catch (error) {
			logger.error(error);
			await interaction.editReply({
				embeds: [errorEmbed(t('commands/lock:failed'))],
			});
		}
	}
}
