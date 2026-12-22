// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ChannelType,
	type Guild,
	InteractionContextType,
	type MessageComponentInteraction,
	MessageFlags,
	PermissionFlagsBits,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { logSettingsChange } from '#lib/logging.js';
import { getSettings, updateSettings } from '#lib/settings.js';
import { getSettingsModule, PersonalSettingsModules, ServerSettingsModules } from '#lib/settingsModules/index.js';
import type { ModuleContext, SettingsModule } from '#lib/settingsModules/types.js';
import { createSessionCollector } from '#utils/collectors.js';
import { Colors, errorEmbed } from '#utils/embeds.js';
import { backRow, card, divider, heading, note } from '#utils/panels.js';

const STALE_INTERACTION_ERROR_CODES = new Set([10_015, 50_027, 10062]);

function isStaleInteractionError(error: unknown): error is { code: number } {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		typeof error.code === 'number' &&
		STALE_INTERACTION_ERROR_CODES.has(error.code)
	);
}

function renderHome() {
	const serverPicker = new StringSelectMenuBuilder()
		.setCustomId('settings:home:server')
		.setPlaceholder(t('commands/settings:serverPlaceholder'))
		.addOptions(
			ServerSettingsModules.map((module) =>
				new StringSelectMenuOptionBuilder()
					.setLabel(t(module.label))
					.setDescription(t(module.description))
					.setValue(module.id),
			),
		);

	const personalPicker = new StringSelectMenuBuilder()
		.setCustomId('settings:home:personal')
		.setPlaceholder(t('commands/settings:personalPlaceholder'))
		.addOptions(
			PersonalSettingsModules.map((module) =>
				new StringSelectMenuOptionBuilder()
					.setLabel(t(module.label))
					.setDescription(t(module.description))
					.setValue(module.id),
			),
		);

	return {
		components: [
			card([
				heading(t('commands/settings:serverHeading'), t('commands/settings:serverDescription')),
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(serverPicker),
				divider(),
				heading(t('commands/settings:personalHeading'), t('commands/settings:personalDescription')),
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(personalPicker),
			]),
		],
	};
}

function renderModule(module: SettingsModule, ctx: ModuleContext) {
	const content = module.body?.(ctx) ?? [];

	return {
		components: [
			card(
				[
					heading(t(module.label), t(module.description)),
					divider(),
					...(content.length ? [...content, divider()] : []),
					backRow('settings:back', ...(module.actions?.(ctx) ?? [])),
				],
				module.active(ctx) ? Colors.success : undefined,
			),
		],
	};
}

async function normalizeTicketSettings(guild: Guild) {
	const { ticketCategoryId } = await getSettings(guild.id);
	if (!ticketCategoryId) return;

	const ticketCategory =
		guild.channels.cache.get(ticketCategoryId) ?? (await guild.channels.fetch(ticketCategoryId).catch(() => null));

	if (ticketCategory?.type !== ChannelType.GuildCategory) {
		await updateSettings(guild.id, guild.name, { ticketCategoryId: null });
	}
}

export class SettingsCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('settings')
				.setDescription("Configure the bot's settings.")
				.setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
				.setContexts(InteractionContextType.Guild),
		);
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		if (!interaction.inCachedGuild()) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:serverOnly'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const { guild, guildId } = interaction;

		const response = await interaction.reply({
			...renderHome(),
			flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
			withResponse: true,
		});

		const message = response.resource?.message;
		if (!message) return;

		const collector = createSessionCollector(
			message,
			(i) =>
				i.user.id === interaction.user.id && (i.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false),
		);

		let current: SettingsModule | null = null;

		const context = async (): Promise<ModuleContext> => ({ guild, settings: await getSettings(guildId) });

		const respond = async (i: MessageComponentInteraction, payload: ReturnType<typeof renderModule>) => {
			if (i.replied || i.deferred) await interaction.editReply(payload);
			else await i.update(payload);
		};

		const fail = async (reason: string) => {
			await interaction.followUp({
				embeds: [errorEmbed(reason)],
				flags: MessageFlags.Ephemeral,
			});
		};

		const route = async (i: MessageComponentInteraction) => {
			if (i.customId === 'settings:back') {
				current = null;
				await i.update(renderHome());
				return;
			}

			if (i.customId.startsWith('settings:home:') && i.isStringSelectMenu()) {
				current = getSettingsModule(i.values[0]) ?? null;
				const ctx = await context();
				await i.update(current ? renderModule(current, ctx) : renderHome());
				return;
			}

			const [, moduleId, action] = i.customId.split(':');
			const module = getSettingsModule(moduleId);

			if (!module || !action) {
				await i.deferUpdate();
				return;
			}

			current = module;
			const ctx = await context();

			const result = await module.handle(i, action, {
				...ctx,
				apply: async (patch) => {
					const next = await updateSettings(guildId, guild.name, patch);

					await logSettingsChange(guild, i.user, ctx.settings, next);

					return next;
				},
			});

			if (!result) return;

			await respond(i, renderModule(module, { guild, settings: result.settings ?? ctx.settings }));
			if (result.error) await fail(result.error);
		};

		collector.on('collect', async (i) => {
			try {
				await route(i);
			} catch (error) {
				if (isStaleInteractionError(error)) return;
				logger.error(error);

				try {
					const ctx = await context();
					await respond(i, current ? renderModule(current, ctx) : renderHome());
					await fail(t('common:genericError'));
				} catch (renderError) {
					logger.debug(renderError);
				}
			}
		});

		collector.on('end', async () => {
			try {
				await interaction.editReply({ components: [note(t('commands/settings:closed'))] });
			} catch (error) {
				if (!isStaleInteractionError(error)) logger.error(error);
			}
		});

		await normalizeTicketSettings(guild);
	}
}
