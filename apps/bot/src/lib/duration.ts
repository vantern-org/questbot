// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import ms, { type StringValue } from 'ms';

export function parseDuration(input: string): number | undefined {
	const parts = input.split(' ').filter(Boolean);
	if (parts.length === 0) return undefined;

	let total = 0;
	for (const part of parts) {
		const value = ms(part as StringValue);
		if (typeof value !== 'number' || Number.isNaN(value)) return undefined;
		total += value;
	}

	return total;
}
