// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelType,
	EmbedBuilder,
	type Guild,
	type Message,
	PermissionFlagsBits,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { logEmbed } from '#lib/logging.js';
import type { ServerSettings } from '#lib/settings.js';

export const HONEYPOT_CHANNEL_NAME = 'dont-send-messages-here';
export const HONEYPOT_LEARN_ID = 'honeypot-learn-more';

export async function createHoneypot(guild: Guild) {
	const channel = await guild.channels.create({
		name: HONEYPOT_CHANNEL_NAME,
		type: ChannelType.GuildText,
		position: 0, // channels without a category sit above them, so this is the top of the list
	});

	const embed = new EmbedBuilder()
		.setTitle(t('lib/honeypot:title'))
		.setColor(0xffdc67)
		.setDescription(t('lib/honeypot:description'))
		.setFooter({ text: t('lib/honeypot:footer') });

	const learnMore = new ButtonBuilder()
		.setCustomId(HONEYPOT_LEARN_ID)
		.setLabel(t('common:buttons.learnMore'))
		.setStyle(ButtonStyle.Secondary);

	await channel.send({
		embeds: [embed],
		components: [new ActionRowBuilder<ButtonBuilder>().addComponents(learnMore)],
	});

	return channel;
}

export async function deleteHoneypot(guild: Guild, channelId: string) {
	const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));

	await channel?.delete().catch((err) => logger.error(err));
}

export async function enforceHoneypot(message: Message, settings: ServerSettings): Promise<boolean> {
	if (message.author.bot || !message.inGuild()) return false;
	if (message.channelId !== settings.honeypotChannelId) return false;

	// admins are exempt
	if (message.member?.permissions.has(PermissionFlagsBits.Administrator)) return false;

	const channel = message.channel;

	// message sent + overflow up to 50
	const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
	const theirs = recent?.filter((entry) => entry.author.id === message.author.id) ?? [message];

	await channel.bulkDelete(theirs, true).catch((err) => logger.error(err));

	const REASON = t('lib/honeypot:auditReason', { tag: message.author.tag, channel: channel.name });
	const kicked = message.member?.kickable
		? await message.member
				.kick(REASON)
				.then(() => true)
				.catch((err) => {
					logger.error(err);
					return false;
				})
		: false;

	const embed = new EmbedBuilder()
		.setTitle(t('logs:titles.honeypot'))
		.setColor(0xffdc67)
		.addFields(
			{ name: t('logs:fields.member'), value: `${message.author.tag} (${message.author.id})`, inline: false },
			{ name: t('logs:fields.channel'), value: `<#${message.channelId}>`, inline: true },
			{
				name: t('logs:fields.action'),
				value: kicked ? t('lib/honeypot:actionKick') : t('lib/honeypot:actionDelete'),
				inline: true,
			},
		)
		.setTimestamp();

	await logEmbed(message.guild, embed);

	return true;
}
