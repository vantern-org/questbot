// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelSelectMenuBuilder,
	ChannelType,
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	PermissionFlagsBits,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { Colors, successEmbed } from '#utils/embeds.js';
import { card, channelPicker, divider, heading, rolePicker, text } from '#utils/panels.js';
import { actionId, type ModuleContext, type SettingsModule } from '../types.js';

function configured({ settings }: ModuleContext) {
	return Boolean(settings.ticketCategoryId || settings.staffRole || settings.ticketTranscriptChannelId);
}

export const TicketsModule: SettingsModule = {
	id: 'tickets',
	label: 'settingsModules:tickets.label',
	description: 'settingsModules:tickets.description',

	active: configured,

	actions: ({ t }) => [
		new ButtonBuilder()
			.setCustomId(actionId('tickets', 'sendPanel'))
			.setLabel(t('settingsModules:tickets.sendPanel'))
			.setStyle(ButtonStyle.Primary),
	],

	body: ({ guild, settings, t }) => [
		text(t('settingsModules:tickets.categoryHeading')),
		channelPicker(
			actionId('tickets', 'category'),
			guild,
			settings.ticketCategoryId,
			t('settingsModules:tickets.categoryPlaceholder'),
			[ChannelType.GuildCategory],
		),
		text(t('settingsModules:tickets.staffRoleHeading')),
		rolePicker(
			actionId('tickets', 'staffRole'),
			guild,
			settings.staffRole,
			t('settingsModules:tickets.staffRolePlaceholder'),
		),
		text(t('settingsModules:tickets.transcriptHeading')),
		channelPicker(
			actionId('tickets', 'transcript'),
			guild,
			settings.ticketTranscriptChannelId,
			t('settingsModules:tickets.transcriptPlaceholder'),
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
		if (action === 'sendPanel' && i.isButton()) {
			const modalId = 'ticketPanelModal';

			await i.showModal(
				new ModalBuilder()
					.setCustomId(modalId)
					.setTitle(ctx.t('settingsModules:tickets.panelModal.title'))
					.addLabelComponents(
						new LabelBuilder()
							.setLabel(ctx.t('settingsModules:tickets.panelModal.channel'))
							.setDescription(ctx.t('settingsModules:tickets.panelModal.channelDescription'))
							.setChannelSelectMenuComponent(
								new ChannelSelectMenuBuilder()
									.setCustomId('channel')
									.setChannelTypes(ChannelType.GuildText)
									.setRequired(true)
									.setMinValues(1)
									.setMaxValues(1),
							),
					),
			);

			const submitted = await i
				.awaitModalSubmit({ filter: (m) => m.customId === modalId && m.user.id === i.user.id, time: 120_000 })
				.catch(() => null);

			if (!submitted?.isFromMessage()) return null;

			await submitted.deferUpdate();

			const channelId = submitted.fields.getSelectedChannels('channel', true).first()?.id;
			const channel = channelId ? ctx.guild.channels.cache.get(channelId) : undefined;
			const me = ctx.guild.members.me;

			if (
				!channel?.isSendable() ||
				!me ||
				!channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])
			) {
				return { error: ctx.t('settingsModules:tickets.cannotSend') };
			}

			// everyone sees this so it doesn't use their personal language
			await channel.send({
				flags: MessageFlags.IsComponentsV2,
				components: [
					card(
						[
							heading(t('settingsModules:ticketPanel.title'), t('settingsModules:ticketPanel.description')),
							divider(),
							new ActionRowBuilder<ButtonBuilder>().addComponents(
								new ButtonBuilder()
									.setCustomId('create-ticket')
									.setLabel(t('common:buttons.createTicket'))
									.setStyle(ButtonStyle.Secondary),
							),
						],
						Colors.info,
					),
				],
			});

			await submitted.followUp({
				embeds: [successEmbed(ctx.t('settingsModules:tickets.panelSent', { channel: `${channel}` }))],
				flags: MessageFlags.Ephemeral,
			});

			return {};
		}

		return {};
	},
};
