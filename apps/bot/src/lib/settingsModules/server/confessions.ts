// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ActionRowBuilder, ChannelType, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from 'discord.js';
import { t } from '#lib/i18n.js';
import { channelPicker, text } from '#utils/panels.js';
import { toggleModule } from '../shared.js';
import { actionId, type SettingsModule } from '../types.js';

const ConfessionsBase = toggleModule({
	id: 'confessions',
	label: 'settingsModules:confessions.label',
	description: 'settingsModules:confessions.description',
	enabledKey: 'confessionEnabled',
	channel: {
		key: 'confessionChannelId',
		placeholder: 'settingsModules:confessions.placeholder',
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
			text(t('settingsModules:confessions.authorHeading')),
			choiceMenu('author', settings.confessionAnonymous ? 'anonymous' : 'named', [
				{
					label: t('settingsModules:confessions.anonymous.label'),
					description: t('settingsModules:confessions.anonymous.description'),
					value: 'anonymous',
				},
				{
					label: t('settingsModules:confessions.named.label'),
					description: t('settingsModules:confessions.named.description'),
					value: 'named',
				},
			]),
			text(t('settingsModules:confessions.approvalHeading')),
			choiceMenu('approval', settings.confessionApproval ? 'required' : 'direct', [
				{
					label: t('settingsModules:confessions.required.label'),
					description: t('settingsModules:confessions.required.description'),
					value: 'required',
				},
				{
					label: t('settingsModules:confessions.direct.label'),
					description: t('settingsModules:confessions.direct.description'),
					value: 'direct',
				},
			]),
			text(t('settingsModules:confessions.approvalChannelHeading')),
			channelPicker(
				actionId('confessions', 'approvalChannel'),
				guild,
				settings.confessionApprovalChannelId,
				t('settingsModules:confessions.approvalChannelPlaceholder'),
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
