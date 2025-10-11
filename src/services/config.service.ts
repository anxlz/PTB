import { Injectable, Logger } from "@nestjs/common";
import fs from "fs";
import path from "path";

interface BotConfig {
  logChannelId?: string;
  resultsChannelId?: string;
  resultsChannelIds?: string[];
  managerRoleId?: string;
  tierRoles?: Array<{
    name: string;
    roleId: string;
    pointsRequired: number;
  }>;
  ocrProvider?: 'tesseract' | 'google';
  aiProvider?: 'google' | 'groq';
  leaderboardBackground?: {
    type: 'default' | 'url' | 'uploaded';
    value?: string;
  };
  animationMode?: 'static' | 'animated';
}

@Injectable()
export class ConfigService {
  private logger = new Logger(ConfigService.name);
  private configFile = path.join(__dirname, "..", "database", "config.json");

  constructor() {
    this.ensureConfig();
  }

  private ensureConfig() {
    const dir = path.dirname(this.configFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(this.configFile)) {
      this.write({});
    }
  }

  private read(): BotConfig {
    try {
      return JSON.parse(fs.readFileSync(this.configFile, "utf-8"));
    } catch (err) {
      this.logger.error("Failed to read config", err);
      return {};
    }
  }

  private write(config: BotConfig) {
    fs.writeFileSync(this.configFile, JSON.stringify(config, null, 2), "utf-8");
  }

  getLogChannelId(): string | undefined {
    return this.read().logChannelId || process.env.LOG_CHANNEL_ID;
  }

  getResultsChannelId(): string | undefined {
    return this.read().resultsChannelId || process.env.RESULTS_CHANNEL_ID;
  }

  getResultsChannelIds(): string[] {
    const config = this.read();
    if (config.resultsChannelIds && config.resultsChannelIds.length > 0) {
      return config.resultsChannelIds;
    }
    const singleChannel = this.getResultsChannelId();
    return singleChannel ? [singleChannel] : [];
  }

  getManagerRoleId(): string | undefined {
    return this.read().managerRoleId;
  }

  setLogChannelId(channelId: string) {
    const config = this.read();
    config.logChannelId = channelId;
    this.write(config);
    this.logger.log(`Log channel ID updated: ${channelId}`);
  }

  setResultsChannelId(channelId: string) {
    const config = this.read();
    config.resultsChannelId = channelId;
    this.write(config);
    this.logger.log(`Results channel ID updated: ${channelId}`);
  }

  setResultsChannelIds(channelIds: string[]) {
    const config = this.read();
    config.resultsChannelIds = channelIds;
    this.write(config);
    this.logger.log(`Results channel IDs updated: ${channelIds.join(', ')}`);
  }

  setManagerRoleId(roleId: string) {
    const config = this.read();
    config.managerRoleId = roleId;
    this.write(config);
    this.logger.log(`Manager role ID updated: ${roleId}`);
  }

  getTierRoles(): Array<{ name: string; roleId: string; pointsRequired: number }> {
    return this.read().tierRoles || [];
  }

  setTierRoles(tiers: Array<{ name: string; roleId: string; pointsRequired: number }>) {
    const config = this.read();
    config.tierRoles = tiers.sort((a, b) => b.pointsRequired - a.pointsRequired);
    this.write(config);
    this.logger.log(`Tier roles updated: ${tiers.length} tiers configured`);
  }

  getOCRProvider(): 'tesseract' | 'google' {
    return this.read().ocrProvider || 'tesseract';
  }

  setOCRProvider(provider: 'tesseract' | 'google') {
    const config = this.read();
    config.ocrProvider = provider;
    this.write(config);
    this.logger.log(`OCR provider updated: ${provider}`);
  }

  getLeaderboardBackground(): { type: 'default' | 'url' | 'uploaded'; value?: string } {
    return this.read().leaderboardBackground || { type: 'default' };
  }

  setLeaderboardBackground(background: { type: 'default' | 'url' | 'uploaded'; value?: string }) {
    const config = this.read();
    config.leaderboardBackground = background;
    this.write(config);
    this.logger.log(`Leaderboard background updated: ${background.type}`);
  }

  getAnimationMode(): 'static' | 'animated' {
    return this.read().animationMode || 'static';
  }

  setAnimationMode(mode: 'static' | 'animated') {
    const config = this.read();
    config.animationMode = mode;
    this.write(config);
    this.logger.log(`Animation mode updated: ${mode}`);
  }

  getAIProvider(): 'google' | 'groq' {
    return this.read().aiProvider || 'google';
  }

  setAIProvider(provider: 'google' | 'groq') {
    const config = this.read();
    config.aiProvider = provider;
    this.write(config);
    this.logger.log(`AI provider updated: ${provider}`);
  }
}
