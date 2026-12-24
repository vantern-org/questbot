// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { container } from '@sapphire/framework';
import { emojis } from '#utils/emojis.js';
import { logger } from './logger.js';
import { getPersonalSettings } from './personalSettings.js';

export const DEFAULT_LOCALE = 'en-US';

// names are shown in their own langauge so they can easily find their own
export const LANGUAGES = {
	'en-US': { name: 'English', flag: emojis.gb },
	'nl-NL': { name: 'Nederlands', flag: emojis.nl },
	'es-ES': { name: 'Español - BETA', flag: emojis.es },
} as const;

export type Language = keyof typeof LANGUAGES;

export type Translator = (key: string, vars?: Record<string, unknown>) => string;

// discord has its own locale codes
const DISCORD_LOCALES: Record<string, Language> = {
	'en-US': 'en-US',
	'en-GB': 'en-US',
	nl: 'nl-NL',
	'es-ES': 'es-ES',
	'es-419': 'es-ES',
};

export function isLanguage(value: unknown): value is Language {
	return typeof value === 'string' && Object.hasOwn(LANGUAGES, value);
}

// for stuff everyone sees
export function translator(language: Language): Translator {
	return (key, vars = {}) => container.i18n.format(language, key, undefined, vars);
}

// for stuff only the user sees
export async function userTranslator(interaction: { user: { id: string }; locale: string }): Promise<Translator> {
	const settings = await getPersonalSettings(interaction.user.id).catch((err) => {
		logger.error(err);
		return null;
	});

	return translator(settings?.language ?? DISCORD_LOCALES[interaction.locale] ?? DEFAULT_LOCALE);
}

export function t(key: string, vars: Record<string, unknown> = {}): string {
	return container.i18n.format(DEFAULT_LOCALE, key, undefined, vars);
}

export function dateFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
	return new Intl.DateTimeFormat(t('common:dateLocale') || DEFAULT_LOCALE, options);
}

export function formatDate(date: Date | number, options: Intl.DateTimeFormatOptions): string {
	return dateFormatter(options).format(date);
}
