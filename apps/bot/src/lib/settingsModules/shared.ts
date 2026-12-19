// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ChannelType, type Guild } from 'discord.js';
import { t } from '#lib/i18n.js';
import type { ServerSettings } from '#lib/settings.js';
import { channelPicker, text, toggleButton } from '#utils/panels.js';
import { actionId, type SettingsModule } from './types.js';

type BooleanKey = {
	[K in keyof ServerSettings]-?: NonNullable<ServerSettings[K]> extends boolean ? K : never;
}[keyof ServerSettings];

type IdKey = {
	[K in keyof ServerSettings]-?: NonNullable<ServerSettings[K]> extends string ? K : never;
}[keyof ServerSettings];

export function channelExists(guild: Guild, id: string | null | undefined) {
	return Boolean(id && guild.channels.cache.has(id));
}

interface ToggleModuleOptions {
	id: string;
	label: string;
	description: string;
	enabledKey: BooleanKey;
	channel?: {
		key: IdKey;
		placeholder: string;
	};
}

export function toggleModule(options: ToggleModuleOptions): SettingsModule {
	const { id, enabledKey, channel } = options;

	return {
		id,
		label: options.label,
		description: options.description,

		active: ({ settings }) => Boolean(settings[enabledKey]),

		actions: ({ settings }) => [
			toggleButton({ enable: actionId(id, 'enable'), disable: actionId(id, 'disable') }, Boolean(settings[enabledKey])),
		],

		body: ({ guild, settings }) => {
			if (!channel) return [];

			return [
				text(t('settingsModules:channelHeading')),
				channelPicker(
					actionId(id, 'channel'),
					guild,
					settings[channel.key] as string | null | undefined,
					t(channel.placeholder),
					[ChannelType.GuildText],
				),
			];
		},

		handle: async (i, action, ctx) => {
			if ((action === 'enable' || action === 'disable') && i.isButton()) {
				return { settings: await ctx.apply({ [enabledKey]: action === 'enable' } as Partial<ServerSettings>) };
			}

			if (action === 'channel' && channel && i.isChannelSelectMenu()) {
				return { settings: await ctx.apply({ [channel.key]: i.values[0] ?? null } as Partial<ServerSettings>) };
			}

			return {};
		},
	};
}
