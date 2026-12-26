// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Message } from 'discord.js';
import { t } from '#lib/i18n.js';

export function formatTranscript(headerLines: string[], messages: Iterable<Message>): string {
	let transcript = `${headerLines.join('\n')}\n${'='.repeat(50)}\n\n`;

	for (const message of messages) {
		const timestamp = message.createdAt.toLocaleString();
		const author = message.author.tag;
		const content = message.content || t('handlers/tickets:transcript.noText');

		transcript += `[${timestamp}] ${author}: ${content}\n`;

		if (message.attachments.size > 0) {
			const urls = message.attachments.map((attachment) => attachment.url).join(', ');
			transcript += `${t('handlers/tickets:transcript.attachments', { urls })}\n`;
		}
	}

	return transcript;
}
