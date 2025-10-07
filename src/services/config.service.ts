import { Injectable, Logger } from "@nestjs/common";
import fs from "fs";
import path from "path";

interface BotConfig {
  logChannelId?: string;
  resultsChannelId?: string;
  resultsChannelIds?: string[];
  managerRoleId?: string;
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
}
