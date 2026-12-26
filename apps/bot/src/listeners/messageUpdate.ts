// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { EmbedBuilder, Events, type Message, type PartialMessage } from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { logEmbed, truncate } from '#lib/logging.js';
import { getImageUrls, getStoredMessage, storeMessage } from '#lib/messageStore.js';
import { getSettings } from '#lib/settings.js';

export class MessageUpdateListener extends Listener {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, { ...options, event: Events.MessageUpdate });
	}

	public async run(oldMsg: Message | PartialMessage, newMsg: Message) {
		const guild = newMsg.guild ?? oldMsg?.guild;
		if (!guild) return;

		//* this one line is important, it ignores our own messages as we consider them noise
		if (newMsg.author?.id === newMsg.client.user.id) return;

		// discord also sends out updates for embeds (and pins) so this will filter out those
		if (!newMsg.editedTimestamp) return;

		const settings = await getSettings(guild.id).catch((err) => {
			logger.error(err);
			return null;
		});
		if (!settings?.loggingEnabled || newMsg.channelId === settings.loggingChannelId) return;

		const stored = oldMsg.partial ? await getStoredMessage(newMsg.id) : null;
		const isUnknown = oldMsg.partial && !stored;

		// old message isn't in cache or store and the last edit was more than 30s ago
		if (isUnknown && Date.now() - newMsg.editedTimestamp > 30_000) return;

		const oldContent = oldMsg.content ?? stored?.content ?? '';
		const newContent = newMsg.content ?? '';

		if (!isUnknown && oldContent === newContent) return;

		await storeMessage(newMsg, settings);

		const beforeParts = [oldContent, ...(stored?.imageUrls ?? getImageUrls(oldMsg))].filter(Boolean);
		const afterParts = [newContent, ...getImageUrls(newMsg)].filter(Boolean);

		const beforeValue = isUnknown ? t('logs:contentUnavailable') : truncate(beforeParts.join('\n'), 1024) || '-';
		const afterValue = truncate(afterParts.join('\n'), 1024) || '-';
		const authorId = newMsg.author?.id ?? oldMsg?.author?.id;

		const embed = new EmbedBuilder()
			.setTitle(t('logs:titles.messageEdited'))
			.setColor(0xfac898)
			.addFields(
				{ name: t('logs:fields.message'), value: newMsg.url ?? t('common:unknown'), inline: true },
				{ name: t('logs:fields.author'), value: authorId ? `<@${authorId}>` : t('common:unknown'), inline: true },
				{ name: t('logs:fields.before'), value: beforeValue },
				{ name: t('logs:fields.after'), value: afterValue },
			)
			.setFooter({ text: t('common:idFooter', { id: newMsg.id }) })
			.setTimestamp();

		await logEmbed(guild, embed);
	}
}
