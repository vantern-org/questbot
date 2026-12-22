// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from '../shared.js';

export const AutoPublisherModule = toggleModule({
	id: 'autoPublisher',
	label: 'settingsModules:autoPublisher.label',
	description: 'settingsModules:autoPublisher.description',
	enabledKey: 'autoPublisher',
});
