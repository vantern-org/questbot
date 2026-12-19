// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { AuditLogEvent, EmbedBuilder, Events, type GuildMember } from 'discord.js';
import { t } from '#lib/i18n.js';
import { getRecentAuditLogEntry, logEmbed } from '#lib/logging.js';

export class GuildMemberUpdateListener extends Listener<typeof Events.GuildMemberUpdate> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, {
			...options,
			event: Events.GuildMemberUpdate,
		});
	}

	public async run(oldMember: GuildMember, newMember: GuildMember) {
		const beforeTimeout = oldMember.communicationDisabledUntilTimestamp ?? null;
		const afterTimeout = newMember.communicationDisabledUntilTimestamp ?? null;

		if (Boolean(beforeTimeout) === Boolean(afterTimeout)) return;

		const auditEntry = await getRecentAuditLogEntry(newMember.guild, AuditLogEvent.MemberUpdate, newMember.id);

		const timeoutAdded = !beforeTimeout && afterTimeout;
		const embed = new EmbedBuilder()
			.setTitle(timeoutAdded ? t('logs:titles.memberTimedOut') : t('logs:titles.timeoutRemoved'))
			.setColor(timeoutAdded ? 0xfac898 : 0x77dd76)
			.addFields({ name: t('logs:fields.member'), value: `<@${newMember.id}>`, inline: true })
			.setTimestamp();

		if (auditEntry?.executor) {
			embed.addFields({ name: t('logs:fields.moderator'), value: `<@${auditEntry.executor.id}>`, inline: true });
		}

		if (auditEntry?.reason) {
			embed.addFields({ name: t('logs:fields.reason'), value: auditEntry.reason, inline: false });
		}

		if (afterTimeout) {
			embed.addFields({
				name: t('logs:fields.expires'),
				value: `<t:${Math.floor(afterTimeout / 1000)}:R>`,
				inline: true,
			});
		}

		await logEmbed(newMember.guild, embed);
	}
}
