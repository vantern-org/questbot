// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { logger } from './logger.js';
import { cacheConnection } from './redis.js';

const TTL = 5 * 60; // 5m

// if redis is down we skip the cache and callers read the database directly
async function attempt<T>(run: () => Promise<T>): Promise<T | null> {
	try {
		return await run();
	} catch (err) {
		logger.debug('Cache unavailable', err instanceof Error ? err.message : 'unknown error');
		return null;
	}
}

export async function readCached<T>(key: string): Promise<T | null> {
	return attempt(async () => {
		const raw = await cacheConnection.get(key);
		return raw === null ? null : (JSON.parse(raw) as T);
	});
}

export async function getCached<T>(key: string, load: () => Promise<T>): Promise<T> {
	const hit = await readCached<T>(key);
	if (hit !== null) return hit;

	const value = await load();
	/*
	 * NX so it only sets if it doesn't exist yet
	 * otherwise a slow read could just wipe out new settings
	 */
	await attempt(() => cacheConnection.set(key, JSON.stringify(value), 'EX', TTL, 'NX'));

	return value;
}

export async function setCached<T>(key: string, value: T, ttl = TTL): Promise<void> {
	await attempt(() => cacheConnection.set(key, JSON.stringify(value), 'EX', ttl));
}

export async function dropCached(...keys: string[]): Promise<void> {
	await attempt(() => cacheConnection.del(...keys));
}
