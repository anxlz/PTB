import { Injectable, Logger } from "@nestjs/common";
import { GoogleGenAI } from "@google/genai";

@Injectable()
export class GeminiService {
  private logger = new Logger(GeminiService.name);
  private ai: GoogleGenAI;

  constructor() {
    this.ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });
  }

  private async callChat(systemInstruction: string, userPrompt: string): Promise<string | null> {
    try {
      const response = await this.ai.models.generateContent({
        model: "gemini-2.5-flash",
        config: {
          systemInstruction: systemInstruction,
          temperature: 0.2,
          maxOutputTokens: 1200,
        },
        contents: userPrompt,
      });

      // Handle response - try .text first, then navigate through candidates
      if (response.text) {
        return response.text;
      }
      
      if (response.candidates && response.candidates.length > 0) {
        const candidate = response.candidates[0];
        if (candidate.content && candidate.content.parts && candidate.content.parts.length > 0) {
          return candidate.content.parts[0].text || null;
        }
      }
      
      return null;
    } catch (err) {
      this.logger.error("Gemini request failed", err);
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
      this.logger.error("Failed parse scoreboard JSON from Gemini", err);
      return null;
    }
  }


  async decidePointsForPlayers(playersJson: any[]): Promise<Array<{ player_name: string; points: number }> | null> {
    const prompt = `You are analyzing a CODM (Call of Duty Mobile) scoreboard. Given player stats, decide a points reward for each player between -15 (worst) and +15 (best).

SCORING LOGIC (in order of importance):
1. FRAG NUMBER/RANK: Position in scoreboard (1st = highest points, 5th = lowest)
2. KILLS vs DEATHS: Whether kills are greater than deaths
3. K/D/A RATIO: (Kills + Assists) / Deaths ratio
4. OBJECTIVE TIME: Time spent on objective (higher is better)

Consider these fields:
- player_name (string)
- kills (integer)
- deaths (integer) 
- assists (integer)
- negative (0 if kills >= deaths, 1 if kills < deaths)
- obj_time (objective time in seconds or mm:ss format, optional)

POINT DISTRIBUTION:
- 1st player: +10 to +15 points (best performer)
- 2nd player: +5 to +10 points
- 3rd player: 0 to +5 points
- 4th player: -5 to 0 points
- 5th player: -10 to -5 points (worst performer)

Adjust within these ranges based on K/D ratio and objective time.

Return an exact JSON array of objects: [{"player_name":"", "points": <int>} ...] with same order as input.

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
