// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import type { Attachment, ButtonInteraction, Message, TextChannel } from 'discord.js';
import {
	ActionRowBuilder,
	AttachmentBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelType,
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { getSettings } from '#lib/settings.js';
import { getTicketId, removeTicket } from '#lib/tickets.js';

async function generateTranscript(
	channel: TextChannel,
	ticket: NonNullable<Awaited<ReturnType<typeof getTicketId>>>,
): Promise<string> {
	const messages = new Map<string, Message<true>>();
	let lastId: string | undefined;

	while (true) {
		const fetched = await channel.messages.fetch({ limit: 100, before: lastId });
		if (fetched.size === 0) break;
		fetched.forEach((msg) => {
			messages.set(msg.id, msg);
		});
		lastId = fetched.last()?.id;
	}

	const sortedMessages = Array.from(messages.values()).reverse();

	let transcript = `${t('handlers/tickets:transcript.header', { number: ticket.ticketNumber, userId: ticket.userId })}\n`;
	transcript += `${t('handlers/tickets:transcript.created', { date: ticket.createdAt.toLocaleString() })}\n`;
	transcript += `${t('handlers/tickets:transcript.user', { userId: ticket.userId })}\n`;
	if (ticket.reason) {
		transcript += `${t('handlers/tickets:transcript.reason', { reason: ticket.reason })}\n`;
	}
	transcript += `${'='.repeat(50)}\n\n`;

	for (const message of sortedMessages) {
		const timestamp = message.createdAt.toLocaleString();
		const author = message.author.tag;
		const content = message.content || t('handlers/tickets:transcript.noText');

		transcript += `[${timestamp}] ${author}: ${content}\n`;

		if (message.attachments.size > 0) {
			const urls = Array.from(message.attachments.values())
				.map((a: Attachment) => a.url)
				.join(', ');
			transcript += `${t('handlers/tickets:transcript.attachments', { urls })}\n`;
		}
	}

	return transcript;
}

export class ButtonHandler extends InteractionHandler {
	public constructor(ctx: InteractionHandler.LoaderContext, options: InteractionHandler.Options) {
		super(ctx, {
			...options,
			interactionHandlerType: InteractionHandlerTypes.Button,
		});
	}

	public override parse(interaction: ButtonInteraction) {
		if (
			interaction.customId !== 'remove-ticket' &&
			interaction.customId !== 'confirm-remove-ticket' &&
			interaction.customId !== 'cancel-remove-ticket'
		) {
			return this.none();
		}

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
				content: t('handlers/tickets:removeFailed'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (interaction.customId === 'cancel-remove-ticket') {
			await interaction.update({
				content: t('handlers/tickets:closeCancelled'),
				components: [],
			});
			return;
		}

		const channel = interaction.channel;

		if (!channel || !('deletable' in channel) || !channel.deletable) {
			await interaction.reply({
				content: t('handlers/tickets:cannotDelete'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (interaction.customId === 'remove-ticket') {
			const confirmButton = new ButtonBuilder()
				.setCustomId('confirm-remove-ticket')
				.setLabel(t('handlers/tickets:confirmClose'))
				.setStyle(ButtonStyle.Danger);

			const cancelButton = new ButtonBuilder()
				.setCustomId('cancel-remove-ticket')
				.setLabel(t('common:buttons.cancel'))
				.setStyle(ButtonStyle.Secondary);

			const row = new ActionRowBuilder<ButtonBuilder>().addComponents(confirmButton, cancelButton);

			await interaction.reply({
				content: t('handlers/tickets:confirmPrompt'),
				components: [row],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const reasonInput = new TextInputBuilder()
			.setCustomId('ticket-close-reason')
			.setStyle(TextInputStyle.Paragraph)
			.setRequired(false)
			.setMaxLength(1_000);

		const reasonLabel = new LabelBuilder()
			.setLabel(t('handlers/tickets:closeModal.reason'))
			.setTextInputComponent(reasonInput);

		const modal = new ModalBuilder()
			.setCustomId('close-ticket-modal')
			.setTitle(t('handlers/tickets:closeModal.title'))
			.addLabelComponents(reasonLabel);

		await interaction.showModal(modal);

		const modalSubmit = await interaction
			.awaitModalSubmit({
				filter: (modalInteraction) =>
					modalInteraction.customId === 'close-ticket-modal' && modalInteraction.user.id === interaction.user.id,
				time: 60_000,
			})
			.catch(() => null);

		if (!modalSubmit) return;

		await modalSubmit.reply({
			content: t('handlers/tickets:closing'),
			flags: MessageFlags.Ephemeral,
		});

		const rawReason = modalSubmit.fields.getTextInputValue('ticket-close-reason');
		const reason = rawReason && rawReason.trim() !== '' ? rawReason.trim() : t('common:noReason');

		if (channel.isTextBased()) {
			await channel.send({
				content: t('handlers/tickets:closingNotice', { userId: interaction.user.id, reason }),
			});
		}

		await new Promise((resolve) => setTimeout(resolve, 5000));

		const ticket = await getTicketId(interaction.guild.id, channel.id);

		try {
			if (ticket && channel.isTextBased()) {
				const settings = await getSettings(interaction.guild.id);

				// Send transcript if configured
				if (settings.ticketTranscriptChannelId) {
					const transcriptChannel = await interaction.guild.channels
						.fetch(settings.ticketTranscriptChannelId)
						.catch(() => null);

					if (transcriptChannel && transcriptChannel.type === ChannelType.GuildText) {
						try {
							const transcript = await generateTranscript(channel as TextChannel, ticket);
							const attachment = new AttachmentBuilder(Buffer.from(transcript), {
								name: `ticket-${ticket.ticketNumber}-transcript.txt`,
							});

							await (transcriptChannel as TextChannel).send({
								content: t('handlers/tickets:transcriptMessage', {
									number: ticket.ticketNumber,
									tag: interaction.user.tag,
								}),
								files: [attachment],
							});
						} catch (transcriptErr) {
							logger.error('Failed to send ticket transcript:', transcriptErr);
						}
					}
				}

				await removeTicket(ticket.id);
			}

			await channel.delete(t('handlers/tickets:auditReason', { tag: interaction.user.tag, reason }));
		} catch (err) {
			logger.log(err);
		}
	}
}
