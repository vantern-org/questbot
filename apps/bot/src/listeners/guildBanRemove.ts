// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Listener } from '@sapphire/framework';
import { Events, type GuildBan } from 'discord.js';
import { discardBanRecord } from '#lib/banScheduler.js';

export class GuildBanRemoveListener extends Listener<typeof Events.GuildBanRemove> {
	public constructor(context: Listener.LoaderContext, options: Listener.Options) {
		super(context, {
			...options,
			event: Events.GuildBanRemove,
		});
	}

	public async run(ban: GuildBan) {
		await discardBanRecord(ban.guild.id, ban.user.id);
	}
}
