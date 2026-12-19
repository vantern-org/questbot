// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ChannelSelectMenuBuilder,
	ChannelType,
	InteractionContextType,
	type Message,
	type MessageComponentInteraction,
	MessageFlags,
	PermissionFlagsBits,
	RoleSelectMenuBuilder,
} from 'discord.js';
import { t } from '#lib/i18n.js';
import { logSettingsChange } from '#lib/logging.js';
import { getSettings, type ServerSettings, updateSettings } from '#lib/settings.js';
import { awaitMessageComponentSafe } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';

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

const STEP_TIMEOUT = 180_000;

function yesNoRow() {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId('setup_yes')
			.setLabel(t('commands/setup:buttons.yes'))
			.setStyle(ButtonStyle.Success),
		new ButtonBuilder()
			.setCustomId('setup_skip')
			.setLabel(t('commands/setup:buttons.skip'))
			.setStyle(ButtonStyle.Secondary),
	);
}

function nextSkipRow() {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId('setup_next')
			.setLabel(t('commands/setup:buttons.next'))
			.setStyle(ButtonStyle.Primary),
		new ButtonBuilder()
			.setCustomId('setup_skip')
			.setLabel(t('commands/setup:buttons.skipFeature'))
			.setStyle(ButtonStyle.Secondary),
	);
}

async function runCollector(
	message: Message,
	filter: (i: MessageComponentInteraction) => boolean,
	timeout: number,
	handler: (i: MessageComponentInteraction, stop: () => void) => Promise<void>,
): Promise<boolean> {
	return new Promise((resolve) => {
		const collector = message.createMessageComponentCollector({ filter, idle: timeout });
		let stopped = false;

		const stop = () => {
			if (stopped) return;
			stopped = true;
			collector.stop('done');
		};

		collector.on('collect', async (i) => {
			await handler(i, stop);
		});

		collector.on('end', (_, reason) => {
			resolve(reason === 'done');
		});
	});
}

