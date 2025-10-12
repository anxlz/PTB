// src/commands/ign.command.ts
import { SlashCommand, Context, Options } from 'necord';
import { CommandInteraction, EmbedBuilder, MessageFlags } from 'discord.js';
import { Injectable } from '@nestjs/common';
import { BOT_CONFIG } from '../config/constants';

@Injectable()
export class IGNCommand {
  @SlashCommand({
    name: 'ign',
    description: 'Set or view your in-game name',
  })
  async onIgn(
    @Context() [interaction]: [CommandInteraction],
    @Options('name') name?: string,
  ) {
    if (!name) {
      return interaction.reply({
        content: 'Please provide your IGN: `/ign <name>`',
        flags: MessageFlags.Ephemeral,
      });
    }

    // Example: pretend saving to DB
    // await db.saveIGN(interaction.user.id, name);

    const embed = new EmbedBuilder()
      .setTitle('🎮 IGN Updated')
      .setDescription(`Your IGN has been set to **${name}**.`)
      .setColor(BOT_CONFIG.EMBED_COLOR)
      .setFooter({ text: BOT_CONFIG.FOOTER_TEXT });

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
}
