// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	type GuildMember,
	MessageFlags,
	PermissionFlagsBits,
	PermissionsBitField,
	type SlashCommandStringOption,
	type SlashCommandUserOption,
} from 'discord.js';
import ms, { type StringValue } from 'ms';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { createMute, enforceMute } from '#lib/mutes.js';
import { runConfirmedAction } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class MuteCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('mute')
				.setDescription('Mute someone in the discord server.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
				.addUserOption((option: SlashCommandUserOption) =>
					option.setName('member').setDescription('Select a member to mute').setRequired(true),
				)
				.addStringOption((option: SlashCommandStringOption) =>
					option
						.setName('duration')
						.setDescription('Specify a duration for the mute')
						.setRequired(true)
						.setMaxLength(20),
				)
				.addStringOption((option: SlashCommandStringOption) =>
					option.setName('reason').setDescription('Provide a reason for their mute').setMaxLength(512),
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

		const member = interaction.member as GuildMember;

		if (!member.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/mute:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const targetMember = interaction.options.getMember('member') as GuildMember;
		const reason = interaction.options.getString('reason') ?? t('common:noReason');
		const durationStr = interaction.options.getString('duration', true) as StringValue;
		const duration = ms(durationStr);

		if (!targetMember) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:notInServer'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (typeof duration !== 'number' || Number.isNaN(duration) || duration <= 0) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:invalidDuration'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const max = ms('180d');
		if (duration > max) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/mute:durationTooLong'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const expiresAt = new Date(Date.now() + duration);

		if (targetMember.id === interaction.user.id) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/mute:self'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (targetMember.id === interaction.guild.ownerId) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/mute:owner'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (member.roles.highest.position <= targetMember.roles.highest.position) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:higherRole'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!targetMember.moderatable) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/mute:notMutable'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const confirm = new ButtonBuilder()
			.setCustomId('confirm')
			.setLabel(t('commands/mute:confirmButton'))
			.setStyle(ButtonStyle.Danger);
		const cancel = new ButtonBuilder()
			.setCustomId('cancel')
			.setLabel(t('common:buttons.cancel'))
			.setStyle(ButtonStyle.Secondary);
		const row = new ActionRowBuilder<ButtonBuilder>().addComponents(cancel, confirm);

		const response = await interaction.reply({
			embeds: [infoEmbed(t('commands/mute:confirm', { userId: targetMember.user.id, reason }))],
			allowedMentions: { parse: [], users: [targetMember.user.id] },
			components: [row],
			withResponse: true,
		});

		const collectorFilter = (i: { user: { id: string } }) => i.user.id === interaction.user.id;

		try {
			const confirmation = await import('#utils/collectors.js').then((m) =>
				m.awaitMessageComponentSafe(response.resource!.message!, { filter: collectorFilter, time: 60_000 }),
			);

			if (!confirmation) {
				await interaction.editReply({
					embeds: [errorEmbed(t('common:noResponse'))],
					components: [],
				});
				return;
			}

			if (confirmation.customId === 'confirm') {
				await runConfirmedAction(
					confirmation,
					interaction,
					async () => {
						await createMute(interaction.guild.id, interaction.guild.name, targetMember.id, expiresAt, reason);

						await targetMember
							.send(
								expiresAt
									? t('commands/mute:dmExpires', {
											guild: interaction.guild.name,
											reason,
											unix: Math.floor(expiresAt.getTime() / 1000),
										})
									: t('commands/mute:dm', { guild: interaction.guild.name, reason }),
							)
							.catch(() => {});

						await enforceMute(interaction.guild, targetMember.id);
					},
					{
						success: successEmbed(
							expiresAt
								? t('commands/mute:successExpires', {
										userId: targetMember.user.id,
										reason,
										unix: Math.floor(expiresAt.getTime() / 1000),
									})
								: t('commands/mute:success', { userId: targetMember.user.id, reason }),
						),
						error: errorEmbed(t('commands/mute:failed', { userId: targetMember.user.id, reason })),
						allowedMentions: { parse: [], users: [targetMember.user.id] },
					},
				);
			} else if (confirmation.customId === 'cancel') {
				await confirmation.update({
					embeds: [infoEmbed(t('common:cancelled'))],
					components: [],
				});
			}
		} catch (err) {
			logger.error(err);
			await interaction.editReply({
				embeds: [errorEmbed(t('common:noResponse'))],
				components: [],
			});
		}
	}
}
