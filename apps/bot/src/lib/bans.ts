// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { prisma } from '@questbot/database';
import { AuditLogEvent, type Guild, PermissionFlagsBits } from 'discord.js';
import { logger } from './logger.js';

const pendingBotBans = new Map<string, number>();

export function markBotBan(guildId: string, userId: string) {
	const now = Date.now();
	for (const [key, expires] of pendingBotBans) {
		if (expires <= now) pendingBotBans.delete(key);
	}
	pendingBotBans.set(`${guildId}:${userId}`, now + 30_000);
}

export function consumeBotBan(guildId: string, userId: string): boolean {
	const key = `${guildId}:${userId}`;
	const expires = pendingBotBans.get(key);
	pendingBotBans.delete(key);
	return expires !== undefined && expires > Date.now();
}

export async function createBan(
	guildId: string,
	guildName: string,
	userId: string,
	expiresAt: Date | null,
	reason?: string,
) {
	await prisma.server.upsert({
		where: { id: guildId },
		create: { id: guildId, name: guildName },
		update: { name: guildName },
	});
	return prisma.ban.upsert({
		where: { guildId_userId: { guildId, userId } },
		create: { guildId, userId, expiresAt, reason },
		update: { expiresAt, reason, bannedAt: new Date() },
	});
}

export async function clearBans(guildId: string, userId: string) {
	return prisma.ban.deleteMany({
		where: { guildId, userId },
	});
}

export async function getBan(guildId: string, userId: string) {
	return prisma.ban.findUnique({
		where: { guildId_userId: { guildId, userId } },
	});
}

export async function getBans() {
	return prisma.ban.findMany({
		where: {
			OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
		},
	});
}

export async function applyBan(guild: Guild, userId: string, reason?: string): Promise<boolean> {
	const me = guild.members.me;
	if (!me?.permissions.has(PermissionFlagsBits.BanMembers)) return false;

	try {
		await guild.bans.create(userId, { reason: reason ?? undefined });
		return true;
	} catch {
		return false;
	}
}

export async function removeBan(guild: Guild, userId: string): Promise<boolean> {
	const me = guild.members.me;
	if (!me?.permissions.has(PermissionFlagsBits.BanMembers)) return false;

	try {
		await guild.bans.remove(userId);
	} catch {}

	await clearBans(guild.id, userId);
	return true;
}

// checks the audit log for an unban made while the bot was offline
export async function hasMissedUnban(guild: Guild, userId: string, since: Date): Promise<boolean> {
	if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return false;

	let before: string | undefined;
	while (true) {
		const logs = await guild
			.fetchAuditLogs({ type: AuditLogEvent.MemberBanRemove, limit: 100, before })
			.catch((err) => {
				logger.error(err);
				return null;
			});
		if (!logs) return false;

		for (const entry of logs.entries.values()) {
			if (entry.createdTimestamp <= since.getTime()) return false;
			if (entry.targetId === userId) return true;
		}

		if (logs.entries.size < 100) return false;
		before = logs.entries.last()?.id;
	}
}
