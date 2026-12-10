// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { clearExpiredGiveaways } from './giveaways.js';
import { defineJob } from './queue.js';
import { clearExpiredReminders } from './reminders.js';
import { purgeDeletedServers } from './servers.js';
import { purgeExpiredWarns } from './warns.js';

export const purgeJob = defineJob({
	name: 'daily-purge',
	scope: 'global',
	repeat: { pattern: '0 3 * * *' }, // 3am
	async run() {
		await purgeExpiredWarns();
		await purgeDeletedServers();
		await clearExpiredReminders();
		await clearExpiredGiveaways();
	},
});
