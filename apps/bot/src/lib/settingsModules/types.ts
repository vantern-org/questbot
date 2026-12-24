// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ButtonBuilder, Guild, MessageComponentInteraction } from 'discord.js';
import type { Translator } from '#lib/i18n.js';
import type { ServerSettings } from '#lib/settings.js';
import type { PanelPart } from '#utils/panels.js';

export interface ModuleContext<S = ServerSettings> {
	guild: Guild;
	settings: S;
	t: Translator;
}

export interface HandleContext<S = ServerSettings> extends ModuleContext<S> {
	apply(patch: Partial<S>): Promise<S>;
}

export interface HandleResult<S = ServerSettings> {
	settings?: S;
	error?: string;
}

export interface SettingsModule<S = ServerSettings> {
	id: string; // has to be unique across server and personal modules
	// label and description are translation keys
	label: string;
	description: string;
	active(ctx: ModuleContext<S>): boolean;
	body?(ctx: ModuleContext<S>): PanelPart[];
	actions?(ctx: ModuleContext<S>): ButtonBuilder[];
	handle(i: MessageComponentInteraction, action: string, ctx: HandleContext<S>): Promise<HandleResult<S> | null>;
}

export function actionId(moduleId: string, action: string) {
	return `settings:${moduleId}:${action}`;
}
