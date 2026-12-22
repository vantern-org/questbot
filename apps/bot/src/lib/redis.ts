// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Redis } from 'ioredis';
import { logger } from './logger.js';

if (!process.env.REDIS_URL) throw new Error('REDIS_URL is not set');

export const connection = new Redis(process.env.REDIS_URL, {
	maxRetriesPerRequest: null,
});

/*
 * bullmq just waits for redis but the cache should have a fast timeout
 * as commands depend on it
 */
export const cacheConnection = new Redis(process.env.REDIS_URL, {
	maxRetriesPerRequest: 1,
	enableOfflineQueue: false,
	commandTimeout: 500,
});

cacheConnection.on('error', (err) => logger.error('Redis cache connection error', err));
