// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Prisma, prisma } from '@questbot/database';

export type ServerSettings = {
	welcomePeople: boolean;
	welcomeChannelId: string | null;
	ticketCategoryId: string | null;
	ticketTranscriptChannelId?: string | null;
	staffRole: string | null;
	confessionChannelId: string | null;
	confessionEnabled: boolean;
	confessionAnonymous: boolean;
	confessionApproval: boolean;
	confessionApprovalChannelId: string | null;
	loggingEnabled?: boolean;
	loggingChannelId?: string | null;
	haikuEnabled?: boolean;
	autoPublisher?: boolean;
	starboardEnable?: boolean;
	starboardChannelId?: string | null;
	starboardRequirement: number;
	starboardEmoji: string;
	honeypotChannelId: string | null;
	automodExemptRoleId?: string | null;
	birthdayEnabled?: boolean;
	birthdayChannelId?: string | null;
};

export const DefaultSettings: ServerSettings = {
	welcomePeople: false,
	welcomeChannelId: null,
	ticketCategoryId: null,
	ticketTranscriptChannelId: null,
	staffRole: null,
	confessionChannelId: null,
	confessionEnabled: false,
	confessionAnonymous: true,
	confessionApproval: false,
	confessionApprovalChannelId: null,
	loggingEnabled: false,
	loggingChannelId: null,
	haikuEnabled: false,
	autoPublisher: false,
	starboardEnable: false,
	starboardChannelId: null,
	starboardRequirement: 3,
	starboardEmoji: '⭐️',
	honeypotChannelId: null,
	automodExemptRoleId: null,
	birthdayEnabled: false,
	birthdayChannelId: null,
};

// used for logging setting changes
// update: originally was done as only the setting name, now also contains category
// values are translation keys
export const SETTING_LABELS: Record<keyof ServerSettings, { category: string; name: string }> = {
	welcomePeople: { category: 'lib/settings:categories.welcome', name: 'lib/settings:names.status' },
	welcomeChannelId: { category: 'lib/settings:categories.welcome', name: 'lib/settings:names.channel' },

	ticketCategoryId: { category: 'lib/settings:categories.tickets', name: 'lib/settings:names.category' },
	ticketTranscriptChannelId: {
		category: 'lib/settings:categories.tickets',
		name: 'lib/settings:names.transcriptChannel',
	},
	staffRole: { category: 'lib/settings:categories.tickets', name: 'lib/settings:names.staffRole' },

	confessionChannelId: { category: 'lib/settings:categories.confessions', name: 'lib/settings:names.channel' },
	confessionEnabled: { category: 'lib/settings:categories.confessions', name: 'lib/settings:names.status' },
	confessionAnonymous: { category: 'lib/settings:categories.confessions', name: 'lib/settings:names.anonymous' },
	confessionApproval: { category: 'lib/settings:categories.confessions', name: 'lib/settings:names.requireApproval' },
	confessionApprovalChannelId: {
		category: 'lib/settings:categories.confessions',
		name: 'lib/settings:names.approvalChannel',
	},

	loggingEnabled: { category: 'lib/settings:categories.logging', name: 'lib/settings:names.status' },
	loggingChannelId: { category: 'lib/settings:categories.logging', name: 'lib/settings:names.channel' },

	haikuEnabled: { category: 'lib/settings:categories.haiku', name: 'lib/settings:names.status' },

	autoPublisher: { category: 'lib/settings:categories.autoPublisher', name: 'lib/settings:names.status' },

	starboardEnable: { category: 'lib/settings:categories.starboard', name: 'lib/settings:names.status' },
	starboardChannelId: { category: 'lib/settings:categories.starboard', name: 'lib/settings:names.channel' },
	starboardRequirement: { category: 'lib/settings:categories.starboard', name: 'lib/settings:names.reactionsRequired' },
	starboardEmoji: { category: 'lib/settings:categories.starboard', name: 'lib/settings:names.emoji' },

	honeypotChannelId: { category: 'lib/settings:categories.honeypot', name: 'lib/settings:names.channel' },

	automodExemptRoleId: { category: 'lib/settings:categories.automod', name: 'lib/settings:names.exclusionRole' },

	birthdayEnabled: { category: 'lib/settings:categories.birthdays', name: 'lib/settings:names.status' },
	birthdayChannelId: { category: 'lib/settings:categories.birthdays', name: 'lib/settings:names.channel' },
};

// caching rather than ending up fetching the settings basically each message
const settingsCache = new Map<string, { settings: ServerSettings; expiresAt: number }>();

async function readSettings(guildId: string): Promise<ServerSettings> {
	const row = await prisma.server.findUnique({
		where: { id: guildId },
		select: { settings: true },
	});

	return { ...DefaultSettings, ...((row?.settings ?? {}) as Partial<ServerSettings>) };
}

export async function getSettings(guildId: string): Promise<ServerSettings> {
	const cached = settingsCache.get(guildId);
	if (cached && cached.expiresAt > Date.now()) return cached.settings;

	const settings = await readSettings(guildId);
	settingsCache.set(guildId, { settings, expiresAt: Date.now() + 5 * 60 * 1000 }); // 5 min ttl

	return settings;
}

export async function updateSettings(
	guildId: string,
	guildName: string,
	patch: Partial<ServerSettings>,
): Promise<ServerSettings> {
	const current = await readSettings(guildId);
	const next = { ...current, ...patch };

	await prisma.server.upsert({
		where: { id: guildId },
		create: { id: guildId, name: guildName, settings: next as Prisma.InputJsonValue },
		update: { name: guildName, settings: next as Prisma.InputJsonValue },
	});

	settingsCache.set(guildId, { settings: next, expiresAt: Date.now() + 5 * 60 * 1000 }); // 5 min ttl

	return next;
}

export function forgetSettings(guildId: string): void {
	settingsCache.delete(guildId);
}
