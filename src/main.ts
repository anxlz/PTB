import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Health endpoint for UptimeRobot to keep the bot alive 24/7
  app.getHttpAdapter().get('/health', (req, res) => {
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      message: 'Discord bot is running'
    });
  });

  const port = process.env.PORT || 3000;
  await app.listen(port, '0.0.0.0');
  
  const domain = process.env.REPL_SLUG && process.env.REPL_OWNER 
    ? `https://${process.env.REPL_SLUG}.${process.env.REPL_OWNER}.repl.co`
    : `http://localhost:${port}`;
  
  console.log(`🚀 HTTP server started on port ${port}`);
  console.log(`📡 Health endpoint: ${domain}/health`);
  console.log(`🤖 Discord bot is running...`);
  console.log(`\n💡 To keep this bot alive 24/7, add this URL to UptimeRobot:`);
  console.log(`   ${domain}/health`);
}
bootstrap();
