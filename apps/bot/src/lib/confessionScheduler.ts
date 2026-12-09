// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Client, Colors, EmbedBuilder } from 'discord.js';
import { getChannel } from '#utils/getChannel.js';
import { getShardInfo } from '#utils/sharding.js';
import { claimPendingConfession, getExpiredPendingConfessions } from './confessions.js';
import { logger } from './logger.js';
import { createShardQueue } from './queue.js';

export function initConfessionScheduler(client: Client): void {
	const queue = createShardQueue('confessions', client, async () => {
		await expirePendingConfessions(client);
	});

	queue
		.upsertJobScheduler('expire-pending-confessions', { pattern: '0 * * * *' }, { name: 'expire' }) // hourly
		.catch((err) => logger.error(err));
}

async function expirePendingConfessions(client: Client): Promise<void> {
	for (const { messageId, guildId, channelId } of await getExpiredPendingConfessions(getShardInfo(client))) {
		const pending = await claimPendingConfession(messageId);
		if (!pending) continue;

		const guild = client.guilds.cache.get(guildId);
		if (!guild) continue;

		const channel = await getChannel(guild.channels, channelId);
		if (!channel?.isTextBased()) continue;

		const message = await channel.messages.fetch(messageId).catch(() => null);
		if (!message?.embeds[0]) continue;

		const expiredEmbed = EmbedBuilder.from(message.embeds[0]).setTitle('Confession Expired').setColor(Colors.Grey);

		await message
			.edit({ embeds: [expiredEmbed], components: [] })
			.catch((error) => logger.error('Failed to mark pending confession as expired', { messageId, error }));
	}
}
