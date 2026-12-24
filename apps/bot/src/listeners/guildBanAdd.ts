// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { AuditLogEvent, EmbedBuilder, Events, type GuildBan } from 'discord.js';
import { discardBanRecord } from '#lib/banScheduler.js';
import { consumeBotBan } from '#lib/bans.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { getRecentAuditLogEntry, logEmbed } from '#lib/logging.js';

export class GuildBanAddListener extends Listener<typeof Events.GuildBanAdd> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, {
			...options,
			event: Events.GuildBanAdd,
		});
	}

	public async run(ban: GuildBan) {
		if (!consumeBotBan(ban.guild.id, ban.user.id)) {
			// did it come from the bot or not
			await discardBanRecord(ban.guild.id, ban.user.id).catch((err) => logger.error(err));
		}

		const auditEntry = await getRecentAuditLogEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);

		const embed = new EmbedBuilder()
			.setTitle(t('logs:titles.memberBanned'))
			.setColor(0xff6962)
			.addFields(
				{ name: t('logs:fields.member'), value: `${ban.user.tag} (${ban.user.id})`, inline: false },
				{ name: t('logs:fields.username'), value: ban.user.toString(), inline: true },
			)
			.setTimestamp();

		if (auditEntry?.executor) {
			embed.addFields({ name: t('logs:fields.moderator'), value: `<@${auditEntry.executor.id}>`, inline: true });
		}

		if (auditEntry?.reason) {
			embed.addFields({ name: t('logs:fields.reason'), value: auditEntry.reason, inline: false });
		}

		await logEmbed(ban.guild, embed);
	}
}
