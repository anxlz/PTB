import { createCanvas, loadImage, registerFont } from "canvas";
import path from "path";
import fs from "fs";
import fetch from "node-fetch";
import { PlayerRecord } from "../utils/types";
import { IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY } from "../config/constants";
import { Client } from "discord.js";

const FONT_PATH = path.join(__dirname, "..", "..", "assets", "fonts", "Poppins-Regular.ttf");
if (fs.existsSync(FONT_PATH)) {
  registerFont(FONT_PATH, { family: FONT_FAMILY });
}

export class RenderService {
  width = IMAGE_WIDTH;
  height = IMAGE_HEIGHT;

  async renderLeaderboardImage(players: PlayerRecord[], page = 1, discordClient?: Client): Promise<Buffer> {
    const canvas = createCanvas(this.width, this.height);
    const ctx = canvas.getContext("2d");

    // bg
    ctx.fillStyle = "#0f1113";
    ctx.fillRect(0, 0, this.width, this.height);

    // title
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 36px "${FONT_FAMILY}"`;
    ctx.fillText("🏆 Leaderboard", 40, 60);

    let y = 120;
    const start = (page - 1) * 10;
    const entries = players.slice(start, start + 10);

    for (let i = 0; i < entries.length; i++) {
      const rank = start + i + 1;
      const p = entries[i];
      const ax = 80;
      const ay = y;
      const radius = 36;

      // frame color
      let frame = "#FFFFFF";
      if (rank === 1) frame = "#FFD700";
      else if (rank === 2) frame = "#C0C0C0";
      else if (rank === 3) frame = "#CD7F32";

      // Try to load avatar if discordId exists
      let avatarImage = null;
      if (p.discordId && discordClient) {
        try {
          const user = await discordClient.users.fetch(p.discordId);
          const avatarURL = user.displayAvatarURL({ extension: 'png', size: 128 });
          avatarImage = await loadImage(avatarURL);
        } catch (err) {
          // Avatar fetch failed, will use placeholder
        }
      }

      // Draw avatar or placeholder
      if (avatarImage) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(ax, ay, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatarImage, ax - radius, ay - radius, radius * 2, radius * 2);
        ctx.restore();
      } else {
        // Draw placeholder background circle
        ctx.beginPath();
        ctx.arc(ax, ay, radius, 0, Math.PI * 2);
        ctx.fillStyle = "#111213";
        ctx.fill();
      }

      // Draw frame
      ctx.beginPath();
      ctx.arc(ax, ay, radius, 0, Math.PI * 2);
      ctx.lineWidth = 4;
      ctx.strokeStyle = frame;
      ctx.stroke();

      // name & points
      ctx.font = `20px "${FONT_FAMILY}"`;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(`${rank}. ${p.ign}`, 140, y + 6);
      ctx.font = `16px "${FONT_FAMILY}"`;
      ctx.fillStyle = "#BBBBBB";
      ctx.fillText(`${p.points} pts`, 140, y + 34);

      y += 80;
    }

    return canvas.toBuffer("image/png");
  }
}
