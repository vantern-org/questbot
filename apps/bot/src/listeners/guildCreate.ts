// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { AuditLogEvent, EmbedBuilder, Events, type Guild, PermissionFlagsBits } from 'discord.js';
import { t } from '#lib/i18n.js';
import { restoreServer } from '#lib/servers.js';

export class GuildCreateListener extends Listener<typeof Events.GuildCreate> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, { ...options, event: Events.GuildCreate });
	}

	public async run(guild: Guild) {
		await restoreServer(guild.id);

		if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

		const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 }).catch(() => null);
		const entry = logs?.entries.find((e) => e.target?.id === guild.client.user.id);
		const adder = entry?.executor;

		if (!adder) return;

		const embed = new EmbedBuilder()
			.setColor(0xffffff)
			.setTitle(t('listeners/guild:added.title'))
			.setDescription(t('listeners/guild:added.description'));

		await adder.send({ embeds: [embed] }).catch(() => null);
	}
}
