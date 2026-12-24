// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Prisma, prisma } from '@questbot/database';
import {
	ChannelType,
	EmbedBuilder,
	type ForumChannel,
	type Guild,
	type GuildBasedChannel,
	type GuildTextBasedChannel,
	type MediaChannel,
	PermissionFlagsBits,
	type Role,
	type ThreadChannel,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { getSettings } from '#lib/settings.js';

export type LockdownResult = { affected: number; skipped: number };

type LockableChannel = Exclude<GuildTextBasedChannel, ThreadChannel>;
type LockdownChannel = LockableChannel | ForumChannel | MediaChannel;

// all permissions that will be locked for @everyone
const LOCK_PERMISSIONS = [
	'SendMessages',
	'SendMessagesInThreads',
	'CreatePublicThreads',
	'CreatePrivateThreads',
] as const;

type LockPermission = (typeof LOCK_PERMISSIONS)[number];
type OverwriteValues = Record<LockPermission, boolean | null>;

const LOCKED_VALUES: OverwriteValues = {
	SendMessages: false,
	SendMessagesInThreads: false,
	CreatePublicThreads: false,
	CreatePrivateThreads: false,
};

function isLockdownChannel(channel: GuildBasedChannel | null): channel is LockdownChannel {
	if (!channel || channel.isThread()) return false;

	return channel.isTextBased() || channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildMedia;
}

// current @everyone values so unlocking can put back whatever was there before
function snapshotOverwrites(channel: LockdownChannel, everyone: Role): OverwriteValues {
	const overwrite = channel.permissionOverwrites.cache.get(everyone.id);
	const values = {} as OverwriteValues;

	for (const permission of LOCK_PERMISSIONS) {
		if (overwrite?.allow.has(permission)) values[permission] = true;
		else if (overwrite?.deny.has(permission)) values[permission] = false;
		else values[permission] = null;
	}

	return values;
}

//NOTE: we deliberately overwrite the permissions even if they are changed during lockdown
function restoreValues(snapshot: Prisma.JsonValue | null): Partial<OverwriteValues> {
	// rows locked before snapshots existed only touched send perms so leave thread perms alone
	if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
		return { SendMessages: null, SendMessagesInThreads: null };
	}

	const values = {} as OverwriteValues;

	for (const permission of LOCK_PERMISSIONS) {
		const value = snapshot[permission];
		values[permission] = typeof value === 'boolean' ? value : null;
	}

	return values;
}

export async function isServerLocked(guildId: string): Promise<boolean> {
	const server = await prisma.server.findUnique({ where: { id: guildId }, select: { locked: true } });

	return server?.locked ?? false;
}

export async function isChannelLocked(channelId: string): Promise<boolean> {
	const channel = await prisma.channel.findUnique({ where: { id: channelId }, select: { locked: true } });

	return channel?.locked ?? false;
}

// checked so lock and lockdown dont mess eachother up
export async function isChannelLockedDown(channelId: string): Promise<boolean> {
	const channel = await prisma.channel.findUnique({ where: { id: channelId }, select: { lockedDown: true } });

	return channel?.lockedDown ?? false;
}

export async function lockChannel(channel: LockableChannel, reason: string): Promise<boolean> {
	const guild = channel.guild;
	const me = guild.members.me;
	if (!me) return false;

	if (!channel.isSendable() || !channel.permissionsFor(me).has(PermissionFlagsBits.ManageRoles)) return false;

	const everyonePerms = channel.permissionsFor(guild.roles.everyone);
	if (!everyonePerms.has(PermissionFlagsBits.SendMessages)) return false;
	if (!everyonePerms.has(PermissionFlagsBits.SendMessagesInThreads)) return false;

	const previous = snapshotOverwrites(channel, guild.roles.everyone);

	try {
		await channel.permissionOverwrites.edit(guild.roles.everyone, LOCKED_VALUES, { reason });
	} catch (error) {
		logger.error(error);
		return false;
	}

	const notice = new EmbedBuilder()
		.setTitle(t('lib/lockdown:channelLocked.title'))
		.setColor(0xff6962)
		.setDescription(t('lib/lockdown:channelLocked.description'));

	const message = await channel.send({ embeds: [notice] }).catch((err) => {
		logger.error(err);
		return null;
	});

	await prisma.server.upsert({
		where: { id: guild.id },
		create: { id: guild.id, name: guild.name },
		update: { name: guild.name },
	});

	await prisma.channel.upsert({
		where: { id: channel.id },
		create: {
			id: channel.id,
			guildId: guild.id,
			locked: true,
			lockdownMessageId: message?.id ?? null,
			lockOverwrites: previous,
		},
		update: { locked: true, lockdownMessageId: message?.id ?? null, lockOverwrites: previous },
	});

	return true;
}

