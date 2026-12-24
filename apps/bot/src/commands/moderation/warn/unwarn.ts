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
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { getWarn, removeWarn } from '#lib/warns.js';
import { runConfirmedAction } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

export class UnwarnCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('unwarn')
				.setDescription('Unwarn someone in the discord server.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
				.addStringOption((option: SlashCommandStringOption) =>
					option.setName('id').setDescription('The ID of the warn to remove').setRequired(true).setMaxLength(36),
				)
				.addStringOption((option: SlashCommandStringOption) =>
					option.setName('reason').setDescription('Provide a reason for removing the warn').setMaxLength(512),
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
				embeds: [errorEmbed(t('commands/unwarn:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const warnId = interaction.options.getString('id', true);
		const reason = interaction.options.getString('reason') ?? t('common:noReason');

		const warn = await getWarn(warnId, interaction.guild.id);

		if (!warn) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/unwarn:notFound'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (warn.userId === interaction.user.id) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/unwarn:own'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const targetMember =
			interaction.guild.members.cache.get(warn.userId) ??
			(await interaction.guild.members.fetch(warn.userId).catch(() => null));

		if (targetMember) {
			if (targetMember.id === interaction.guild.ownerId) {
				await interaction.reply({
					embeds: [errorEmbed(t('commands/unwarn:owner'))],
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
		}

		const confirm = new ButtonBuilder()
			.setCustomId('confirm')
			.setLabel(t('commands/unwarn:confirmButton'))
			.setStyle(ButtonStyle.Danger);
		const cancel = new ButtonBuilder()
			.setCustomId('cancel')
			.setLabel(t('common:buttons.cancel'))
			.setStyle(ButtonStyle.Secondary);
		const row = new ActionRowBuilder<ButtonBuilder>().addComponents(cancel, confirm);

		const response = await interaction.reply({
			embeds: [
				infoEmbed(
					t('commands/unwarn:confirm', {
						userId: warn.userId,
						reason,
						warnReason: warn.reason,
						unix: Math.floor(warn.createdAt.getTime() / 1000),
					}),
				),
			],
			allowedMentions: { parse: [], users: [warn.userId] },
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
						await removeWarn(warn.id);
						const user = await interaction.client.users.fetch(warn.userId);
						await user
							.send(t('commands/unwarn:dm', { warnReason: warn.reason, guild: interaction.guild.name, reason }))
							.catch(() => {});
					},
					{
						success: successEmbed(t('commands/unwarn:success', { warnId: warn.id, userId: warn.userId, reason })),
						error: errorEmbed(t('commands/unwarn:failed', { warnId: warn.id, userId: warn.userId })),
						allowedMentions: { parse: [], users: [warn.userId] },
					},
					(err) => logger.error(`Failed to remove warn ${warn.id}:`, err),
				);
			} else if (confirmation.customId === 'cancel') {
				await confirmation.update({
					embeds: [infoEmbed(t('common:cancelled'))],
					components: [],
				});
			}
		} catch {
			await interaction.editReply({
				embeds: [errorEmbed(t('common:noResponse'))],
				components: [],
			});
		}
	}
}
