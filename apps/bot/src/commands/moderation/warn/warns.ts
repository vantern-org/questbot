// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	type GuildMember,
	MessageFlags,
	PermissionFlagsBits,
	PermissionsBitField,
	type SlashCommandUserOption,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { getWarns } from '#lib/warns.js';
import { errorEmbed, infoEmbed } from '#utils/embeds.js';

export class WarnsCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('warns')
				.setDescription('View (someones) warns.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
				.addUserOption((option: SlashCommandUserOption) =>
					option.setName('member').setDescription('Member to view warns of'),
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
		const targetOption = interaction.options.getMember('member') as GuildMember;

		if (targetOption && targetOption.id !== interaction.user.id) {
			if (!member.permissions.has(PermissionsBitField.Flags.ModerateMembers)) {
				await interaction.reply({
					embeds: [errorEmbed(t('commands/warns:noPermission'))],
					flags: MessageFlags.Ephemeral,
				});
				return;
			}
		}

		const targetMember = targetOption ?? member;
		const active = await getWarns(interaction.guild.id, targetMember.id);

		if (active.length === 0) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/warns:none', { userId: targetMember.user.id }))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const lines = active.slice(0, 10).map((warn) => {
			const expires = warn.expiresAt
				? `<t:${Math.floor(warn.expiresAt.getTime() / 1000)}:R>`
				: t('commands/warns:never');
			return t('commands/warns:line', {
				reason: warn.reason ?? t('common:noReason'),
				moderatorId: warn.moderatorId,
				created: Math.floor(warn.createdAt.getTime() / 1000),
				expires,
				warnId: warn.id,
			});
		});

		const content = t('commands/warns:header', {
			count: active.length,
			userId: targetMember.user.id,
			lines: lines.join('\n'),
		});

		await interaction.reply({ embeds: [infoEmbed(content)], flags: MessageFlags.Ephemeral });
	}
}
