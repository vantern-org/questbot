// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	type ButtonInteraction,
	ButtonStyle,
	ChannelType,
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	type OverwriteResolvable,
	PermissionFlagsBits,
	TextInputBuilder,
	TextInputStyle,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { getSettings, updateSettings } from '#lib/settings.js';
import { createTicket, removeTicket, setTicketChannelId, TicketLimitError } from '#lib/tickets.js';

export class ButtonHandler extends InteractionHandler {
	public constructor(ctx: InteractionHandler.LoaderContext, options: InteractionHandler.Options) {
		super(ctx, {
			...options,
			interactionHandlerType: InteractionHandlerTypes.Button,
		});
	}

	public override parse(interaction: ButtonInteraction) {
		if (interaction.customId !== 'create-ticket') return this.none();

		return this.some();
	}

	public async run(interaction: ButtonInteraction) {
		if (!interaction.inGuild()) {
			await interaction.reply({
				content: t('common:buttonServerOnly'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!interaction.guild) {
			await interaction.reply({
				content: t('handlers/tickets:createFailed'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const reasonInput = new TextInputBuilder()
			.setCustomId('ticket-reason')
			.setStyle(TextInputStyle.Paragraph)
			.setRequired(true)
			.setMaxLength(1_000);

		const reasonLabel = new LabelBuilder()
			.setLabel(t('handlers/tickets:createModal.reason'))
			.setTextInputComponent(reasonInput);

		const modal = new ModalBuilder()
			.setCustomId('create-ticket-modal')
			.setTitle(t('handlers/tickets:createModal.title'))
			.addLabelComponents(reasonLabel);

		await interaction.showModal(modal);

		const modalSubmit = await interaction.awaitModalSubmit({
			filter: (modalInteraction) =>
				modalInteraction.customId === 'create-ticket-modal' && modalInteraction.user.id === interaction.user.id,
			time: 60_000,
		});

		const reason = modalSubmit.fields.getTextInputValue('ticket-reason');
		const settings = await getSettings(interaction.guild.id);
		let parent: string | undefined;

		if (settings.ticketCategoryId) {
			const ticketCategory =
				interaction.guild.channels.cache.get(settings.ticketCategoryId) ??
				(await interaction.guild.channels.fetch(settings.ticketCategoryId).catch(() => null));

			if (ticketCategory?.type === ChannelType.GuildCategory) {
				parent = ticketCategory.id;
			} else {
				await updateSettings(interaction.guild.id, interaction.guild.name, { ticketCategoryId: null });
			}
		}

		let ticket: Awaited<ReturnType<typeof createTicket>>;
		try {
			ticket = await createTicket(interaction.guild.id, interaction.guild.name, interaction.user.id, reason);
		} catch (error) {
			if (error instanceof TicketLimitError) {
				await modalSubmit.reply({
					content: t('handlers/tickets:limit'),
					flags: MessageFlags.Ephemeral,
				});
				return;
			}
			throw error;
		}

		const permissionOverwrites: OverwriteResolvable[] = [
			{
				id: interaction.guild.id,
				deny: [PermissionFlagsBits.ViewChannel],
			},
			{
				id: interaction.user.id,
				allow: [
					PermissionFlagsBits.ViewChannel,
					PermissionFlagsBits.SendMessages,
					PermissionFlagsBits.ReadMessageHistory,
				],
			},
			{
				id: interaction.client.user.id,
				allow: [
					PermissionFlagsBits.ViewChannel,
					PermissionFlagsBits.SendMessages,
					PermissionFlagsBits.ReadMessageHistory,
					PermissionFlagsBits.ManageChannels,
				],
			},
		];

		const staffRoleId = settings.staffRole;
		const staffRoleExists = typeof staffRoleId === 'string' && interaction.guild.roles.cache.has(staffRoleId);

		if (staffRoleExists) {
			permissionOverwrites.push({
				id: staffRoleId,
				allow: [
					PermissionFlagsBits.ViewChannel,
					PermissionFlagsBits.SendMessages,
					PermissionFlagsBits.ReadMessageHistory,
				],
			});
		}

		const channel = await interaction.guild.channels
			.create({
				name: `${ticket.ticketNumber}-${interaction.user.username}`,
				type: ChannelType.GuildText,
				parent,
				permissionOverwrites,
			})
			.catch(async (error) => {
				await removeTicket(ticket.id).catch(() => null);
				throw error;
			});

		await setTicketChannelId(ticket.id, channel.id);

		await modalSubmit.reply({
			content: t('handlers/tickets:created', { channelId: channel.id }),
			flags: MessageFlags.Ephemeral,
		});

		const closeButton = new ButtonBuilder()
			.setCustomId('remove-ticket')
			.setLabel(t('handlers/tickets:closeButton'))
			.setStyle(ButtonStyle.Danger);

		const closeRow = new ActionRowBuilder<ButtonBuilder>().addComponents(closeButton);

		const staffMention = staffRoleExists ? `<@&${staffRoleId}> ` : '';

		await channel.send({
			content: t('handlers/tickets:opened', { staffMention, userId: interaction.user.id, reason }),
			components: [closeRow],
			allowedMentions: {
				users: [interaction.user.id],
			},
		});
	}
}
