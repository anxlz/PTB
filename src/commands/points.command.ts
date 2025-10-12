// src/commands/points.command.ts
import { SlashCommand, Context } from 'necord';
import { CommandInteraction, EmbedBuilder, MessageFlags } from 'discord.js';
import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { BOT_CONFIG } from '../config/constants';

@Injectable()
export class PointsCommand {
  @SlashCommand({
    name: 'points',
    description: 'Check your current points balance',
  })
  async onPoints(@Context() [interaction]: [CommandInteraction]) {
    try {
      const res = await axios.get(`${BOT_CONFIG.API_URL}/points/${interaction.user.id}`, {
        headers: { Authorization: `Bearer ${BOT_CONFIG.API_TOKEN}` },
      });

      const userPoints = res.data?.points ?? 0;

      const embed = new EmbedBuilder()
        .setTitle('💎 Your Points')
        .setDescription(`You currently have **${userPoints} points**.`)
        .setColor(BOT_CONFIG.EMBED_COLOR)
        .setFooter({ text: BOT_CONFIG.FOOTER_TEXT });

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    } catch (err) {
      console.error('Points fetch error:', err.message);
      return interaction.reply({
        content: '❌ Could not fetch your points from the API.',
        flags: MessageFlags.Ephemeral,
      });
    }
  }
}
