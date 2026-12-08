// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Prisma, prisma } from '@questbot/database';
import type { Client } from 'discord.js';
import { getShardInfo, type ShardInfo, shardOwns } from '#utils/sharding.js';
import { clearBans, getBan, hasMissedUnban, removeBan } from './bans.js';
import { logger } from './logger.js';
import { createShardQueue } from './queue.js';

interface UnbanJob {
	guildId: string;
	userId: string;
	expiresAt: number;
}

let queue: ReturnType<typeof createShardQueue<UnbanJob>> | undefined;

export function initBanScheduler(client: Client): void {
	queue = createShardQueue<UnbanJob>('unbans', client, async (job) => {
		const ban = job.id ? await prisma.ban.findUnique({ where: { id: job.id } }) : null;
		if (!ban?.expiresAt || ban.expiresAt.getTime() !== job.data.expiresAt) return;

		const guild = client.guilds.cache.get(job.data.guildId);
		if (guild && !(await hasMissedUnban(guild, job.data.userId, ban.bannedAt))) {
			await removeBan(guild, job.data.userId);
		} else {
			await prisma.ban.deleteMany({ where: { id: ban.id } });
		}
	});

	reconcile(getShardInfo(client)).catch((err) => logger.error(err));
}

async function reconcile(shard: ShardInfo): Promise<void> {
	const pending = await prisma.$queryRaw<Prisma.BanModel[]>`
		SELECT * FROM "Ban"
		WHERE "expiresAt" IS NOT NULL
			AND ${shardOwns(Prisma.sql`"guildId"::bigint`, shard)}
	`;

	for (const ban of pending) {
		await scheduleUnban(ban);
	}
}

export async function scheduleUnban(ban: {
	id: string;
	guildId: string;
	userId: string;
	expiresAt: Date | null;
}): Promise<void> {
	if (!ban.expiresAt || !queue) return;

	await unscheduleUnban(ban.id);

	const delay = Math.max(0, ban.expiresAt.getTime() - Date.now());
	await queue.add(
		'unban',
		{ guildId: ban.guildId, userId: ban.userId, expiresAt: ban.expiresAt.getTime() },
		{ jobId: ban.id, delay, removeOnComplete: true, removeOnFail: true },
	);
}

export async function unscheduleUnban(banId: string): Promise<void> {
	const job = await queue?.getJob(banId);
	await job?.remove().catch(() => {});
}

export async function discardBanRecord(guildId: string, userId: string): Promise<void> {
	const ban = await getBan(guildId, userId);
	if (!ban) return;

	await clearBans(guildId, userId);
	await unscheduleUnban(ban.id);
}
