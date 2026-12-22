// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { ActivityType, type Client, Events } from 'discord.js';
import { unbanJob } from '#lib/banScheduler.js';
import { birthdayJob } from '#lib/birthdayScheduler.js';
import { confessionExpiryJob } from '#lib/confessionScheduler.js';
import { giveawayJob } from '#lib/giveawayEvent.js';
import { logger } from '#lib/logger.js';
import { enforceMute, getActiveMutes } from '#lib/mutes.js';
import { purgeJob } from '#lib/purgeScheduler.js';
import { startScheduler } from '#lib/queue.js';
import { reminderJob } from '#lib/reminderScheduler.js';
import { heartbeat } from '#utils/heartbeat.js';
import { getShardInfo } from '#utils/sharding.js';

export class ReadyListener extends Listener<typeof Events.ClientReady> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, {
			...options,
			once: true,
			event: Events.ClientReady,
		});
	}

	public async run(client: Client<true>) {
		logger.log(`Ready! Logged in as ${client.user.tag}`);
		const statuses = (process.env.STATUS ?? '')
			.split(',')
			.map((status) => status.trim())
			.filter(Boolean);
		const shardStatus = process.env.SHARD_STATUS === 'true';

		const applyStatus = (status: string) => {
			client.user.setActivity({
				name: shardStatus ? `${status} | Shard ${client.shard?.ids?.[0] ?? 0}` : status,
				type: ActivityType.Custom,
			});
		};

		// all shards read the exact minute and apply the same status
		const currentStatus = () => statuses[Math.floor(Date.now() / (60 * 1000)) % statuses.length] ?? '';

		applyStatus(currentStatus());

		if (statuses.length > 1) {
			setInterval(() => applyStatus(currentStatus()), 5 * 1000); // checks the minute every 5s
		}

		client.application.emojis.fetch().catch((err) => logger.error(err)); // to know what emojis the bot has

		heartbeat(client);
		startScheduler(client, [reminderJob, giveawayJob, unbanJob, birthdayJob, confessionExpiryJob, purgeJob]).catch(
			(err) => logger.error(err),
		);

		const enforceMutes = async () => {
			const mutes = await getActiveMutes(getShardInfo(client));
			for (const mute of mutes) {
				const guild = client.guilds.cache.get(mute.guildId);
				if (guild) await enforceMute(guild, mute.userId).catch((err) => logger.error(err));
			}
		};

		await enforceMutes().catch((err) => logger.error(err));

		setInterval(
			() => {
				enforceMutes().catch((err) => logger.error(err));
			},
			30 * 60 * 1000,
		); // 30 min
	}
}
