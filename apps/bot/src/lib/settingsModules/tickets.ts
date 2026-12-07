// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ChannelType } from 'discord.js';
import { channelPicker, rolePicker, text } from '#utils/panels.js';
import { actionId, type ModuleContext, type SettingsModule } from './types.js';

function configured({ settings }: ModuleContext) {
	return Boolean(settings.ticketCategoryId || settings.staffRole || settings.ticketTranscriptChannelId);
}

export const TicketsModule: SettingsModule = {
	id: 'tickets',
	label: 'Tickets',
	description: 'Choose where tickets are created and who handles them.',

	active: configured,

	body: ({ guild, settings }) => [
		text('**Category**'),
		channelPicker(actionId('tickets', 'category'), guild, settings.ticketCategoryId, 'Select a category for tickets', [
			ChannelType.GuildCategory,
		]),
		text('**Staff role**'),
		rolePicker(actionId('tickets', 'staffRole'), guild, settings.staffRole, 'Select a ticket staff role'),
		text('**Transcript channel**'),
		channelPicker(
			actionId('tickets', 'transcript'),
			guild,
			settings.ticketTranscriptChannelId,
			'Select a channel for ticket transcripts',
			[ChannelType.GuildText],
		),
	],

	handle: async (i, action, ctx) => {
		if (action === 'category' && i.isChannelSelectMenu()) {
			return { settings: await ctx.apply({ ticketCategoryId: i.values[0] ?? null }) };
		}
		if (action === 'staffRole' && i.isRoleSelectMenu()) {
			return { settings: await ctx.apply({ staffRole: i.values[0] ?? null }) };
		}
		if (action === 'transcript' && i.isChannelSelectMenu()) {
			return { settings: await ctx.apply({ ticketTranscriptChannelId: i.values[0] ?? null }) };
		}

		return {};
	},
};
