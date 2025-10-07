import { createCanvas, loadImage, registerFont } from "canvas";
import path from "path";
import fs from "fs";
import { PlayerRecord } from "../utils/types";
import { IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY } from "../config/constants";

const FONT_PATH = path.join(__dirname, "..", "..", "assets", "fonts", "Poppins-Regular.ttf");
if (fs.existsSync(FONT_PATH)) {
  registerFont(FONT_PATH, { family: FONT_FAMILY });
}

export class RenderService {
  width = IMAGE_WIDTH;
  height = IMAGE_HEIGHT;

  async renderLeaderboardImage(players: PlayerRecord[], page = 1): Promise<Buffer> {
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
      // draw avatar placeholder circle
      const ax = 80;
      const ay = y;
      const radius = 36;

      // frame color
      let frame = "#FFFFFF";
      if (rank === 1) frame = "#FFD700";
      else if (rank === 2) frame = "#C0C0C0";
      else if (rank === 3) frame = "#CD7F32";

      // circle background
      ctx.beginPath();
      ctx.arc(ax, ay, radius + 3, 0, Math.PI * 2);
      ctx.fillStyle = "#111213";
      ctx.fill();

      // stroke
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