export class SetupCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('setup')
				.setDescription('Guided setup to configure the bot for this server.')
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

		const { guildId, guild } = interaction;
		const collectorFilter = (i: MessageComponentInteraction) =>
			i.user.id === interaction.user.id && (i.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false);

		const safeEditReply = async (options: Parameters<Command.ChatInputCommandInteraction['editReply']>[0]) => {
			try {
				await interaction.editReply(options);
			} catch (error) {
				if (isStaleInteractionError(error)) return;
				throw error;
			}
		};

		const response = await interaction.reply({
			embeds: [infoEmbed(t('commands/setup:intro'))],
			components: [
				new ActionRowBuilder<ButtonBuilder>().addComponents(
					new ButtonBuilder()
						.setCustomId('setup_start')
						.setLabel(t('commands/setup:buttons.start'))
						.setStyle(ButtonStyle.Success),
					new ButtonBuilder()
						.setCustomId('setup_cancel')
						.setLabel(t('common:buttons.cancel'))
						.setStyle(ButtonStyle.Secondary),
				),
			],
			flags: MessageFlags.Ephemeral,
			withResponse: true,
		});

		const message = response.resource!.message!;

		const startChoice = await awaitMessageComponentSafe(message, {
			filter: collectorFilter,
			time: STEP_TIMEOUT,
		});

		if (!startChoice || startChoice.customId === 'setup_cancel') {
			await safeEditReply({ embeds: [infoEmbed(t('commands/setup:cancelled'))], components: [] });
			return;
		}

		let settings = await getSettings(guildId);
		const summary: string[] = [];

		const applySettings = async (patch: Partial<ServerSettings>) => {
			// migration from just "settings = " as we now also log changes
			const before = settings;
			settings = await updateSettings(guildId, guild.name, patch);

			await logSettingsChange(guild, interaction.user, before, settings);
		};

		// 1. welcome messages
		await startChoice.update({
			embeds: [infoEmbed([t('commands/setup:welcome.title'), t('commands/setup:welcome.prompt')].join('\n'))],
			components: [yesNoRow()],
		});

		const welcomeFeatureChoice = await awaitMessageComponentSafe(message, {
			filter: collectorFilter,
			time: STEP_TIMEOUT,
		});

		if (!welcomeFeatureChoice) {
			await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
			return;
		}

		if (welcomeFeatureChoice.customId === 'setup_yes') {
			let welcomeChannelId: string | null = null;

			const buildWelcomeConfigPanel = (status?: string) => ({
				embeds: [
					infoEmbed(
						[
							t('commands/setup:welcome.title'),
							t('commands/setup:welcome.select'),
							status ? `${status}` : t('commands/setup:clickNext'),
						].join('\n'),
					),
				],
				components: [
					new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
						new ChannelSelectMenuBuilder()
							.setCustomId('setup_welcome_channel')
							.setPlaceholder(
								welcomeChannelId
									? `${guild.channels.cache.get(welcomeChannelId)?.name ?? t('commands/setup:selected')}`
									: t('commands/setup:selectChannel'),
							)
							.setChannelTypes(ChannelType.GuildText),
					),
					nextSkipRow(),
				],
			});

			await welcomeFeatureChoice.update(buildWelcomeConfigPanel());

			const completed = await runCollector(message, collectorFilter, STEP_TIMEOUT, async (i, stop) => {
				if (i.customId === 'setup_welcome_channel' && i.isChannelSelectMenu()) {
					welcomeChannelId = i.values[0];
					await i.update(buildWelcomeConfigPanel(t('commands/setup:welcome.set', { channelId: welcomeChannelId })));
				} else if (i.customId === 'setup_next' && i.isButton()) {
					await i.deferUpdate();
					stop();
				} else if (i.customId === 'setup_skip' && i.isButton()) {
					welcomeChannelId = null;
					await i.deferUpdate();
					stop();
				}
			});

			if (!completed) {
				await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
				return;
			}

			if (welcomeChannelId) {
				await applySettings({
					welcomePeople: true,
					welcomeChannelId,
				});
				summary.push(t('commands/setup:welcome.enabled', { channelId: welcomeChannelId }));
			} else {
				summary.push(t('commands/setup:welcome.skipped'));
			}
		} else {
			await welcomeFeatureChoice.deferUpdate();
			summary.push(t('commands/setup:welcome.skipped'));
		}

		// 2: tickets
		await safeEditReply({
			embeds: [infoEmbed([t('commands/setup:tickets.title'), t('commands/setup:tickets.prompt')].join('\n'))],
			components: [yesNoRow()],
		});

		const ticketsFeatureChoice = await awaitMessageComponentSafe(message, {
			filter: collectorFilter,
			time: STEP_TIMEOUT,
		});

		if (!ticketsFeatureChoice) {
			await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
			return;
		}

		if (ticketsFeatureChoice.customId === 'setup_yes') {
			let ticketCategoryId: string | null = null;
			let staffRoleId: string | null = null;
			let transcriptChannelId: string | null = null;

			const buildTicketConfigPanel = (status?: string) => ({
				embeds: [
					infoEmbed(
						[
							t('commands/setup:tickets.title'),
							t('commands/setup:tickets.configure'),
							status ? `${status}` : t('commands/setup:clickNext'),
						].join('\n'),
					),
				],
				components: [
					new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
						new ChannelSelectMenuBuilder()
							.setCustomId('setup_ticket_category')
							.setPlaceholder(
								ticketCategoryId
									? `#${guild.channels.cache.get(ticketCategoryId)?.name ?? t('commands/setup:selected')}`
									: t('commands/setup:tickets.categoryPlaceholder'),
							)
							.setChannelTypes(ChannelType.GuildCategory),
					),
					new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
						new RoleSelectMenuBuilder()
							.setCustomId('setup_ticket_staff_role')
							.setPlaceholder(
								staffRoleId
									? (guild.roles.cache.get(staffRoleId)?.name ?? t('commands/setup:selected'))
									: t('commands/setup:tickets.staffPlaceholder'),
							),
					),
					new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
						new ChannelSelectMenuBuilder()
							.setCustomId('setup_ticket_transcript')
							.setPlaceholder(
								transcriptChannelId
									? `#${guild.channels.cache.get(transcriptChannelId)?.name ?? t('commands/setup:selected')}`
									: t('commands/setup:tickets.transcriptPlaceholder'),
							)
							.setChannelTypes(ChannelType.GuildText),
					),
					nextSkipRow(),
				],
			});

			await ticketsFeatureChoice.update(buildTicketConfigPanel());

			const completed = await runCollector(message, collectorFilter, STEP_TIMEOUT, async (i, stop) => {
				if (i.customId === 'setup_ticket_category' && i.isChannelSelectMenu()) {
					ticketCategoryId = i.values[0];
					await i.update(
						buildTicketConfigPanel(t('commands/setup:tickets.categorySet', { channelId: ticketCategoryId })),
					);
				} else if (i.customId === 'setup_ticket_staff_role' && i.isRoleSelectMenu()) {
					staffRoleId = i.values[0];
					await i.update(buildTicketConfigPanel(t('commands/setup:tickets.staffSet', { roleId: staffRoleId })));
				} else if (i.customId === 'setup_ticket_transcript' && i.isChannelSelectMenu()) {
					transcriptChannelId = i.values[0];
					await i.update(
						buildTicketConfigPanel(t('commands/setup:tickets.transcriptSet', { channelId: transcriptChannelId })),
					);
				} else if (i.customId === 'setup_next' && i.isButton()) {
					await i.deferUpdate();
					stop();
				} else if (i.customId === 'setup_skip' && i.isButton()) {
					ticketCategoryId = null;
					staffRoleId = null;
					transcriptChannelId = null;
					await i.deferUpdate();
					stop();
				}
			});

			if (!completed) {
				await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
				return;
			}

			if (ticketCategoryId) {
				await applySettings({
					ticketCategoryId,
					staffRole: staffRoleId,
					ticketTranscriptChannelId: transcriptChannelId,
				});
				summary.push(t('commands/setup:tickets.enabled'));

				// sub-panel: post ticket panel
				await safeEditReply({
					embeds: [
						infoEmbed(
							[
								t('commands/setup:panel.title'),
								t('commands/setup:panel.prompt'),
								t('commands/setup:panel.explain'),
							].join('\n'),
						),
					],
					components: [
						new ActionRowBuilder<ButtonBuilder>().addComponents(
							new ButtonBuilder()
								.setCustomId('setup_yes')
								.setLabel(t('commands/setup:buttons.yesShort'))
								.setStyle(ButtonStyle.Success),
							new ButtonBuilder()
								.setCustomId('setup_skip')
								.setLabel(t('commands/setup:buttons.skip'))
								.setStyle(ButtonStyle.Secondary),
						),
					],
				});

				const panelChoice = await awaitMessageComponentSafe(message, {
					filter: collectorFilter,
					time: STEP_TIMEOUT,
				});

				if (!panelChoice) {
					await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
					return;
				}

				if (panelChoice.customId === 'setup_yes') {
					let panelChannelId: string | null = null;

					const buildPanelChannelPanel = (status?: string) => ({
						embeds: [
							infoEmbed(
								[
									t('commands/setup:panel.title'),
									t('commands/setup:panel.select'),
									status ? `${status}` : t('commands/setup:panel.clickSend'),
								].join('\n'),
							),
						],
						components: [
							new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
								new ChannelSelectMenuBuilder()
									.setCustomId('setup_panel_channel')
									.setPlaceholder(
										panelChannelId
											? `#${guild.channels.cache.get(panelChannelId)?.name ?? t('commands/setup:selected')}`
											: t('commands/setup:selectChannel'),
									)
									.setChannelTypes(ChannelType.GuildText),
							),
							new ActionRowBuilder<ButtonBuilder>().addComponents(
								new ButtonBuilder()
									.setCustomId('setup_send')
									.setLabel(t('commands/setup:buttons.sendPanel'))
									.setStyle(ButtonStyle.Primary),
								new ButtonBuilder()
									.setCustomId('setup_skip')
									.setLabel(t('commands/setup:buttons.skip'))
									.setStyle(ButtonStyle.Secondary),
							),
						],
					});

					await panelChoice.update(buildPanelChannelPanel());

					await runCollector(message, collectorFilter, STEP_TIMEOUT, async (i, stop) => {
						if (i.customId === 'setup_panel_channel' && i.isChannelSelectMenu()) {
							panelChannelId = i.values[0];
							await i.update(buildPanelChannelPanel(t('commands/setup:panel.set', { channelId: panelChannelId })));
						} else if (i.customId === 'setup_send' && i.isButton()) {
							if (panelChannelId) {
								const panelChannel = guild.channels.cache.get(panelChannelId);
								if (panelChannel?.isTextBased()) {
									await panelChannel.send({
										content: t('commands/setup:panel.message'),
										components: [
											new ActionRowBuilder<ButtonBuilder>().addComponents(
												new ButtonBuilder()
													.setCustomId('create-ticket')
													.setLabel(t('common:buttons.createTicket'))
													.setStyle(ButtonStyle.Success),
											),
										],
									});
								}
							}
							await i.deferUpdate();
							stop();
						} else if (i.customId === 'setup_skip' && i.isButton()) {
							await i.deferUpdate();
							stop();
						}
					});
				} else {
					await panelChoice.deferUpdate();
				}
			} else {
				summary.push(t('commands/setup:tickets.skipped'));
			}
		} else {
			await ticketsFeatureChoice.deferUpdate();
			summary.push(t('commands/setup:tickets.skipped'));
		}

		// 3: logging
		await safeEditReply({
			embeds: [infoEmbed([t('commands/setup:logging.title'), t('commands/setup:logging.prompt')].join('\n'))],
			components: [yesNoRow()],
		});

		const loggingFeatureChoice = await awaitMessageComponentSafe(message, {
			filter: collectorFilter,
			time: STEP_TIMEOUT,
		});

		if (!loggingFeatureChoice) {
			await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
			return;
		}

		if (loggingFeatureChoice.customId === 'setup_yes') {
			let loggingChannelId: string | null = null;

			const buildLoggingConfigPanel = (status?: string) => ({
				embeds: [
					infoEmbed(
						[
							t('commands/setup:logging.title'),
							t('commands/setup:logging.select'),
							status ? `${status}` : t('commands/setup:clickNext'),
						].join('\n'),
					),
				],
				components: [
					new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
						new ChannelSelectMenuBuilder()
							.setCustomId('setup_logging_channel')
							.setPlaceholder(
								loggingChannelId
									? `#${guild.channels.cache.get(loggingChannelId)?.name ?? t('commands/setup:selected')}`
									: t('commands/setup:selectChannel'),
							)
							.setChannelTypes(ChannelType.GuildText),
					),
					nextSkipRow(),
				],
			});

			await loggingFeatureChoice.update(buildLoggingConfigPanel());

			const completed = await runCollector(message, collectorFilter, STEP_TIMEOUT, async (i, stop) => {
				if (i.customId === 'setup_logging_channel' && i.isChannelSelectMenu()) {
					loggingChannelId = i.values[0];
					await i.update(buildLoggingConfigPanel(t('commands/setup:logging.set', { channelId: loggingChannelId })));
				} else if (i.customId === 'setup_next' && i.isButton()) {
					await i.deferUpdate();
					stop();
				} else if (i.customId === 'setup_skip' && i.isButton()) {
					loggingChannelId = null;
					await i.deferUpdate();
					stop();
				}
			});

			if (!completed) {
				await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
				return;
			}

			if (loggingChannelId) {
				await applySettings({
					loggingEnabled: true,
					loggingChannelId,
				});
				summary.push(t('commands/setup:logging.enabled', { channelId: loggingChannelId }));
			} else {
				summary.push(t('commands/setup:logging.skipped'));
			}
		} else {
			await loggingFeatureChoice.deferUpdate();
			summary.push(t('commands/setup:logging.skipped'));
		}

		// 4: confessions
		await safeEditReply({
			embeds: [infoEmbed([t('commands/setup:confessions.title'), t('commands/setup:confessions.prompt')].join('\n'))],
			components: [yesNoRow()],
		});

		const confessionsFeatureChoice = await awaitMessageComponentSafe(message, {
			filter: collectorFilter,
			time: STEP_TIMEOUT,
		});

		if (!confessionsFeatureChoice) {
			await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
			return;
		}

		if (confessionsFeatureChoice.customId === 'setup_yes') {
			let confessionChannelId: string | null = null;

			const buildConfessionConfigPanel = (status?: string) => ({
				embeds: [
					infoEmbed(
						[
							t('commands/setup:confessions.title'),
							t('commands/setup:confessions.select'),
							status ? `${status}` : t('commands/setup:clickNext'),
						].join('\n'),
					),
				],
				components: [
					new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
						new ChannelSelectMenuBuilder()
							.setCustomId('setup_confession_channel')
							.setPlaceholder(
								confessionChannelId
									? `#${guild.channels.cache.get(confessionChannelId)?.name ?? t('commands/setup:selected')}`
									: t('commands/setup:selectChannel'),
							)
							.setChannelTypes(ChannelType.GuildText),
					),
					nextSkipRow(),
				],
			});

			await confessionsFeatureChoice.update(buildConfessionConfigPanel());

			const completed = await runCollector(message, collectorFilter, STEP_TIMEOUT, async (i, stop) => {
				if (i.customId === 'setup_confession_channel' && i.isChannelSelectMenu()) {
					confessionChannelId = i.values[0];
					await i.update(
						buildConfessionConfigPanel(t('commands/setup:confessions.set', { channelId: confessionChannelId })),
					);
				} else if (i.customId === 'setup_next' && i.isButton()) {
					await i.deferUpdate();
					stop();
				} else if (i.customId === 'setup_skip' && i.isButton()) {
					confessionChannelId = null;
					await i.deferUpdate();
					stop();
				}
			});

			if (!completed) {
				await safeEditReply({ embeds: [errorEmbed(t('commands/setup:timedOut'))], components: [] });
				return;
			}

			if (confessionChannelId) {
				await applySettings({
					confessionEnabled: true,
					confessionChannelId,
				});
				summary.push(t('commands/setup:confessions.enabled', { channelId: confessionChannelId }));
			} else {
				summary.push(t('commands/setup:confessions.skipped'));
			}
		} else {
			await confessionsFeatureChoice.deferUpdate();
			summary.push(t('commands/setup:confessions.skipped'));
		}

		await safeEditReply({
			embeds: [
				successEmbed(
					[
						t('commands/setup:summary.title'),
						...summary,
						'',
						t('commands/setup:summary.next'),
						t('commands/setup:summary.automod'),
						t('commands/setup:summary.autorole'),
						t('commands/setup:summary.settings'),
					].join('\n'),
				),
			],
			components: [],
		});
	}
}
