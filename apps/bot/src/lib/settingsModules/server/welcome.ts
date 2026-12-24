// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from '../shared.js';

export const WelcomeModule = toggleModule({
	id: 'welcome',
	label: 'settingsModules:welcome.label',
	description: 'settingsModules:welcome.description',
	enabledKey: 'welcomePeople',
	channel: {
		key: 'welcomeChannelId',
		placeholder: 'settingsModules:welcome.placeholder',
	},
});
