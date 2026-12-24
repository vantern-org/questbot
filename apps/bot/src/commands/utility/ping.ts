// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import { t } from '#lib/i18n.js';
import { infoEmbed } from '#utils/embeds.js';
import { emojis } from '#utils/emojis.js';

export class PingCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) => builder.setName('ping').setDescription("Return the bot's latency."));
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply();

		const reply = await interaction.fetchReply();

		const ping = reply.createdTimestamp - interaction.createdTimestamp;
		const shardId = interaction.client.shard?.ids?.[0];

		await interaction.editReply({
			embeds: [
				infoEmbed(
					t('commands/ping:stats', {
						serverEmoji: emojis.server,
						ping,
						wsEmoji: emojis.arrowRightLeft,
						wsPing: interaction.client.ws.ping,
						shardEmoji: emojis.stone,
						shard: typeof shardId === 'number' ? shardId : t('commands/ping:notAvailable'),
					}),
				),
			],
		});
	}
}
