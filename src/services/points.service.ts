import { Injectable, Logger } from "@nestjs/common";
import fs from "fs";
import path from "path";
import { PlayerRecord } from "../utils/types";

@Injectable()
export class PointsService {
  private logger = new Logger(PointsService.name);
  private dbFile = path.join(__dirname, "..", "database", "points.json");

  constructor() {
    this.ensureDB();
  }

  private ensureDB() {
    const dir = path.dirname(this.dbFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(this.dbFile)) fs.writeFileSync(this.dbFile, "[]", "utf-8");
  }

  private read(): PlayerRecord[] {
    try {
      return JSON.parse(fs.readFileSync(this.dbFile, "utf-8"));
    } catch (err) {
      this.logger.error("Failed read points DB", err);
      return [];
    }
  }

  private write(data: PlayerRecord[]) {
    fs.writeFileSync(this.dbFile, JSON.stringify(data, null, 2), "utf-8");
  }

  getLeaderboard() {
    const data = this.read();
    // Filter out hidden and blacklisted players
    const filtered = data.filter(p => !p.hidden && !p.blacklisted);
    return filtered.sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  }

  findByIGN(ign: string) {
    const data = this.read();
    
    // First try exact IGN match
    let rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    if (rec) return rec;
    
    // Check if IGN is a Discord mention or ID
    const mentionMatch = ign.match(/^<@!?(\d+)>$/);
    if (mentionMatch) {
      const discordId = mentionMatch[1];
      rec = data.find((p) => p.discordId === discordId);
      if (rec) return rec;
    } else if (/^\d{17,19}$/.test(ign)) {
      rec = data.find((p) => p.discordId === ign);
      if (rec) return rec;
    }
    
    return null;
  }

  findByDiscordId(id: string) {
    const data = this.read();
    return data.find((p) => p.discordId === id) || null;
  }
  
  // Merge duplicate player records (call this to clean up existing duplicates)
  mergeDuplicates() {
    const data = this.read();
    const mergedData: PlayerRecord[] = [];
    const processedIds = new Set<string>();
    const processedIgns = new Set<string>();
    
    for (const player of data) {
      // Skip if already processed
      if (player.discordId && processedIds.has(player.discordId)) continue;
      if (player.ign && processedIgns.has(player.ign.toLowerCase())) continue;
      
      // Find all records that match this player
      const duplicates = data.filter(p => 
        (player.discordId && p.discordId === player.discordId) ||
        (player.ign && p.ign.toLowerCase() === player.ign.toLowerCase())
      );
      
      if (duplicates.length > 1) {
        // Merge all duplicates into one record
        const merged: PlayerRecord = {
          discordId: duplicates.find(d => d.discordId)?.discordId,
          ign: duplicates.find(d => d.ign)?.ign || player.ign,
          points: duplicates.reduce((sum, d) => sum + (d.points || 0), 0),
          history: duplicates.flatMap(d => d.history || []),
          hidden: duplicates.some(d => d.hidden),
          blacklisted: duplicates.some(d => d.blacklisted)
        };
        mergedData.push(merged);
        this.logger.log(`Merged ${duplicates.length} records for player: ${merged.ign}`);
      } else {
        mergedData.push(player);
      }
      
      if (player.discordId) processedIds.add(player.discordId);
      if (player.ign) processedIgns.add(player.ign.toLowerCase());
    }
    
    this.write(mergedData);
    return mergedData.length;
  }

  setIGN(discordId: string, ign: string) {
    const data = this.read();
    let rec = data.find((p) => p.discordId === discordId);
    
    // Check if there's an existing record with this IGN but no discordId
    const ignRec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase() && !p.discordId);
    
