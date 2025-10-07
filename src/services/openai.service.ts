import { Injectable, Logger } from "@nestjs/common";
import fetch from "node-fetch";
import { OPENAI_API_URL, OPENAI_MODEL } from "../config/openai.config";

@Injectable()
export class OpenAIService {
  private logger = new Logger(OpenAIService.name);
  private key = process.env.OPENAI_API_KEY || "";

  private async callChat(messages: Array<{ role: string; content: string }>) {
    const body = {
      model: OPENAI_MODEL,
      messages,
      temperature: 0.2,
      max_tokens: 1200,
    };

    try {
      const res = await fetch(OPENAI_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.key}`,
        },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        this.logger.error("OpenAI error", json);
        return null;
      }
      const content =
        json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? "";
      return content;
    } catch (err) {
      this.logger.error("OpenAI request failed", err);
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
]
`;

    const content = await this.callChat([
      { role: "system", content: "You are a precise JSON-only extractor." },
      { role: "user", content: `${prompt}\n\nRaw OCR text:\n${ocrText}` },
    ]);
    if (!content) return null;
    try {
      const parsed = JSON.parse(content.trim());
      if (!Array.isArray(parsed)) return null;
      return parsed;
    } catch (err) {
      this.logger.error("Failed parse scoreboard JSON from OpenAI", err);
      return null;
    }
  }

  async decidePointsForPlayers(playersJson: any[]): Promise<Array<{ player_name: string; points: number }>|null> {
    // instruct model to give integer points between -15..15 per player
    const prompt = `You are given an array of 5 players with their match stats. Decide a points reward for each player between -15 (worst) and +15 (best). Return an exact JSON array of objects: [{"player_name":"", "points": <int>} ...] with same order.

Players:
${JSON.stringify(playersJson, null, 2)}
`;
    const content = await this.callChat([
      { role: "system", content: "You output valid JSON, no extra text." },
      { role: "user", content: prompt },
    ]);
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
