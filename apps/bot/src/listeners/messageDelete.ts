// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { EmbedBuilder, Events, type Message, type PartialMessage } from 'discord.js';
import { removeConfession, removePendingConfessions } from '#lib/confessions.js';
import { deleteGiveawayByMessageId } from '#lib/giveaways.js';
import { t } from '#lib/i18n.js';
import { isLoggingChannel, logEmbed, truncate } from '#lib/logging.js';
import { deleteStoredMessages, getImageUrls, getStoredMessage } from '#lib/messageStore.js';
import { removeStarboardPostsByMessages } from '#lib/starboard.js';

export class MessageDeleteListener extends Listener<typeof Events.MessageDelete> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, { ...options, event: Events.MessageDelete });
	}

	public async run(message: Message | PartialMessage) {
		const guild = message.guild;
		if (!guild) return;
		if (await isLoggingChannel(guild, message.channel?.id)) return;

		const stored = message.partial ? await getStoredMessage(message.id) : null;
		await deleteStoredMessages([message.id]);

		const authorId = message.author?.id ?? stored?.authorId;
		const contentParts = [message.content ?? stored?.content, ...(stored?.imageUrls ?? getImageUrls(message))];
		const contentValue =
			message.partial && !stored
				? t('logs:contentUnavailable')
				: truncate(contentParts.filter(Boolean).join('\n'), 1024) || '-';

		const embed = new EmbedBuilder()
			.setTitle(t('logs:titles.messageDeleted'))
			.setColor(0xff6962)
			.addFields(
				{ name: t('logs:fields.channel'), value: message.channel?.toString() ?? t('common:unknown'), inline: true },
				{
					name: t('logs:fields.author'),
					value: authorId ? `<@${authorId}>` : t('common:unknown'),
					inline: true,
				},
				{ name: t('logs:fields.content'), value: contentValue },
			)
			.setFooter({ text: t('common:idFooter', { id: message.id }) })
			.setTimestamp();

		await removeConfession(message.id).catch(() => null);
		await removePendingConfessions([message.id]).catch(() => null);
		await deleteGiveawayByMessageId(message.id).catch(() => null);
		await removeStarboardPostsByMessages(guild, [message.id]).catch(() => null);
		await logEmbed(guild, embed);
	}
}
