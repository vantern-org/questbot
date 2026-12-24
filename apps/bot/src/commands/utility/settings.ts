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
	type PermissionsBitField,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
} from 'discord.js';
import { type Translator, userTranslator } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { logSettingsChange } from '#lib/logging.js';
import { getPersonalSettings, type PersonalSettings, updatePersonalSettings } from '#lib/personalSettings.js';
import { getSettings, type ServerSettings, updateSettings } from '#lib/settings.js';
import {
	getPersonalModule,
	getServerModule,
	PersonalSettingsModules,
	ServerSettingsModules,
} from '#lib/settingsModules/index.js';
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

interface SettingsStore<S> {
	read(): Promise<S>;
	write(before: S, patch: Partial<S>): Promise<S>;
}

function isAdmin(interaction: { memberPermissions: Readonly<PermissionsBitField> | null }) {
	return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false;
}

function renderHome(t: Translator, admin: boolean) {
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
				...(admin
					? [
							heading(t('commands/settings:serverHeading'), t('commands/settings:serverDescription')),
							new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(serverPicker),
							divider(),
						]
					: []),
				heading(t('commands/settings:personalHeading'), t('commands/settings:personalDescription')),
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(personalPicker),
			]),
		],
	};
}

function renderModule<S>(module: SettingsModule<S>, ctx: ModuleContext<S>) {
	const { t } = ctx;
	const content = module.body?.(ctx) ?? [];

	return {
		components: [
			card(
				[
					heading(t(module.label), t(module.description)),
					divider(),
					...(content.length ? [...content, divider()] : []),
					backRow(t, 'settings:back', ...(module.actions?.(ctx) ?? [])),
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
				.setContexts(InteractionContextType.Guild),
		);
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		let t = await userTranslator(interaction);

		if (!interaction.inCachedGuild()) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:serverOnly'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const { guild, guildId, user } = interaction;
		let admin = isAdmin(interaction);

		const response = await interaction.reply({
			...renderHome(t, admin),
			flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
			withResponse: true,
		});

		const message = response.resource?.message;
		if (!message) return;

		const collector = createSessionCollector(message, (i) => i.user.id === user.id);

		const serverStore: SettingsStore<ServerSettings> = {
			read: () => getSettings(guildId),
			write: async (before, patch) => {
				const next = await updateSettings(guildId, guild.name, patch);
				await logSettingsChange(guild, user, before, next);
				return next;
			},
		};

		const personalStore: SettingsStore<PersonalSettings> = {
			read: () => getPersonalSettings(user.id),
			write: (_before, patch) => updatePersonalSettings(user.id, patch),
		};

		const home = async () => renderHome(t, admin);
		const page =
			<S>(module: SettingsModule<S>, store: SettingsStore<S>) =>
			async () =>
				renderModule(module, { guild, settings: await store.read(), t });

		let render: () => Promise<ReturnType<typeof renderHome>> = home;

		const respond = async (i: MessageComponentInteraction, payload: ReturnType<typeof renderHome>) => {
			if (i.replied || i.deferred) await interaction.editReply(payload);
			else await i.update(payload);
		};

		const fail = async (reason: string) => {
			await interaction.followUp({
				embeds: [errorEmbed(reason)],
				flags: MessageFlags.Ephemeral,
			});
		};

		const run = async <S>(
			i: MessageComponentInteraction,
			action: string,
			module: SettingsModule<S>,
			store: SettingsStore<S>,
		) => {
			render = page(module, store);
			const settings = await store.read();

			const result = await module.handle(i, action, {
				guild,
				settings,
				t,
				apply: (patch) => store.write(settings, patch),
			});

			if (!result) return;

			t = await userTranslator(interaction); // they might have just changed their language
			await respond(i, renderModule(module, { guild, settings: result.settings ?? settings, t }));
			if (result.error) await fail(result.error);
		};

		const route = async (i: MessageComponentInteraction) => {
			admin = isAdmin(i);

			if (i.customId === 'settings:back') {
				render = home;
				await i.update(await render());
				return;
			}

			const picked = i.customId.startsWith('settings:home:') && i.isStringSelectMenu() ? i.values[0] : null;
			const [, moduleId, action] = i.customId.split(':');

			const serverModule = admin ? getServerModule(picked ?? moduleId) : undefined;
			const personalModule = getPersonalModule(picked ?? moduleId);

			if (!picked && action) {
				if (serverModule) return run(i, action, serverModule, serverStore);
				if (personalModule) return run(i, action, personalModule, personalStore);
			}

			// goes home if they lost admin while it was open
			if (serverModule) render = page(serverModule, serverStore);
			else if (personalModule) render = page(personalModule, personalStore);
			else render = home;

			await i.update(await render());
		};

		collector.on('collect', async (i) => {
			try {
				await route(i);
			} catch (error) {
				if (isStaleInteractionError(error)) return;
				logger.error(error);

				try {
					await respond(i, await render());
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

		if (admin) await normalizeTicketSettings(guild);
	}
}
