import { Injectable, Logger } from "@nestjs/common";
import { GoogleGenAI } from "@google/genai";

@Injectable()
export class GoogleAIService {
  private logger = new Logger(GoogleAIService.name);
  private client: GoogleGenAI | null = null;

  constructor() {
    this.initializeClient();
  }

  private initializeClient() {
    try {
      if (process.env.GOOGLE_API_KEY) {
        this.client = new GoogleGenAI({ 
          apiKey: process.env.GOOGLE_API_KEY 
        });
        this.logger.log("Google AI (Gemini) client initialized successfully");
      } else {
        this.logger.warn("Google API key not found. Google AI will not be available.");
      }
    } catch (err) {
      this.logger.error("Failed to initialize Google AI client", err);
    }
  }

  private async callChat(systemInstruction: string, userPrompt: string): Promise<string | null> {
    try {
      if (!this.client) {
        throw new Error("Google AI client not initialized");
      }

      const response = await this.client.models.generateContent({
        model: "gemini-2.5-flash",
        contents: userPrompt,
        config: {
          systemInstruction: systemInstruction,
          temperature: 0.2,
          maxOutputTokens: 4096,
        },
      });

      this.logger.debug(`API Response received: ${JSON.stringify(response).substring(0, 200)}`);
      
      // Extract text from Gemini API response structure
      let extractedText: string | null = null;
      
      if (response.text) {
        // Direct text property (older API versions)
        extractedText = response.text;
      } else if (response.candidates && response.candidates.length > 0) {
        // New Gemini API structure: response.candidates[0].content.parts[0].text
        const candidate: any = response.candidates[0];
        this.logger.debug(`Candidate structure: ${JSON.stringify(candidate).substring(0, 300)}`);
        
        if (candidate.content && candidate.content.parts && candidate.content.parts.length > 0) {
          extractedText = candidate.content.parts[0].text;
        } else if (candidate.text) {
          // Sometimes text is directly on the candidate
          extractedText = candidate.text;
        }
      }
      
      if (!extractedText) {
        this.logger.warn(`Could not extract text from response. Response keys: ${Object.keys(response).join(', ')}`);
        if (response.candidates && response.candidates.length > 0) {
          this.logger.warn(`Candidate[0] keys: ${Object.keys(response.candidates[0]).join(', ')}`);
        }
        return null;
      }

      return extractedText;
    } catch (err) {
      this.logger.error("Google AI request failed", err);
      return null;
    }
  }

  private stripMarkdownCodeFences(text: string): string {
    let cleaned = text.trim();
    
    // Remove opening fence (```json or ```)
    cleaned = cleaned.replace(/^```(?:json)?\s*\n?/i, '');
    
    // Remove closing fence (```)
    cleaned = cleaned.replace(/\n?```\s*$/, '');
    
    return cleaned.trim();
  }

  async extractScoreboard(ocrText: string): Promise<any[] | null> {
    const prompt = `You are analyzing an in-game scoreboard image. IMPORTANT: Extract ONLY the BLUE TEAM players (5 players from blue side), DO NOT extract red team players (0 players from red side).

DO NOT ROOT CHANGE the player names or any data - extract exactly as shown in the scoreboard.

Extract each BLUE TEAM player entry as JSON with the fields:
- player_name (exact name from blue team, no modifications)
- kills (integer)
- negative/positive (0,1)
- deaths (integer)
- assists (integer)
- rating (float, optional)
- obj_time (objective time in mm:ss, optional)

Return output as a single JSON array of exactly 5 blue team players, nothing else. If a value is missing, set it to null.

Example:
[
  {"player_name":"Alpha","kills":15,"deaths":7,"assists":3,"rating":1.25,"obj_time":"01:32"},
  {"player_name":"Bravo","kills":10,"deaths":10,"assists":5,"rating":0.95,"obj_time":"00:45"},
  {"player_name":"Charlie","kills":8,"deaths":12,"assists":2,"rating":0.75,"obj_time":"01:15"},
  {"player_name":"Delta","kills":12,"deaths":8,"assists":4,"rating":1.10,"obj_time":"00:55"},
  {"player_name":"Echo","kills":6,"deaths":11,"assists":3,"rating":0.65,"obj_time":"01:05"}
]`;

    const content = await this.callChat(
      "You are a precise JSON-only extractor.",
      `${prompt}\n\nRaw OCR text:\n${ocrText}`
    );

    if (!content) {
      this.logger.warn("No content returned from AI for scoreboard extraction");
      return null;
    }

    try {
      this.logger.debug(`Raw AI response: ${content.substring(0, 200)}...`);
      const cleanedContent = this.stripMarkdownCodeFences(content);
      this.logger.debug(`Cleaned content: ${cleanedContent.substring(0, 200)}...`);
      const parsed = JSON.parse(cleanedContent);
      if (!Array.isArray(parsed)) {
        this.logger.warn("Parsed content is not an array");
        return null;
      }
      this.logger.log(`Successfully extracted ${parsed.length} players from scoreboard`);
      return parsed;
    } catch (err) {
      this.logger.error("Failed parse scoreboard JSON from Google AI", err);
      this.logger.error(`Full content length: ${content.length}, Full cleaned content: ${this.stripMarkdownCodeFences(content)}`);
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
      const cleanedContent = this.stripMarkdownCodeFences(content);
      const parsed = JSON.parse(cleanedContent);
      return parsed;
    } catch (err) {
      this.logger.error("Failed parse points JSON from Google AI", err);
      return null;
    }
  }

  isAvailable(): boolean {
    return this.client !== null;
  }
}
