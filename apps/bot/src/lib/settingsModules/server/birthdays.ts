// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from '../shared.js';

export const BirthdaysModule = toggleModule({
	id: 'birthdays',
	label: 'Birthdays',
	description: 'Announce birthdays in a channel.',
	enabledKey: 'birthdayEnabled',
	channel: {
		key: 'birthdayChannelId',
		placeholder: 'Select a channel for birthdays',
	},
});
