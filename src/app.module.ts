import { Module } from "@nestjs/common";
import { DiscordService } from "./services/discord.service";
import { TesseractService } from "./services/tesseract.service";
import { GeminiService } from "./services/gemini.service";
import { GrokService } from "./services/grok.service";
import { PointsService } from "./services/points.service";
import { RenderService } from "./services/render.service";
import { LogsService } from "./services/logs.service";
import { LeaderboardUpdater } from "./tasks/leaderboard-updater.task";

@Module({
  providers: [
    DiscordService,
    TesseractService,
    GeminiService,
    GrokService,
    PointsService,
    RenderService,
    LogsService,
    LeaderboardUpdater,
  ],
})
export class AppModule {}
