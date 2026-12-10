// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Prisma, prisma } from '@questbot/database';
import { getShardInfo, type ShardInfo, shardOwns } from '#utils/sharding.js';
import { clearBans, getBan, hasMissedUnban, removeBan } from './bans.js';
import { defineJob } from './queue.js';

interface UnbanJob {
	banId: string;
	guildId: string;
	userId: string;
	expiresAt: number;
}

export const unbanJob = defineJob<UnbanJob>({
	name: 'unban',
	scope: 'shard',
	async run(data, client) {
		const ban = await prisma.ban.findUnique({ where: { id: data.banId } });
		if (!ban?.expiresAt || ban.expiresAt.getTime() !== data.expiresAt) return;

		const guild = client.guilds.cache.get(data.guildId);
		if (guild && !(await hasMissedUnban(guild, data.userId, ban.bannedAt))) {
			await removeBan(guild, data.userId);
		} else {
			await prisma.ban.deleteMany({ where: { id: ban.id } });
		}
	},
	onStart: (client) => reconcile(getShardInfo(client)),
});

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
	if (!ban.expiresAt) return;

	await unbanJob.schedule(
		ban.id,
		{ banId: ban.id, guildId: ban.guildId, userId: ban.userId, expiresAt: ban.expiresAt.getTime() },
		ban.expiresAt,
	);
}

export async function unscheduleUnban(banId: string): Promise<void> {
	await unbanJob.cancel(banId);
}

export async function discardBanRecord(guildId: string, userId: string): Promise<void> {
	const ban = await getBan(guildId, userId);
	if (!ban) return;

	await clearBans(guildId, userId);
	await unscheduleUnban(ban.id);
}