    if (!rec) {
      if (ignRec) {
        // Merge: add discordId to the existing IGN record
        ignRec.discordId = discordId;
        this.write(data);
        this.logger.log(`Linked Discord ID to existing IGN record: ${ign}`);
        return ignRec;
      } else {
        // Create new record
        rec = { discordId, ign, points: 0, history: [] };
        data.push(rec);
      }
    } else {
      if (ignRec && ignRec !== rec) {
        // Merge ignRec into rec
        rec.points = (rec.points || 0) + (ignRec.points || 0);
        rec.history = [...(rec.history || []), ...(ignRec.history || [])];
        rec.ign = ign;
        // Remove the duplicate
        const index = data.indexOf(ignRec);
        if (index > -1) data.splice(index, 1);
        this.logger.log(`Merged duplicate records for: ${ign}`);
      } else {
        rec.ign = ign;
      }
    }
    this.write(data);
    return rec;
  }

  addPointsByIGN(ign: string, pts: number, meta?: any): { record: any, gameId: string } {
    const data = this.read();
    
    // First, try to find by exact IGN match
    let rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    
    // If not found, check if this IGN is actually a Discord ID or mention
    if (!rec) {
      // Check if it's a Discord mention format: <@123456> or <@!123456>
      const mentionMatch = ign.match(/^<@!?(\d+)>$/);
      if (mentionMatch) {
        const discordId = mentionMatch[1];
        rec = data.find((p) => p.discordId === discordId);
      } else if (/^\d{17,19}$/.test(ign)) {
        // Check if it's a raw Discord ID (17-19 digits)
        rec = data.find((p) => p.discordId === ign);
      }
    }
    
    if (!rec) {
      // Create new record only if no matching record found
      rec = { ign, points: pts, history: [] };
      data.push(rec);
    } else {
      rec.points = (rec.points || 0) + pts;
    }
    rec.history = rec.history || [];
    const gameId = this.generateGameId();
    rec.history.push({ gameId, pts, meta, time: new Date().toISOString() });
    this.write(data);
    return { record: rec, gameId };
  }

  setPointsByIGN(ign: string, pts: number, meta?: any) {
    const data = this.read();
    
    // First, try to find by exact IGN match
    let rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    
    // If not found, check if this IGN is actually a Discord ID or mention
    if (!rec) {
      // Check if it's a Discord mention format: <@123456> or <@!123456>
      const mentionMatch = ign.match(/^<@!?(\d+)>$/);
      if (mentionMatch) {
        const discordId = mentionMatch[1];
        rec = data.find((p) => p.discordId === discordId);
      } else if (/^\d{17,19}$/.test(ign)) {
        // Check if it's a raw Discord ID (17-19 digits)
        rec = data.find((p) => p.discordId === ign);
      }
    }
    
    if (!rec) {
      // Create new record only if no matching record found
      rec = { ign, points: pts, history: [] };
      data.push(rec);
    } else {
      rec.points = pts;
    }
    rec.history = rec.history || [];
    const gameId = this.generateGameId();
    rec.history.push({ gameId, action: "set", pts, meta, time: new Date().toISOString() });
    this.write(data);
    return rec;
  }

  removePlayerByIGN(ign: string) {
    let data = this.read();
    data = data.filter((p) => p.ign.toLowerCase() !== ign.toLowerCase());
    this.write(data);
    return true;
  }

  private generateGameId(): string {
    return `game_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  unblacklistPlayer(ign: string) {
    const data = this.read();
    const rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    if (rec) {
      rec.blacklisted = false;
      this.write(data);
    }
    return rec;
  }

  hidePlayer(ign: string, hide: boolean) {
    const data = this.read();
    const rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    if (rec) {
      rec.hidden = hide;
      this.write(data);
    }
    return rec;
  }

  editGameRecord(gameId: string, ign: string, updates: any): boolean {
    const data = this.read();
    const rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    if (!rec || !rec.history) return false;

    const gameRecord = rec.history.find((h: any) => h.gameId === gameId);
    if (!gameRecord || !gameRecord.meta || !gameRecord.meta.raw) return false;

    const playerData = Array.isArray(gameRecord.meta.raw) 
      ? gameRecord.meta.raw.find((p: any) => p.player_name === ign)
      : null;

    if (!playerData) return false;

    // Update the player stats
    if (updates.kills !== undefined) playerData.kills = updates.kills;
    if (updates.deaths !== undefined) playerData.deaths = updates.deaths;
    if (updates.assists !== undefined) playerData.assists = updates.assists;
    if (updates.obj_time !== undefined) playerData.obj_time = updates.obj_time;
    if (updates.mvp !== undefined) playerData.mvp = updates.mvp;

    this.write(data);
    return true;
  }

  updatePlayers(players: PlayerRecord[]) {
    const data = this.read();
    for (const player of players) {
      const existing = data.find(p => 
        (p.discordId && p.discordId === player.discordId) ||
        (p.ign && p.ign.toLowerCase() === player.ign.toLowerCase())
      );
      if (existing) {
        Object.assign(existing, player);
      }
    }
    this.write(data);
  }
}
