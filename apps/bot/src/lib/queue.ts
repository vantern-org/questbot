// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Job, Queue, type RepeatOptions, Worker } from 'bullmq';
import type { Client } from 'discord.js';
import { getShardInfo } from '#utils/sharding.js';
import { logger } from './logger.js';
import { connection } from './redis.js';

// global is once across the cluster
type Scope = 'shard' | 'global';

interface JobOptions<T> {
	name: string;
	scope: Scope;
	run: (data: T, client: Client<true>) => Promise<void>;
	repeat?: Omit<RepeatOptions, 'key'>; // cron or interval
	onStart?: (client: Client<true>) => Promise<void>;
}

export interface JobDefinition<T = void> extends JobOptions<T> {
	schedule(key: string, data: T, at: Date): Promise<void>;
	cancel(key: string): Promise<void>;
}

const SHARD_CONCURRENCY = 5;

const queues: Partial<Record<Scope, Queue>> = {};

export function defineJob<T = void>(options: JobOptions<T>): JobDefinition<T> {
	const jobId = (key: string) => `${options.name}-${key}`;

	const cancel = async (key: string) => {
		const job = await queues[options.scope]?.getJob(jobId(key));
		await job?.remove().catch(() => {});
	};

	return {
		...options,
		cancel,
		async schedule(key, data, at) {
			const queue = queues[options.scope];
			if (!queue) return;

			await cancel(key);
			await queue.add(options.name, data, {
				jobId: jobId(key),
				delay: Math.max(0, at.getTime() - Date.now()),
				removeOnComplete: true,
				removeOnFail: true,
			});
		},
	};
}

export async function startScheduler(client: Client<true>, jobs: JobDefinition<never>[]): Promise<void> {
	const byName = new Map(jobs.map((job) => [job.name, job]));

	const processor = async (job: Job) => {
		const definition = byName.get(job.name);
		if (!definition) throw new Error(`No handler registered for job "${job.name}"`);

		await definition.run(job.data as never, client);
	};

	const start = (scope: Scope, name: string, concurrency: number) => {
		queues[scope] = new Queue(name, { connection });
		new Worker(name, processor, { connection, concurrency })
			.on('error', (err) => logger.error(err))
			.on('failed', (job, err) => logger.error(`Job "${job?.name}" failed`, err));
	};

	start('shard', `jobs-shard-${getShardInfo(client).shardId}`, SHARD_CONCURRENCY);
	start('global', 'jobs', 1);

	await Promise.all(
		jobs.map(async (job) => {
			try {
				if (job.repeat) {
					await queues[job.scope]?.upsertJobScheduler(job.name, job.repeat, { name: job.name });
				}
				await job.onStart?.(client);
			} catch (err) {
				logger.error(`Failed to start job "${job.name}"`, err);
			}
		}),
	);
}
