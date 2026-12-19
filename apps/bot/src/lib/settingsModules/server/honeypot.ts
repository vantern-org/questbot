// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { createHoneypot, deleteHoneypot } from '#lib/honeypot.js';
import { logger } from '#lib/logger.js';
import { channelExists } from '../shared.js';
import { actionId, type SettingsModule } from '../types.js';

export const HoneypotModule: SettingsModule = {
	id: 'honeypot',
	label: 'Honey Pot',
	description: 'Trap bots with a channel that kicks anyone who sends a message in it.',

	active: ({ guild, settings }) => channelExists(guild, settings.honeypotChannelId),

	actions: ({ guild, settings }) => [
		channelExists(guild, settings.honeypotChannelId)
			? new ButtonBuilder().setCustomId(actionId('honeypot', 'delete')).setLabel('Delete').setStyle(ButtonStyle.Danger)
			: new ButtonBuilder()
					.setCustomId(actionId('honeypot', 'create'))
					.setLabel('Create')
					.setStyle(ButtonStyle.Success),
	],

	handle: async (i, action, ctx) => {
		if (action === 'create' && i.isButton()) {
			await i.deferUpdate();

			if (channelExists(ctx.guild, ctx.settings.honeypotChannelId)) {
				return { error: 'The honey pot channel already exists.' };
			}

			const channel = await createHoneypot(ctx.guild).catch((err) => {
				logger.error(err);
				return null;
			});

			if (!channel) {
				return { error: 'Failed to create the channel. Please make sure I have the correct permissions.' };
			}

			return { settings: await ctx.apply({ honeypotChannelId: channel.id }) };
		}

		if (action === 'delete' && i.isButton()) {
			await i.deferUpdate();

			if (ctx.settings.honeypotChannelId) await deleteHoneypot(ctx.guild, ctx.settings.honeypotChannelId);

			return { settings: await ctx.apply({ honeypotChannelId: null }) };
		}

		return {};
	},
};
