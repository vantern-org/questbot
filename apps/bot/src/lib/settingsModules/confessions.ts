// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from './shared.js';

export const ConfessionsModule = toggleModule({
	id: 'confessions',
	label: 'Confessions',
	description: 'Let members post anonymous confessions to a channel.',
	enabledKey: 'confessionEnabled',
	channel: {
		key: 'confessionChannelId',
		placeholder: 'Select a channel for confessions',
	},
});
