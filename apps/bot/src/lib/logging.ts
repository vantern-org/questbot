// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type AttachmentBuilder, type AuditLogEvent, EmbedBuilder, type Guild, type User } from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { getSettings, SETTING_LABELS, type ServerSettings } from '#lib/settings.js';

// so we don't return the raw value (looks ugly)
function formatSetting(key: keyof ServerSettings, value: ServerSettings[keyof ServerSettings]): string {
	if (typeof value === 'boolean') return value ? t('common:enabled') : t('common:disabled');
	if (value === null || value === undefined) return t('common:none');
	if (key.endsWith('ChannelId') || key.endsWith('CategoryId')) return `<#${value}>`;
	if (key.endsWith('Role')) return `<@&${value}>`;

	return String(value);
}

async function sendLog(guild: Guild, channelId: string, embed: EmbedBuilder, files: AttachmentBuilder[] = []) {
	const channel = await guild.channels.fetch(channelId).catch(() => null);
	if (!channel?.isTextBased() || !channel.isSendable()) return;

	try {
		await channel.send({ embeds: [embed], files });
	} catch (err) {
		logger.error(err);
		// still log the embed if the upload was rejected
		if (files.length > 0) await channel.send({ embeds: [embed] }).catch((err) => logger.error(err));
	}
}

export async function logEmbed(guild: Guild, embed: EmbedBuilder, files: AttachmentBuilder[] = []) {
	const settings = await getSettings(guild.id).catch((err) => {
		logger.error(err);
		return null;
	});

	if (!settings?.loggingEnabled || !settings.loggingChannelId) return;

	await sendLog(guild, settings.loggingChannelId, embed, files);
}

// used in settings.ts for all changes
export async function logSettingsChange(guild: Guild, user: User, before: ServerSettings, after: ServerSettings) {
	const finalChannelId = before.loggingEnabled && !after.loggingEnabled ? before.loggingChannelId : null; // aka it was just disabled

	for (const key of Object.keys(SETTING_LABELS) as (keyof ServerSettings)[]) {
		if (before[key] === after[key]) continue;

		const { category, name } = SETTING_LABELS[key];

		const embed = new EmbedBuilder()
			.setTitle(t('logs:titles.settingUpdated'))
			.setColor(0xfac898)
			.addFields(
				// \u200b is a messy hack allowing for 2x2 format, discord is annoying.
				{ name: t('logs:fields.category'), value: t(category), inline: true },
				{ name: t('logs:fields.setting'), value: t(name), inline: true },
				{ name: '\u200b', value: '\u200b', inline: true },
				{ name: t('logs:fields.before'), value: formatSetting(key, before[key]), inline: true },
				{ name: t('logs:fields.after'), value: formatSetting(key, after[key]), inline: true },
				{ name: '\u200b', value: '\u200b', inline: true },
				{ name: t('logs:fields.moderator'), value: `<@${user.id}>`, inline: false },
			)
			.setTimestamp();

		if (finalChannelId) await sendLog(guild, finalChannelId, embed);
		else await logEmbed(guild, embed);
	}
}

export async function isLoggingChannel(guild: Guild, channelId: string | null | undefined) {
	if (!channelId) return false;

	const settings = await getSettings(guild.id).catch((err) => {
		logger.error(err);
		return null;
	});

	return settings?.loggingEnabled && settings.loggingChannelId === channelId;
}

export async function getRecentAuditLogEntry(guild: Guild, type: AuditLogEvent, targetId: string) {
	const auditLogs = await guild.fetchAuditLogs({ type, limit: 5 }).catch((err) => {
		if (err?.code !== 10004) logger.error(err);
		return null;
	});

	if (!auditLogs) return null;

	return (
		auditLogs.entries.find((entry) => entry.targetId === targetId && Date.now() - entry.createdTimestamp < 5_000) ??
		null
	);
}

export function truncate(text: string | null | undefined, length = 1024): string {
	if (!text) return '';
	return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
