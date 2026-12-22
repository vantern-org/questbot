// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { container } from '@sapphire/framework';

export const DEFAULT_LOCALE = 'en-US';

export function t(key: string, vars: Record<string, unknown> = {}): string {
	return container.i18n.format(DEFAULT_LOCALE, key, undefined, vars);
}

export function dateFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
	return new Intl.DateTimeFormat(t('common:dateLocale') || DEFAULT_LOCALE, options);
}

export function formatDate(date: Date | number, options: Intl.DateTimeFormatOptions): string {
	return dateFormatter(options).format(date);
}
