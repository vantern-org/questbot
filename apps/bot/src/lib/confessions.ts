// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Prisma, prisma } from '@questbot/database';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	EmbedBuilder,
	type Message,
	type PublicThreadChannel,
	type TextChannel,
	type User,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { Colors } from '#utils/embeds.js';
import { type ShardInfo, shardOwns } from '#utils/sharding.js';

export function getModeratorIds() {
	return [
		...new Set(
			(process.env.MODERATORS ?? '')
				.split(',')
				.map((id) => id.trim())
				.filter(Boolean),
		),
	];
}

export async function storeConfession(context: Omit<Prisma.ConfessionModel, 'createdAt'>) {
	await prisma.confession.upsert({
		where: { messageId: context.messageId },
		create: context,
		update: context,
	});
}

export async function getConfession(messageId: string) {
	return prisma.confession.findUnique({
		where: { messageId },
		select: {
			guildId: true,
			channelId: true,
			messageId: true,
			threadId: true,
			creatorId: true,
		},
	});
}

export async function removeConfession(messageId: string) {
	await prisma.confession.deleteMany({
		where: { messageId },
	});
}

export async function removeConfessions(messageIds: string[]) {
	if (messageIds.length === 0) return;

	await prisma.confession.deleteMany({
		where: {
			messageId: {
				in: messageIds,
			},
		},
	});
}

export async function removeConfessionsByChannel(channelId: string) {
	await prisma.confession.deleteMany({
		where: { channelId },
	});
}

export async function isConfessionBlacklisted(userId: string) {
	return prisma.confessionBlacklist.findUnique({ where: { userId } });
}

export async function addConfessionBlacklist(userId: string, createdBy: string, reason?: string) {
	return prisma.confessionBlacklist.upsert({
		where: { userId },
		create: { userId, createdBy, reason },
		update: { createdBy, reason },
	});
}

export async function removeConfessionBlacklist(userId: string) {
	return prisma.confessionBlacklist.deleteMany({ where: { userId } });
}

const CONFESSION_REVIEW_TTL = 3 * 86_400_000; // 3d

export type PendingConfession = Prisma.PendingConfessionModel;

type ConfessionInput = { content: string; creator: User; anonymous: boolean };

export async function publishConfession(channel: TextChannel, options: ConfessionInput): Promise<Message<true>> {
	const embed = new EmbedBuilder().setTitle(t('lib/confessions:title')).setDescription(options.content).setTimestamp();

	if (!options.anonymous) {
		embed.setAuthor({ name: options.creator.displayName, iconURL: options.creator.displayAvatarURL() });
	}

	const message = await channel.send({ embeds: [embed] });

	let thread: PublicThreadChannel<false>;

	try {
		const threadName =
			options.content.replace(/\s+/g, ' ').slice(0, 20).toLowerCase() || t('lib/confessions:threadFallback');
		thread = await message.startThread({ name: threadName });
	} catch (error) {
		await message.delete().catch(() => null);
		throw error;
	}

	const reportButton = new ButtonBuilder()
		.setCustomId(`report-confession:${message.id}`)
		.setLabel(t('common:buttons.report'))
		.setStyle(ButtonStyle.Danger);

	try {
		await message.edit({ components: [new ActionRowBuilder<ButtonBuilder>().addComponents(reportButton)] });

		await storeConfession({
			guildId: channel.guild.id,
			channelId: channel.id,
			messageId: message.id,
			threadId: thread.id,
			creatorId: options.creator.id,
		});
	} catch (error) {
		await thread.delete().catch(() => null);
		await message.delete().catch(() => null);
		throw error;
	}

	return message;
}

export async function submitConfessionForApproval(channel: TextChannel, options: ConfessionInput) {
	const embed = new EmbedBuilder()
		.setTitle(t('lib/confessions:pendingTitle'))
		.setDescription(options.content)
		.addFields({
			name: t('logs:fields.author'),
			value: options.anonymous ? t('lib/confessions:anonymous') : `<@${options.creator.id}> (${options.creator.id})`,
		})
		.setColor(Colors.info)
		.setTimestamp();

	const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId('approve-confession')
			.setLabel(t('common:buttons.approve'))
			.setStyle(ButtonStyle.Success),
		new ButtonBuilder().setCustomId('deny-confession').setLabel(t('common:buttons.deny')).setStyle(ButtonStyle.Danger),
	);

	const message = await channel.send({ embeds: [embed], components: [row] });

	try {
		await prisma.pendingConfession.create({
			data: {
				messageId: message.id,
				guildId: channel.guild.id,
				channelId: channel.id,
				creatorId: options.creator.id,
				content: options.content,
				anonymous: options.anonymous,
			},
		});
	} catch (error) {
		await message.delete().catch(() => null);
		throw error;
	}

	return message;
}

export async function claimPendingConfession(messageId: string): Promise<PendingConfession | null> {
	try {
		return await prisma.pendingConfession.delete({ where: { messageId } });
	} catch (error) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return null;
		throw error;
	}
}

export async function restorePendingConfession(pending: PendingConfession) {
	await prisma.pendingConfession.upsert({
		where: { messageId: pending.messageId },
		create: pending,
		update: {},
	});
}

export async function removePendingConfessions(messageIds: string[]) {
	if (messageIds.length === 0) return;

	await prisma.pendingConfession.deleteMany({ where: { messageId: { in: messageIds } } });
}

export async function removePendingConfessionsByChannel(channelId: string) {
	await prisma.pendingConfession.deleteMany({ where: { channelId } });
}

export async function getExpiredPendingConfessions(shard: ShardInfo) {
	return prisma.$queryRaw<{ messageId: string; guildId: string; channelId: string }[]>`
		SELECT "messageId", "guildId", "channelId"
		FROM "pending_confessions"
		WHERE "createdAt" < ${new Date(Date.now() - CONFESSION_REVIEW_TTL)}
			AND ${shardOwns(Prisma.sql`"guildId"::bigint`, shard)}
	`;
}
