import { Module } from "@nestjs/common";
import { DiscordService } from "./services/discord.service";
import { GoogleVisionService } from "./services/google-vision.service";
import { OllamaService } from "./services/ollama.service";
import { PointsService } from "./services/points.service";
import { RenderService } from "./services/render.service";
import { LogsService } from "./services/logs.service";
import { LeaderboardUpdater } from "./tasks/leaderboard-updater.task";

@Module({
  providers: [
    DiscordService,
    GoogleVisionService,
    OllamaService,
    PointsService,
    RenderService,
    LogsService,
    LeaderboardUpdater,
  ],
})
export class AppModule {}
