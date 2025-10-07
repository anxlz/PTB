import { Injectable, Logger } from "@nestjs/common";
import {
  Client,
  GatewayIntentBits,
  Partials,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  REST,
  Routes,
  Interaction,
  Message,
} from "discord.js";
import dotenv from "dotenv";
import { GoogleVisionService } from "./google-vision.service";
import { GeminiService } from "./gemini.service";
import { PointsService } from "./points.service";
import { RenderService } from "./render.service";
import { LogsService } from "./logs.service";
import { IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY } from "../config/constants";

dotenv.config();

@Injectable()
export class DiscordService {
  private logger = new Logger(DiscordService.name);
  client: Client;
  teamUpVision: GoogleVisionService;
  gemini: GeminiService;
  points: PointsService;
  renderer: RenderService;
  logs: LogsService;
  channelId: string;
  logChannelId: string;
  leaderboardMessageId?: string;
  currentPage = 1;
  cachePlayers = [];

  constructor() {
    this.client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
      partials: [Partials.Channel],
    });

    this.teamUpVision = new GoogleVisionService();
    this.gemini = new GeminiService();
    this.points = new PointsService();
    this.renderer = new RenderService();
    this.logs = new LogsService();

    this.channelId = process.env.RESULTS_CHANNEL_ID || "";
    this.logChannelId = process.env.LOG_CHANNEL_ID || "";

    this.setup();
  }

  async setup() {
    // register commands
    await this.registerSlashCommands();

    this.client.once("ready", async () => {
      this.logger.log(`Discord ready: ${this.client.user?.tag}`);
      
      // Set bot status to streaming
      this.client.user?.setPresence({
        activities: [{
          name: 'Match Scores',
          type: 1, // 1 = Streaming
          url: 'https://twitch.tv/discord'
        }],
        status: 'online'
      });
      
      // ensure initial leaderboard post
      this.ensureLeaderboardMessage();
    });

    // message create: watch results channel for images
    this.client.on("messageCreate", async (msg: Message) => {
      try {
        if (!msg.guild) return;
        if (msg.channelId !== this.channelId) return;
        if (!msg.attachments || msg.attachments.size === 0) return;
        // find first attachment that is an image
        const image = msg.attachments.find((a) => a.contentType?.startsWith("image") || a.url?.match(/\.(png|jpg|jpeg)$/i));
        if (!image) return;
        const url = image.url;
        // OCR
        const ocrText = await this.teamUpVision.extractTextFromImageUrl(url);
        if (!ocrText || ocrText.trim().length < 10) {
          await this.logInvalid(msg, url, "No OCR text found");
          return;
        }
        // check with Gemini if it's a scoreboard and extract players
        const players = await this.gemini.extractScoreboard(ocrText);
        if (!players || players.length === 0) {
          await this.logInvalid(msg, url, "Gemini could not extract scoreboard JSON");
          return;
        }
        // normalize negative/positive
        for (const p of players) {
          p.negative = (typeof p.kills === "number" && typeof p.deaths === "number" && p.kills < p.deaths) ? 1 : 0;
        }
        // decide points via Gemini
        const pointsDecisions = await this.gemini.decidePointsForPlayers(players);
        if (!pointsDecisions) {
          await this.logInvalid(msg, url, "Gemini could not decide points");
          return;
        }
        // apply points and log
        const applied = [];
        for (const pd of pointsDecisions) {
          const ign = pd.player_name;
          const pts = Number(pd.points) || 0;
          const rec = this.points.addPointsByIGN(ign, pts, { source: "auto", raw: players });
          applied.push({ ign, pts, total: rec.points });
        }

        // log successful match
        await this.logMatch(msg, url, players, applied);

        // update cache & message
        this.cachePlayers = this.points.getLeaderboard();
        await this.postOrUpdateLeaderboard();
      } catch (err) {
        this.logger.error("messageCreate handler error", err);
      }
    });

    // interactions (buttons and commands)
    this.client.on("interactionCreate", async (interaction: Interaction) => {
      try {
        if (interaction.isButton()) {
          await interaction.deferUpdate();
          const id = interaction.customId;
          if (id === "prev_page") this.currentPage = Math.max(1, this.currentPage - 1);
          else if (id === "next_page") {
            const total = Math.max(1, Math.ceil(this.cachePlayers.length / 10));
            this.currentPage = Math.min(total, this.currentPage + 1);
          }
          await this.postOrUpdateLeaderboard();
          return;
        }

        if (!interaction.isCommand()) return;
        if (!interaction.isChatInputCommand()) return;
        // handle slash commands
        const name = interaction.commandName;
        if (name === "setign") {
          const ign = interaction.options.getString("ign", true);
          const rec = this.points.setIGN(interaction.user.id, ign);
          await interaction.reply({ content: `IGN set to **${ign}**`, ephemeral: true });
        } else if (name === "addpoints") {
          const ign = interaction.options.getString("ign", true);
          const pts = interaction.options.getInteger("points", true);
          const rec = this.points.addPointsByIGN(ign, pts, { source: "manual", by: interaction.user.id });
          await interaction.reply({ content: `Added ${pts} points to **${ign}**. New total: ${rec.points}`, ephemeral: true });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "editpoints") {
          const ign = interaction.options.getString("ign", true);
          const pts = interaction.options.getInteger("points", true);
          const rec = this.points.setPointsByIGN(ign, pts, { source: "manual", by: interaction.user.id });
          await interaction.reply({ content: `Set points for **${ign}** to ${pts}.`, ephemeral: true });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "removepoints") {
          const ign = interaction.options.getString("ign", true);
          this.points.removePlayerByIGN(ign);
          await interaction.reply({ content: `Removed ${ign} from leaderboard.`, ephemeral: true });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "recordscoreboard") {
          const matchResult = interaction.options.getString("match_result", true);
          
          // Build player array from individual fields
          const players = [];
          for (let i = 1; i <= 6; i++) {
            const tag = interaction.options.getString(`p${i}_tag`, false);
            if (!tag) continue; // Skip if player tag not provided
            
            const negative = interaction.options.getBoolean(`p${i}_negative`, false) ?? false;
            const obj_time = interaction.options.getInteger(`p${i}_obj_time`, false) ?? 0;
            const kills = interaction.options.getInteger(`p${i}_kills`, false) ?? 0;
            const assists = interaction.options.getInteger(`p${i}_assists`, false) ?? 0;
            
            // Calculate deaths based on negative flag and kills
            const deaths = negative ? kills + Math.floor(Math.random() * 3) + 1 : Math.max(0, kills - Math.floor(Math.random() * 3) - 1);
            
            players.push({
              player_name: tag,
              kills,
              deaths,
              assists,
              negative: negative ? 1 : 0,
              obj_time,
              rating: 0
            });
          }
          
          if (players.length === 0) {
            await interaction.reply({ content: "No player data provided!", ephemeral: true });
            return;
          }
          
          try {
            const pointsDecisions = await this.gemini.decidePointsForPlayers(players);
            const applied = [];
            for (const pd of pointsDecisions) {
              const rec = this.points.addPointsByIGN(pd.player_name, Number(pd.points) || 0, { source: "manual_record", by: interaction.user.id });
              applied.push({ ign: pd.player_name, pts: pd.points, total: rec.points });
            }
            await interaction.reply({ content: `Match ${matchResult} recorded! Applied points: ${JSON.stringify(applied)}`, ephemeral: false });
            this.cachePlayers = this.points.getLeaderboard();
            await this.postOrUpdateLeaderboard();
          } catch (err: any) {
            await interaction.reply({ content: `Error processing scoreboard: ${err.message}`, ephemeral: true });
          }
        } else if (name === "leaderboard") {
          await interaction.deferReply();
          this.cachePlayers = this.points.getLeaderboard();
          const buffer = await this.renderer.renderLeaderboardImage(this.cachePlayers, 1, this.client);
          const attach = new AttachmentBuilder(buffer, { name: "leaderboard.png" });
          const embed = new EmbedBuilder().setTitle("🏆 Leaderboard").setColor(0x8943F9).setImage("attachment://leaderboard.png");
          await interaction.editReply({ embeds: [embed], files: [attach] });
        }
      } catch (err) {
        this.logger.error("interaction error", err);
      }
    });

    // login
    await this.client.login(process.env.DISCORD_TOKEN);
  }

  async registerSlashCommands() {
    try {
      const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN || "");
      const commands = [
        {
          name: "leaderboard",
          description: "Show the current leaderboard image",
        },
        {
          name: "setign",
          description: "Link your Discord account to an IGN",
          options: [{ name: "ign", description: "Your in-game name", type: 3, required: true }],
        },
        {
          name: "addpoints",
          description: "Add points to an IGN",
          options: [
            { name: "ign", description: "Player IGN", type: 3, required: true },
            { name: "points", description: "Points to add", type: 4, required: true },
          ],
        },
        {
          name: "editpoints",
          description: "Set points for an IGN",
          options: [
            { name: "ign", description: "Player IGN", type: 3, required: true },
            { name: "points", description: "Points to set", type: 4, required: true },
          ],
        },
        {
          name: "removepoints",
          description: "Remove a player from the leaderboard",
          options: [{ name: "ign", description: "Player IGN", type: 3, required: true }],
        },
        {
          name: "recordscoreboard",
          description: "Manually record scoreboard with player stats for 6 players",
          options: [
            { name: "match_result", description: "Match result (e.g., 3:1)", type: 3, required: true },
            // Player 1
            { name: "p1_tag", description: "Player 1 tag", type: 3, required: true },
            { name: "p1_negative", description: "Player 1 negative/positive", type: 5, required: true },
            { name: "p1_obj_time", description: "Player 1 objective time (seconds)", type: 4, required: true },
            { name: "p1_kills", description: "Player 1 kills", type: 4, required: true },
            { name: "p1_assists", description: "Player 1 assists", type: 4, required: true },
            // Player 2
            { name: "p2_tag", description: "Player 2 tag", type: 3, required: true },
            { name: "p2_negative", description: "Player 2 negative/positive", type: 5, required: true },
            { name: "p2_obj_time", description: "Player 2 objective time (seconds)", type: 4, required: true },
            { name: "p2_kills", description: "Player 2 kills", type: 4, required: true },
            { name: "p2_assists", description: "Player 2 assists", type: 4, required: true },
            // Player 3
            { name: "p3_tag", description: "Player 3 tag", type: 3, required: true },
            { name: "p3_negative", description: "Player 3 negative/positive", type: 5, required: true },
            { name: "p3_obj_time", description: "Player 3 objective time (seconds)", type: 4, required: true },
            { name: "p3_kills", description: "Player 3 kills", type: 4, required: true },
            { name: "p3_assists", description: "Player 3 assists", type: 4, required: true },
            // Player 4
            { name: "p4_tag", description: "Player 4 tag", type: 3, required: true },
            { name: "p4_negative", description: "Player 4 negative/positive", type: 5, required: true },
            { name: "p4_obj_time", description: "Player 4 objective time (seconds)", type: 4, required: true },
            { name: "p4_kills", description: "Player 4 kills", type: 4, required: true },
            { name: "p4_assists", description: "Player 4 assists", type: 4, required: true },
            // Player 5
            { name: "p5_tag", description: "Player 5 tag", type: 3, required: false },
            { name: "p5_negative", description: "Player 5 negative/positive", type: 5, required: false },
            { name: "p5_obj_time", description: "Player 5 objective time (seconds)", type: 4, required: false },
            { name: "p5_kills", description: "Player 5 kills", type: 4, required: false },
            { name: "p5_assists", description: "Player 5 assists", type: 4, required: false },
            // Player 6
            { name: "p6_tag", description: "Player 6 tag", type: 3, required: false },
            { name: "p6_negative", description: "Player 6 negative/positive", type: 5, required: false },
            { name: "p6_obj_time", description: "Player 6 objective time (seconds)", type: 4, required: false },
            { name: "p6_kills", description: "Player 6 kills", type: 4, required: false },
            { name: "p6_assists", description: "Player 6 assists", type: 4, required: false },
          ],
        },
      ];
      await rest.put(Routes.applicationCommands(process.env.BOT_CLIENT_ID || ""), { body: commands });
      this.logger.log("Slash commands registered");
    } catch (err) {
      this.logger.error("Failed register commands", err);
    }
  }

  async logInvalid(msg: Message, imageUrl: string, reason: string) {
    this.logs.log("Invalid scoreboard:", reason, imageUrl);
    try {
      if (!this.logChannelId) return;
      const ch = await this.client.channels.fetch(this.logChannelId);
      if (!ch || !("send" in ch)) return;
      
      const embed = new EmbedBuilder()
        .setTitle("❌ Invalid Scoreboard")
        .setDescription(`Source message: ${msg.url}`)
        .addFields(
          { name: "Reason", value: reason, inline: false },
          { name: "Image URL", value: imageUrl, inline: false }
        )
        .setColor(0xFF0000)
        .setTimestamp();
      
      await (ch as any).send({ embeds: [embed] });
    } catch (err) {
      this.logger.error("logInvalid send fail", err);
    }
  }

  async logMatch(msg: Message, imageUrl: string, players: any[], applied: any[]) {
    this.logs.log("Match recorded", { imageUrl, players, applied });
    try {
      if (!this.logChannelId) return;
      const ch = await this.client.channels.fetch(this.logChannelId);
      if (!ch || !("send" in ch)) return;
      const embed = new EmbedBuilder()
        .setTitle("Match recorded")
        .setDescription(`Source message: ${msg.url}`)
        .addFields(
          { name: "Players", value: players.map(p => `${p.player_name} — K:${p.kills} D:${p.deaths} A:${p.assists}`).join("\n"), inline: false },
          { name: "Points applied", value: applied.map(a => `${a.ign}: ${a.pts} -> total ${a.total}`).join("\n"), inline: false },
        )
        .setTimestamp();
      await (ch as any).send({ embeds: [embed] });
    } catch (err) {
      this.logger.error("logMatch send fail", err);
    }
  }

  async ensureLeaderboardMessage() {
    try {
      const ch = await this.client.channels.fetch(this.channelId);
      if (!ch || !("send" in ch)) return;
      // try to fetch the last bot message
      const msgs = await (ch as any).messages.fetch({ limit: 20 });
      const botMsg = msgs.find((m: Message) => m.author?.id === this.client.user?.id);
      if (botMsg) {
        this.leaderboardMessageId = botMsg.id;
      } else {
        const placeholder = await (ch as any).send("Initializing leaderboard...");
        this.leaderboardMessageId = placeholder.id;
      }
      // load cached players to memory
      this.cachePlayers = this.points.getLeaderboard();
      // post initial image
      await this.postOrUpdateLeaderboard();
    } catch (err) {
      this.logger.error("ensureLeaderboardMessage error", err);
    }
  }

  async postOrUpdateLeaderboard() {
    try {
      const ch = await this.client.channels.fetch(this.channelId);
      if (!ch || !("send" in ch)) return;
      const totalPages = Math.max(1, Math.ceil(this.cachePlayers.length / 10));
      this.currentPage = Math.min(this.currentPage, totalPages);
      const buffer = await this.renderer.renderLeaderboardImage(this.cachePlayers, this.currentPage, this.client);
      const attachment = new AttachmentBuilder(buffer, { name: "leaderboard.png" });
      const embed = new EmbedBuilder().setTitle("🏆 Leaderboard").setColor(0x8943F9).setImage("attachment://leaderboard.png").setFooter({ text: `Page ${this.currentPage} / ${totalPages}` });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("prev_page").setLabel("◀").setStyle(ButtonStyle.Secondary).setDisabled(this.currentPage <= 1),
        new ButtonBuilder().setCustomId("next_page").setLabel("▶").setStyle(ButtonStyle.Secondary).setDisabled(this.currentPage >= totalPages)
      );

      if (this.leaderboardMessageId) {
        const msg = await (ch as any).messages.fetch(this.leaderboardMessageId);
        if (msg) {
          await msg.edit({ embeds: [embed], files: [attachment], components: [row] });
          return;
        }
      }
      const sent = await (ch as any).send({ embeds: [embed], files: [attachment], components: [row] });
      this.leaderboardMessageId = sent.id;
    } catch (err) {
      this.logger.error("postOrUpdateLeaderboard error", err);
    }
  }
}
