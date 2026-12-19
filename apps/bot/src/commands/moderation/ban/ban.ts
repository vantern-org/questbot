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
import { scheduleUnban } from '#lib/banScheduler.js';
import { applyBan, createBan, markBotBan } from '#lib/bans.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { runConfirmedAction } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class BanCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('ban')
				.setDescription('Ban someone from the discord server.')
				.setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
				.addUserOption((option: SlashCommandUserOption) =>
					option.setName('member').setDescription('Select a member to ban').setRequired(true),
				)
				.addStringOption((option: SlashCommandStringOption) =>
					option.setName('reason').setDescription('Provide a reason for their ban').setMaxLength(512),
				)
				.addStringOption((option: SlashCommandStringOption) =>
					option.setName('duration').setDescription('Provide a duration for their ban (if needed)').setMaxLength(20),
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

		if (!member.permissions.has(PermissionsBitField.Flags.BanMembers)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/ban:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const targetMember = interaction.options.getMember('member') as GuildMember;
		const reason = interaction.options.getString('reason') ?? t('common:noReason');

		const durationStr = interaction.options.getString('duration') as StringValue;
		const duration = durationStr ? ms(durationStr) : null;
		const expiresAt = duration ? new Date(Date.now() + duration) : null;

		if (!targetMember) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:notInServer'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (targetMember.id === interaction.user.id) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/ban:self'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (targetMember.id === interaction.guild.ownerId) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/ban:owner'))],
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

		if (!targetMember.bannable) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/ban:notBannable'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const confirm = new ButtonBuilder()
			.setCustomId('confirm')
			.setLabel(t('commands/ban:confirmButton'))
			.setStyle(ButtonStyle.Danger);
		const cancel = new ButtonBuilder()
			.setCustomId('cancel')
			.setLabel(t('common:buttons.cancel'))
			.setStyle(ButtonStyle.Secondary);
		const row = new ActionRowBuilder<ButtonBuilder>().addComponents(cancel, confirm);

		const response = await interaction.reply({
			embeds: [infoEmbed(t('commands/ban:confirm', { userId: targetMember.id, reason }))],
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
						const ban = await createBan(
							interaction.guild.id,
							interaction.guild.name,
							targetMember.id,
							expiresAt,
							reason,
						);
						await scheduleUnban(ban);
						markBotBan(interaction.guild.id, targetMember.id); // needed so guildBanAdd doesn't remove Quest's ban record and temp ban timer
						await applyBan(interaction.guild, targetMember.id, reason);
						await targetMember
							.send(
								expiresAt
									? t('commands/ban:dmExpires', {
											guild: interaction.guild.name,
											reason,
											unix: Math.floor(expiresAt.getTime() / 1000),
										})
									: t('commands/ban:dm', { guild: interaction.guild.name, reason }),
							)
							.catch(() => {});
					},
					{
						success: successEmbed(t('commands/ban:success', { userId: targetMember.user.id, reason })),
						error: errorEmbed(t('commands/ban:failed', { userId: targetMember.user.id, reason })),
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
