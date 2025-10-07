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
import { OllamaService } from "./ollama.service";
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
  ollama: OllamaService;
  points: PointsService;
  renderer: RenderService;
  logs: LogsService;
  channelId: string;
  logChannelId: string;
  leaderboardMessageId?: string;
  currentPage = 1;
  cachePlayers = [];
  usernameCache: Map<string, { name: string, timestamp: number }> = new Map();
  CACHE_DURATION = 300000; // 5 minutes in milliseconds

  constructor() {
    this.client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
      partials: [Partials.Channel],
    });

    this.teamUpVision = new GoogleVisionService();
    this.ollama = new OllamaService();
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
      
      // ensure initial leaderboard post (will update status after loading players)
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
        // check with Ollama if it's a scoreboard and extract players
        const players = await this.ollama.extractScoreboard(ocrText);
        if (!players || players.length === 0) {
          await this.logInvalid(msg, url, "Ollama could not extract scoreboard JSON");
          return;
        }
        // normalize negative/positive
        for (const p of players) {
          p.negative = (typeof p.kills === "number" && typeof p.deaths === "number" && p.kills < p.deaths) ? 1 : 0;
        }
        // decide points via Ollama
        const pointsDecisions = await this.ollama.decidePointsForPlayers(players);
        if (!pointsDecisions) {
          await this.logInvalid(msg, url, "Ollama could not decide points");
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
          
          // Build player array from tag and stats fields (all 6 players with full stats)
          const players = [];
          for (let i = 1; i <= 6; i++) {
            const tag = interaction.options.getString(`p${i}_tag`, false);
            const statsStr = interaction.options.getString(`p${i}_stats`, false);
            
            if (!tag || !statsStr) continue; // Skip if player data not provided
            
            // Parse stats string: neg(0/1),obj(sec),kills,deaths,assists (e.g., "1,30,10,5,3")
            const parts = statsStr.split(',').map(s => s.trim());
            if (parts.length !== 5) {
              await interaction.reply({ content: `Invalid stats format for player ${i}. Expected: neg,obj,kills,deaths,assists (e.g., 1,30,10,5,3)`, ephemeral: true });
              return;
            }
            
            const negative = parseInt(parts[0]) || 0;
            const obj_time = parseInt(parts[1]) || 0;
            const kills = parseInt(parts[2]) || 0;
            const deaths = parseInt(parts[3]) || 0;
            const assists = parseInt(parts[4]) || 0;
            
            players.push({
              player_name: tag,
              kills,
              deaths,
              assists,
              negative,
              obj_time,
              rating: 0
            });
          }
          
          if (players.length === 0) {
            await interaction.reply({ content: "No player data provided!", ephemeral: true });
            return;
          }
          
          try {
            const pointsDecisions = await this.ollama.decidePointsForPlayers(players);
            const applied = [];
            for (const pd of pointsDecisions) {
              const rec = this.points.addPointsByIGN(pd.player_name, Number(pd.points) || 0, { source: "manual_record", by: interaction.user.id, raw: players });
              applied.push({ ign: pd.player_name, pts: pd.points, total: rec.points });
            }
            await interaction.reply({ content: `Match ${matchResult} recorded! Applied points: ${JSON.stringify(applied)}`, ephemeral: false });
            this.cachePlayers = this.points.getLeaderboard();
            await this.postOrUpdateLeaderboard();
          } catch (err: any) {
            await interaction.reply({ content: `Error processing scoreboard: ${err.message}`, ephemeral: true });
          }
        } else if (name === "profile") {
          await interaction.deferReply();
          const playerIgn = interaction.options.getString("player", false);
          let playerRec = null;
          
          if (playerIgn) {
            playerRec = this.points.findByIGN(playerIgn);
          } else {
            playerRec = this.points.findByDiscordId(interaction.user.id);
          }
          
          if (!playerRec) {
            await interaction.editReply({ content: playerIgn ? `Player "${playerIgn}" not found!` : "You haven't set your IGN yet! Use /setign first." });
            return;
          }
          
          const buffer = await this.renderer.renderProfileCard(playerRec, this.client);
          const attach = new AttachmentBuilder(buffer, { name: "profile.png" });
          const embed = new EmbedBuilder().setTitle("📊 Player Profile").setColor(0x8943F9).setImage("attachment://profile.png");
          await interaction.editReply({ embeds: [embed], files: [attach] });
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
          name: "profile",
          description: "Show your player profile card",
          options: [{ name: "player", description: "Player IGN (optional, defaults to you)", type: 3, required: false }],
        },
        {
          name: "recordscoreboard",
          description: "Record scoreboard with 6 players (full stats)",
          options: [
            { name: "match_result", description: "Match result (e.g., 3:1)", type: 3, required: true },
            // Player 1
            { name: "p1_tag", description: "Player 1 tag", type: 3, required: true },
            { name: "p1_stats", description: "P1 stats: neg(0/1),obj(sec),kills,deaths,assists (e.g., 1,30,10,5,3)", type: 3, required: true },
            // Player 2
            { name: "p2_tag", description: "Player 2 tag", type: 3, required: true },
            { name: "p2_stats", description: "P2 stats: neg(0/1),obj(sec),kills,deaths,assists", type: 3, required: true },
            // Player 3
            { name: "p3_tag", description: "Player 3 tag", type: 3, required: true },
            { name: "p3_stats", description: "P3 stats: neg(0/1),obj(sec),kills,deaths,assists", type: 3, required: true },
            // Player 4
            { name: "p4_tag", description: "Player 4 tag", type: 3, required: true },
            { name: "p4_stats", description: "P4 stats: neg(0/1),obj(sec),kills,deaths,assists", type: 3, required: true },
            // Player 5
            { name: "p5_tag", description: "Player 5 tag", type: 3, required: true },
            { name: "p5_stats", description: "P5 stats: neg(0/1),obj(sec),kills,deaths,assists", type: 3, required: true },
            // Player 6
            { name: "p6_tag", description: "Player 6 tag", type: 3, required: true },
            { name: "p6_stats", description: "P6 stats: neg(0/1),obj(sec),kills,deaths,assists", type: 3, required: true },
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
          await this.updateBotStatus();
          return;
        }
      }
      const sent = await (ch as any).send({ embeds: [embed], files: [attachment], components: [row] });
      this.leaderboardMessageId = sent.id;
      await this.updateBotStatus();
    } catch (err) {
      this.logger.error("postOrUpdateLeaderboard error", err);
    }
  }

  async getCachedUsername(userId: string, fallbackName: string): Promise<string> {
    const now = Date.now();
    const cached = this.usernameCache.get(userId);
    
    // Return cached name if still valid
    if (cached && (now - cached.timestamp) < this.CACHE_DURATION) {
      return cached.name;
    }
    
    // Fetch and cache new name
    try {
      const user = await this.client.users.fetch(userId);
      const displayName = user.displayName || user.username;
      this.usernameCache.set(userId, { name: displayName, timestamp: now });
      return displayName;
    } catch (err) {
      // On error, use fallback and cache it temporarily
      this.usernameCache.set(userId, { name: fallbackName, timestamp: now });
      return fallbackName;
    }
  }

  async updateBotStatus() {
    try {
      const top3 = this.cachePlayers.slice(0, 3);
      if (top3.length === 0) {
        this.client.user?.setPresence({
          activities: [{
            name: 'No players yet',
            type: 1,
            url: 'https://twitch.tv/discord'
          }],
          status: 'online'
        });
        return;
      }

      // Format top 3 players for status with cached Discord nicknames
      const playerNames = await Promise.all(top3.map(async (p) => {
        let displayName = p.ign || 'Unknown';
        let userId = p.discordId;
        
        // Extract user ID from mention if needed
        if (!userId && p.ign && p.ign.match(/^<@!?(\d+)>$/)) {
          const match = p.ign.match(/^<@!?(\d+)>$/);
          if (match) userId = match[1];
        }
        
        // Use cached username to avoid rate limiting
        if (userId && (!p.ign || p.ign === userId || p.ign.match(/^<@!?\d+>$/))) {
          displayName = await this.getCachedUsername(userId, displayName);
        }
        
        return displayName;
      }));

      const statusText = playerNames.map((name, i) => {
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉';
        const pts = top3[i].points || 0;
        return `${medal} ${name}: ${pts}`;
      }).join(' | ');

      this.client.user?.setPresence({
        activities: [{
          name: statusText,
          type: 1,
          url: 'https://twitch.tv/discord'
        }],
        status: 'online'
      });
      
      this.logger.log(`Bot status updated: ${statusText}`);
    } catch (err) {
      this.logger.error("updateBotStatus error", err);
    }
  }
}
