// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Prisma } from '@questbot/database';
import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	type Guild,
	type GuildMember,
	type Message,
	type MessageComponentInteraction,
	MessageFlags,
	messageLink,
	PermissionFlagsBits,
	PermissionsBitField,
	type SlashCommandBuilder,
	type SlashCommandIntegerOption,
	type SlashCommandStringOption,
	type SlashCommandSubcommandBuilder,
	TextInputBuilder,
	TextInputStyle,
} from 'discord.js';
import ms, { type StringValue } from 'ms';
import { containsBlockedWord } from '#lib/automod.js';
import { endGiveaway, rerollGiveaway, scheduleGiveawayEnd, unscheduleGiveawayEnd } from '#lib/giveawayEvent.js';
import {
	buildGiveawayComponents,
	buildGiveawayEmbed,
	createGiveaway,
	deleteGiveaway,
	formatWinnersLine,
	getGiveawayByMessageId,
	searchGuildGiveaways,
	setGiveawayMessageId,
} from '#lib/giveaways.js';
import { t } from '#lib/i18n.js';
import { logger } from '#lib/logger.js';
import { truncate } from '#lib/logging.js';
import { awaitMessageComponentSafe } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';
import { getChannel } from '#utils/getChannel.js';
import { promptForModalInput } from '#utils/modals.js';

const MAX_DURATION = ms('30d');

interface ViewEntry {
	userId: string;
	position: number;
}

async function searchEntries(guild: Guild, entries: ViewEntry[], query: string): Promise<ViewEntry[]> {
	const entryIds = new Set(entries.map((entry) => entry.userId));
	if (entryIds.has(query)) return entries.filter((entry) => entry.userId === query);

	const matches = new Set<string>();

	const fetched = await guild.members.fetch({ query, limit: 100, time: 10_000 }).catch(() => null);
	for (const member of fetched?.values() ?? []) {
		if (entryIds.has(member.id)) matches.add(member.id);
	}

	const lowered = query.toLowerCase();
	for (const entry of entries) {
		const member = guild.members.cache.get(entry.userId);
		if (!member) continue;
		if (member.displayName.toLowerCase().includes(lowered) || member.user.username.toLowerCase().includes(lowered)) {
			matches.add(entry.userId);
		}
	}

	return entries.filter((entry) => matches.has(entry.userId));
}

function buildViewEmbed(
	giveaway: Prisma.GiveawayModel,
	shown: ViewEntry[],
	page: number,
	totalPages: number,
	query: string | null,
) {
	const unix = Math.floor(giveaway.endsAt.getTime() / 1000);
	const entriesCount =
		giveaway.maxEntries !== null ? `${giveaway.entries.length}/${giveaway.maxEntries}` : `${giveaway.entries.length}`;

	const info = [
		t('lib/giveaways:embed.prize', { prize: giveaway.prize }),
		giveaway.ended
			? t('commands/giveaway:view.statusEnded', { unix })
			: t('commands/giveaway:view.statusActive', { unix }),
		t('lib/giveaways:embed.host', { hostId: giveaway.hostId }),
		t('commands/giveaway:view.channel', { channelId: giveaway.channelId }),
		giveaway.ended
			? t('lib/giveaways:embed.winnersList', { winners: formatWinnersLine(giveaway.winnerIds) })
			: t('lib/giveaways:embed.winnerCount', { count: giveaway.winnerCount }),
		t('lib/giveaways:embed.entries', { entries: entriesCount }),
	];

	if (giveaway.messageId) {
		info.push(
			t('commands/giveaway:view.jump', { link: messageLink(giveaway.channelId, giveaway.messageId, giveaway.guildId) }),
		);
	}

	const heading = query
		? t('commands/giveaway:view.search', { query: query.replaceAll('`', ''), count: shown.length })
		: t('commands/giveaway:view.members');

	const slice = shown.slice(page * 20, (page + 1) * 20);
	const list = slice.length
		? slice
				.map((entry) => t('commands/giveaway:view.entry', { position: entry.position, userId: entry.userId }))
				.join('\n')
		: query
			? t('commands/giveaway:view.noMatches')
			: t('commands/giveaway:view.noEntries');

	const embed = infoEmbed([...info, '', heading, list].join('\n')).setTitle(t('commands/giveaway:view.title'));
	return totalPages > 1 ? embed.setFooter({ text: t('common:page', { page: page + 1, total: totalPages }) }) : embed;
}

