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
  MessageFlags,
  REST,
  Routes,
  Interaction,
  Message,
} from "discord.js";
import dotenv from "dotenv";
import { TesseractService } from "./tesseract.service";
import { GoogleVisionService } from "./googlevision.service";
import { GroqService } from "./groq.service";
import { GoogleAIService } from "./google-ai.service";
import { PointsService } from "./points.service";
import { RenderService } from "./render.service";
import { LogsService } from "./logs.service";
import { ConfigService } from "./config.service";
import { IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY } from "../config/constants";

dotenv.config();

@Injectable()
export class DiscordService {
  private logger = new Logger(DiscordService.name);
  client: Client;
  ocr: TesseractService;
  googleVision: GoogleVisionService;
  groq: GroqService;
  googleAI: GoogleAIService;
  points: PointsService;
  renderer: RenderService;
  logs: LogsService;
  config: ConfigService;
  channelId: string;
  logChannelId: string;
  leaderboardMessageId?: string;
  currentPage = 1;
  currentSortBy: string = "points";
  cachePlayers = [];
  autoRecordEnabled: boolean = true; // Toggle for automatic match recording
  usernameCache: Map<string, { name: string; timestamp: number }> = new Map();
  tierRolesCache: { roles: any[]; timestamp: number } | null = null;
  CACHE_DURATION = 300000; // 5 minutes in milliseconds
  TIER_CACHE_DURATION = 60000; // 1 minute in milliseconds
  pendingMatches: Map<
    string,
    {
      players: any[];
      applied: any[];
      messageUrl: string;
      imageUrl: string;
      tags: Map<number, string>;
    }
  > = new Map();
  pendingResults: Map<
    string,
    {
      players: any[];
      imageUrl: string;
      imageData: { url: string; title: string | null }[];
      interactionId: string;
      pointsError?: boolean;
      pointsDecisions?: any[];
    }
  > = new Map();

