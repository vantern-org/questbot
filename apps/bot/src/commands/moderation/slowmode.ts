// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { MessageFlags, PermissionFlagsBits, PermissionsBitField, type SlashCommandStringOption } from 'discord.js';
import ms, { type StringValue } from 'ms';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { errorEmbed, successEmbed } from '#utils/embeds.js';

const MAX_SLOWMODE_SECONDS = 21_600;

export class SlowmodeCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('slowmode')
				.setDescription('Set or clear the slowmode for the current channel.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
				.addStringOption((option: SlashCommandStringOption) =>
					option
						.setName('duration')
						.setDescription('Provide a duration for slowmode, or leave blank to remove it')
						.setMaxLength(20),
				),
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

		const member = interaction.member;
		const channel = interaction.channel;

		if (!channel || !('setRateLimitPerUser' in channel)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/slowmode:unsupported'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (
			!member ||
			!('permissions' in member) ||
			!channel.permissionsFor(member)?.has(PermissionsBitField.Flags.ManageChannels)
		) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/slowmode:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const durationStr = interaction.options.getString('duration') as StringValue;
		const durationMs = durationStr ? ms(durationStr) : null;

		if (durationStr && (typeof durationMs !== 'number' || Number.isNaN(durationMs))) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:invalidDuration'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const slowmodeSeconds = durationStr ? Math.floor((durationMs ?? 0) / 1000) : 0;

		if (slowmodeSeconds < 0 || slowmodeSeconds > MAX_SLOWMODE_SECONDS) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/slowmode:range'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		try {
			await channel.setRateLimitPerUser(slowmodeSeconds);

			await interaction.reply({
				embeds: [
					successEmbed(
						slowmodeSeconds === 0
							? t('commands/slowmode:cleared', { channelId: channel.id })
							: t('commands/slowmode:set', { count: slowmodeSeconds, channelId: channel.id }),
					),
				],
				flags: MessageFlags.Ephemeral,
			});
		} catch (error) {
			logger.error(error);
			await interaction.reply({
				embeds: [errorEmbed(t('commands/slowmode:failed'))],
				flags: MessageFlags.Ephemeral,
			});
		}
	}
}
