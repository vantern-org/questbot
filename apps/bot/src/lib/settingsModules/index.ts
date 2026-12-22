// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PersonalSettings } from '#lib/personalSettings.js';
import { PersonalLanguageModule } from './personal/language.js';
import { AutoPublisherModule } from './server/autoPublisher.js';
import { BirthdaysModule } from './server/birthdays.js';
import { ConfessionsModule } from './server/confessions.js';
import { HaikuModule } from './server/haiku.js';
import { HoneypotModule } from './server/honeypot.js';
import { LoggingModule } from './server/logging.js';
import { StarboardModule } from './server/starboard.js';
import { TicketsModule } from './server/tickets.js';
import { WelcomeModule } from './server/welcome.js';
import type { SettingsModule } from './types.js';

// order of settings in dropdown
export const ServerSettingsModules: SettingsModule[] = [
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

// order of settings in dropdown
export const PersonalSettingsModules: SettingsModule<PersonalSettings>[] = [PersonalLanguageModule];

export function getServerModule(id: string | undefined) {
	return ServerSettingsModules.find((module) => module.id === id);
}

export function getPersonalModule(id: string | undefined) {
	return PersonalSettingsModules.find((module) => module.id === id);
}
