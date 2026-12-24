// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from 'discord.js';
import { isLanguage, LANGUAGES } from '#lib/i18n.js';
import type { PersonalSettings } from '#lib/personalSettings.js';
import { availableEmoji } from '#utils/emojis.js';
import { note } from '#utils/panels.js';
import { actionId, type SettingsModule } from '../types.js';

export const PersonalLanguageModule: SettingsModule<PersonalSettings> = {
	id: 'personalLanguage',
	label: 'settingsModules:personalLanguage.label',
	description: 'settingsModules:personalLanguage.description',

	active: ({ settings }) => settings.language !== null,

	body: ({ settings, t }) => [
		new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
			new StringSelectMenuBuilder().setCustomId(actionId('personalLanguage', 'language')).addOptions(
				new StringSelectMenuOptionBuilder()
					.setLabel(t('settingsModules:personalLanguage.automatic.label'))
					.setDescription(t('settingsModules:personalLanguage.automatic.description'))
					.setValue('automatic')
					.setDefault(settings.language === null),
				...Object.entries(LANGUAGES).map(([language, { name, flag }]) => {
					const option = new StringSelectMenuOptionBuilder()
						.setLabel(name)
						.setValue(language)
						.setDefault(settings.language === language);

					const emoji = availableEmoji(flag);
					return emoji ? option.setEmoji(emoji) : option;
				}),
			),
		),
		note(t('settingsModules:personalLanguage.betaNote')),
	],

	handle: async (i, action, ctx) => {
		if (action === 'language' && i.isStringSelectMenu()) {
			const [value] = i.values;
			return { settings: await ctx.apply({ language: isLanguage(value) ? value : null }) };
		}

		return {};
	},
};
