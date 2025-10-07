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
    return data.sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  }

  findByIGN(ign: string) {
    const data = this.read();
    return data.find((p) => p.ign.toLowerCase() === ign.toLowerCase()) || null;
  }

  findByDiscordId(id: string) {
    const data = this.read();
    return data.find((p) => p.discordId === id) || null;
  }

  setIGN(discordId: string, ign: string) {
    const data = this.read();
    let rec = data.find((p) => p.discordId === discordId);
    if (!rec) {
      rec = { discordId, ign, points: 0, history: [] };
      data.push(rec);
    } else {
      rec.ign = ign;
    }
    this.write(data);
    return rec;
  }

  addPointsByIGN(ign: string, pts: number, meta?: any) {
    const data = this.read();
    let rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    if (!rec) {
      rec = { ign, points: pts, history: [] };
      data.push(rec);
    } else {
      rec.points = (rec.points || 0) + pts;
    }
    rec.history = rec.history || [];
    rec.history.push({ pts, meta, time: new Date().toISOString() });
    this.write(data);
    return rec;
  }

  setPointsByIGN(ign: string, pts: number, meta?: any) {
    const data = this.read();
    let rec = data.find((p) => p.ign.toLowerCase() === ign.toLowerCase());
    if (!rec) {
      rec = { ign, points: pts, history: [] };
      data.push(rec);
    } else {
      rec.points = pts;
    }
    rec.history = rec.history || [];
    rec.history.push({ action: "set", pts, meta, time: new Date().toISOString() });
    this.write(data);
    return rec;
  }

  removePlayerByIGN(ign: string) {
    let data = this.read();
    data = data.filter((p) => p.ign.toLowerCase() !== ign.toLowerCase());
    this.write(data);
    return true;
  }
}
