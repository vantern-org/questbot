// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import {
	type ButtonInteraction,
	LabelBuilder,
	MessageFlags,
	ModalBuilder,
	StringSelectMenuBuilder,
	TextInputBuilder,
	TextInputStyle,
} from 'discord.js';
import ms, { type StringValue } from 'ms';
import { t } from '#lib/i18n.js';
import { scheduleReminder } from '#lib/reminderScheduler.js';
import { snoozeReminder } from '#lib/reminders.js';

const SNOOZE_PRESETS = ['5m', '15m', '1h', '3h', '1d'] as const;

function snoozePresets() {
	return SNOOZE_PRESETS.map((value) => ({ label: t(`handlers/snooze:presets.${value}`), value }));
}

interface SnoozeTarget {
	reminderId: string;
	userId: string;
}

export class ReminderSnoozeHandler extends InteractionHandler {
	public constructor(ctx: InteractionHandler.LoaderContext, options: InteractionHandler.Options) {
		super(ctx, {
			...options,
			interactionHandlerType: InteractionHandlerTypes.Button,
		});
	}

	public override parse(interaction: ButtonInteraction) {
		const [action, reminderId, userId] = interaction.customId.split(':');
		if (action !== 'reminder-snooze') return this.none();

		return this.some({ reminderId, userId });
	}

	public async run(interaction: ButtonInteraction, { reminderId, userId }: SnoozeTarget) {
		if (interaction.user.id !== userId) {
			await interaction.reply({
				content: t('handlers/snooze:notYours'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const modalId = `reminder-snooze-modal:${interaction.id}`;
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId(modalId)
				.setTitle(t('handlers/snooze:modal.title'))
				.addLabelComponents(
					new LabelBuilder()
						.setLabel(t('handlers/snooze:modal.snoozeFor'))
						.setStringSelectMenuComponent(
							new StringSelectMenuBuilder().setCustomId('duration').setRequired(false).addOptions(snoozePresets()),
						),
					new LabelBuilder()
						.setLabel(t('handlers/snooze:modal.custom'))
						.setTextInputComponent(
							new TextInputBuilder()
								.setCustomId('custom')
								.setStyle(TextInputStyle.Short)
								.setPlaceholder(t('handlers/snooze:modal.customPlaceholder'))
								.setMaxLength(20)
								.setRequired(false),
						),
				),
		);

		const submitted = await interaction
			.awaitModalSubmit({ filter: (m) => m.customId === modalId, time: 120_000 })
			.catch(() => null);
		if (!submitted?.isFromMessage()) return;

		const custom = submitted.fields.getTextInputValue('custom').trim();
		const [preset] = submitted.fields.getStringSelectValues('duration');
		const input = custom || preset;
		const duration = input ? ms(input as StringValue) : undefined;

		// 7d max duration
		if (!duration || duration < 0 || duration > 604_800_000) {
			await submitted.reply({
				content: t('handlers/snooze:invalidDuration'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const remindAt = new Date(Date.now() + duration);
		const reminder = await snoozeReminder(reminderId, userId, remindAt);
		if (!reminder) {
			await submitted.update({ components: [] });
			await submitted.followUp({
				content: t('handlers/snooze:expired'),
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await scheduleReminder(reminder);

		const unix = Math.floor(remindAt.getTime() / 1000);
		await submitted.update({
			content: t('handlers/snooze:snoozed', { content: submitted.message.content, unix }),
			components: [],
		});
	}
}
