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
import { Colors, successEmbed } from '#utils/embeds.js';
import { emojis } from '#utils/emoji.js';
import { card, channelPicker, divider, heading, rolePicker, text } from '#utils/panels.js';
import { actionId, type ModuleContext, type SettingsModule } from './types.js';

function configured({ settings }: ModuleContext) {
	return Boolean(settings.ticketCategoryId || settings.staffRole || settings.ticketTranscriptChannelId);
}

export const TicketsModule: SettingsModule = {
	id: 'tickets',
	label: 'Tickets',
	description: 'Choose where tickets are created and who handles them.',

	active: configured,

	actions: () => [
		new ButtonBuilder()
			.setCustomId(actionId('tickets', 'sendPanel'))
			.setLabel('Send panel')
			.setStyle(ButtonStyle.Primary),
	],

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
		if (action === 'sendPanel' && i.isButton()) {
			const modalId = 'ticketPanelModal';

			await i.showModal(
				new ModalBuilder()
					.setCustomId(modalId)
					.setTitle('Send Ticket Panel')
					.addLabelComponents(
						new LabelBuilder()
							.setLabel('Channel')
							.setDescription('Where should the ticket panel be posted?')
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
				return { error: `I can't send messages in that channel.` };
			}

			await channel.send({
				flags: MessageFlags.IsComponentsV2,
				components: [
					card(
						[
							heading(
								'Ticket',
								'Need help with something? Open a ticket by clicking the button below.',
							),
							divider(),
							new ActionRowBuilder<ButtonBuilder>().addComponents(
								new ButtonBuilder()
									.setCustomId('create-ticket')
									.setLabel('Create Ticket')
									.setStyle(ButtonStyle.Secondary),
							),
						],
						Colors.info,
					),
				],
			});

			await submitted.followUp({
				embeds: [successEmbed(`${emojis.rightArrow2} Ticket panel sent in ${channel}.`)],
				flags: MessageFlags.Ephemeral,
			});

			return {};
		}

		return {};
	},
};
