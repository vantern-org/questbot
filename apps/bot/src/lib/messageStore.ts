// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Message, PartialMessage } from 'discord.js';
import { dropCached, readCached, setCached } from './cache.js';
import type { ServerSettings } from './settings.js';

const MAX_AGE = 14 * 86_400; // 14d

export type StoredMessage = {
	authorId: string;
	content: string;
	imageUrls: string[];
};

const cacheKey = (messageId: string) => `message:${messageId}`;

export function getImageUrls(message: Message | PartialMessage): string[] {
	return [...message.attachments.values()]
		.filter((attachment) => attachment.contentType?.startsWith('image/'))
		.map((attachment) => attachment.url);
}

export async function storeMessage(message: Message, settings: ServerSettings): Promise<void> {
	if (!settings.loggingEnabled || !settings.loggingChannelId) return;
	if (message.channelId === settings.loggingChannelId) return;

	const ttl = MAX_AGE - Math.floor((Date.now() - message.createdTimestamp) / 1000);
	if (ttl <= 0) return;

	const stored: StoredMessage = {
		authorId: message.author.id,
		content: message.content,
		imageUrls: getImageUrls(message),
	};

	await setCached(cacheKey(message.id), stored, Math.min(ttl, MAX_AGE));
}

export async function getStoredMessage(messageId: string): Promise<StoredMessage | null> {
	return readCached<StoredMessage>(cacheKey(messageId));
}

export async function deleteStoredMessages(messageIds: string[]): Promise<void> {
	if (messageIds.length === 0) return;
	await dropCached(...messageIds.map(cacheKey));
}
