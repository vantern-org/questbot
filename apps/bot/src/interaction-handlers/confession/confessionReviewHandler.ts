// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { type ButtonInteraction, EmbedBuilder, MessageFlags, PermissionFlagsBits, TextChannel } from 'discord.js';
import {
	claimPendingConfession,
	type PendingConfession,
	publishConfession,
	restorePendingConfession,
} from '#lib/confessions.js';
import { logger } from '#lib/logger.js';
import { getSettings } from '#lib/settings.js';
import { Colors } from '#utils/embeds.js';
import { emojis } from '#utils/emoji.js';

export class ConfessionReviewHandler extends InteractionHandler {
	public constructor(ctx: InteractionHandler.LoaderContext, options: InteractionHandler.Options) {
		super(ctx, {
			...options,
			interactionHandlerType: InteractionHandlerTypes.Button,
		});
	}

	public override parse(interaction: ButtonInteraction) {
		if (interaction.customId !== 'approve-confession' && interaction.customId !== 'deny-confession') {
			return this.none();
		}

		return this.some();
	}

	public async run(interaction: ButtonInteraction) {
		if (!interaction.inCachedGuild()) return;

		if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) {
			await interaction.reply({
				content: `${emojis.rightArrow2} You need the **Manage Messages** permission to review confessions.`,
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const pending = await claimPendingConfession(interaction.message.id);

		if (!pending) {
			await interaction.editReply({
				content: `${emojis.rightArrow2} This confession has already been reviewed or has expired.`,
			});
			return;
		}

		const approved = interaction.customId === 'approve-confession';

		if (approved) {
			const error = await this.publish(interaction, pending);

			if (error) {
				await restorePendingConfession(pending).catch((error) =>
					logger.error('Failed to restore pending confession', { messageId: pending.messageId, error }),
				);
				await interaction.editReply({ content: `${emojis.rightArrow2} ${error}` });
				return;
			}
		}

		const reviewedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
			.setTitle(approved ? 'Confession Approved' : 'Confession Denied')
			.setColor(approved ? Colors.success : Colors.error)
			.addFields({ name: 'Reviewed by', value: `<@${interaction.user.id}>` });

		await interaction.message
			.edit({ embeds: [reviewedEmbed], components: [] })
			.catch((error) => logger.error('Failed to update confession review message', { error }));

		await interaction.editReply({
			content: approved ? `${emojis.rightArrow1} Confession approved.` : `${emojis.rightArrow1} Confession denied.`,
		});
	}

	// shown to reviewer
	private async publish(interaction: ButtonInteraction<'cached'>, pending: PendingConfession): Promise<string | null> {
		const settings = await getSettings(interaction.guildId);

		if (!settings.confessionEnabled || !settings.confessionChannelId) {
			return 'Confessions are disabled or have no channel configured in this server.';
		}

		const channel = await interaction.guild.channels.fetch(settings.confessionChannelId).catch(() => null);

		if (!(channel instanceof TextChannel)) {
			return 'The configured confession channel is unavailable.';
		}

		const creator = await interaction.client.users.fetch(pending.creatorId).catch(() => null);

		if (!creator) {
			return 'Failed to find the author of this confession.';
		}

		try {
			await publishConfession(channel, { content: pending.content, creator, anonymous: pending.anonymous });

			return null;
		} catch (error) {
			logger.error('Failed to publish confession', { messageId: pending.messageId, error });
			return `I can't post the confession. Check my permissions in the confession channel.`;
		}
	}
}
