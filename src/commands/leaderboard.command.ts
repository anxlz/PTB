// src/commands/leaderboard.command.ts
import { SlashCommand, Context } from "necord";
import { CommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import { Injectable } from "@nestjs/common";
import axios from "axios";
import { BOT_CONFIG } from "../config/constants";

@Injectable()
export class LeaderboardCommand {
  @SlashCommand({
    name: "leaderboard",
    description: "View the global leaderboard",
  })
  async onLeaderboard(@Context() [interaction]: [CommandInteraction]) {
    try {
      const response = await axios.get(`${BOT_CONFIG.API_URL}/leaderboard`, {
        headers: { Authorization: `Bearer ${BOT_CONFIG.API_TOKEN}` },
      });

      const data = response.data || [];

      if (!Array.isArray(data) || data.length === 0) {
        return interaction.reply({
          content: "⚠️ The leaderboard is currently empty.",
          flags: MessageFlags.Ephemeral,
        });
      }

      const topPlayers = data
        .slice(0, 10)
        .map(
          (player, i) =>
            `**${i + 1}. ${player.username || player.name}** — ${player.points || player.score} pts`,
        )
        .join("\n");

      const embed = new EmbedBuilder()
        .setTitle("🏆 Leaderboard")
        .setColor(BOT_CONFIG.EMBED_COLOR)
        .setDescription(topPlayers)
        .setFooter({ text: BOT_CONFIG.FOOTER_TEXT });

      return interaction.reply({ embeds: [embed], ephemeral: false });
    } catch (error) {
      console.error("Leaderboard fetch failed:", error.message);
      return interaction.reply({
        content: "❌ Failed to load leaderboard data from the API.",
        flags: MessageFlags.Ephemeral,
      });
    }
  }
}
