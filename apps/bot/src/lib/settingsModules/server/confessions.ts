// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ActionRowBuilder, ChannelType, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from 'discord.js';
import { channelPicker, text } from '#utils/panels.js';
import { toggleModule } from '../shared.js';
import { actionId, type SettingsModule } from '../types.js';

const ConfessionsBase = toggleModule({
	id: 'confessions',
	label: 'Confessions',
	description: 'Let members post confessions to a channel.',
	enabledKey: 'confessionEnabled',
	channel: {
		key: 'confessionChannelId',
		placeholder: 'Select a channel for confessions',
	},
});

function choiceMenu(
	action: string,
	selected: string,
	options: { label: string; description: string; value: string }[],
) {
	return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
		new StringSelectMenuBuilder().setCustomId(actionId('confessions', action)).addOptions(
			options.map((option) =>
				new StringSelectMenuOptionBuilder()
					.setLabel(option.label)
					.setDescription(option.description)
					.setValue(option.value)
					.setDefault(option.value === selected),
			),
		),
	);
}

export const ConfessionsModule: SettingsModule = {
	...ConfessionsBase,

	body: (ctx) => {
		const { guild, settings } = ctx;

		return [
			...(ConfessionsBase.body?.(ctx) ?? []),
			text('**Author**'),
			choiceMenu('author', settings.confessionAnonymous ? 'anonymous' : 'named', [
				{ label: 'Anonymous', description: 'Hide who wrote each confession.', value: 'anonymous' },
				{ label: 'Show author', description: 'Show who wrote each confession.', value: 'named' },
			]),
			text('**Approval**'),
			choiceMenu('approval', settings.confessionApproval ? 'required' : 'direct', [
				{
					label: 'Require approval',
					description: 'Staff must approve confessions before they are posted.',
					value: 'required',
				},
				{ label: 'Publish directly', description: 'Post confessions as soon as they are submitted.', value: 'direct' },
			]),
			text('**Approval channel**'),
			channelPicker(
				actionId('confessions', 'approvalChannel'),
				guild,
				settings.confessionApprovalChannelId,
				'Select a channel for confession approvals',
				[ChannelType.GuildText],
			),
		];
	},

	handle: async (i, action, ctx) => {
		if (action === 'author' && i.isStringSelectMenu()) {
			return { settings: await ctx.apply({ confessionAnonymous: i.values[0] === 'anonymous' }) };
		}

		if (action === 'approval' && i.isStringSelectMenu()) {
			return { settings: await ctx.apply({ confessionApproval: i.values[0] === 'required' }) };
		}

		if (action === 'approvalChannel' && i.isChannelSelectMenu()) {
			return { settings: await ctx.apply({ confessionApprovalChannelId: i.values[0] ?? null }) };
		}

		return ConfessionsBase.handle(i, action, ctx);
	},
};
