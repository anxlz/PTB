import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  // we purposely do not start an HTTP server; the DiscordService logs in and runs
  console.log("App bootstrap complete.");
}
bootstrap();
