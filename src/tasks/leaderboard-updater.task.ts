import { Injectable, Logger } from "@nestjs/common";
import { DiscordService } from "../services/discord.service";

@Injectable()
export class LeaderboardUpdater {
  private logger = new Logger(LeaderboardUpdater.name);
  intervalSeconds = Number(process.env.UPDATE_INTERVAL_SECONDS || 60);

  constructor(private discord: DiscordService) {
    // start polling once DI boots up
    setTimeout(() => this.start(), 3000);
  }

  start() {
    this.logger.log("LeaderboardUpdater started, interval sec=" + this.intervalSeconds);
    // initial update
    this.tick();
    setInterval(() => this.tick(), this.intervalSeconds * 1000);
  }

  async tick() {
    try {
      // refresh cache and post
      this.discord.cachePlayers = this.discord.points.getLeaderboard();
      await this.discord.postOrUpdateLeaderboard();
    } catch (err) {
      this.logger.error("Updater tick error", err);
    }
  }
}
