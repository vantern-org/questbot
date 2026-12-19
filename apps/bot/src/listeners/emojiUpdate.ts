// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { AuditLogEvent, EmbedBuilder, Events, type GuildEmoji } from 'discord.js';
import { t } from '#lib/i18n.js';
import { getRecentAuditLogEntry, logEmbed } from '#lib/logging.js';

export class EmojiUpdateListener extends Listener<typeof Events.GuildEmojiUpdate> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, {
			...options,
			event: Events.GuildEmojiUpdate,
		});
	}

	public async run(oldEmoji: GuildEmoji, newEmoji: GuildEmoji) {
		const auditEntry = await getRecentAuditLogEntry(newEmoji.guild, AuditLogEvent.EmojiUpdate, newEmoji.id);

		const embed = new EmbedBuilder()
			.setTitle(t('logs:titles.emojiUpdated'))
			.setColor(0xfac898)
			.addFields({ name: t('logs:fields.emoji'), value: `${newEmoji}`, inline: true })
			.setFooter({ text: t('common:idFooter', { id: newEmoji.id }) })
			.setTimestamp();

		if (oldEmoji.name !== newEmoji.name) {
			embed.addFields(
				{ name: t('logs:fields.before'), value: `\`${oldEmoji.name}\`` },
				{ name: t('logs:fields.after'), value: `\`${newEmoji.name}\`` },
			);
		}

		if (auditEntry?.executor) {
			embed.addFields({ name: t('logs:fields.moderator'), value: `<@${auditEntry.executor.id}>`, inline: true });
		}

		await logEmbed(newEmoji.guild, embed);
	}
}
