// QuestBot: A free and open-source Discord Bot.
// Copyright(C) 2026 Vantern
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Command } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	type EmbedBuilder,
	type MessageComponentInteraction,
	MessageFlags,
	PermissionsBitField,
	type RepliableInteraction,
	type SlashCommandRoleOption,
	type SlashCommandStringOption,
	type SlashCommandSubcommandBuilder,
	StringSelectMenuBuilder,
	StringSelectMenuOptionBuilder,
	TextInputBuilder,
	TextInputStyle,
} from 'discord.js';
import {
	AUTOMOD_ACTIONS,
	type AutoModAction,
	type AutoModRuleRow,
	autoModActionLabel,
	autoModDescription,
	createLinksRule,
	createSpamRule,
	createWordRule,
	DuplicateAutoModRuleError,
	getAutoModRule,
	getAutoModRules,
	InvalidRegexError,
	removeAutoModRule,
} from '#lib/automod.js';
import { t } from '#lib/i18n.js';
import { LimitError } from '#lib/limits.js';
import { logger } from '#lib/logger.js';
import { getSettings, updateSettings } from '#lib/settings.js';
import { awaitMessageComponentSafe } from '#utils/collectors.js';
import { errorEmbed, infoEmbed, successEmbed } from '#utils/embeds.js';
import { promptForModalInput } from '#utils/modals.js';

function timedOutEmbed() {
	return errorEmbed(t('common:timedOut'));
}

function cancelledEmbed() {
	return infoEmbed(t('common:cancelled'));
}

async function promptForChoice(interaction: RepliableInteraction, menu: StringSelectMenuBuilder, promptText: string) {
	const cancelButton = new ButtonBuilder()
		.setCustomId('automodCancel')
		.setLabel(t('common:buttons.cancel'))
		.setStyle(ButtonStyle.Secondary);

	const payload = {
		embeds: [infoEmbed(promptText)],
		components: [
			new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
			new ActionRowBuilder<ButtonBuilder>().addComponents(cancelButton),
		],
	};

	const message =
		interaction.deferred || interaction.replied
			? await interaction.editReply(payload)
			: (await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral, withResponse: true })).resource!.message!;

	const choice = await awaitMessageComponentSafe(message, {
		filter: (i: MessageComponentInteraction) => i.user.id === interaction.user.id,
		time: 60_000,
	});

	if (choice?.customId === 'automodCancel') {
		await choice.update({ embeds: [cancelledEmbed()], components: [] });
		return null;
	}

	if (!choice?.isStringSelectMenu()) {
		await interaction.editReply({ embeds: [timedOutEmbed()], components: [] });
		return null;
	}

	return choice;
}

async function promptForAction(interaction: RepliableInteraction) {
	const actionMenu = new StringSelectMenuBuilder()
		.setCustomId('automodAction')
		.setPlaceholder(t('commands/automod:actionPlaceholder'))
		.addOptions(
			AUTOMOD_ACTIONS.map((action) =>
				new StringSelectMenuOptionBuilder().setLabel(autoModActionLabel(action)).setValue(action),
			),
		);

	const choice = await promptForChoice(interaction, actionMenu, t('commands/automod:actionPrompt'));

	if (!choice) return null;

	await choice.deferUpdate();

	return { interaction: choice, action: choice.values[0] as AutoModAction };
}