export async function unlockChannel(channel: LockableChannel, reason: string): Promise<boolean> {
	const row = await prisma.channel.findUnique({ where: { id: channel.id } });
	if (!row?.locked) return false;

	try {
		await channel.permissionOverwrites.edit(channel.guild.roles.everyone, restoreValues(row.lockOverwrites), {
			reason,
		});
	} catch (error) {
		logger.error(error);
		return false;
	}

	if (row?.lockdownMessageId) await channel.messages.delete(row.lockdownMessageId).catch(() => {});

	await prisma.channel.update({
		where: { id: channel.id },
		data: { locked: false, lockdownMessageId: null, lockOverwrites: Prisma.DbNull },
	});

	return true;
}

export async function lockdownServer(guild: Guild, reason: string): Promise<LockdownResult> {
	const me = guild.members.me;
	if (!me) return { affected: 0, skipped: 0 };

	const everyone = guild.roles.everyone;
	const settings = await getSettings(guild.id);

	await prisma.server.upsert({
		where: { id: guild.id },
		create: { id: guild.id, name: guild.name, locked: true },
		update: { name: guild.name, locked: true },
	});

	const notice = new EmbedBuilder()
		.setTitle(t('lib/lockdown:serverLocked.title'))
		.setColor(0xff6962)
		.setDescription(t('lib/lockdown:serverLocked.description'))
		.setFooter({ text: t('lib/lockdown:serverLocked.footer') });

	const channels = await guild.channels.fetch();

	let affected = 0;
	let skipped = 0;

	for (const channel of channels.values()) {
		if (!isLockdownChannel(channel)) continue;
		if (channel.id === settings.honeypotChannelId) continue;

		const everyonePerms = channel.permissionsFor(everyone);
		if (!everyonePerms.has(PermissionFlagsBits.ViewChannel)) continue;
		if (!everyonePerms.has(PermissionFlagsBits.SendMessages)) continue;
		if (!everyonePerms.has(PermissionFlagsBits.SendMessagesInThreads)) continue;

		if (!channel.permissionsFor(me).has(PermissionFlagsBits.ManageRoles)) {
			skipped++;
			continue;
		}

		const previous = snapshotOverwrites(channel, everyone);

		try {
			await channel.permissionOverwrites.edit(everyone, LOCKED_VALUES, { reason });
		} catch (error) {
			logger.error(error);
			skipped++;
			continue;
		}

		const message = channel.isSendable()
			? await channel.send({ embeds: [notice] }).catch((err) => {
					logger.error(err);
					return null;
				})
			: null;

		await prisma.channel.upsert({
			where: { id: channel.id },
			create: {
				id: channel.id,
				guildId: guild.id,
				lockedDown: true,
				lockdownMessageId: message?.id ?? null,
				lockOverwrites: previous,
			},
			update: { lockedDown: true, lockdownMessageId: message?.id ?? null, lockOverwrites: previous },
		});

		affected++;
	}

	return { affected, skipped };
}

export async function unLockdown(guild: Guild, reason: string): Promise<LockdownResult> {
	const everyone = guild.roles.everyone;
	const locked = await prisma.channel.findMany({ where: { guildId: guild.id, lockedDown: true } });

	let affected = 0;
	let skipped = 0;

	for (const row of locked) {
		const channel = guild.channels.cache.get(row.id) ?? (await guild.channels.fetch(row.id).catch(() => null));

		if (isLockdownChannel(channel)) {
			try {
				await channel.permissionOverwrites.edit(everyone, restoreValues(row.lockOverwrites), { reason });

				if (row.lockdownMessageId && channel.isTextBased()) {
					await channel.messages.delete(row.lockdownMessageId).catch(() => {});
				}

				affected++;
			} catch (error) {
				logger.error(error);
				skipped++;
			}
		}

		await prisma.channel.update({
			where: { id: row.id },
			data: { lockedDown: false, lockdownMessageId: null, lockOverwrites: Prisma.DbNull },
		});
	}

	await prisma.server.updateMany({ where: { id: guild.id }, data: { locked: false } });

	return { affected, skipped };
}
