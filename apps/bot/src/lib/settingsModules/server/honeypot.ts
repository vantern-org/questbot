// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ButtonBuilder, ButtonStyle } from 'discord.js';
import { createHoneypot, deleteHoneypot } from '#lib/honeypot.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { channelExists } from '../shared.js';
import { actionId, type SettingsModule } from '../types.js';

export const HoneypotModule: SettingsModule = {
	id: 'honeypot',
	label: 'settingsModules:honeypot.label',
	description: 'settingsModules:honeypot.description',

	active: ({ guild, settings }) => channelExists(guild, settings.honeypotChannelId),

	actions: ({ guild, settings }) => [
		channelExists(guild, settings.honeypotChannelId)
			? new ButtonBuilder()
					.setCustomId(actionId('honeypot', 'delete'))
					.setLabel(t('common:buttons.delete'))
					.setStyle(ButtonStyle.Danger)
			: new ButtonBuilder()
					.setCustomId(actionId('honeypot', 'create'))
					.setLabel(t('common:buttons.create'))
					.setStyle(ButtonStyle.Success),
	],

	handle: async (i, action, ctx) => {
		if (action === 'create' && i.isButton()) {
			await i.deferUpdate();

			if (channelExists(ctx.guild, ctx.settings.honeypotChannelId)) {
				return { error: t('settingsModules:honeypot.errors.exists') };
			}

			const channel = await createHoneypot(ctx.guild).catch((err) => {
				logger.error(err);
				return null;
			});

			if (!channel) {
				return { error: t('settingsModules:honeypot.errors.createFailed') };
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
