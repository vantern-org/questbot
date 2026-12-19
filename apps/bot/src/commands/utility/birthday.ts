// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	MessageFlags,
	type SlashCommandBuilder,
	type SlashCommandIntegerOption,
	type SlashCommandSubcommandBuilder,
} from 'discord.js';
import { isValidDate, removeBirthday, setBirthday } from '#lib/birthdays.js';
import { formatDate, t } from '#lib/i18n.js';
import { getSettings } from '#lib/settings.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

function monthName(month: number): string {
	return formatDate(Date.UTC(2024, month - 1, 1), { month: 'long', timeZone: 'UTC' });
}

function birthdayDate(day: number, month: number): string {
	return formatDate(Date.UTC(2024, month - 1, day), { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export class BirthdayCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder: SlashCommandBuilder) =>
			builder
				.setName('birthday')
				.setDescription(`Let everyone know when it's your birthday!`)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('set')
						.setDescription('Set your birthday.')
						.addIntegerOption((option: SlashCommandIntegerOption) =>
							option.setName('day').setDescription('Day of the month').setRequired(true).setMinValue(1).setMaxValue(31),
						)
						.addIntegerOption((option: SlashCommandIntegerOption) =>
							option
								.setName('month')
								.setDescription('Month of the year')
								.setRequired(true)
								.setMinValue(1)
								.setMaxValue(12),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand.setName('remove').setDescription('Remove your birthday.'),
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

		if (interaction.options.getSubcommand() === 'remove') {
			await removeBirthday(interaction.user.id);

			await interaction.reply({
				embeds: [successEmbed(t('commands/birthday:removed'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const day = interaction.options.getInteger('day', true);
		const month = interaction.options.getInteger('month', true);

		if (!isValidDate(day, month)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/birthday:invalidDay', { month: monthName(month), day }))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await setBirthday(interaction.user.id, day, month);

		const settings = await getSettings(interaction.guild.id);
		const note =
			settings.birthdayEnabled && settings.birthdayChannelId
				? t('commands/birthday:noteEnabled', { channelId: settings.birthdayChannelId })
				: t('commands/birthday:noteDisabled');

		await interaction.reply({
			embeds: [infoEmbed(t('commands/birthday:set', { date: birthdayDate(day, month), note }))],
			flags: MessageFlags.Ephemeral,
		});
	}
}
