// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toggleModule } from '../shared.js';

export const HaikuModule = toggleModule({
	id: 'haiku',
	label: 'settingsModules:haiku.label',
	description: 'settingsModules:haiku.description',
	enabledKey: 'haikuEnabled',
});
