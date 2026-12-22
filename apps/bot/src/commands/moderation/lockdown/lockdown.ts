// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BucketScope, Command } from '@sapphire/framework';
import { EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { t } from '#lib/i18n.js';
import { isServerLocked, lockdownServer } from '#lib/lockdown.js';
import { logger } from '#lib/logger.js';
import { logEmbed } from '#lib/logging.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class LockdownCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, {
			...options,
			preconditions: ['devMode'],
			cooldownDelay: 30_000,
			cooldownLimit: 1,
			cooldownScope: BucketScope.Guild,
		});
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('lockdown')
				.setDescription('Lock down all channels in the server, preventing everyone from speaking.')
				.setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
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

		if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/lockdown:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (await isServerLocked(interaction.guildId)) {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/lockdown:alreadyLocked'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		// defer as we are about to change all channels perms
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { affected, skipped } = await lockdownServer(
				interaction.guild,
				t('commands/lockdown:auditReason', { tag: interaction.user.tag }),
			);

			const logEntry = new EmbedBuilder()
				.setTitle(t('logs:titles.serverLocked'))
				.setColor(0x000000)
				.addFields(
					{ name: t('logs:fields.moderator'), value: `<@${interaction.user.id}>`, inline: true },
					{ name: t('logs:fields.locked'), value: String(affected), inline: true },
					{ name: t('logs:fields.skipped'), value: String(skipped), inline: true },
				)
				.setTimestamp();

			await logEmbed(interaction.guild, logEntry);

			await interaction.editReply({
				embeds: [
					successEmbed(
						[
							t('commands/lockdown:success', { count: affected }),
							skipped ? t('commands/lockdown:skipped', { skipped }) : '',
						]
							.filter(Boolean)
							.join('\n'),
					),
				],
			});
		} catch (error) {
			logger.error(error);
			await interaction.editReply({
				embeds: [errorEmbed(t('commands/lockdown:failed'))],
			});
		}
	}
}
