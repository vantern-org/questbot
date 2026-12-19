// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	type GuildMember,
	MessageFlags,
	PermissionFlagsBits,
	PermissionsBitField,
	type SlashCommandStringOption,
	type SlashCommandUserOption,
} from 'discord.js';
import { containsBlockedWord } from '#lib/automod.js';
import { t } from '#lib/i18n.js';
import { errorEmbed, successEmbed } from '#utils/embeds.js';

export class NickCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('nick')
				.setDescription("Change a member's nickname.")
				.setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
				.addUserOption((option: SlashCommandUserOption) =>
					option.setName('member').setDescription('Select a member to change their nickname').setRequired(true),
				)
				.addStringOption((option: SlashCommandStringOption) =>
					option.setName('nickname').setDescription('Nickname (leave empty to reset)').setMaxLength(32),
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

		if (!member.permissions.has(PermissionsBitField.Flags.ManageNicknames)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/nick:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const targetMember = interaction.options.getMember('member');
		const nickname = interaction.options.getString('nickname') ?? null;

		if (!targetMember) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:notInServer'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (targetMember.id === interaction.guild.ownerId) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/nick:owner'))],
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

		if (!targetMember.manageable) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/nick:notManageable'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (nickname && (await containsBlockedWord(interaction.guild.id, nickname))) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/nick:blocked'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		try {
			await targetMember.setNickname(nickname);
			await interaction.reply({
				embeds: [
					successEmbed(
						nickname
							? t('commands/nick:set', { userId: targetMember.user.id, nickname })
							: t('commands/nick:reset', { userId: targetMember.user.id }),
					),
				],
				flags: MessageFlags.Ephemeral,
			});
		} catch {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/nick:failed', { userId: targetMember.user.id }))],
				flags: MessageFlags.Ephemeral,
			});
		}
	}
}
