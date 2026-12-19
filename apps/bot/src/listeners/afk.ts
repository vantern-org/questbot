// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { Events, type Message } from 'discord.js';
import { consumeAfk, getAfkForUsers } from '#lib/afk.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';

export class AfkListener extends Listener<typeof Events.MessageCreate> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, {
			...options,
			event: Events.MessageCreate,
		});
	}

	public async run(message: Message) {
		if (!message.inGuild() || message.author.bot) return;

		await this.memberReturn(message);
		await this.afkMention(message);
	}

	private async memberReturn(message: Message<true>) {
		const afk = await consumeAfk(message.guild.id, message.author.id);
		if (!afk) return;

		await message
			.reply({
				content: t('listeners/afk:welcomeBack', { userId: message.author.id }),
				allowedMentions: { parse: [], users: [message.author.id] },
			})
			.catch((err) => logger.error(err));
	}

	private async afkMention(message: Message<true>) {
		const mentionedUserIds = [...message.mentions.users.keys()].filter((id) => id !== message.author.id);
		if (mentionedUserIds.length === 0) return;

		const afkUsers = await getAfkForUsers(message.guild.id, mentionedUserIds);
		if (afkUsers.length === 0) return;

		const lines = afkUsers.map((afk) =>
			afk.message
				? t('listeners/afk:isAfkWithMessage', { userId: afk.userId, message: afk.message })
				: t('listeners/afk:isAfk', { userId: afk.userId }),
		);

		await message
			.reply({
				content: lines.join('\n'),
				allowedMentions: { parse: [], users: afkUsers.map((afk) => afk.userId) },
			})
			.catch((err) => logger.error(err));
	}
}
