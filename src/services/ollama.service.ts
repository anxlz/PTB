import { Injectable, Logger } from "@nestjs/common";
import { Ollama } from "ollama";

@Injectable()
export class OllamaService {
  private logger = new Logger(OllamaService.name);
  private ollama: Ollama;
  private model: string = "qwen2.5:7b";

  constructor() {
    this.ollama = new Ollama({
      host: process.env.OLLAMA_HOST || "http://localhost:11434",
    });
  }

  private async callChat(systemInstruction: string, userPrompt: string): Promise<string | null> {
    try {
      const response = await this.ollama.chat({
        model: this.model,
        messages: [
          { role: "system", content: systemInstruction },
          { role: "user", content: userPrompt }
        ],
        options: {
          temperature: 0.2,
          num_predict: 1200,
        },
        format: "json",
      });

      return response.message.content || null;
    } catch (err) {
      this.logger.error("Ollama request failed", err);
      return null;
    }
  }

  async extractScoreboard(ocrText: string): Promise<any[] | null> {
    const prompt = `You are analyzing an in-game scoreboard image. Extract each player entry as JSON with the fields:
- player_name
- kills (integer)
- negative/positive (0,1)
- deaths (integer)
- assists (integer)
- rating (float, optional)
- obj_time (objective time in mm:ss, optional)

Return output as a single JSON array exactly, nothing else. If a value is missing, set it to null.

Example:
[
  {"player_name":"Alpha","kills":15,"deaths":7,"assists":3,"rating":1.25,"obj_time":"01:32"},
  {"player_name":"Bravo","kills":10,"deaths":10,"assists":5,"rating":0.95,"obj_time":"00:45"}
]`;

    const content = await this.callChat(
      "You are a precise JSON-only extractor.",
      `${prompt}\n\nRaw OCR text:\n${ocrText}`
    );
    
    if (!content) return null;
    
    try {
      const parsed = JSON.parse(content.trim());
      if (!Array.isArray(parsed)) return null;
      return parsed;
    } catch (err) {
      this.logger.error("Failed parse scoreboard JSON from Ollama", err);
      return null;
    }
  }

  async decidePointsForPlayers(playersJson: any[]): Promise<Array<{ player_name: string; points: number }> | null> {
    const prompt = `You are analyzing an in-game scoreboard. Given player stats, decide a points reward for each player between -15 (worst) and +15 (best).

Consider:
- kills (integer)
- deaths (integer) 
- assists (integer)
- negative/positive (0 if positive K/D, 1 if negative K/D - kills less than deaths)
- obj_time (objective time in mm:ss, optional)
- rating (float, optional)

Return an exact JSON array of objects: [{"player_name":"", "points": <int>} ...] with same order.

Players:
${JSON.stringify(playersJson, null, 2)}`;

    const content = await this.callChat(
      "You output valid JSON, no extra text.",
      prompt
    );
    
    if (!content) return null;
    
    try {
      const parsed = JSON.parse(content.trim());
      return parsed;
    } catch (err) {
      this.logger.error("Failed parse points JSON", err);
      return null;
    }
  }
}
