// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Prisma, prisma } from '@questbot/database';
import { getCached, setCached } from './cache.js';
import type { Language } from './i18n.js';

export type PersonalSettings = {
	language: Language | null; // null == automatic (discord language)
};

export const DefaultPersonalSettings: PersonalSettings = {
	language: null,
};

const cacheKey = (userId: string) => `settings:user:${userId}`;

async function readPersonalSettings(userId: string): Promise<PersonalSettings> {
	const row = await prisma.userSettings.findUnique({
		where: { id: userId },
		select: { settings: true },
	});

	return { ...DefaultPersonalSettings, ...((row?.settings ?? {}) as Partial<PersonalSettings>) };
}

export async function getPersonalSettings(userId: string): Promise<PersonalSettings> {
	const settings = await getCached(cacheKey(userId), () => readPersonalSettings(userId));

	// fill in newly added settings with their defaults as they could be missing
	return { ...DefaultPersonalSettings, ...settings };
}

export async function updatePersonalSettings(
	userId: string,
	patch: Partial<PersonalSettings>,
): Promise<PersonalSettings> {
	const current = await readPersonalSettings(userId);
	const next = { ...current, ...patch };

	await prisma.userSettings.upsert({
		where: { id:  userId },
		create: { id: userId, settings: next as Prisma.InputJsonValue },
		update: { settings: next as Prisma.InputJsonValue },
	});

	await setCached(cacheKey(userId), next);

	return next;
}
