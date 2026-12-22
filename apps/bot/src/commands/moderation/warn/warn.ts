// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	EmbedBuilder,
	type GuildMember,
	MessageFlags,
	PermissionFlagsBits,
	PermissionsBitField,
} from 'discord.js';
import ms, { type StringValue } from 'ms';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { logEmbed, truncate } from '#lib/logging.js';
import { createWarn } from '#lib/warns.js';
import { runConfirmedAction } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class WarnCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('warn')
				.setDescription('Warn someone in the discord server.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
				.addUserOption((option) => option.setName('member').setDescription('Select a member to warn').setRequired(true))
				.addStringOption((option) =>
					option.setName('reason').setDescription('Provide a reason for their warn').setMaxLength(512),
				)
				.addStringOption((option) =>
					option.setName('duration').setDescription('Specify a duration for the warn').setMaxLength(20),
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
				embeds: [errorEmbed(t('commands/warn:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const targetMember = interaction.options.getMember('member') as GuildMember;
		const reason = interaction.options.getString('reason') ?? t('common:noReason');
		const durationStr = interaction.options.getString('duration') as StringValue;
		const duration = durationStr ? ms(durationStr) : null;
		const expiresAt = duration ? new Date(Date.now() + duration) : null;

		if (durationStr && (typeof duration !== 'number' || Number.isNaN(duration))) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:invalidDuration'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!targetMember) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:notInServer'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (targetMember.id === interaction.user.id) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/warn:self'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (targetMember.id === interaction.guild.ownerId) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/warn:owner'))],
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
				embeds: [errorEmbed(t('commands/warn:notWarnable'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const confirm = new ButtonBuilder()
			.setCustomId('confirm')
			.setLabel(t('commands/warn:confirmButton'))
			.setStyle(ButtonStyle.Danger);
		const cancel = new ButtonBuilder()
			.setCustomId('cancel')
			.setLabel(t('common:buttons.cancel'))
			.setStyle(ButtonStyle.Secondary);
		const row = new ActionRowBuilder<ButtonBuilder>().addComponents(cancel, confirm);

		const response = await interaction.reply({
			embeds: [infoEmbed(t('commands/warn:confirm', { userId: targetMember.user.id, reason }))],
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
						await createWarn(
							interaction.guild.id,
							interaction.guild.name,
							targetMember.id,
							interaction.user.id,
							reason,
							expiresAt,
						);
						await targetMember
							.send(
								expiresAt
									? t('commands/warn:dmExpires', {
											guild: interaction.guild.name,
											reason,
											unix: Math.floor(expiresAt.getTime() / 1000),
										})
									: t('commands/warn:dm', { guild: interaction.guild.name, reason }),
							)
							.catch(() => {});

						const logEntry = new EmbedBuilder()
							.setTitle(t('logs:titles.memberWarned'))
							.setColor(0xfac898)
							.addFields(
								{ name: t('logs:fields.member'), value: `<@${targetMember.id}>`, inline: true },
								{ name: t('logs:fields.moderator'), value: `<@${interaction.user.id}>`, inline: true },
								{ name: t('logs:fields.reason'), value: truncate(reason) || '-', inline: false },
							)
							.setTimestamp();

						if (expiresAt) {
							logEntry.addFields({
								name: t('logs:fields.expires'),
								value: `<t:${Math.floor(expiresAt.getTime() / 1000)}:R>`,
								inline: true,
							});
						}

						await logEmbed(interaction.guild, logEntry);
					},
					{
						success: successEmbed(t('commands/warn:success', { userId: targetMember.id, reason })),
						error: errorEmbed(t('commands/warn:failed', { userId: targetMember.id })),
						allowedMentions: { parse: [], users: [targetMember.user.id] },
					},
				);
			} else if (confirmation.customId === 'cancel') {
				await confirmation.update({ embeds: [infoEmbed(t('common:cancelled'))], components: [] });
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
