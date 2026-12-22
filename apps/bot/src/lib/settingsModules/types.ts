// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ButtonBuilder, Guild, MessageComponentInteraction } from 'discord.js';
import type { ServerSettings } from '#lib/settings.js';
import type { PanelPart } from '#utils/panels.js';

export interface ModuleContext {
	guild: Guild;
	settings: ServerSettings;
}

export interface HandleContext extends ModuleContext {
	apply(patch: Partial<ServerSettings>): Promise<ServerSettings>;
}

export interface HandleResult {
	settings?: ServerSettings;
	error?: string;
}

export interface SettingsModule {
	id: string;
	// label and description are translation keys
	label: string;
	description: string;
	active(ctx: ModuleContext): boolean;
	body?(ctx: ModuleContext): PanelPart[];
	actions?(ctx: ModuleContext): ButtonBuilder[];
	handle(i: MessageComponentInteraction, action: string, ctx: HandleContext): Promise<HandleResult | null>;
}

export function actionId(moduleId: string, action: string) {
	return `settings:${moduleId}:${action}`;
}