export class AutoModCommand extends Command {
	public constructor(context: Command.LoaderContext, options: Command.Options) {
		super(context, { ...options, preconditions: ['devMode'] });
	}

	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand((builder) =>
			builder
				.setName('automod')
				.setDescription('Keep your server clean!')
				.setDefaultMemberPermissions(0)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('add')
						.setDescription('Create a new automod rule.')
						.addStringOption((option: SlashCommandStringOption) =>
							option
								.setName('rule')
								.setDescription('The type of rule to create')
								.setRequired(true)
								.addChoices(
									{ name: 'Word', value: 'WORD' },
									{ name: 'Spam', value: 'SPAM' },
									{ name: 'Links', value: 'LINKS' },
								),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('remove')
						.setDescription('Remove an automod rule.')
						.addStringOption((option: SlashCommandStringOption) =>
							option
								.setName('rule')
								.setDescription('The rule to remove')
								.setAutocomplete(true)
								.setRequired(true)
								.setMaxLength(36),
						),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand.setName('list').setDescription('List all automod rules.'),
				)
				.addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
					subcommand
						.setName('exclusion')
						.setDescription('Exclude a role from all automod rules, or clear the current exclusion.')
						.addRoleOption((option: SlashCommandRoleOption) =>
							option.setName('role').setDescription('The role to exclude or the same role to clear').setRequired(false),
						),
				),
		);
	}

	public override async autocompleteRun(interaction: Command.AutocompleteInteraction) {
		if (!interaction.guildId) {
			await interaction.respond([]);
			return;
		}

		const focusedOption = interaction.options.getFocused(true);

		if (interaction.options.getSubcommand() !== 'remove' || focusedOption.name !== 'rule') {
			await interaction.respond([]);
			return;
		}

		const query = focusedOption.value.toString().trim().toLowerCase();
		const rules = await getAutoModRules(interaction.guildId);
		const matches = query ? rules.filter((rule) => autoModDescription(rule).toLowerCase().includes(query)) : rules;

		const choices = matches.slice(0, 25).map((rule) => ({
			name: autoModDescription(rule).slice(0, 100),
			value: rule.id,
		}));

		await interaction.respond(choices);
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		if (!interaction.inCachedGuild()) {
			await interaction.reply({
				embeds: [errorEmbed(t('common:serverOnly'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		if (!interaction.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/automod:noPermission'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const subcommand = interaction.options.getSubcommand();

		if (subcommand === 'add') {
			await this.handleAdd(interaction);
			return;
		}

		if (subcommand === 'list') {
			await this.handleList(interaction);
			return;
		}

		if (subcommand === 'remove') {
			await this.handleRemove(interaction);
			return;
		}

		if (subcommand === 'exclusion') {
			await this.handleExclusion(interaction);
			return;
		}
	}

	// handling for adding rules (broad)
	private async handleAdd(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const rule = interaction.options.getString('rule', true) as 'WORD' | 'SPAM' | 'LINKS';

		if (rule === 'LINKS') {
			const chosen = await promptForAction(interaction);
			if (!chosen) return;

			try {
				const created = await createLinksRule(interaction.guildId, interaction.guild.name, chosen.action);
				await this.ruleSuccess(chosen.interaction, created);
			} catch (err) {
				await this.ruleError(chosen.interaction, err);
			}
			return;
		}

		if (rule === 'WORD') {
			await this.handleAddWord(interaction);
			return;
		}

		await this.handleAddSpam(interaction);
	}

	// handling for adding word rules
	private async handleAddWord(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const methodMenu = new StringSelectMenuBuilder()
			.setCustomId('automodWordMethod')
			.setPlaceholder(t('commands/automod:method.placeholder'))
			.addOptions(
				new StringSelectMenuOptionBuilder()
					.setLabel(t('commands/automod:method.word.label'))
					.setDescription(t('commands/automod:method.word.description'))
					.setValue('WORD'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('commands/automod:method.regex.label'))
					.setDescription(t('commands/automod:method.regex.description'))
					.setValue('REGEX'),
			);

		const methodChoice = await promptForChoice(interaction, methodMenu, t('commands/automod:method.prompt'));

		if (!methodChoice) return;

		const method = methodChoice.values[0] as 'WORD' | 'REGEX';

		const submitted = await promptForModalInput(
			methodChoice,
			'automodWordPatternModal',
			method === 'REGEX' ? t('commands/automod:wordModal.regexTitle') : t('commands/automod:wordModal.wordTitle'),
			method === 'REGEX' ? t('commands/automod:wordModal.regexLabel') : t('commands/automod:wordModal.wordLabel'),
			new TextInputBuilder()
				.setCustomId('value')
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(100)
				.setPlaceholder(
					method === 'REGEX'
						? t('commands/automod:wordModal.regexPlaceholder')
						: t('commands/automod:wordModal.wordPlaceholder'),
				),
		);

		if (!submitted) {
			await interaction.editReply({ embeds: [timedOutEmbed()], components: [] });
			return;
		}

		const pattern = submitted.fields.getTextInputValue('value').trim();

		if (!pattern) {
			await submitted.editReply({
				embeds: [errorEmbed(t('common:emptyInput'))],
				components: [],
			});
			return;
		}

		const chosen = await promptForAction(submitted);
		if (!chosen) return;

		try {
			const created = await createWordRule(
				interaction.guildId,
				interaction.guild.name,
				method,
				method === 'WORD' ? pattern.toLowerCase() : pattern,
				chosen.action,
			);
			await this.ruleSuccess(chosen.interaction, created);
		} catch (err) {
			await this.ruleError(chosen.interaction, err);
		}
	}

	// handling for adding spam rules
	private async handleAddSpam(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const rangeMenu = new StringSelectMenuBuilder()
			.setCustomId('automodSpamRange')
			.setPlaceholder(t('commands/automod:range.placeholder'))
			.addOptions(
				new StringSelectMenuOptionBuilder()
					.setLabel(t('commands/automod:range.all.label'))
					.setDescription(t('commands/automod:range.all.description'))
					.setValue('ALL_CHANNELS'),
				new StringSelectMenuOptionBuilder()
					.setLabel(t('commands/automod:range.perChannel.label'))
					.setDescription(t('commands/automod:range.perChannel.description'))
					.setValue('PER_CHANNEL'),
			);

		const rangeChoice = await promptForChoice(interaction, rangeMenu, t('commands/automod:range.prompt'));

		if (!rangeChoice) return;

		const range = rangeChoice.values[0] as 'ALL_CHANNELS' | 'PER_CHANNEL';

		const submitted = await promptForModalInput(
			rangeChoice,
			'automodSpamThresholdModal',
			t('commands/automod:thresholdModal.title'),
			t('commands/automod:thresholdModal.label'),
			new TextInputBuilder()
				.setCustomId('value')
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(2)
				.setPlaceholder(t('commands/automod:thresholdModal.placeholder')),
		);

		if (!submitted) {
			await interaction.editReply({ embeds: [timedOutEmbed()], components: [] });
			return;
		}

		const threshold = Number(submitted.fields.getTextInputValue('value').trim());

		if (!Number.isInteger(threshold) || threshold < 3 || threshold > 10) {
			await submitted.editReply({
				embeds: [errorEmbed(t('commands/automod:thresholdInvalid'))],
				components: [],
			});
			return;
		}

		const chosen = await promptForAction(submitted);
		if (!chosen) return;

		try {
			const created = await createSpamRule(
				interaction.guildId,
				interaction.guild.name,
				range,
				threshold,
				chosen.action,
			);
			await this.ruleSuccess(chosen.interaction, created);
		} catch (err) {
			await this.ruleError(chosen.interaction, err);
		}
	}

	private async sendResult(interaction: RepliableInteraction, embed: EmbedBuilder) {
		const payload = { embeds: [embed], components: [] };

		if (interaction.deferred || interaction.replied) {
			await interaction.editReply(payload);
		} else {
			await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
		}
	}

	private async ruleSuccess(interaction: RepliableInteraction, rule: AutoModRuleRow) {
		const description = autoModDescription(rule);
		await this.sendResult(
			interaction,
			successEmbed(
				t('commands/automod:added', { description: `${description[0].toLowerCase()}${description.slice(1)}` }),
			), // we store the rule descriptions with a capital char so we just remove it here, looks better
		);
	}

	private async ruleError(interaction: RepliableInteraction, err: unknown) {
		if (err instanceof LimitError || err instanceof DuplicateAutoModRuleError || err instanceof InvalidRegexError) {
			await this.sendResult(interaction, errorEmbed(err.message));
			return;
		}

		logger.error(err);
		await this.sendResult(interaction, errorEmbed(t('commands/automod:addFailed')));
	}

	private async handleList(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const [rules, settings] = await Promise.all([
			getAutoModRules(interaction.guildId),
			getSettings(interaction.guildId),
		]);

		const exclusionLine = settings.automodExemptRoleId
			? t('commands/automod:exclusionLine', { roleId: settings.automodExemptRoleId })
			: '';

		if (rules.length === 0) {
			await interaction.reply({
				embeds: [infoEmbed(t('commands/automod:noRules', { exclusionLine }))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const totalPages = Math.ceil(rules.length / 5);
		let page = 0;

		const buildEmbed = (page: number) => {
			const slice = rules.slice(page * 5, (page + 1) * 5);
			const ruleList = slice.map((rule) => `${autoModDescription(rule)}`).join('\n');
			const embed = infoEmbed(`${exclusionLine}${ruleList}`).setTitle(t('commands/automod:listTitle'));
			return totalPages > 1
				? embed.setFooter({ text: t('common:page', { page: page + 1, total: totalPages }) })
				: embed;
		};

		const buildRow = (page: number) =>
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder()
					.setCustomId('prev')
					.setEmoji('◀')
					.setStyle(ButtonStyle.Secondary)
					.setDisabled(page === 0),
				new ButtonBuilder()
					.setCustomId('next')
					.setEmoji('▶')
					.setStyle(ButtonStyle.Secondary)
					.setDisabled(page >= totalPages - 1),
			);

		if (totalPages === 1) {
			await interaction.reply({ embeds: [buildEmbed(0)], flags: MessageFlags.Ephemeral });
			return;
		}

		const response = await interaction.reply({
			embeds: [buildEmbed(page)],
			components: [buildRow(page)],
			flags: MessageFlags.Ephemeral,
			withResponse: true,
		});

		const collectorFilter = (i: { user: { id: string } }) => i.user.id === interaction.user.id;

		while (true) {
			const btn = await awaitMessageComponentSafe(response.resource!.message!, {
				filter: collectorFilter,
				time: 60_000,
			});

			if (!btn) {
				await interaction.editReply({ components: [] });
				break;
			}

			if (btn.customId === 'prev') page = Math.max(0, page - 1);
			if (btn.customId === 'next') page = Math.min(totalPages - 1, page + 1);

			await btn.update({ embeds: [buildEmbed(page)], components: [buildRow(page)] });
		}
	}

	// handling for removing rules (broad)
	private async handleRemove(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const ruleId = interaction.options.getString('rule', true);
		const rule = await getAutoModRule(ruleId);

		if (!rule || rule.guildId !== interaction.guildId) {
			await interaction.reply({
				embeds: [errorEmbed(t('commands/automod:notFound'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await removeAutoModRule(rule.id);
		const description = autoModDescription(rule);
		await interaction.reply({
			embeds: [
				successEmbed(
					t('commands/automod:removed', { description: `${description[0].toLowerCase()}${description.slice(1)}` }), // we store the rule descriptions with a capital char so we just remove it here, looks better
				),
			],
			flags: MessageFlags.Ephemeral,
		});
	}

	// handling for the exclusion role
	private async handleExclusion(interaction: Command.ChatInputCommandInteraction<'cached'>) {
		const role = interaction.options.getRole('role');
		const settings = await getSettings(interaction.guildId);

		if (!role) {
			if (!settings.automodExemptRoleId) {
				await interaction.reply({
					embeds: [infoEmbed(t('commands/automod:noExclusion'))],
					flags: MessageFlags.Ephemeral,
				});
				return;
			}

			await updateSettings(interaction.guildId, interaction.guild.name, { automodExemptRoleId: null });
			await interaction.reply({
				embeds: [successEmbed(t('commands/automod:exclusionCleared'))],
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		const clearing = settings.automodExemptRoleId === role.id; // aka is the role inputted the same if so then we clear
		await updateSettings(interaction.guildId, interaction.guild.name, {
			automodExemptRoleId: clearing ? null : role.id,
		});

		await interaction.reply({
			embeds: [
				successEmbed(
					clearing
						? t('commands/automod:exclusionRemoved', { roleId: role.id })
						: t('commands/automod:exclusionSet', { roleId: role.id }),
				),
			],
			flags: MessageFlags.Ephemeral,
		});
	}
}
