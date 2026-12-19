// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ButtonBuilder, ButtonStyle, TextInputBuilder, TextInputStyle } from 'discord.js';
import { promptForModalInput } from '#utils/modals.js';
import { buttonSection } from '#utils/panels.js';
import { toggleModule } from '../shared.js';
import { actionId, type SettingsModule } from '../types.js';

const StarboardBase = toggleModule({
	id: 'starboard',
	label: 'Starboard',
	description: 'Post to a channel once a message gets enough reactions.',
	enabledKey: 'starboardEnable',
	channel: {
		key: 'starboardChannelId',
		placeholder: 'Select a channel for starred messages',
	},
});

function editButton(action: string) {
	return new ButtonBuilder()
		.setCustomId(actionId('starboard', action))
		.setLabel('Edit')
		.setStyle(ButtonStyle.Secondary);
}

export const StarboardModule: SettingsModule = {
	...StarboardBase,

	body: (ctx) => [
		...(StarboardBase.body?.(ctx) ?? []),
		buttonSection(`Reactions needed: **${ctx.settings.starboardRequirement}**`, editButton('count')),
		buttonSection(`Emoji: ${ctx.settings.starboardEmoji}`, editButton('emoji')),
	],

	handle: async (i, action, ctx) => {
		if (action === 'count' && i.isButton()) {
			const submitted = await promptForModalInput(
				i,
				'starboardCountModal',
				'Reactions Required',
				'How many reactions are required? (1-99)',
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
				return { error: 'That must be a whole number between 1 and 99.' };
			}

			return { settings: await ctx.apply({ starboardRequirement: requirement }) };
		}

		if (action === 'emoji' && i.isButton()) {
			const submitted = await promptForModalInput(
				i,
				'starboardEmojiModal',
				'Starboard Emoji',
				'Which emoji should be used?',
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
				return { error: `That's not a valid emoji.` };
			}

			if (custom?.[1] && !ctx.guild.emojis.cache.has(custom[1])) {
				return { error: 'That emoji is not from this server.' };
			}

			return { settings: await ctx.apply({ starboardEmoji: emoji }) };
		}

		return StarboardBase.handle(i, action, ctx);
	},
};
