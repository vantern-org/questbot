// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from '../shared.js';

export const LoggingModule = toggleModule({
	id: 'logging',
	label: 'settingsModules:logging.label',
	description: 'settingsModules:logging.description',
	enabledKey: 'loggingEnabled',
	channel: {
		key: 'loggingChannelId',
		placeholder: 'settingsModules:logging.placeholder',
	},
});
