// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { EmbedBuilder, MessageFlags, type SlashCommandBuilder, type SlashCommandSubcommandBuilder } from 'discord.js';
import { t } from '#lib/i18n.js';
import { Colors, errorEmbed } from '#utils/embeds.js';
import { ASSET_SIZE, replyWithAsset, toUnix } from '#utils/profile.js';

export class ServerCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder: SlashCommandBuilder) =>
			builder
				.setName('server')
				.setDescription("View the server's icon, banner, or info.")
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand.setName('icon').setDescription("Easily download or view the server's icon."),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand.setName('banner').setDescription("Easily download or view the server's banner."),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand.setName('info').setDescription('View information about this server.'),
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

		await interaction.deferReply();

		const guild = interaction.guild;
		const subcommand = interaction.options.getSubcommand();

		if (subcommand === 'icon') {
			await replyWithAsset(
				interaction,
				guild.name,
				guild.id,
				guild.iconURL({ size: ASSET_SIZE }),
				t('commands/server:noIcon', { guild: guild.name }),
			);
			return;
		}

		if (subcommand === 'banner') {
			await replyWithAsset(
				interaction,
				guild.name,
				guild.id,
				guild.bannerURL({ size: ASSET_SIZE }),
				t('commands/server:noBanner', { guild: guild.name }),
			);
			return;
		}

		if (subcommand === 'info') {
			const created = toUnix(guild.createdTimestamp);
			const lines = [
				t('commands/server:info.owner', { ownerId: guild.ownerId }),
				t('commands/server:info.created', { created }),
				t('commands/server:info.members', { count: guild.memberCount }),
				t('commands/server:info.boosts', { count: guild.premiumSubscriptionCount ?? 0, tier: guild.premiumTier }),
			];

			const embed = new EmbedBuilder()
				.setColor(Colors.info)
				.setTitle(guild.name)
				.setThumbnail(guild.iconURL({ size: ASSET_SIZE }))
				.setDescription(lines.join('\n'))
				.setFooter({ text: t('common:idFooter', { id: guild.id }) });

			await interaction.editReply({ embeds: [embed] });
		}
	}
}