  constructor() {
    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
      partials: [Partials.Channel],
    });

    this.ocr = new TesseractService();
    this.googleVision = new GoogleVisionService();
    this.groq = new GroqService();
    this.googleAI = new GoogleAIService();
    this.points = new PointsService();
    this.renderer = new RenderService();
    this.logs = new LogsService();
    this.config = new ConfigService();

    this.channelId = this.config.getResultsChannelId() || "";
    this.logChannelId = this.config.getLogChannelId() || "";

    this.setup();
  }

  // Check if user has admin or manager role permissions
  private hasManagerPermission(interaction: any): boolean {
    const member = interaction.member;
    if (!member) return false;

    // Check if user is server administrator
    if (member.permissions?.has("Administrator")) return true;

    // Check if user has the manager role
    const managerRoleId = this.config.getManagerRoleId();
    if (managerRoleId && member.roles?.cache?.has(managerRoleId)) return true;

    return false;
  }

  private async getOCRService() {
    const provider = this.config.getOCRProvider();
    if (provider === "google" && this.googleVision.isAvailable()) {
      return this.googleVision;
    }
    return this.ocr;
  }

  private getAIService() {
    const provider = this.config.getAIProvider();
    if (provider === "google" && this.googleAI.isAvailable()) {
      return this.googleAI;
    }
    return this.groq;
  }

  async setup() {
    // register commands
    await this.registerSlashCommands();

    this.client.once("clientReady", async () => {
      this.logger.log(`Discord ready: ${this.client.user?.tag}`);

      // ensure initial leaderboard post (will update status after loading players)
      this.ensureLeaderboardMessage();
    });

    // message create: watch results channel for images
    this.client.on("messageCreate", async (msg: Message) => {
      try {
        if (!msg.guild) return;

        // Check if message is from any of the configured results channels
        const resultsChannels = this.config.getResultsChannelIds();
        if (!resultsChannels.includes(msg.channelId)) return;

        // Check if automatic recording is enabled
        if (!this.autoRecordEnabled) return;

        if (!msg.attachments || msg.attachments.size === 0) return;
        // find first attachment that is an image
        const image = msg.attachments.find(
          (a) =>
            a.contentType?.startsWith("image") ||
            a.url?.match(/\.(png|jpg|jpeg)$/i),
        );
        if (!image) return;
        const url = image.url;

        // Process OCR FIRST before deleting the message (to keep the image URL valid)
        const ocrService = await this.getOCRService();
        const ocrText = await ocrService.extractTextFromImageUrl(url);

        // Continue with OCR processing
        if (!ocrText || ocrText.trim().length < 10) {
          await this.logInvalid(msg, url, "No OCR text found");
          return;
        }

        const aiService = this.getAIService();
        const players = await aiService.extractScoreboard(ocrText);
        if (!players || players.length === 0) {
          await this.logInvalid(msg, url, "Could not extract scoreboard JSON");
          return;
        }
        // normalize negative/positive
        for (const p of players) {
          p.negative =
            typeof p.kills === "number" &&
            typeof p.deaths === "number" &&
            p.kills < p.deaths
              ? 1
              : 0;
        }
        // decide points via AI
        const pointsDecisions = await aiService.decidePointsForPlayers(players);
        if (!pointsDecisions) {
          await this.logInvalid(msg, url, "AI could not decide points");
          return;
        }

        // Mark 1st place as MVP (first in pointsDecisions is 1st place)
        if (
          pointsDecisions &&
          pointsDecisions.length > 0 &&
          players.length > 0
        ) {
          const firstPlayer = players.find(
            (p) => p.player_name === pointsDecisions[0].player_name,
          );
          if (firstPlayer) {
            firstPlayer.mvp = true;
          }
        }

        // prepare points but don't apply yet - wait for tagging
        const applied = [];
        for (const pd of pointsDecisions) {
          applied.push({
            ign: pd.player_name,
            pts: Number(pd.points) || 0,
            gameId: "pending",
          });
        }

        // log match with tagging buttons (don't apply points yet)
        await this.logMatchWithTagging(msg, url, players, applied);
      } catch (err) {
        this.logger.error("messageCreate handler error", err);
      }
    });

    // interactions (buttons and commands)
    this.client.on("interactionCreate", async (interaction: Interaction) => {
      try {
        if (interaction.isButton()) {
          const id = interaction.customId;

          // Handle leaderboard pagination
          if (id === "prev_page" || id === "next_page") {
            await interaction.deferUpdate();
            if (id === "prev_page")
              this.currentPage = Math.max(1, this.currentPage - 1);
            else if (id === "next_page") {
              const total = Math.max(
                1,
                Math.ceil(this.cachePlayers.length / 5),
              );
              this.currentPage = Math.min(total, this.currentPage + 1);
            }
            await this.postOrUpdateLeaderboard();
            return;
          }

          // Handle player tagging buttons (tag_1, tag_2, etc.)
          if (id.startsWith("tag_")) {
            const [_, rankStr, matchId] = id.split("_");
            const rank = parseInt(rankStr);
            const pendingMatch = this.pendingMatches.get(matchId);

            if (!pendingMatch) {
              await interaction.reply({
                content: "Match data expired or already processed.",
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            // Get all players from leaderboard for selection
            const allPlayers = this.points.getLeaderboard();
            const options = allPlayers.slice(0, 25).map((p) => ({
              label: p.ign,
              value: p.ign,
              description: `${p.points} pts`,
            }));

            if (options.length === 0) {
              await interaction.reply({
                content:
                  "No players available. Players must use /setign first.",
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            const { StringSelectMenuBuilder, ActionRowBuilder } = await import(
              "discord.js"
            );
            const selectMenu = new StringSelectMenuBuilder()
              .setCustomId(`select_player_${rank}_${matchId}`)
              .setPlaceholder(`Select player for rank ${rank}`)
              .addOptions(options);

            const row = new ActionRowBuilder<typeof selectMenu>().addComponents(
              selectMenu,
            );

            await interaction.reply({
              content: `Select player for rank ${rank}:`,
              components: [row],
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          await interaction.deferUpdate();
          return;
        }

        // Handle select menu interactions
        if (interaction.isStringSelectMenu()) {
          const id = interaction.customId;

          // Handle leaderboard sorting
          if (id === "leaderboard_sort") {
            await interaction.deferUpdate();
            this.currentSortBy = interaction.values[0];
            this.currentPage = 1; // Reset to page 1 when changing sort
            await this.postOrUpdateLeaderboard();
            return;
          }

          // Handle sendresult channel selection
          if (id.startsWith("sendresult_channel_")) {
            await interaction.deferUpdate();

            const selectedValue = interaction.values[0];
            const [resultId, channelId] = selectedValue.split("_");

            const pendingResult = this.pendingResults.get(resultId);
            if (!pendingResult) {
              await interaction.followUp({
                content: "❌ Result data expired.",
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            try {
              const channel = await this.client.channels.fetch(channelId);
              if (!channel || !("send" in channel)) {
                await interaction.followUp({
                  content: "❌ Could not access the selected channel.",
                  flags: MessageFlags.Ephemeral,
                });
                return;
              }

              // Send all images with titles as embeds (image and title only)
              for (let i = 0; i < pendingResult.imageData.length; i++) {
                const imageInfo = pendingResult.imageData[i];
                const embed = new EmbedBuilder()
                  .setColor("#8943F9")
                  .setImage(imageInfo.url);

                // Add title if provided
                if (imageInfo.title) {
                  embed.setTitle(imageInfo.title);
                }

                await (channel as any).send({ embeds: [embed] });
              }

              // Log to log channel with tagging buttons
              if (
                this.logChannelId &&
                pendingResult.pointsDecisions &&
                pendingResult.pointsDecisions.length > 0
              ) {
                try {
                  const logChannel = await this.client.channels.fetch(
                    this.logChannelId,
                  );
                  if (logChannel && "send" in logChannel) {
                    // Generate unique match ID
                    const matchId = Date.now().toString();

                    // Prepare applied array from point decisions
                    const appliedForTagging = pendingResult.pointsDecisions.map(
                      (pd: any) => ({
                        ign: pd.player_name,
                        pts: Number(pd.points) || 0,
                        gameId: "pending",
                      }),
                    );

                    // Store pending match data for tagging
                    this.pendingMatches.set(matchId, {
                      players: pendingResult.players,
                      applied: appliedForTagging,
                      messageUrl: `Sent to <#${channelId}>`,
                      imageUrl: pendingResult.imageData[0].url,
                      tags: new Map(),
                    });

                    const tagMatchLines = await this.createMatchResultsLines(
                      pendingResult.players,
                      appliedForTagging,
                    );

                    const gameIdsText = appliedForTagging
                      .map(
                        (a: any, i: number) =>
                          `**${i + 1}.** ${a.ign}: \`${a.gameId || "pending"}\``,
                      )
                      .join("\n");

                    const tagEmbed = new EmbedBuilder()
                      .setTitle("✅ Scoreboard Sent - Tag Players")
                      .setDescription(
                        `Sent to: <#${channelId}>\n\n**Click buttons below to tag players (1-5):**\n\n${tagMatchLines}`,
                      )
                      .addFields({
                        name: "Game IDs (for /editgame)",
                        value: gameIdsText,
                        inline: false,
                      })
                      .setImage(pendingResult.imageData[0].url)
                      .setColor(0x8943f9)
                      .setTimestamp();

                    // Create 5 tagging buttons
                    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } =
                      await import("discord.js");
                    const tagRow = new ActionRowBuilder().addComponents(
                      new ButtonBuilder()
                        .setCustomId(`tag_1_${matchId}`)
                        .setLabel("1️⃣ 1st")
                        .setStyle(ButtonStyle.Secondary),
                      new ButtonBuilder()
                        .setCustomId(`tag_2_${matchId}`)
                        .setLabel("2️⃣ 2nd")
                        .setStyle(ButtonStyle.Secondary),
                      new ButtonBuilder()
                        .setCustomId(`tag_3_${matchId}`)
                        .setLabel("3️⃣ 3rd")
                        .setStyle(ButtonStyle.Secondary),
                      new ButtonBuilder()
                        .setCustomId(`tag_4_${matchId}`)
                        .setLabel("4️⃣ 4th")
                        .setStyle(ButtonStyle.Secondary),
                      new ButtonBuilder()
                        .setCustomId(`tag_5_${matchId}`)
                        .setLabel("5️⃣ 5th")
                        .setStyle(ButtonStyle.Secondary),
                    );

                    await (logChannel as any).send({
                      embeds: [tagEmbed],
                      components: [tagRow],
                    });
                  }
                } catch (err) {
                  this.logger.error("Failed to log tagging buttons", err);
                }
              }

              // Clean up
              this.pendingResults.delete(resultId);

              await interaction.followUp({
                content: `✅ ${pendingResult.imageData.length} scoreboard(s) sent to <#${channelId}>`,
                flags: MessageFlags.Ephemeral,
              });
            } catch (err: any) {
              await interaction.followUp({
                content: `❌ Error sending to channel: ${err.message}`,
                flags: MessageFlags.Ephemeral,
              });
            }
            return;
          }

          if (id.startsWith("select_player_")) {
            const [_, __, rankStr, matchId] = id.split("_");
            const rank = parseInt(rankStr);
            const selectedIgn = interaction.values[0];

            const pendingMatch = this.pendingMatches.get(matchId);
            if (!pendingMatch) {
              await interaction.reply({
                content: "Match data expired.",
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            pendingMatch.tags.set(rank, selectedIgn);
            await interaction.reply({
              content: `Tagged rank ${rank} as **${selectedIgn}**`,
              flags: MessageFlags.Ephemeral,
            });

            // Check if all 5 players are tagged
            if (pendingMatch.tags.size >= 5) {
              await this.applyTaggedPoints(matchId);
            }
            return;
          }
        }

        if (!interaction.isCommand()) return;
        if (!interaction.isChatInputCommand()) return;
        // handle slash commands
        const name = interaction.commandName;
        if (name === "setign") {
          const ign = interaction.options.getString("ign", true);
          const rec = this.points.setIGN(interaction.user.id, ign);
          await interaction.reply({
            content: `IGN set to **${ign}**`,
            flags: MessageFlags.Ephemeral,
          });
        } else if (name === "addpoints") {
          if (!this.hasManagerPermission(interaction)) {
            await interaction.reply({
              content:
                "❌ You don't have permission to use this command. Only managers can add points.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const ign = interaction.options.getString("ign", true);
          const pts = interaction.options.getInteger("points", true);
          const kills = interaction.options.getInteger("kills", false) || 0;
          const obj_time =
            interaction.options.getInteger("obj_time", false) || 0;
          const mvp = interaction.options.getInteger("mvp", false) || 0;

          const meta: any = { source: "manual", by: interaction.user.id };
          if (kills > 0 || obj_time > 0 || mvp > 0) {
            meta.raw = [
              {
                player_name: ign,
                kills,
                deaths: 0,
                assists: 0,
                obj_time,
                mvp: mvp > 0 ? true : false,
              },
            ];
          }

          const result = this.points.addPointsByIGN(ign, pts, meta);
          await interaction.reply({
            content: `Added ${pts} points to **${ign}**. New total: ${result.record.points}`,
            flags: MessageFlags.Ephemeral,
          });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "editpoints") {
          if (!this.hasManagerPermission(interaction)) {
            await interaction.reply({
              content:
                "❌ You don't have permission to use this command. Only managers can edit points.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const ign = interaction.options.getString("ign", true);
          const pts = interaction.options.getInteger("points", true);
          const kills = interaction.options.getInteger("kills", false);
          const obj_time = interaction.options.getInteger("obj_time", false);
          const mvp = interaction.options.getInteger("mvp", false);

          const meta: any = { source: "manual", by: interaction.user.id };
          if (kills !== null || obj_time !== null || mvp !== null) {
            meta.raw = [
              {
                player_name: ign,
                kills: kills || 0,
                deaths: 0,
                assists: 0,
                obj_time: obj_time || 0,
                mvp: mvp && mvp > 0 ? true : false,
              },
            ];
          }

          const rec = this.points.setPointsByIGN(ign, pts, meta);
          await interaction.reply({
            content: `Set points for **${ign}** to ${pts}.`,
            flags: MessageFlags.Ephemeral,
          });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "removepoints") {
          if (!this.hasManagerPermission(interaction)) {
            await interaction.reply({
              content:
                "❌ You don't have permission to use this command. Only managers can remove players.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const ign = interaction.options.getString("ign", true);
          this.points.removePlayerByIGN(ign);
          await interaction.reply({
            content: `Removed ${ign} from leaderboard.`,
            flags: MessageFlags.Ephemeral,
          });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "recmanual") {
          if (!this.hasManagerPermission(interaction)) {
            await interaction.reply({
              content:
                "❌ You don't have permission to use this command. Only managers can record matches manually.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const matchResult = interaction.options.getString(
            "match_result",
            true,
          );

          // Build player array from tag and stats fields (all 6 players with full stats)
          const players = [];
          for (let i = 1; i <= 6; i++) {
            const tag = interaction.options.getString(`p${i}_tag`, false);
            const statsStr = interaction.options.getString(
              `p${i}_stats`,
              false,
            );

            if (!tag || !statsStr) continue; // Skip if player data not provided

            // Parse stats string: kills,deaths,assists,obj_time_sec (e.g., "10,5,3,45")
            const parts = statsStr.split(",").map((s) => s.trim());
            if (parts.length !== 4) {
              await interaction.reply({
                content: `Invalid stats format for player ${i}. Expected: kills,deaths,assists,obj_time_sec (e.g., 10,5,3,45)`,
                flags: MessageFlags.Ephemeral,
              });
              return;
            }

            const kills = parseInt(parts[0]) || 0;
            const deaths = parseInt(parts[1]) || 0;
            const assists = parseInt(parts[2]) || 0;
            const obj_time = parseInt(parts[3]) || 0;
            const negative = kills < deaths ? 1 : 0;

            players.push({
              player_name: tag,
              kills,
              deaths,
              assists,
              negative,
              obj_time,
              rating: 0,
            });
          }

          if (players.length === 0) {
            await interaction.reply({
              content: "No player data provided!",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          try {
            const aiService = this.getAIService();
            const pointsDecisions =
              await aiService.decidePointsForPlayers(players);

            // Mark 1st place as MVP
            if (
              pointsDecisions &&
              pointsDecisions.length > 0 &&
              players.length > 0
            ) {
              const firstPlayer = players.find(
                (p) => p.player_name === pointsDecisions[0].player_name,
              );
              if (firstPlayer) {
                firstPlayer.mvp = true;
              }
            }

            const applied = [];
            const gameIds = [];
            for (const pd of pointsDecisions) {
              const result = this.points.addPointsByIGN(
                pd.player_name,
                Number(pd.points) || 0,
                {
                  source: "manual_record",
                  by: interaction.user.id,
                  raw: players,
                },
              );
              applied.push({
                ign: pd.player_name,
                pts: pd.points,
                total: result.record.points,
                gameId: result.gameId,
              });
              gameIds.push(result.gameId);
            }

            const matchLines = await this.createMatchResultsLines(
              players,
              applied,
            );

            const embed = new EmbedBuilder()
              .setTitle("✅ Match Recorded")
              .setDescription(
                `Match result: **${matchResult}**\n\n${matchLines}`,
              )
              .addFields(
                {
                  name: "Total Points",
                  value: applied
                    .map((a) => `**${a.ign}**: ${a.total} pts`)
                    .join(", "),
                  inline: false,
                },
                {
                  name: "Game IDs (for /editgame)",
                  value: applied
                    .map((a) => `${a.ign}: \`${a.gameId}\``)
                    .join("\n"),
                  inline: false,
                },
              )
              .setColor(0x8943f9)
              .setTimestamp();

            await interaction.reply({ embeds: [embed] });
            this.cachePlayers = this.points.getLeaderboard();
            await this.postOrUpdateLeaderboard();
          } catch (err: any) {
            await interaction.reply({
              content: `Error processing scoreboard: ${err.message}`,
              flags: MessageFlags.Ephemeral,
            });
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
            await interaction.editReply({
              content: playerIgn
                ? `Player "${playerIgn}" not found!`
                : "You haven't set your IGN yet! Use /setign first.",
            });
            return;
          }

          const buffer = await this.renderer.renderProfileCard(
            playerRec,
            this.client,
          );
          const attach = new AttachmentBuilder(buffer, { name: "profile.png" });
          const embed = new EmbedBuilder()
            .setTitle("📊 Player Profile")
            .setColor(0x8943f9)
            .setImage("attachment://profile.png");
          await interaction.editReply({ embeds: [embed], files: [attach] });
        } else if (name === "leaderboard") {
          await interaction.deferReply();
          const sortBy =
            interaction.options.getString("sort_by", false) || "points";
          this.cachePlayers = this.points.getLeaderboard();
          const buffer = await this.renderer.renderLeaderboardImage(
            this.cachePlayers,
            1,
            this.client,
            sortBy,
          );
          const attach = new AttachmentBuilder(buffer, {
            name: "leaderboard.png",
          });
          const embed = new EmbedBuilder()
            .setTitle(`🏆 Leaderboard (${sortBy})`)
            .setColor(0x8943f9)
            .setImage("attachment://leaderboard.png");
          await interaction.editReply({ embeds: [embed], files: [attach] });
        } else if (name === "recordimage") {
          if (!this.hasManagerPermission(interaction)) {
            await interaction.reply({
              content:
                "❌ You don't have permission to use this command. Only managers can record matches from images.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          await interaction.deferReply();

          const imageAttachment = interaction.options.getAttachment(
            "image",
            true,
          );
          const p1 = interaction.options.getUser("player1", true);
          const p2 = interaction.options.getUser("player2", true);
          const p3 = interaction.options.getUser("player3", true);
          const p4 = interaction.options.getUser("player4", true);
          const p5 = interaction.options.getUser("player5", true);

          try {
            // Use configured OCR provider + AI text analysis
            const ocrService = await this.getOCRService();
            const ocrText = await ocrService.extractTextFromImageUrl(
              imageAttachment.url,
            );
            if (!ocrText || ocrText.trim().length < 10) {
              await interaction.editReply({
                content: "Could not extract text from image.",
              });
              return;
            }

            const aiService = this.getAIService();
            const players = await aiService.extractScoreboard(ocrText);
            if (!players || players.length < 5) {
              await interaction.editReply({
                content: "Could not extract valid scoreboard data from image.",
              });
              return;
            }

            // Tag players manually
            const tags = [p1.id, p2.id, p3.id, p4.id, p5.id];
            for (let i = 0; i < 5 && i < players.length; i++) {
              const discordId = tags[i];
              let playerRec = this.points.findByDiscordId(discordId);
              if (playerRec) {
                players[i].player_name = playerRec.ign;
              } else {
                // Create a linked player record for this Discord ID
                const user = await this.client.users.fetch(discordId);
                const displayName = user.displayName || user.username;
                playerRec = this.points.setIGN(discordId, displayName);
                players[i].player_name = playerRec.ign;
              }
            }

            // Calculate points
            const pointsDecisions = await aiService.decidePointsForPlayers(
              players.slice(0, 5),
            );
            if (!pointsDecisions) {
              await interaction.editReply({
                content: "Could not calculate points.",
              });
              return;
            }

            // Mark 1st place as MVP
            if (
              pointsDecisions &&
              pointsDecisions.length > 0 &&
              players.length > 0
            ) {
              const firstPlayer = players.find(
                (p) => p.player_name === pointsDecisions[0].player_name,
              );
              if (firstPlayer) {
                firstPlayer.mvp = true;
              }
            }

            // Apply points
            const applied = [];
            for (const pd of pointsDecisions) {
              const result = this.points.addPointsByIGN(
                pd.player_name,
                Number(pd.points) || 0,
                {
                  source: "manual_image",
                  by: interaction.user.id,
                  raw: players,
                },
              );
              applied.push({
                ign: pd.player_name,
                pts: pd.points,
                total: result.record.points,
                gameId: result.gameId,
              });
            }

            const matchLines = await this.createMatchResultsLines(
              players,
              applied,
            );

            const embed = new EmbedBuilder()
              .setTitle("✅ Match Recorded from Image")
              .setDescription(`${matchLines}`)
              .addFields(
                {
                  name: "Total Points",
                  value: applied
                    .map((a) => `**${a.ign}**: ${a.total} pts`)
                    .join(" • "),
                  inline: false,
                },
                {
                  name: "Game IDs (for /editgame)",
                  value: applied
                    .map((a) => `${a.ign}: \`${a.gameId}\``)
                    .join("\n"),
                  inline: false,
                },
              )
              .setImage(imageAttachment.url)
              .setColor(0x8943f9)
              .setTimestamp();

            await interaction.editReply({ embeds: [embed] });
            this.cachePlayers = this.points.getLeaderboard();
            await this.postOrUpdateLeaderboard();
          } catch (err: any) {
            await interaction.editReply({
              content: `Error processing image: ${err.message}`,
            });
          }
        } else if (name === "sendresult") {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });

          try {
            // Collect all images and titles
            const imageData = [];
            for (let i = 1; i <= 4; i++) {
              const image = interaction.options.getAttachment(
                `image${i}`,
                i === 1,
              );
              const title = interaction.options.getString(`title${i}`, false);

              if (image) {
                imageData.push({
                  url: image.url,
                  title: title || null,
                });
              }
            }

            if (imageData.length === 0) {
              await interaction.editReply({
                content: "❌ No images provided.",
              });
              return;
            }

            // Process OCR on first image for match logging
            const ocrService = await this.getOCRService();
            const ocrText = await ocrService.extractTextFromImageUrl(
              imageData[0].url,
            );
            if (!ocrText || ocrText.trim().length < 10) {
              await interaction.editReply({
                content: "❌ Could not extract text from image.",
              });
              return;
            }

            // Extract scoreboard
            const aiService = this.getAIService();
            const players = await aiService.extractScoreboard(ocrText);
            if (!players || players.length === 0) {
              await interaction.editReply({
                content:
                  "❌ Could not extract valid scoreboard data from image.",
              });
              return;
            }

            // Normalize negative/positive
            for (const p of players) {
              p.negative =
                typeof p.kills === "number" &&
                typeof p.deaths === "number" &&
                p.kills < p.deaths
                  ? 1
                  : 0;
            }

            // Decide points via AI (optional - continue even if it fails)
            let pointsDecisions = null;
            let pointsError = false;
            try {
              pointsDecisions = await aiService.decidePointsForPlayers(players);
              if (!pointsDecisions) {
                this.logger.warn(
                  "Could not calculate points, continuing without points",
                );
                pointsError = true;
              } else if (pointsDecisions && pointsDecisions.length > 0) {
                const firstPlayer = players.find(
                  (p) => p.player_name === pointsDecisions[0].player_name,
                );
                if (firstPlayer) {
                  firstPlayer.mvp = true;
                }
              }
            } catch (err) {
              this.logger.error("Error calculating points", err);
              pointsError = true;
            }

            // Store pending result data with all images and point decisions
            const resultId = Date.now().toString();
            this.pendingResults.set(resultId, {
              players,
              imageUrl: imageData[0].url,
              imageData: imageData,
              interactionId: interaction.id,
              pointsError,
              pointsDecisions: pointsDecisions || [],
            });

            // Get results channels and prepare options
            const resultsChannels = this.config.getResultsChannelIds();
            if (resultsChannels.length === 0) {
              await interaction.editReply({
                content:
                  "❌ No results channels configured. Use `/setresultschannels` first.",
              });
              return;
            }

            const channelOptions = [];
            for (const channelId of resultsChannels) {
              try {
                const channel = await this.client.channels.fetch(channelId);
                if (channel && "name" in channel) {
                  let categoryName = "No Category";
                  if ("parent" in channel && channel.parent) {
                    categoryName = channel.parent.name;
                  }
                  channelOptions.push({
                    label: channel.name,
                    value: `${resultId}_${channelId}`,
                    description: categoryName,
                  });
                }
              } catch (err) {
                this.logger.error(`Failed to fetch channel ${channelId}`, err);
              }
            }

            if (channelOptions.length === 0) {
              await interaction.editReply({
                content: "❌ Could not fetch any results channels.",
              });
              return;
            }

            const { StringSelectMenuBuilder, ActionRowBuilder } = await import(
              "discord.js"
            );
            const selectMenu = new StringSelectMenuBuilder()
              .setCustomId(`sendresult_channel_${resultId}`)
              .setPlaceholder("Select results channel category")
              .addOptions(channelOptions);

            const row = new ActionRowBuilder<typeof selectMenu>().addComponents(
              selectMenu,
            );

            const warningMsg = pointsError
              ? "\n⚠️ Point calculation failed, but you can still send the results."
              : "";
            await interaction.editReply({
              content: `✅ ${imageData.length} image(s) processed! Select a results channel to send the scoreboard:${warningMsg}`,
              components: [row],
            });
          } catch (err: any) {
            await interaction.editReply({
              content: `❌ Error processing image: ${err.message}`,
            });
          }
        } else if (name === "blacklist") {
          const ign = interaction.options.getString("ign", true);
          const action = interaction.options.getString("action", true);

          if (action === "add") {
            await interaction.reply({
              content: `Blacklisted **${ign}**. (Feature coming soon)`,
              flags: MessageFlags.Ephemeral,
            });
          } else if (action === "remove") {
            await interaction.reply({
              content: `Removed **${ign}** from blacklist. (Feature coming soon)`,
              flags: MessageFlags.Ephemeral,
            });
          } else if (action === "hide") {
            await interaction.reply({
              content: `Hidden **${ign}** from leaderboard. (Feature coming soon)`,
              flags: MessageFlags.Ephemeral,
            });
          }
        } else if (name === "resetleaderboard") {
          const category = interaction.options.getString("category", true);

          if (category === "all") {
            // Reset all data
            const data = this.points.getLeaderboard();
            for (const player of data) {
              this.points.setPointsByIGN(player.ign, 0, {
                source: "reset_all",
                by: interaction.user.id,
              });
            }
            await interaction.reply({
              content: "Reset all leaderboard data!",
              flags: MessageFlags.Ephemeral,
            });
          } else {
            await interaction.reply({
              content: `Reset ${category} leaderboard. (Feature coming soon)`,
              flags: MessageFlags.Ephemeral,
            });
          }

          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "editgame") {
          if (!this.hasManagerPermission(interaction)) {
            await interaction.reply({
              content:
                "❌ You don't have permission to use this command. Only managers can edit game records.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const gameId = interaction.options.getString("game_id", true);
          const ign = interaction.options.getString("ign", true);
          const kills = interaction.options.getInteger("kills", false);
          const deaths = interaction.options.getInteger("deaths", false);
          const assists = interaction.options.getInteger("assists", false);
          const obj_time = interaction.options.getInteger("obj_time", false);
          const mvp = interaction.options.getInteger("mvp", false);

          const updates: any = {};
          if (kills !== null) updates.kills = kills;
          if (deaths !== null) updates.deaths = deaths;
          if (assists !== null) updates.assists = assists;
          if (obj_time !== null) updates.obj_time = obj_time;
          if (mvp !== null) updates.mvp = mvp > 0 ? true : false;

          const success = this.points.editGameRecord(gameId, ign, updates);
          if (success) {
            await interaction.reply({
              content: `Updated game record **${gameId}** for **${ign}**.`,
              flags: MessageFlags.Ephemeral,
            });
            this.cachePlayers = this.points.getLeaderboard();
            await this.postOrUpdateLeaderboard();
          } else {
            await interaction.reply({
              content: `Game record **${gameId}** not found for player **${ign}**.`,
              flags: MessageFlags.Ephemeral,
            });
          }
        } else if (name === "autorecord") {
          const action = interaction.options.getString("action", true);

          if (action === "enable") {
            this.autoRecordEnabled = true;
            await interaction.reply({
              content:
                "✅ Automatic match recording is now **enabled**. Images posted in the results channel will be automatically processed.",
              flags: MessageFlags.Ephemeral,
            });
          } else if (action === "disable") {
            this.autoRecordEnabled = false;
            await interaction.reply({
              content:
                "⏸️ Automatic match recording is now **disabled**. Images will not be processed automatically. Use `/recordimage` to manually record matches.",
              flags: MessageFlags.Ephemeral,
            });
          }
        } else if (name === "mergeduplicates") {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const beforeCount = this.points.getLeaderboard().length;
          const totalRecords = this.points.mergeDuplicates();
          const afterCount = this.points.getLeaderboard().length;
          const merged = beforeCount - afterCount;

          if (merged > 0) {
            await interaction.editReply({
              content: `✅ Merged duplicate records! Reduced from ${beforeCount} to ${afterCount} players (${merged} duplicates merged).`,
            });
            this.cachePlayers = this.points.getLeaderboard();
            await this.postOrUpdateLeaderboard();
          } else {
            await interaction.editReply({
              content:
                "✅ No duplicate records found. All player records are unique!",
            });
          }
        } else if (name === "clearleaderboard") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const data = this.points.getLeaderboard();
          for (const player of data) {
            this.points.removePlayerByIGN(player.ign);
          }
          await interaction.editReply({
            content: `✅ Cleared all ${data.length} players from the leaderboard!`,
          });
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "setlogchannel") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const channel = interaction.options.getChannel("channel", true);
          this.config.setLogChannelId(channel.id);
          this.logChannelId = channel.id;
          await interaction.reply({
            content: `✅ Log channel set to <#${channel.id}>`,
            flags: MessageFlags.Ephemeral,
          });
        } else if (name === "setleaderboard") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const channel = interaction.options.getChannel("channel", true);
          this.config.setResultsChannelId(channel.id);
          this.channelId = channel.id;

          // Clear existing leaderboard message ID and post new one in the new channel
          this.leaderboardMessageId = undefined;
          await interaction.reply({
            content: `✅ Leaderboard channel set to <#${channel.id}>. Posting leaderboard...`,
            flags: MessageFlags.Ephemeral,
          });

          // Post leaderboard in new channel
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "setmanagerrole") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const role = interaction.options.getRole("role", true);
          this.config.setManagerRoleId(role.id);
          await interaction.reply({
            content: `✅ Manager role set to <@&${role.id}>. Members with this role can now use manager commands.`,
            flags: MessageFlags.Ephemeral,
          });
        } else if (name === "setresultschannels") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const channelIds: string[] = [];
          for (let i = 1; i <= 5; i++) {
            const channel = interaction.options.getChannel(
              `channel${i}`,
              i === 1,
            );
            if (channel) {
              channelIds.push(channel.id);
            }
          }

          this.config.setResultsChannelIds(channelIds);

          const channelMentions = channelIds.map((id) => `<#${id}>`).join(", ");
          await interaction.reply({
            content: `✅ Results channels set to: ${channelMentions}\nThe bot will now monitor these channels for match screenshots.`,
            flags: MessageFlags.Ephemeral,
          });
        } else if (name === "settierroles") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const tiers: Array<{
            name: string;
            roleId: string;
            pointsRequired: number;
          }> = [];
          for (let i = 1; i <= 5; i++) {
            const role = interaction.options.getRole(`role${i}`, i === 1);
            const points = interaction.options.getInteger(
              `points${i}`,
              i === 1,
            );

            if (role && points !== null) {
              tiers.push({
                name: role.name,
                roleId: role.id,
                pointsRequired: points,
              });
            }
          }

          this.config.setTierRoles(tiers);

          // Invalidate tier roles cache
          this.tierRolesCache = null;

          const tierList = tiers
            .map((t) => `<@&${t.roleId}>: ${t.pointsRequired} points`)
            .join("\n");
          await interaction.reply({
            content: `✅ Tier roles configured:\n${tierList}`,
            flags: MessageFlags.Ephemeral,
          });

          await this.assignTierRoles();
          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "switchocr") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const provider = interaction.options.getString("provider", true) as
            | "tesseract"
            | "google";
          this.config.setOCRProvider(provider);

          await interaction.reply({
            content: `✅ OCR provider switched to: **${provider === "tesseract" ? "Tesseract (Local)" : "Google Cloud Vision"}**`,
            flags: MessageFlags.Ephemeral,
          });
        } else if (name === "switchai") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const provider = interaction.options.getString("provider", true) as
            | "google"
            | "groq";
          this.config.setAIProvider(provider);

          const providerName = provider === "google" ? "Google AI (Gemini)" : "Groq (Llama)";
          await interaction.reply({
            content: `✅ AI provider switched to: **${providerName}**\n\nThis provider will now be used for:\n• Extracting scoreboard data from OCR text\n• Calculating points based on player performance`,
            flags: MessageFlags.Ephemeral,
          });
        } else if (name === "changebackground") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const type = interaction.options.getString("type", true) as
            | "default"
            | "url"
            | "image";
          const value = interaction.options.getString("value", false);
          const image = interaction.options.getAttachment("image", false);

          if (type === "url" && !value) {
            await interaction.reply({
              content: "❌ Please provide a URL when using URL type.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (type === "image" && !image) {
            await interaction.reply({
              content: "❌ Please upload an image when using image type.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const background = {
            type: type as "default" | "url" | "uploaded",
            value:
              type === "url"
                ? value
                : type === "image"
                  ? image?.url
                  : undefined,
          };

          this.config.setLeaderboardBackground(background);

          await interaction.reply({
            content: `✅ Leaderboard background changed to: **${type}**${background.value ? `\n${background.value}` : ""}`,
            flags: MessageFlags.Ephemeral,
          });

          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        } else if (name === "toggleanimation") {
          if (!interaction.memberPermissions?.has("Administrator")) {
            await interaction.reply({
              content: "❌ You must be an administrator to use this command.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          const mode = interaction.options.getString("mode", true) as
            | "static"
            | "animated";
          this.config.setAnimationMode(mode);

          const modeText =
            mode === "static"
              ? "Static Image"
              : "Animated GIF (with glowing avatars)";
          await interaction.reply({
            content: `✅ Leaderboard display mode changed to: **${modeText}**${mode === "animated" ? "\n\n✨ Top 3 players will have glowing avatars based on their rank colors!" : ""}`,
            flags: MessageFlags.Ephemeral,
          });

          this.cachePlayers = this.points.getLeaderboard();
          await this.postOrUpdateLeaderboard();
        }
      } catch (err) {
        this.logger.error("interaction error", err);
      }
    });

    // login
    await this.client.login(process.env.DISCORD_TOKEN);
  }

  async assignTierRoles() {
    try {
      const tiers = this.config.getTierRoles();
      if (tiers.length === 0) return;

      const players = this.points.getLeaderboard();
      const guilds = this.client.guilds.cache;

      for (const player of players) {
        if (!player.discordId) continue;

        let assignedTier: string | null = null;
        let assignedRoleId: string | null = null;

        for (const tier of tiers) {
          if (player.points >= tier.pointsRequired) {
            assignedTier = tier.name;
            assignedRoleId = tier.roleId;
            break;
          }
        }

        player.currentTier = assignedTier || undefined;

        if (assignedRoleId) {
          for (const guild of guilds.values()) {
            try {
              const member = await guild.members.fetch(player.discordId);
              if (member) {
                const rolesToRemove = tiers
                  .filter((t) => t.roleId !== assignedRoleId)
                  .map((t) => t.roleId);

                await member.roles.remove(rolesToRemove);
                await member.roles.add(assignedRoleId);
              }
            } catch (err) {
              this.logger.error(
                `Failed to assign tier role to ${player.discordId}`,
                err,
              );
            }
          }
        }
      }

      this.points.updatePlayers(players);
      this.logger.log("Tier roles assigned successfully");
    } catch (err) {
      this.logger.error("assignTierRoles error", err);
    }
  }

  async registerSlashCommands() {
    try {
      const rest = new REST({ version: "10" }).setToken(
        process.env.DISCORD_TOKEN || "",
      );
      const commands = [
        {
          name: "leaderboard",
          description: "Show the current leaderboard image",
          integration_types: [0, 1],
          contexts: [0, 1, 2],
          options: [
            {
              name: "sort_by",
              description: "Sort leaderboard by category",
              type: 3,
              required: false,
              choices: [
                { name: "Points", value: "points" },
                { name: "K/D Ratio", value: "kd" },
                { name: "Total Kills", value: "kills" },
                { name: "Objective Time", value: "objective_time" },
                { name: "Assists", value: "assists" },
                { name: "MVP Count", value: "mvp" },
              ],
            },
          ],
        },
        {
          name: "setign",
          description: "Link your Discord account to an IGN",
          integration_types: [0, 1],
          contexts: [0, 1, 2],
          options: [
            {
              name: "ign",
              description: "Your in-game name",
              type: 3,
              required: true,
            },
          ],
        },
        {
          name: "addpoints",
          description: "Add points to an IGN",
          options: [
            { name: "ign", description: "Player IGN", type: 3, required: true },
            {
              name: "points",
              description: "Points to add",
              type: 4,
              required: true,
            },
            {
              name: "kills",
              description: "Kills to add",
              type: 4,
              required: false,
            },
            {
              name: "obj_time",
              description: "Objective time in seconds to add",
              type: 4,
              required: false,
            },
            {
              name: "mvp",
              description: "MVP count to add (0 or 1)",
              type: 4,
              required: false,
            },
          ],
        },
        {
          name: "editpoints",
          description: "Set points for an IGN",
          options: [
            { name: "ign", description: "Player IGN", type: 3, required: true },
            {
              name: "points",
              description: "Points to set",
              type: 4,
              required: true,
            },
            {
              name: "kills",
              description: "Kills to set",
              type: 4,
              required: false,
            },
            {
              name: "obj_time",
              description: "Objective time in seconds to set",
              type: 4,
              required: false,
            },
            {
              name: "mvp",
              description: "MVP count to set (0 or 1)",
              type: 4,
              required: false,
            },
          ],
        },
        {
          name: "removepoints",
          description: "Remove a player from the leaderboard",
          options: [
            { name: "ign", description: "Player IGN", type: 3, required: true },
          ],
        },
        {
          name: "profile",
          description: "Show your player profile card",
          integration_types: [0, 1],
          contexts: [0, 1, 2],
          options: [
            {
              name: "player",
              description: "Player IGN (optional, defaults to you)",
              type: 3,
              required: false,
            },
          ],
        },
        {
          name: "recmanual",
          description: "Manually record match scoreboard with player stats",
          options: [
            {
              name: "match_result",
              description: "Match result (e.g., Win 3:1)",
              type: 3,
              required: true,
            },
            // Player 1
            {
              name: "p1_tag",
              description: "Player 1 IGN",
              type: 3,
              required: true,
            },
            {
              name: "p1_stats",
              description:
                "Format: kills,deaths,assists,obj_time_sec (e.g., 10,5,3,45)",
              type: 3,
              required: true,
            },
            // Player 2
            {
              name: "p2_tag",
              description: "Player 2 IGN",
              type: 3,
              required: true,
            },
            {
              name: "p2_stats",
              description: "Format: kills,deaths,assists,obj_time_sec",
              type: 3,
              required: true,
            },
            // Player 3
            {
              name: "p3_tag",
              description: "Player 3 IGN",
              type: 3,
              required: true,
            },
            {
              name: "p3_stats",
              description: "Format: kills,deaths,assists,obj_time_sec",
              type: 3,
              required: true,
            },
            // Player 4
            {
              name: "p4_tag",
              description: "Player 4 IGN",
              type: 3,
              required: true,
            },
            {
              name: "p4_stats",
              description: "Format: kills,deaths,assists,obj_time_sec",
              type: 3,
              required: true,
            },
            // Player 5
            {
              name: "p5_tag",
              description: "Player 5 IGN",
              type: 3,
              required: true,
            },
            {
              name: "p5_stats",
              description: "Format: kills,deaths,assists,obj_time_sec",
              type: 3,
              required: true,
            },
            // Player 6 (optional)
            {
              name: "p6_tag",
              description: "Player 6 IGN (optional)",
              type: 3,
              required: false,
            },
            {
              name: "p6_stats",
              description:
                "Format: kills,deaths,assists,obj_time_sec (optional)",
              type: 3,
              required: false,
            },
          ],
        },
        {
          name: "recordimage",
          description: "Record match from image with player tagging",
          options: [
            {
              name: "image",
              description: "Screenshot of scoreboard",
              type: 11,
              required: true,
            },
            {
              name: "player1",
              description: "Tag 1st place player",
              type: 6,
              required: true,
            },
            {
              name: "player2",
              description: "Tag 2nd place player",
              type: 6,
              required: true,
            },
            {
              name: "player3",
              description: "Tag 3rd place player",
              type: 6,
              required: true,
            },
            {
              name: "player4",
              description: "Tag 4th place player",
              type: 6,
              required: true,
            },
            {
              name: "player5",
              description: "Tag 5th place player",
              type: 6,
              required: true,
            },
          ],
        },
        {
          name: "sendresult",
          description: "Process match image(s) and send to results channel",
          options: [
            {
              name: "image1",
              description: "Screenshot of match scoreboard",
              type: 11,
              required: true,
            },
            {
              name: "title1",
              description: "Title for image 1 (optional)",
              type: 3,
              required: false,
            },
            {
              name: "image2",
              description: "Additional screenshot (optional)",
              type: 11,
              required: false,
            },
            {
              name: "title2",
              description: "Title for image 2 (optional)",
              type: 3,
              required: false,
            },
            {
              name: "image3",
              description: "Additional screenshot (optional)",
              type: 11,
              required: false,
            },
            {
              name: "title3",
              description: "Title for image 3 (optional)",
              type: 3,
              required: false,
            },
            {
              name: "image4",
              description: "Additional screenshot (optional)",
              type: 11,
              required: false,
            },
            {
              name: "title4",
              description: "Title for image 4 (optional)",
              type: 3,
              required: false,
            },
          ],
        },
        {
          name: "blacklist",
          description: "Manage player visibility and blacklist",
          options: [
            { name: "ign", description: "Player IGN", type: 3, required: true },
            {
              name: "action",
              description: "Action to perform",
              type: 3,
              required: true,
              choices: [
                { name: "Add to blacklist", value: "add" },
                { name: "Remove from blacklist", value: "remove" },
                { name: "Hide from leaderboard", value: "hide" },
              ],
            },
          ],
        },
        {
          name: "resetleaderboard",
          description: "Reset leaderboard by category",
          options: [
            {
              name: "category",
              description: "Which leaderboard to reset",
              type: 3,
              required: true,
              choices: [
                { name: "All Data", value: "all" },
                { name: "Points Only", value: "points" },
                { name: "Kills", value: "kills" },
                { name: "K/D", value: "kd" },
                { name: "Objective Time", value: "objective_time" },
                { name: "MVP Count", value: "mvp" },
              ],
            },
          ],
        },
        {
          name: "editgame",
          description: "Edit a specific game record by ID",
          options: [
            {
              name: "game_id",
              description: "Game record ID",
              type: 3,
              required: true,
            },
            { name: "ign", description: "Player IGN", type: 3, required: true },
            {
              name: "kills",
              description: "New kills value",
              type: 4,
              required: false,
            },
            {
              name: "deaths",
              description: "New deaths value",
              type: 4,
              required: false,
            },
            {
              name: "assists",
              description: "New assists value",
              type: 4,
              required: false,
            },
            {
              name: "obj_time",
              description: "New objective time in seconds",
              type: 4,
              required: false,
            },
            {
              name: "mvp",
              description: "MVP status (0 or 1)",
              type: 4,
              required: false,
            },
          ],
        },
        {
          name: "autorecord",
          description: "Enable or disable automatic match recording",
          options: [
            {
              name: "action",
              description: "Enable or disable automatic recording",
              type: 3,
              required: true,
              choices: [
                { name: "Enable automatic recording", value: "enable" },
                { name: "Disable automatic recording", value: "disable" },
              ],
            },
          ],
        },
        {
          name: "mergeduplicates",
          description:
            "Merge duplicate player records (combines points and history)",
        },
        {
          name: "clearleaderboard",
          description: "Clear all players from the leaderboard (Admin only)",
          default_member_permissions: "0",
        },
        {
          name: "setlogchannel",
          description: "Set the log channel for match records (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "channel",
              description: "The log channel",
              type: 7,
              required: true,
            },
          ],
        },
        {
          name: "setleaderboard",
          description:
            "Set the leaderboard channel for automatic match detection (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "channel",
              description: "The leaderboard channel",
              type: 7,
              required: true,
            },
          ],
        },
        {
          name: "setmanagerrole",
          description:
            "Set the manager role for command permissions (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "role",
              description: "The manager role",
              type: 8,
              required: true,
            },
          ],
        },
        {
          name: "setresultschannels",
          description:
            "Set multiple results channels for automatic match detection (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "channel1",
              description: "First results channel",
              type: 7,
              required: true,
            },
            {
              name: "channel2",
              description: "Second results channel (optional)",
              type: 7,
              required: false,
            },
            {
              name: "channel3",
              description: "Third results channel (optional)",
              type: 7,
              required: false,
            },
            {
              name: "channel4",
              description: "Fourth results channel (optional)",
              type: 7,
              required: false,
            },
            {
              name: "channel5",
              description: "Fifth results channel (optional)",
              type: 7,
              required: false,
            },
          ],
        },
        {
          name: "settierroles",
          description: "Configure tier roles and point thresholds (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "role1",
              description: "Tier role (e.g., @Tier S)",
              type: 8,
              required: true,
            },
            {
              name: "points1",
              description: "Points required for tier 1",
              type: 4,
              required: true,
            },
            {
              name: "role2",
              description: "Tier role (optional)",
              type: 8,
              required: false,
            },
            {
              name: "points2",
              description: "Points required for tier 2",
              type: 4,
              required: false,
            },
            {
              name: "role3",
              description: "Tier role (optional)",
              type: 8,
              required: false,
            },
            {
              name: "points3",
              description: "Points required for tier 3",
              type: 4,
              required: false,
            },
            {
              name: "role4",
              description: "Tier role (optional)",
              type: 8,
              required: false,
            },
            {
              name: "points4",
              description: "Points required for tier 4",
              type: 4,
              required: false,
            },
            {
              name: "role5",
              description: "Tier role (optional)",
              type: 8,
              required: false,
            },
            {
              name: "points5",
              description: "Points required for tier 5",
              type: 4,
              required: false,
            },
          ],
        },
        {
          name: "switchocr",
          description: "Switch between OCR providers (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "provider",
              description: "OCR provider to use",
              type: 3,
              required: true,
              choices: [
                { name: "Tesseract (Local)", value: "tesseract" },
                { name: "Google Cloud Vision", value: "google" },
              ],
            },
          ],
        },
        {
          name: "switchai",
          description: "Switch between AI providers for points calculation (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "provider",
              description: "AI provider to use",
              type: 3,
              required: true,
              choices: [
                { name: "Google AI (Gemini)", value: "google" },
                { name: "Groq (Llama)", value: "groq" },
              ],
            },
          ],
        },
        {
          name: "changebackground",
          description: "Change the leaderboard background (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "type",
              description: "Background type",
              type: 3,
              required: true,
              choices: [
                { name: "Default", value: "default" },
                { name: "URL", value: "url" },
                { name: "Upload Image", value: "image" },
              ],
            },
            {
              name: "value",
              description: "Image URL or upload (required for URL/image types)",
              type: 3,
              required: false,
            },
            {
              name: "image",
              description: "Upload background image",
              type: 11,
              required: false,
            },
          ],
        },
        {
          name: "toggleanimation",
          description:
            "Toggle between static images and animated leaderboard (Admin only)",
          default_member_permissions: "0",
          options: [
            {
              name: "mode",
              description: "Display mode",
              type: 3,
              required: true,
              choices: [
                { name: "Static Image", value: "static" },
                {
                  name: "Animated GIF (with glowing avatars)",
                  value: "animated",
                },
              ],
            },
          ],
        },
      ];
      await rest.put(
        Routes.applicationCommands(process.env.BOT_CLIENT_ID || ""),
        { body: commands },
      );
      this.logger.log("Slash commands registered");
    } catch (err) {
      this.logger.error("Failed register commands", err);
    }
  }

  // Helper method to resolve player display name from IGN or Discord ID
  private async resolvePlayerName(playerName: string): Promise<string> {
    if (!playerName) return "Unknown";

    // Check if playerName is a Discord mention or ID
    const mentionMatch = playerName.match(/^<@!?(\d+)>$/);
    const isDiscordId = /^\d{17,19}$/.test(playerName);

    if (mentionMatch || isDiscordId) {
      const userId = mentionMatch ? mentionMatch[1] : playerName;
      try {
        const user = await this.client.users.fetch(userId);
        return user.displayName || user.username;
      } catch (err) {
        return "Unknown";
      }
    }

    return playerName;
  }

  // Helper method to create match results text lines
  private async createMatchResultsLines(
    players: any[],
    applied: any[],
  ): Promise<string> {
    const lines = [];

    for (let i = 0; i < Math.min(players.length, 5); i++) {
      const p = players[i];
      const a = applied[i];
      const pts = a && a.pts !== undefined ? a.pts : 0;
      
      const displayName = await this.resolvePlayerName(p.player_name);

      // Format stats and points based on whether points are 0 or not
      let line;
      if (pts === 0) {
        // No backticks for 0 points
        line = `${i + 1}. **${displayName}** — K:${p.kills || 0} D:${p.deaths || 0} A:${p.assists || 0} Obj:${p.obj_time || "00:00"} — 0 pts`;
      } else {
        // Use backticks for non-zero points
        const ptsSign = pts > 0 ? "+" : "";
        line = `${i + 1}. **${displayName}** — \`K:${p.kills || 0}\` \`D:${p.deaths || 0}\` \`A:${p.assists || 0}\` \`Obj:${p.obj_time || "00:00"}\` — \`${ptsSign}${pts} pts\``;
      }

      lines.push(line);
    }

    return lines.join("\n");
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
          { name: "Image URL", value: imageUrl, inline: false },
        )
        .setColor(0x8943f9)
        .setTimestamp();

      await (ch as any).send({ embeds: [embed] });
    } catch (err) {
      this.logger.error("logInvalid send fail", err);
    }
  }

  async logMatchWithTagging(
    msg: Message,
    imageUrl: string,
    players: any[],
    applied: any[],
  ) {
    this.logs.info("Match recorded (pending tagging)");
    this.logs.logTable(
      players.map((p) => ({
        Name: p.player_name,
        Kills: p.kills,
        Deaths: p.deaths,
        Assists: p.assists,
        "Obj Time": p.obj_time,
        MVP: p.mvp ? "Yes" : "",
      })),
    );
    try {
      if (!this.logChannelId) return;
      const ch = await this.client.channels.fetch(this.logChannelId);
      if (!ch || !("send" in ch)) return;

      // Generate unique match ID
      const matchId = Date.now().toString();

      // Store pending match data
      this.pendingMatches.set(matchId, {
        players,
        applied,
        messageUrl: msg.url,
        imageUrl,
        tags: new Map(),
      });

      const matchLines = await this.createMatchResultsLines(players, applied);

      const gameIdsText = applied
        .map((a, i) => `**${i + 1}.** ${a.ign}: \`${a.gameId || "pending"}\``)
        .join("\n");

      const embed = new EmbedBuilder()
        .setTitle("✅ Match Recorded")
        .setDescription(
          `Source: ${msg.url}\n\n**Click buttons below to tag players (1-5):**\n\n${matchLines}`,
        )
        .addFields({
          name: "Game IDs (for /editgame)",
          value: gameIdsText,
          inline: false,
        })
        .setImage(imageUrl)
        .setColor(0x8943f9)
        .setTimestamp();

      // Create 5 gray buttons with number emojis
      const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = await import(
        "discord.js"
      );
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`tag_1_${matchId}`)
          .setLabel("1️⃣ 1st")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`tag_2_${matchId}`)
          .setLabel("2️⃣ 2nd")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`tag_3_${matchId}`)
          .setLabel("3️⃣ 3rd")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`tag_4_${matchId}`)
          .setLabel("4️⃣ 4th")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`tag_5_${matchId}`)
          .setLabel("5️⃣ 5th")
          .setStyle(ButtonStyle.Secondary),
      );

      await (ch as any).send({ embeds: [embed], components: [row] });
    } catch (err) {
      this.logger.error("logMatchWithTagging send fail", err);
    }
  }

  async applyTaggedPoints(matchId: string) {
    const pendingMatch = this.pendingMatches.get(matchId);
    if (!pendingMatch) return;

    try {
      // Apply points to tagged players
      const finalApplied = [];
      for (let rank = 1; rank <= 5; rank++) {
        const taggedIgn = pendingMatch.tags.get(rank);
        if (!taggedIgn) continue;

        const pointsData = pendingMatch.applied[rank - 1];
        if (!pointsData) continue;

        // Find the player data and mark 1st place as MVP
        const playerData = pendingMatch.players.find(
          (p) => p.player_name === pointsData.ign,
        );
        if (playerData && rank === 1) {
          playerData.mvp = true;
        }

        const result = this.points.addPointsByIGN(taggedIgn, pointsData.pts, {
          source: "auto_tagged",
          raw: pendingMatch.players,
          originalIgn: pointsData.ign,
          rank,
        });
        finalApplied.push({
          ign: taggedIgn,
          pts: pointsData.pts,
          total: result.record.points,
          rank,
          gameId: result.gameId,
        });
      }

      // Log completion
      if (this.logChannelId) {
        const ch = await this.client.channels.fetch(this.logChannelId);
        if (ch && "send" in ch) {
          const embed = new EmbedBuilder()
            .setTitle("🎉 Points Applied!")
            .setDescription(`All players tagged for match.`)
            .addFields(
              {
                name: "Points Applied",
                value: finalApplied
                  .map(
                    (a) =>
                      `**Rank ${a.rank}:** ${a.ign} — ${a.pts > 0 ? "+" : ""}${a.pts} pts (Total: ${a.total})`,
                  )
                  .join("\n"),
              },
              {
                name: "Game IDs (for /editgame)",
                value: finalApplied
                  .map((a) => `${a.ign}: \`${a.gameId}\``)
                  .join("\n"),
              },
            )
            .setColor(0x00ff00)
            .setTimestamp();
          await (ch as any).send({ embeds: [embed] });
        }
      }

      // Remove from pending
      this.pendingMatches.delete(matchId);

      // Update leaderboard
      this.cachePlayers = this.points.getLeaderboard();
      await this.postOrUpdateLeaderboard();
    } catch (err) {
      this.logger.error("applyTaggedPoints error", err);
    }
  }

  async logMatch(
    msg: Message,
    imageUrl: string,
    players: any[],
    applied: any[],
  ) {
    this.logs.success("Match recorded");
    this.logs.logTable(
      players.map((p) => ({
        Name: p.player_name,
        Kills: p.kills,
        Deaths: p.deaths,
        Assists: p.assists,
        "Obj Time": p.obj_time,
        MVP: p.mvp ? "⭐" : "",
      })),
    );
    try {
      if (!this.logChannelId) return;
      const ch = await this.client.channels.fetch(this.logChannelId);
      if (!ch || !("send" in ch)) return;
      const embed = new EmbedBuilder()
        .setTitle("Match recorded")
        .setDescription(`Source message: ${msg.url}`)
        .addFields(
          {
            name: "Players",
            value: players
              .map(
                (p) =>
                  `${p.player_name} — K:${p.kills} D:${p.deaths} A:${p.assists}`,
              )
              .join("\n"),
            inline: false,
          },
          {
            name: "Points applied",
            value: applied
              .map((a) => `${a.ign}: ${a.pts} -> total ${a.total}`)
              .join("\n"),
            inline: false,
          },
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
      const botMsg = msgs.find(
        (m: Message) => m.author?.id === this.client.user?.id,
      );
      if (botMsg) {
        this.leaderboardMessageId = botMsg.id;
      } else {
        const placeholder = await (ch as any).send(
          "Initializing leaderboard...",
        );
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
      const totalPages = Math.max(1, Math.ceil(this.cachePlayers.length / 5));
      this.currentPage = Math.min(this.currentPage, totalPages);
      // Use cached tier roles if available and not expired
      let tierRoles;
      if (
        this.tierRolesCache &&
        Date.now() - this.tierRolesCache.timestamp < this.TIER_CACHE_DURATION
      ) {
        tierRoles = this.tierRolesCache.roles;
      } else {
        tierRoles = this.config.getTierRoles();
        this.tierRolesCache = { roles: tierRoles, timestamp: Date.now() };
      }

      // Assign tier roles before rendering to ensure currentTier is set
      if (tierRoles && tierRoles.length > 0) {
        await this.assignTierRoles();
        this.cachePlayers = this.points.getLeaderboard();
      }

      // Check animation mode and render accordingly
      const animationMode = this.config.getAnimationMode();
      const buffer =
        animationMode === "animated"
          ? await this.renderer.renderAnimatedLeaderboard(
              this.cachePlayers,
              this.currentPage,
              this.client,
              this.currentSortBy,
              tierRoles,
            )
          : await this.renderer.renderLeaderboardImage(
              this.cachePlayers,
              this.currentPage,
              this.client,
              this.currentSortBy,
              tierRoles,
            );

      const fileName =
        animationMode === "animated" ? "leaderboard.gif" : "leaderboard.png";
      const attachment = new AttachmentBuilder(buffer, {
        name: fileName,
      });

      // Format sort display name
      const sortDisplayNames: { [key: string]: string } = {
        points: "Points",
        kd: "K/D",
        kills: "Kills",
        objective_time: "Obj Time",
        mvp: "MVP",
        tier: "Tier",
      };
      const sortDisplay = sortDisplayNames[this.currentSortBy] || "Points";

      const embed = new EmbedBuilder()
        .setTitle(`🏆 Leaderboard (${sortDisplay})`)
        .setColor(0x8943f9)
        .setImage(`attachment://${fileName}`)
        .setFooter({ text: `Page ${this.currentPage} / ${totalPages}` });

      // Pagination buttons
      const paginationRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("prev_page")
          .setLabel("◀")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(this.currentPage <= 1),
        new ButtonBuilder()
          .setCustomId("next_page")
          .setLabel("▶")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(this.currentPage >= totalPages),
      );

      // Sorting dropdown menu
      const { StringSelectMenuBuilder } = await import("discord.js");
      const sortMenu = new StringSelectMenuBuilder()
        .setCustomId("leaderboard_sort")
        .setPlaceholder(`Sort by: ${sortDisplay}`)
        .addOptions([
          {
            label: "Points",
            description: "Sort by total points",
            value: "points",
            emoji: "🏆",
            default: this.currentSortBy === "points",
          },
          {
            label: "K/D Ratio",
            description: "Sort by Kill/Death ratio",
            value: "kd",
            emoji: "⚔️",
            default: this.currentSortBy === "kd",
          },
          {
            label: "Kills",
            description: "Sort by total kills",
            value: "kills",
            emoji: "💀",
            default: this.currentSortBy === "kills",
          },
          {
            label: "Obj Time",
            description: "Sort by objective time",
            value: "objective_time",
            emoji: "⏱️",
            default: this.currentSortBy === "objective_time",
          },
          {
            label: "MVP",
            description: "Sort by MVP count",
            value: "mvp",
            emoji: "⭐",
            default: this.currentSortBy === "mvp",
          },
          {
            label: "Tier",
            description: "Sort by tier ranking",
            value: "tier",
            emoji: "🎖️",
            default: this.currentSortBy === "tier",
          },
        ]);

      const sortRow = new ActionRowBuilder<typeof sortMenu>().addComponents(
        sortMenu,
      );

      if (this.leaderboardMessageId) {
        const msg = await (ch as any).messages.fetch(this.leaderboardMessageId);
        if (msg) {
          await msg.edit({
            embeds: [embed],
            files: [attachment],
            components: [paginationRow, sortRow],
          });
          await this.updateBotStatus();
          return;
        }
      }
      const sent = await (ch as any).send({
        embeds: [embed],
        files: [attachment],
        components: [paginationRow, sortRow],
      });
      this.leaderboardMessageId = sent.id;
      await this.updateBotStatus();
    } catch (err) {
      this.logger.error("postOrUpdateLeaderboard error", err);
    }
  }

  async getCachedUsername(
    userId: string,
    fallbackName: string,
  ): Promise<string> {
    const now = Date.now();
    const cached = this.usernameCache.get(userId);

    // Return cached name if still valid
    if (cached && now - cached.timestamp < this.CACHE_DURATION) {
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
          activities: [
            {
              name: "No players yet",
              type: 1,
              url: "https://twitch.tv/discord",
            },
          ],
          status: "online",
        });
        return;
      }

      // Format top 3 players for status with cached Discord nicknames
      const playerNames = await Promise.all(
        top3.map(async (p) => {
          let displayName = p.ign || "Unknown";
          let userId = p.discordId;

          // Extract user ID from mention if needed
          if (!userId && p.ign && p.ign.match(/^<@!?(\d+)>$/)) {
            const match = p.ign.match(/^<@!?(\d+)>$/);
            if (match) userId = match[1];
          }

          // Use cached username to avoid rate limiting
          if (
            userId &&
            (!p.ign || p.ign === userId || p.ign.match(/^<@!?\d+>$/))
          ) {
            displayName = await this.getCachedUsername(userId, displayName);
          }

          return displayName;
        }),
      );

      const statusText = playerNames
        .map((name, i) => {
          const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : "🥉";
          const pts = top3[i].points || 0;
          return `${medal} ${name}: ${pts}`;
        })
        .join(" | ");

      this.client.user?.setPresence({
        activities: [
          {
            name: statusText,
            type: 1,
            url: "https://twitch.tv/discord",
          },
        ],
        status: "online",
      });

      this.logger.log(`Bot status updated: ${statusText}`);
    } catch (err) {
      this.logger.error("updateBotStatus error", err);
    }
  }
}
