// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { AutoPublisherModule } from './autoPublisher.js';
import { BirthdaysModule } from './birthdays.js';
import { ConfessionsModule } from './confessions.js';
import { HaikuModule } from './haiku.js';
import { HoneypotModule } from './honeypot.js';
import { LoggingModule } from './logging.js';
import { StarboardModule } from './starboard.js';
import { TicketsModule } from './tickets.js';
import type { SettingsModule } from './types.js';
import { WelcomeModule } from './welcome.js';

// order of settings in dropdown
export const SettingsModules: SettingsModule[] = [
	WelcomeModule,
	TicketsModule,
	LoggingModule,
	ConfessionsModule,
	HaikuModule,
	AutoPublisherModule,
	StarboardModule,
	BirthdaysModule,
	HoneypotModule,
];

export function getSettingsModule(id: string | undefined) {
	return SettingsModules.find((module) => module.id === id);
}
