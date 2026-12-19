// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from '../shared.js';

export const WelcomeModule = toggleModule({
	id: 'welcome',
	label: 'Welcome',
	description: 'Send a message when someone joins the server.',
	enabledKey: 'welcomePeople',
	channel: {
		key: 'welcomeChannelId',
		placeholder: 'Select a channel for welcome messages',
	},
});
