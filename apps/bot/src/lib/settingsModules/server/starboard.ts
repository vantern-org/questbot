// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ButtonBuilder, ButtonStyle, TextInputBuilder, TextInputStyle } from 'discord.js';
import type { Translator } from '#lib/i18n.js';
import { promptForModalInput } from '#utils/modals.js';
import { buttonSection } from '#utils/panels.js';
import { toggleModule } from '../shared.js';
import { actionId, type SettingsModule } from '../types.js';

const StarboardBase = toggleModule({
	id: 'starboard',
	label: 'settingsModules:starboard.label',
	description: 'settingsModules:starboard.description',
	enabledKey: 'starboardEnable',
	channel: {
		key: 'starboardChannelId',
		placeholder: 'settingsModules:starboard.placeholder',
	},
});

function editButton(t: Translator, action: string) {
	return new ButtonBuilder()
		.setCustomId(actionId('starboard', action))
		.setLabel(t('common:buttons.edit'))
		.setStyle(ButtonStyle.Secondary);
}

export const StarboardModule: SettingsModule = {
	...StarboardBase,

	body: (ctx) => [
		...(StarboardBase.body?.(ctx) ?? []),
		buttonSection(
			ctx.t('settingsModules:starboard.reactionsNeeded', { requirement: ctx.settings.starboardRequirement }),
			editButton(ctx.t, 'count'),
		),
		buttonSection(
			ctx.t('settingsModules:starboard.emoji', { emoji: ctx.settings.starboardEmoji }),
			editButton(ctx.t, 'emoji'),
		),
	],

	handle: async (i, action, ctx) => {
		if (action === 'count' && i.isButton()) {
			const submitted = await promptForModalInput(
				i,
				'starboardCountModal',
				ctx.t('settingsModules:starboard.countModal.title'),
				ctx.t('settingsModules:starboard.countModal.label'),
				new TextInputBuilder()
					.setCustomId('value')
					.setStyle(TextInputStyle.Short)
					.setRequired(true)
					.setMinLength(1)
					.setMaxLength(2)
					.setValue(String(ctx.settings.starboardRequirement)),
			);

			if (!submitted) return null;

			const requirement = Number(submitted.fields.getTextInputValue('value').trim());

			if (!Number.isInteger(requirement) || requirement < 1 || requirement > 99) {
				return { error: ctx.t('settingsModules:starboard.errors.count') };
			}

			return { settings: await ctx.apply({ starboardRequirement: requirement }) };
		}

		if (action === 'emoji' && i.isButton()) {
			const submitted = await promptForModalInput(
				i,
				'starboardEmojiModal',
				ctx.t('settingsModules:starboard.emojiModal.title'),
				ctx.t('settingsModules:starboard.emojiModal.label'),
				new TextInputBuilder()
					.setCustomId('value')
					.setStyle(TextInputStyle.Short)
					.setRequired(true)
					.setMaxLength(64)
					.setValue(ctx.settings.starboardEmoji),
			);

			if (!submitted) return null;

			const emoji = submitted.fields.getTextInputValue('value').trim();
			const custom = /^<a?:\w{2,32}:(\d{17,20})>$/.exec(emoji); // regex for custom emojis

			if (
				!custom &&
				!/^\p{Extended_Pictographic}(?:\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}]|️|‍)*$/u.test(emoji)
			) {
				return { error: ctx.t('settingsModules:starboard.errors.invalidEmoji') };
			}

			if (custom?.[1] && !ctx.guild.emojis.cache.has(custom[1])) {
				return { error: ctx.t('settingsModules:starboard.errors.foreignEmoji') };
			}

			return { settings: await ctx.apply({ starboardEmoji: emoji }) };
		}

		return StarboardBase.handle(i, action, ctx);
	},
};
