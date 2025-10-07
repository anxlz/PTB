import { Injectable, Logger } from "@nestjs/common";
import OpenAI from "openai";
import fetch from "node-fetch";

@Injectable()
export class GrokService {
  private logger = new Logger(GrokService.name);
  private client: OpenAI;

  constructor() {
    this.client = new OpenAI({
      baseURL: "https://api.x.ai/v1",
      apiKey: process.env.XAI_API_KEY || ""
    });
  }

  async analyzeScoreboardImage(imageUrl: string): Promise<any[] | null> {
    try {
      this.logger.log(`Analyzing scoreboard image with Grok: ${imageUrl}`);
      
      // Fetch image and convert to base64
      const response = await fetch(imageUrl);
      const buffer = await response.buffer();
      const base64Image = buffer.toString('base64');
      const mimeType = response.headers.get('content-type') || 'image/jpeg';
      
      const prompt = `Analyze this CODM (Call of Duty Mobile) scoreboard image and extract player data.

Return a JSON array with exactly 5 players (top 5 from the scoreboard), ordered by their ranking from 1st to 5th place.

For each player, extract:
- player_name (string): The player's in-game name
- kills (integer): Number of kills
- deaths (integer): Number of deaths
- assists (integer): Number of assists
- obj_time (string): Objective time in "mm:ss" format, or null if not shown
- negative (integer): 0 if kills >= deaths, 1 if kills < deaths

Return ONLY a valid JSON array, nothing else:
[
  {"player_name":"PlayerName","kills":15,"deaths":7,"assists":3,"obj_time":"01:32","negative":0},
  ...
]`;

      const visionResponse = await this.client.chat.completions.create({
        model: "grok-2-vision-1212",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: prompt
              },
              {
                type: "image_url",
                image_url: {
                  url: `data:${mimeType};base64,${base64Image}`
                }
              }
            ],
          },
        ],
        max_tokens: 1500,
        temperature: 0.1,
      });

      const content = visionResponse.choices[0]?.message?.content;
      if (!content) {
        this.logger.error("Grok returned empty response");
        return null;
      }

      this.logger.log(`Grok response: ${content}`);

      // Parse JSON from response
      try {
        // Try to extract JSON array from response
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
          this.logger.error("Could not find JSON array in Grok response");
          return null;
        }

        const parsed = JSON.parse(jsonMatch[0]);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          this.logger.error("Grok did not return a valid array");
          return null;
        }

        // Validate and normalize data
        for (const player of parsed) {
          // Calculate negative flag if not present
          if (player.negative === undefined) {
            player.negative = (player.kills < player.deaths) ? 1 : 0;
          }
          // Convert obj_time string to seconds if needed
          if (typeof player.obj_time === 'string' && player.obj_time.includes(':')) {
            const [min, sec] = player.obj_time.split(':').map(Number);
            player.obj_time = (min * 60) + sec;
          }
        }

        this.logger.log(`Successfully extracted ${parsed.length} players from scoreboard`);
        return parsed;
      } catch (parseErr) {
        this.logger.error("Failed to parse JSON from Grok response", parseErr);
        return null;
      }
    } catch (err) {
      this.logger.error("Grok API request failed", err);
      return null;
    }
  }
}
