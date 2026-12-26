// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { AttachmentBuilder, EmbedBuilder, type Message, MessageFlags, PermissionsBitField } from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { logEmbed } from '#lib/logging.js';
import { formatTranscript } from '#lib/transcripts.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class PurgeCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('purge')
				.setDescription('Purge messages up to 14d old from a channel.')
				.addIntegerOption((option) =>
					option
						.setName('amount')
						.setDescription('The number of messages to purge')
						.setRequired(true)
						.setMinValue(1)
						.setMaxValue(1000),
				)
				.addBooleanOption((option) =>
					option.setName('images').setDescription('Set to true to only purge messages with images.').setRequired(false),
				)
				.addBooleanOption((option) =>
					option.setName('bots').setDescription('Set to true to only purge messages from bots.').setRequired(false),
				)
				.addBooleanOption((option) =>
					option.setName('users').setDescription('Set to true to only purge messages from users.').setRequired(false),
				)
				.addUserOption((option) =>
					option.setName('user').setDescription('The user whose messages to purge.').setRequired(false),
				)
				.addRoleOption((option) =>
					option.setName('role').setDescription('The role whose messages to purge.').setRequired(false),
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

		if (!channel || !('messages' in channel)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/purge:noAccess'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (
			!member ||
			!('permissions' in member) ||
			!channel.permissionsFor(member)?.has(PermissionsBitField.Flags.ManageMessages)
		) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/purge:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const amount = interaction.options.getInteger('amount', true);
		const images = interaction.options.getBoolean('images') ?? false;
		const bots = interaction.options.getBoolean('bots') ?? false;
		const users = interaction.options.getBoolean('users') ?? false;
		const user = interaction.options.getUser('user');
		const role = interaction.options.getRole('role');

		if (bots && users) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/purge:conflictingFilters'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await interaction.editReply({ embeds: [infoEmbed(t('commands/purge:purging', { amount }))] });

		const deletedMessages: Message[] = [];
		let failed = false;

		try {
			let before: string | undefined;

			while (deletedMessages.length < amount) {
				const messages = await channel.messages.fetch({
					limit: 100,
					...(before && { before }),
				});

				if (messages.size === 0) break;

				before = messages.last()?.id;
				const matches = messages
					.filter(
						(message) =>
							(!images || message.attachments.some((attachment) => attachment.contentType?.startsWith('image/'))) &&
							(!bots || message.author.bot) &&
							(!users || !message.author.bot) &&
							(!user || message.author.id === user.id) &&
							(!role || message.member?.roles.cache.has(role.id) === true),
					)
					.first(amount - deletedMessages.length);

				if (matches.length > 0) {
					const deleted = await channel.bulkDelete(matches, true);
					deletedMessages.push(...matches.filter((message) => deleted.has(message.id)));

					await interaction.editReply({
						embeds: [infoEmbed(t('commands/purge:progress', { deleted: deletedMessages.length, amount }))],
					});

					if (deleted.size < matches.length) break;
				}

				if (messages.size < 100) break;
			}
		} catch (err) {
			logger.error(err);
			failed = true;
		}

		if (!failed || deletedMessages.length > 0) {
			const logEntry = new EmbedBuilder()
				.setTitle(t('commands/purge:logTitle'))
				.setColor(0xff6962)
				.addFields(
					{ name: t('logs:fields.moderator'), value: `<@${interaction.user.id}>`, inline: true },
					{ name: t('logs:fields.channel'), value: channel.toString(), inline: true },
					{ name: t('logs:fields.count'), value: `${deletedMessages.length}`, inline: true },
				)
				.setTimestamp();

			const files: AttachmentBuilder[] = [];

			if (deletedMessages.length > 0) {
				const transcript = formatTranscript(
					[
						t('commands/purge:transcript.header', { channel: channel.name }),
						t('commands/purge:transcript.purged', { date: new Date().toLocaleString() }),
						t('commands/purge:transcript.moderator', { userId: interaction.user.id }),
						t('commands/purge:transcript.count', { count: deletedMessages.length }),
					],
					deletedMessages.reverse(), // most recent message first
				);

				files.push(new AttachmentBuilder(Buffer.from(transcript), { name: `purge-${channel.name}-transcript.txt` }));
			}

			await logEmbed(interaction.guild, logEntry, files);
		}

		await interaction.editReply({
			embeds: [
				failed
					? errorEmbed(t('commands/purge:failed'))
					: successEmbed(t('commands/purge:success', { deleted: deletedMessages.length })),
			],
		});
	}
}
