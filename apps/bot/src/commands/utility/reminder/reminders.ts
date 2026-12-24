// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { MessageFlags } from 'discord.js';
import { t } from '#lib/i18n.js';
import { getReminders } from '#lib/reminders.js';
import { errorEmbed, infoEmbed } from '#utils/embeds.js';

export class RemindersCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder.setName('reminders').setDescription('List your current reminders.'),
		);
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		const reminders = interaction.inCachedGuild()
			? await getReminders(interaction.user.id, interaction.guild.id)
			: await getReminders(interaction.user.id);

		if (reminders.length === 0) {
			await interaction.reply({
				embeds: [
					errorEmbed(interaction.inCachedGuild() ? t('commands/reminders:noneInServer') : t('commands/reminders:none')),
				],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const lines = reminders.map((r) => {
			const unix = Math.floor(r.remindAt.getTime() / 1000);
			return t('commands/reminders:line', { unix, message: r.message, id: r.id });
		});

		await interaction.reply({
			embeds: [infoEmbed(t('commands/reminders:header', { lines: lines.join('\n') }))],
			flags: MessageFlags.Ephemeral,
		});
	}
}