function buildViewComponents(page: number, totalPages: number, hasQuery: boolean, hasEntries: boolean) {
	if (!hasEntries) return [];

	const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId('giveawayViewPrev')
			.setEmoji('◀')
			.setStyle(ButtonStyle.Secondary)
			.setDisabled(page === 0),
		new ButtonBuilder()
			.setCustomId('giveawayViewNext')
			.setEmoji('▶')
			.setStyle(ButtonStyle.Secondary)
			.setDisabled(page >= totalPages - 1),
		new ButtonBuilder()
			.setCustomId('giveawayViewSearch')
			.setLabel(t('common:buttons.search'))
			.setEmoji('🔍')
			.setStyle(ButtonStyle.Primary),
	);

	if (hasQuery) {
		row.addComponents(
			new ButtonBuilder()
				.setCustomId('giveawayViewClear')
				.setLabel(t('common:buttons.clear'))
				.setStyle(ButtonStyle.Secondary),
		);
	}

	return [row];
}

export class GiveawayCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder: SlashCommandBuilder) =>
			builder
				.setName('giveaway')
				.setDescription('Start, end, delete, reroll or view a giveaway.')
				.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('start')
						.setDescription('Start a new giveaway.')
						.addStringOption((option: SlashCommandStringOption) =>
							option.setName('prize').setDescription('The prize being given away').setRequired(true).setMaxLength(100),
						)
						.addStringOption((option: SlashCommandStringOption) =>
							option.setName('duration').setDescription('Duration of the giveaway').setRequired(true).setMaxLength(20),
						)
						.addIntegerOption((option: SlashCommandIntegerOption) =>
							option
								.setName('max_entries')
								.setDescription('Maximum number of entries allowed')
								.setMinValue(1)
								.setMaxValue(10000),
						)
						.addIntegerOption((option: SlashCommandIntegerOption) =>
							option.setName('winners').setDescription('Amount of winners to pick').setMinValue(1).setMaxValue(100),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('end')
						.setDescription('End a giveaway early.')
						.addStringOption((option: SlashCommandStringOption) =>
							option.setName('id').setDescription('The message ID of the giveaway').setRequired(true).setMaxLength(32),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('delete')
						.setDescription('Delete a giveaway.')
						.addStringOption((option: SlashCommandStringOption) =>
							option.setName('id').setDescription('The message ID of the giveaway').setRequired(true).setMaxLength(32),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('reroll')
						.setDescription('Reroll the winner(s) of an ended giveaway.')
						.addStringOption((option: SlashCommandStringOption) =>
							option.setName('id').setDescription('The message ID of the giveaway').setRequired(true).setMaxLength(32),
						)
						.addIntegerOption((option: SlashCommandIntegerOption) =>
							option.setName('winners').setDescription('Amount of winners to pick').setMinValue(1).setMaxValue(100),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('view')
						.setDescription('View a giveaway and the members in it.')
						.addStringOption((option: SlashCommandStringOption) =>
							option
								.setName('id')
								.setDescription('The giveaway to view')
								.setRequired(true)
								.setAutocomplete(true)
								.setMaxLength(100),
						),
				),
		);
	}

	public override async autocompleteRun(interaction: Command.AutocompleteInteraction) {
		if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionsBitField.Flags.ManageGuild)) {
			await interaction.respond([]);
			return;
		}

		const giveaways = await searchGuildGiveaways(interaction.guildId, interaction.options.getFocused().trim());

		await interaction.respond(
			giveaways.map((giveaway) => ({ name: truncate(giveaway.prize, 100), value: giveaway.messageId! })),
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

		const member = interaction.member as GuildMember;

		if (!member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const subcommand = interaction.options.getSubcommand();

		if (subcommand === 'start') {
			await this.handleStart(interaction);
			return;
		}

		if (subcommand === 'end') {
			await this.handleEnd(interaction);
			return;
		}

		if (subcommand === 'delete') {
			await this.handleDelete(interaction);
			return;
		}

		if (subcommand === 'reroll') {
			await this.handleReroll(interaction);
			return;
		}

		if (subcommand === 'view') {
			await this.handleView(interaction);
			return;
		}
	}

	private async handleStart(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const prize = interaction.options.getString('prize', true);
		const durationStr = interaction.options.getString('duration', true) as StringValue;
		const maxEntries = interaction.options.getInteger('max_entries') ?? 10000;
		const winners = interaction.options.getInteger('winners') ?? undefined;

		const duration = ms(durationStr);
		if (typeof duration !== 'number' || Number.isNaN(duration) || duration <= 0) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:invalidDuration'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (duration > MAX_DURATION) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:tooLong'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!interaction.channel?.isSendable()) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:cannotPost'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (await containsBlockedWord(interaction.guildId, prize)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:blocked'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const endsAt = new Date(Date.now() + duration);

		const giveaway = await createGiveaway(
			interaction.guild.id,
			interaction.guild.name,
			interaction.channel.id,
			interaction.user.id,
			prize,
			endsAt,
			maxEntries,
			winners,
		);

		let message: Message;
		try {
			message = await interaction.channel.send({
				embeds: [buildGiveawayEmbed(giveaway)],
				components: buildGiveawayComponents(giveaway),
			});
		} catch (err) {
			logger.error(err);
			await deleteGiveaway(giveaway.id).catch((cleanupErr) => logger.error(cleanupErr));
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:postFailed'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		try {
			await setGiveawayMessageId(giveaway.id, message.id);
		} catch (err) {
			logger.error(err);
			await deleteGiveaway(giveaway.id).catch((cleanupErr) => logger.error(cleanupErr));
			await message.delete().catch((cleanupErr) => logger.error(cleanupErr));
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:postFailed'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await scheduleGiveawayEnd(giveaway);

		await interaction.reply({
			embeds: [successEmbed(t('commands/giveaway:started', { prize, messageId: message.id }))],
			flags: MessageFlags.Ephemeral,
		});
	}

	private async replyGiveawayNotFound(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		await interaction.reply({
			embeds: [errorEmbed(t('commands/giveaway:notFound'))],
			flags: MessageFlags.Ephemeral,
		});
	}

	private async handleEnd(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const messageId = interaction.options.getString('id', true);
		const giveaway = await getGiveawayByMessageId(interaction.guild.id, messageId);

		if (!giveaway) {
			await this.replyGiveawayNotFound(interaction);
			return;
		}

		const result = await endGiveaway(interaction.client, giveaway.id);

		if (result.status === 'not-found') {
			await this.replyGiveawayNotFound(interaction);
			return;
		}

		if (result.status === 'already-ended') {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/giveaway:alreadyEnded'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const winnersLine = formatWinnersLine(result.giveaway.winnerIds);

		await interaction.reply({
			embeds: [
				successEmbed(t('commands/giveaway:ended', { prize: giveaway.prize, winners: winnersLine })), // todo: technically could make it swap between "winner" and "winners" based on the number of winners, but i'm too lazy to do that right now
			],
			allowedMentions: { parse: [] },
			flags: MessageFlags.Ephemeral,
		});
	}

	private async handleDelete(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const messageId = interaction.options.getString('id', true);
		const giveaway = await getGiveawayByMessageId(interaction.guild.id, messageId);

		if (!giveaway) {
			await this.replyGiveawayNotFound(interaction);
			return;
		}

		await unscheduleGiveawayEnd(giveaway.id);
		await deleteGiveaway(giveaway.id);

		const channel = await getChannel(interaction.guild.channels, giveaway.channelId);

		if (channel?.isTextBased()) {
			await channel.messages.delete(messageId).catch(() => {});
		}

		await interaction.reply({
			embeds: [successEmbed(t('commands/giveaway:deleted', { prize: giveaway.prize }))],
			flags: MessageFlags.Ephemeral,
		});
	}

	private async handleView(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const messageId = interaction.options.getString('id', true).trim();
		const giveaway = await getGiveawayByMessageId(interaction.guild.id, messageId);

		if (!giveaway) {
			await this.replyGiveawayNotFound(interaction);
			return;
		}

		const allEntries: ViewEntry[] = giveaway.entries.map((userId, index) => ({ userId, position: index + 1 }));
		const hasEntries = allEntries.length > 0;
		let shown = allEntries;
		let query: string | null = null;
		let page = 0;

		const totalPages = () => Math.max(1, Math.ceil(shown.length / 20));
		const render = () => ({
			embeds: [buildViewEmbed(giveaway, shown, page, totalPages(), query)],
			components: buildViewComponents(page, totalPages(), query !== null, hasEntries),
			allowedMentions: { parse: [] },
		});

		const response = await interaction.reply({ ...render(), flags: MessageFlags.Ephemeral, withResponse: true });
		if (!hasEntries) return;

		const message = response.resource!.message!;

		while (true) {
			const btn = await awaitMessageComponentSafe(message, {
				filter: (i: MessageComponentInteraction) => i.user.id === interaction.user.id,
				time: 120_000,
			});

			if (!btn) {
				await interaction.editReply({ components: [] }).catch(() => {});
				break;
			}

			if (btn.customId === 'giveawayViewPrev') page = Math.max(0, page - 1);
			if (btn.customId === 'giveawayViewNext') page = Math.min(totalPages() - 1, page + 1);

			if (btn.customId === 'giveawayViewClear') {
				query = null;
				shown = allEntries;
				page = 0;
			}

			if (btn.customId === 'giveawayViewSearch') {
				const input = new TextInputBuilder()
					.setCustomId('value')
					.setStyle(TextInputStyle.Short)
					.setRequired(true)
					.setMaxLength(32)
					.setPlaceholder(t('commands/giveaway:searchModal.placeholder'));
				if (query) input.setValue(query);

				const submitted = await promptForModalInput(
					btn,
					`giveawayViewSearch-${interaction.id}`,
					t('commands/giveaway:searchModal.title'),
					t('commands/giveaway:searchModal.label'),
					input,
				);

				if (!submitted) continue;

				query = submitted.fields.getTextInputValue('value').trim() || null;
				shown = query ? await searchEntries(interaction.guild, allEntries, query) : allEntries;
				page = 0;

				await submitted.editReply(render());
				continue;
			}

			await btn.update(render());
		}
	}

	private async handleReroll(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const messageId = interaction.options.getString('id', true);
		const winners = interaction.options.getInteger('winners') ?? undefined;
		const giveaway = await getGiveawayByMessageId(interaction.guild.id, messageId);

		if (!giveaway) {
			await this.replyGiveawayNotFound(interaction);
			return;
		}

		const result = await rerollGiveaway(interaction.client, giveaway.id, winners);

		if (result.status === 'not-found') {
			await this.replyGiveawayNotFound(interaction);
			return;
		}

		if (result.status === 'not-ended') {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:notEnded'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (result.status === 'no-entries') {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/giveaway:noEligible'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const winnersLine = formatWinnersLine(result.giveaway.winnerIds);

		await interaction.reply({
			embeds: [successEmbed(t('commands/giveaway:rerolled', { prize: giveaway.prize, winners: winnersLine }))],
			allowedMentions: { parse: [] },
			flags: MessageFlags.Ephemeral,
		});
	}
}
