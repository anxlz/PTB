// src/commands/record.command.ts
import { SlashCommand, Context, Options } from 'necord';
import { CommandInteraction, EmbedBuilder, MessageFlags } from 'discord.js';
import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { BOT_CONFIG } from '../config/constants';

@Injectable()
export class RecordCommand {
  @SlashCommand({
    name: 'record',
    description: 'Record your latest match or activity summary',
  })
  async onRecord(
    @Context() [interaction]: [CommandInteraction],
    @Options('summary') summary?: string,
  ) {
    if (!summary)
      return interaction.reply({
        content: 'Please provide a short match summary!',
        flags: MessageFlags.Ephemeral,
      });

    try {
      await axios.post(
        `${BOT_CONFIG.API_URL}/record`,
        {
          userId: interaction.user.id,
          username: interaction.user.username,
          summary,
        },
        { headers: { Authorization: `Bearer ${BOT_CONFIG.API_TOKEN}` } },
      );

      const embed = new EmbedBuilder()
        .setTitle('📝 Record Saved')
        .setDescription(`Your record has been stored:\n> ${summary}`)
        .setColor(BOT_CONFIG.EMBED_COLOR)
        .setFooter({ text: BOT_CONFIG.FOOTER_TEXT });

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    } catch (error) {
      console.error('Record save failed:', error.message);
      return interaction.reply({
        content: '❌ Failed to save your record to the API.',
        flags: MessageFlags.Ephemeral,
      });
    }
  }
}
