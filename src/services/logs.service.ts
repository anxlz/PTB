import { Injectable } from "@nestjs/common";

@Injectable()
export class LogsService {
  // for now, just console.log — DiscordService will forward to channel
  log(...args: any[]) {
    console.log(...args);
  }
}
