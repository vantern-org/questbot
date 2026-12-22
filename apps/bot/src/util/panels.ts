// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelSelectMenuBuilder,
	type ChannelType,
	ContainerBuilder,
	type Guild,
	RoleSelectMenuBuilder,
	SectionBuilder,
	SeparatorBuilder,
	SeparatorSpacingSize,
	type StringSelectMenuBuilder,
	TextDisplayBuilder,
} from 'discord.js';
import type { Translator } from '#lib/i18n.js';

export type PanelPart =
	| TextDisplayBuilder
	| SectionBuilder
	| SeparatorBuilder
	| ActionRowBuilder<ButtonBuilder>
	| ActionRowBuilder<ChannelSelectMenuBuilder>
	| ActionRowBuilder<RoleSelectMenuBuilder>
	| ActionRowBuilder<StringSelectMenuBuilder>;

export function card(parts: PanelPart[], accent?: number) {
	const container = new ContainerBuilder().spliceComponents(0, 0, ...parts);
	if (accent !== undefined) container.setAccentColor(accent);
	return container;
}

export function text(content: string) {
	return new TextDisplayBuilder().setContent(content);
}

export function note(content: string) {
	return text(`-# ${content}`);
}

export function heading(title: string, description: string) {
	return text(`### ${title}\n${description}`);
}

export function divider() {
	return new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
}

export function buttonSection(content: string, button: ButtonBuilder) {
	return new SectionBuilder().addTextDisplayComponents(text(content)).setButtonAccessory(button);
}

export function toggleButton(t: Translator, ids: { enable: string; disable: string }, enabled: boolean) {
	return new ButtonBuilder()
		.setCustomId(enabled ? ids.disable : ids.enable)
		.setLabel(enabled ? t('common:buttons.disable') : t('common:buttons.enable'))
		.setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success);
}

export function channelPicker(
	customId: string,
	guild: Guild,
	currentId: string | null | undefined,
	placeholder: string,
	channelTypes: ChannelType[],
) {
	const menu = new ChannelSelectMenuBuilder()
		.setCustomId(customId)
		.setPlaceholder(placeholder)
		.setChannelTypes(...channelTypes)
		.setMinValues(0)
		.setMaxValues(1);

	if (currentId && guild.channels.cache.has(currentId)) menu.setDefaultChannels(currentId);

	return new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu);
}

export function rolePicker(customId: string, guild: Guild, currentId: string | null | undefined, placeholder: string) {
	const menu = new RoleSelectMenuBuilder()
		.setCustomId(customId)
		.setPlaceholder(placeholder)
		.setMinValues(0)
		.setMaxValues(1);

	if (currentId && guild.roles.cache.has(currentId)) menu.setDefaultRoles(currentId);

	return new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(menu);
}

export function backRow(t: Translator, customId: string, ...extra: ButtonBuilder[]) {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder().setCustomId(customId).setLabel(t('common:buttons.back')).setStyle(ButtonStyle.Secondary),
		...extra,
	);
}
