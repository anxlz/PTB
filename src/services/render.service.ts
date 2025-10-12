import { createCanvas, loadImage, registerFont } from "canvas";
import path from "path";
import fs from "fs";
import fetch from "node-fetch";
import { PlayerRecord } from "../utils/types";
import { IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY } from "../config/constants";
import { Client } from "discord.js";
import GifEncoder from "gifencoder";

const FONT_PATH = path.join(__dirname, "..", "..", "assets", "fonts", "Poppins-Regular.ttf");
if (fs.existsSync(FONT_PATH)) {
  registerFont(FONT_PATH, { family: FONT_FAMILY });
}

export class RenderService {
  width = IMAGE_WIDTH;
  height = IMAGE_HEIGHT;

  async renderLeaderboardImage(players: PlayerRecord[], page = 1, discordClient?: Client, sortBy: string = "points", tierRoles?: Array<{ name: string; roleId: string; pointsRequired: number; color?: string }>): Promise<Buffer> {
    const canvas = createCanvas(this.width, this.height);
    const ctx = canvas.getContext("2d");

    // Sort players based on sortBy parameter
    let sortedPlayers = [...players];
    if (sortBy === "kd") {
      sortedPlayers.sort((a, b) => {
        const kdA = this.calculateKD(a);
        const kdB = this.calculateKD(b);
        return kdB - kdA;
      });
    } else if (sortBy === "kills") {
      sortedPlayers.sort((a, b) => this.getTotalKills(b) - this.getTotalKills(a));
    } else if (sortBy === "objective_time") {
      sortedPlayers.sort((a, b) => this.getTotalObjTime(b) - this.getTotalObjTime(a));
    } else if (sortBy === "assists") {
      sortedPlayers.sort((a, b) => this.getTotalAssists(b) - this.getTotalAssists(a));
    } else if (sortBy === "mvp") {
      sortedPlayers.sort((a, b) => this.getMVPCount(b) - this.getMVPCount(a));
    } else if (sortBy === "tier") {
      sortedPlayers.sort((a, b) => {
        if (!tierRoles || tierRoles.length === 0) return 0;
        const tierA = tierRoles.find(t => t.name === a.currentTier);
        const tierB = tierRoles.find(t => t.name === b.currentTier);
        const pointsA = tierA?.pointsRequired || 0;
        const pointsB = tierB?.pointsRequired || 0;
        return pointsB - pointsA;
      });
    }

    // bg
    ctx.fillStyle = "#0f1113";
    ctx.fillRect(0, 0, this.width, this.height);

    // title
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 36px "${FONT_FAMILY}"`;
    ctx.fillText("🏆 Leaderboard", 40, 60);

    let y = 145; // Increased spacing from title
    const start = (page - 1) * 5;
    const entries = sortedPlayers.slice(start, start + 5);

    // Group entries by tier for visualization
    const tierGroups = new Map<string, PlayerRecord[]>();
    const noTierPlayers: PlayerRecord[] = [];

    if (tierRoles && tierRoles.length > 0) {
      for (const entry of entries) {
        if (entry.currentTier) {
          if (!tierGroups.has(entry.currentTier)) {
            tierGroups.set(entry.currentTier, []);
          }
          tierGroups.get(entry.currentTier)!.push(entry);
        } else {
          noTierPlayers.push(entry);
        }
      }
    }

    // Render by tier if tiers exist, otherwise render normally
    if (tierGroups.size > 0) {
      // Render tier categories
      const sortedTiers = Array.from(tierGroups.keys()).sort((a, b) => {
        const tierA = tierRoles!.find(t => t.name === a);
        const tierB = tierRoles!.find(t => t.name === b);
        return (tierB?.pointsRequired || 0) - (tierA?.pointsRequired || 0);
      });

      for (const tierName of sortedTiers) {
        const tierPlayers = tierGroups.get(tierName)!;
        const tier = tierRoles!.find(t => t.name === tierName);
        const tierColor = tier?.color || "#8943F9";

        // Draw tier category header
        ctx.fillStyle = `${tierColor}33`; // Add transparency
        ctx.fillRect(20, y - 25, this.width - 40, 30);
        ctx.fillStyle = tierColor;
        ctx.font = `bold 18px "${FONT_FAMILY}"`;
        ctx.fillText(`⭐ ${tierName}`, 30, y - 5);

        y += 15;

        // Render players in this tier
        for (const p of tierPlayers) {
          const rank = sortedPlayers.indexOf(p) + 1;
          const ax = 80;
          const ay = y;
          const radius = 36;

          await this.renderPlayerEntry(ctx, p, rank, ax, ay, radius, discordClient, sortBy, tierColor);
          y += 75; // Reduced spacing between users
        }
      }

      // Render players without tier
      for (const p of noTierPlayers) {
        const rank = sortedPlayers.indexOf(p) + 1;
        const ax = 80;
        const ay = y;
        const radius = 36;

        await this.renderPlayerEntry(ctx, p, rank, ax, ay, radius, discordClient, sortBy);
        y += 75; // Reduced spacing between users
      }
    } else {
      // Normal rendering without tier grouping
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

      // Try to load avatar and get Discord nickname
      let avatarImage = null;
      let displayName = p.ign;
      let userId = p.discordId;
      
      // If no discordId but IGN is a mention, extract the ID
      if (!userId && p.ign && p.ign.match(/^<@!?(\d+)>$/)) {
        const match = p.ign.match(/^<@!?(\d+)>$/);
        if (match) userId = match[1];
      }
      
      if (userId && discordClient) {
        try {
          const user = await discordClient.users.fetch(userId);
          const avatarURL = user.displayAvatarURL({ extension: 'png', size: 128 });
          avatarImage = await loadImage(avatarURL);
          
          // Use Discord nickname if IGN is not set, is the same as Discord ID, or is a Discord mention
          if (!p.ign || p.ign === userId || p.ign.match(/^<@!?\d+>$/)) {
            displayName = user.displayName || user.username;
          }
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

      // name & stat
      ctx.font = `20px "${FONT_FAMILY}"`;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillText(`${rank}. ${displayName}`, 140, y + 6);
      ctx.font = `16px "${FONT_FAMILY}"`;
      ctx.fillStyle = "#BBBBBB";
      
      // Display different stats based on sortBy
      let statText = `${p.points} pts`;
      if (sortBy === "kd") {
        const kd = this.calculateKD(p);
        statText = `${kd.toFixed(2)} K/D`;
      } else if (sortBy === "kills") {
        const kills = this.getTotalKills(p);
        statText = `${kills} kills`;
      } else if (sortBy === "objective_time") {
        const objTime = this.getTotalObjTime(p);
        const minutes = Math.floor(objTime / 60);
        const seconds = objTime % 60;
        statText = `${minutes}:${seconds.toString().padStart(2, '0')} obj time`;
      } else if (sortBy === "mvp") {
        const mvpCount = this.getMVPCount(p);
        statText = `${mvpCount} MVP`;
      } else if (sortBy === "tier") {
        statText = p.currentTier ? `${p.currentTier}` : `${p.points} pts`;
      }
      
        ctx.fillText(statText, 140, y + 34);

        y += 75; // Reduced spacing between users
      }
    }

    // Add date footer
    const now = new Date();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dayName = days[now.getDay()];
    const monthName = months[now.getMonth()];
    const dateStr = `${dayName}, ${monthName} ${now.getDate()}, ${now.getFullYear()}`;
    
    ctx.fillStyle = "#666666";
    ctx.font = `14px "${FONT_FAMILY}"`;
    ctx.fillText(dateStr, 40, this.height - 20);

    return canvas.toBuffer("image/png");
  }

  async renderAnimatedLeaderboard(players: PlayerRecord[], page = 1, discordClient?: Client, sortBy: string = "points", tierRoles?: Array<{ name: string; roleId: string; pointsRequired: number; color?: string }>): Promise<Buffer> {
    const encoder = new GifEncoder(this.width, this.height);
    const stream: any[] = [];
    
    // Properly handle the stream with a Promise
    const streamPromise = new Promise<void>((resolve) => {
      const readStream = encoder.createReadStream();
      readStream.on('data', (chunk: any) => stream.push(chunk));
      readStream.on('end', () => resolve());
    });

    encoder.start();
    encoder.setRepeat(0); // 0 for infinite loop
    encoder.setDelay(100); // 100ms per frame
    encoder.setQuality(10);

    // Generate 8 frames for smooth animation
    const frames = 8;
    for (let frame = 0; frame < frames; frame++) {
      const canvas = createCanvas(this.width, this.height);
      const ctx = canvas.getContext("2d");

      // Sort players based on sortBy parameter
      let sortedPlayers = [...players];
      if (sortBy === "kd") {
        sortedPlayers.sort((a, b) => {
          const kdA = this.calculateKD(a);
          const kdB = this.calculateKD(b);
          return kdB - kdA;
        });
      } else if (sortBy === "kills") {
        sortedPlayers.sort((a, b) => this.getTotalKills(b) - this.getTotalKills(a));
      } else if (sortBy === "objective_time") {
        sortedPlayers.sort((a, b) => this.getTotalObjTime(b) - this.getTotalObjTime(a));
      } else if (sortBy === "assists") {
        sortedPlayers.sort((a, b) => this.getTotalAssists(b) - this.getTotalAssists(a));
      } else if (sortBy === "mvp") {
        sortedPlayers.sort((a, b) => this.getMVPCount(b) - this.getMVPCount(a));
      } else if (sortBy === "tier") {
        sortedPlayers.sort((a, b) => {
          if (!tierRoles || tierRoles.length === 0) return 0;
          const tierA = tierRoles.find(t => t.name === a.currentTier);
          const tierB = tierRoles.find(t => t.name === b.currentTier);
          const pointsA = tierA?.pointsRequired || 0;
          const pointsB = tierB?.pointsRequired || 0;
          return pointsB - pointsA;
        });
      }

      // bg
      ctx.fillStyle = "#0f1113";
      ctx.fillRect(0, 0, this.width, this.height);

      // title
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `bold 36px "${FONT_FAMILY}"`;
      ctx.fillText("🏆 Leaderboard", 40, 60);

      let y = 145; // Increased spacing from title
      const start = (page - 1) * 5;
      const entries = sortedPlayers.slice(start, start + 5);

      // Group entries by tier for visualization
      const tierGroups = new Map<string, PlayerRecord[]>();
      const noTierPlayers: PlayerRecord[] = [];

      if (tierRoles && tierRoles.length > 0) {
        for (const entry of entries) {
          if (entry.currentTier) {
            if (!tierGroups.has(entry.currentTier)) {
              tierGroups.set(entry.currentTier, []);
            }
            tierGroups.get(entry.currentTier)!.push(entry);
          } else {
            noTierPlayers.push(entry);
          }
        }
      }

      // Render by tier if tiers exist, otherwise render normally
      if (tierGroups.size > 0) {
        const sortedTiers = Array.from(tierGroups.keys()).sort((a, b) => {
          const tierA = tierRoles!.find(t => t.name === a);
          const tierB = tierRoles!.find(t => t.name === b);
          return (tierB?.pointsRequired || 0) - (tierA?.pointsRequired || 0);
        });

        for (const tierName of sortedTiers) {
          const tierPlayers = tierGroups.get(tierName)!;
          const tier = tierRoles!.find(t => t.name === tierName);
          const tierColor = tier?.color || "#8943F9";

          // Draw tier category header
          ctx.fillStyle = `${tierColor}33`;
          ctx.fillRect(20, y - 25, this.width - 40, 30);
          ctx.fillStyle = tierColor;
          ctx.font = `bold 18px "${FONT_FAMILY}"`;
          ctx.fillText(`⭐ ${tierName}`, 30, y - 5);

          y += 15;

          for (const p of tierPlayers) {
            const rank = sortedPlayers.indexOf(p) + 1;
            const ax = 80;
            const ay = y;
            const radius = 36;

            await this.renderPlayerEntryAnimated(ctx, p, rank, ax, ay, radius, discordClient, sortBy, tierColor, frame, frames);
            y += 75; // Reduced spacing between users
          }
        }

        for (const p of noTierPlayers) {
          const rank = sortedPlayers.indexOf(p) + 1;
          const ax = 80;
          const ay = y;
          const radius = 36;

          await this.renderPlayerEntryAnimated(ctx, p, rank, ax, ay, radius, discordClient, sortBy, undefined, frame, frames);
          y += 75; // Reduced spacing between users
        }
      } else {
        for (let i = 0; i < entries.length; i++) {
          const rank = start + i + 1;
          const p = entries[i];
          const ax = 80;
          const ay = y;
          const radius = 36;

          await this.renderPlayerEntryAnimated(ctx, p, rank, ax, ay, radius, discordClient, sortBy, undefined, frame, frames);
          y += 75; // Reduced spacing between users
        }
      }

      // Add date footer
      const now = new Date();
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const dayName = days[now.getDay()];
      const monthName = months[now.getMonth()];
      const dateStr = `${dayName}, ${monthName} ${now.getDate()}, ${now.getFullYear()}`;
      
      ctx.fillStyle = "#666666";
      ctx.font = `14px "${FONT_FAMILY}"`;
      ctx.fillText(dateStr, 40, this.height - 20);

      encoder.addFrame(ctx as any);
    }

    encoder.finish();
    
    // Wait for the stream to finish before returning the buffer
    await streamPromise;
    
    const buffer = Buffer.concat(stream);
    console.log(`[RenderService] Generated animated GIF: ${buffer.length} bytes, ${frames} frames`);
    return buffer;
  }

  private async renderPlayerEntryAnimated(
    ctx: any, 
    p: PlayerRecord, 
    rank: number, 
    ax: number, 
    ay: number, 
    radius: number, 
    discordClient?: Client, 
    sortBy: string = "points",
    tierColor?: string,
    frame: number = 0,
    totalFrames: number = 8
  ) {
    // frame color
    let frameColor = "#FFFFFF";
    if (rank === 1) frameColor = "#FFD700";
    else if (rank === 2) frameColor = "#C0C0C0";
    else if (rank === 3) frameColor = "#CD7F32";

    // Use tier color if provided
    if (tierColor) {
      frameColor = tierColor;
    }

    // Calculate glow intensity based on rank and animation frame
    let glowIntensity = 0;
    if (rank <= 3) {
      // Create pulsing effect using sine wave
      const phase = (frame / totalFrames) * Math.PI * 2;
      const pulse = (Math.sin(phase) + 1) / 2; // 0 to 1
      
      // Higher glow for better ranks
      if (rank === 1) glowIntensity = 15 + pulse * 10; // 15-25
      else if (rank === 2) glowIntensity = 10 + pulse * 8; // 10-18
      else if (rank === 3) glowIntensity = 8 + pulse * 6; // 8-14
    }

    // Try to load avatar and get Discord nickname
    let avatarImage = null;
    let displayName = p.ign;
    let userId = p.discordId;
    
    if (!userId && p.ign && p.ign.match(/^<@!?(\d+)>$/)) {
      const match = p.ign.match(/^<@!?(\d+)>$/);
      if (match) userId = match[1];
    }
    
    if (userId && discordClient) {
      try {
        const user = await discordClient.users.fetch(userId);
        const avatarURL = user.displayAvatarURL({ extension: 'png', size: 128 });
        avatarImage = await loadImage(avatarURL);
        
        if (!p.ign || p.ign === userId || p.ign.match(/^<@!?\d+>$/)) {
          displayName = user.displayName || user.username;
        }
      } catch (err) {
        // Avatar fetch failed, will use placeholder
      }
    }

    // Draw glow effect for top 3
    if (glowIntensity > 0) {
      ctx.save();
      ctx.shadowColor = frameColor;
      ctx.shadowBlur = glowIntensity;
      ctx.beginPath();
      ctx.arc(ax, ay, radius + 2, 0, Math.PI * 2);
      ctx.fillStyle = frameColor + '20'; // Semi-transparent
      ctx.fill();
      ctx.restore();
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
      ctx.beginPath();
      ctx.arc(ax, ay, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#111213";
      ctx.fill();
    }

    // Draw frame with glow
    if (glowIntensity > 0) {
      ctx.save();
      ctx.shadowColor = frameColor;
      ctx.shadowBlur = glowIntensity;
    }
    
    ctx.beginPath();
    ctx.arc(ax, ay, radius, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = frameColor;
    ctx.stroke();
    
    if (glowIntensity > 0) {
      ctx.restore();
    }

    // name & stat
    ctx.font = `20px "${FONT_FAMILY}"`;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(`${rank}. ${displayName}`, 140, ay + 6);
    ctx.font = `16px "${FONT_FAMILY}"`;
    ctx.fillStyle = "#BBBBBB";
    
    // Display different stats based on sortBy
    let statText = `${p.points} pts`;
    if (sortBy === "kd") {
      const kd = this.calculateKD(p);
      statText = `${kd.toFixed(2)} K/D`;
    } else if (sortBy === "kills") {
      const kills = this.getTotalKills(p);
      statText = `${kills} kills`;
    } else if (sortBy === "objective_time") {
      const objTime = this.getTotalObjTime(p);
      const minutes = Math.floor(objTime / 60);
      const seconds = objTime % 60;
      statText = `${minutes}:${seconds.toString().padStart(2, '0')} obj time`;
    } else if (sortBy === "mvp") {
      const mvpCount = this.getMVPCount(p);
      statText = `${mvpCount} MVP`;
    } else if (sortBy === "tier") {
      statText = p.currentTier ? `${p.currentTier}` : `${p.points} pts`;
    }
    
    ctx.fillText(statText, 140, ay + 34);
  }

  private async renderPlayerEntry(
    ctx: any, 
    p: PlayerRecord, 
    rank: number, 
    ax: number, 
    ay: number, 
    radius: number, 
    discordClient?: Client, 
    sortBy: string = "points",
    tierColor?: string
  ) {
    // frame color
    let frame = "#FFFFFF";
    if (rank === 1) frame = "#FFD700";
    else if (rank === 2) frame = "#C0C0C0";
    else if (rank === 3) frame = "#CD7F32";

    // Use tier color if provided
    if (tierColor) {
      frame = tierColor;
    }

    // Try to load avatar and get Discord nickname
    let avatarImage = null;
    let displayName = p.ign;
    let userId = p.discordId;
    
    // If no discordId but IGN is a mention, extract the ID
    if (!userId && p.ign && p.ign.match(/^<@!?(\d+)>$/)) {
      const match = p.ign.match(/^<@!?(\d+)>$/);
      if (match) userId = match[1];
    }
    
    if (userId && discordClient) {
      try {
        const user = await discordClient.users.fetch(userId);
        const avatarURL = user.displayAvatarURL({ extension: 'png', size: 128 });
        avatarImage = await loadImage(avatarURL);
        
        // Use Discord nickname if IGN is not set, is the same as Discord ID, or is a Discord mention
        if (!p.ign || p.ign === userId || p.ign.match(/^<@!?\d+>$/)) {
          displayName = user.displayName || user.username;
        }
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

    // name & stat
    ctx.font = `20px "${FONT_FAMILY}"`;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(`${rank}. ${displayName}`, 140, ay + 6);
    ctx.font = `16px "${FONT_FAMILY}"`;
    ctx.fillStyle = "#BBBBBB";
    
    // Display different stats based on sortBy
    let statText = `${p.points} pts`;
    if (sortBy === "kd") {
      const kd = this.calculateKD(p);
      statText = `${kd.toFixed(2)} K/D`;
    } else if (sortBy === "kills") {
      const kills = this.getTotalKills(p);
      statText = `${kills} kills`;
    } else if (sortBy === "objective_time") {
      const objTime = this.getTotalObjTime(p);
      const minutes = Math.floor(objTime / 60);
      const seconds = objTime % 60;
      statText = `${minutes}:${seconds.toString().padStart(2, '0')} obj time`;
    } else if (sortBy === "mvp") {
      const mvpCount = this.getMVPCount(p);
      statText = `${mvpCount} MVP`;
    } else if (sortBy === "tier") {
      statText = p.currentTier ? `${p.currentTier}` : `${p.points} pts`;
    }
    
    ctx.fillText(statText, 140, ay + 34);
  }

  private getTotalKills(player: PlayerRecord): number {
    let total = 0;
    if (player.history) {
      for (const entry of player.history) {
        if (entry.meta && entry.meta.raw) {
          const playerData = Array.isArray(entry.meta.raw) 
            ? entry.meta.raw.find((p: any) => p.player_name === player.ign)
            : null;
          if (playerData) total += playerData.kills || 0;
        }
      }
    }
    return total;
  }

  private getTotalDeaths(player: PlayerRecord): number {
    let total = 0;
    if (player.history) {
      for (const entry of player.history) {
        if (entry.meta && entry.meta.raw) {
          const playerData = Array.isArray(entry.meta.raw) 
            ? entry.meta.raw.find((p: any) => p.player_name === player.ign)
            : null;
          if (playerData) total += playerData.deaths || 0;
        }
      }
    }
    return total;
  }

  private getTotalAssists(player: PlayerRecord): number {
    let total = 0;
    if (player.history) {
      for (const entry of player.history) {
        if (entry.meta && entry.meta.raw) {
          const playerData = Array.isArray(entry.meta.raw) 
            ? entry.meta.raw.find((p: any) => p.player_name === player.ign)
            : null;
          if (playerData) total += playerData.assists || 0;
        }
      }
    }
    return total;
  }

  private getTotalObjTime(player: PlayerRecord): number {
    let total = 0;
    if (player.history) {
      for (const entry of player.history) {
        if (entry.meta && entry.meta.raw) {
          const playerData = Array.isArray(entry.meta.raw) 
            ? entry.meta.raw.find((p: any) => p.player_name === player.ign)
            : null;
          if (playerData) total += playerData.obj_time || 0;
        }
      }
    }
    return total;
  }

  private getMVPCount(player: PlayerRecord): number {
    let count = 0;
    if (player.history) {
      for (const entry of player.history) {
        if (entry.meta && entry.meta.raw) {
          const playerData = Array.isArray(entry.meta.raw) 
            ? entry.meta.raw.find((p: any) => p.player_name === player.ign)
            : null;
          if (playerData && playerData.mvp) count++;
        }
      }
    }
    return count;
  }

  private calculateKD(player: PlayerRecord): number {
    const kills = this.getTotalKills(player);
    const deaths = this.getTotalDeaths(player);
    return deaths > 0 ? kills / deaths : kills;
  }

  async renderProfileCard(player: PlayerRecord, discordClient?: Client): Promise<Buffer> {
    const width = 800;
    const height = 200; // 4:1 aspect ratio
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");

    // Background
    ctx.fillStyle = "#0f1113";
    ctx.fillRect(0, 0, width, height);

    // Get Discord user info
    let userId = player.discordId;
    let displayName = player.ign;
    let avatarImage = null;
    
    // Extract user ID from mention if needed
    if (!userId && player.ign && player.ign.match(/^<@!?(\d+)>$/)) {
      const match = player.ign.match(/^<@!?(\d+)>$/);
      if (match) userId = match[1];
    }
    
    if (userId && discordClient) {
      try {
        const user = await discordClient.users.fetch(userId);
        const avatarURL = user.displayAvatarURL({ extension: 'png', size: 128 });
        avatarImage = await loadImage(avatarURL);
        if (!player.ign || player.ign === userId || player.ign.match(/^<@!?\d+>$/)) {
          displayName = user.displayName || user.username;
        }
      } catch (err) {
        // Avatar fetch failed
      }
    }

    // Draw avatar
    if (avatarImage) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(100, 100, 60, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(avatarImage, 40, 40, 120, 120);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(100, 100, 60, 0, Math.PI * 2);
      ctx.fillStyle = "#111213";
      ctx.fill();
    }

    // Draw avatar frame
    ctx.beginPath();
    ctx.arc(100, 100, 60, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#8943F9";
    ctx.stroke();

    // Player name
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 28px "${FONT_FAMILY}"`;
    ctx.fillText(displayName, 180, 50);

    // Points
    ctx.fillStyle = "#8943F9";
    ctx.font = `20px "${FONT_FAMILY}"`;
    ctx.fillText(`${player.points} pts`, 180, 80);

    // Calculate stats from history
    let totalKills = 0;
    let totalDeaths = 0;
    let totalAssists = 0;
    let totalObjTime = 0;
    let mvpCount = 0;

    if (player.history) {
      for (const entry of player.history) {
        if (entry.meta && entry.meta.raw) {
          const playerData = Array.isArray(entry.meta.raw) 
            ? entry.meta.raw.find((p: any) => p.player_name === player.ign)
            : null;
          
          if (playerData) {
            totalKills += playerData.kills || 0;
            totalDeaths += playerData.deaths || 0;
            totalAssists += playerData.assists || 0;
            totalObjTime += playerData.obj_time || 0;
            if (playerData.mvp) mvpCount++;
          }
        }
      }
    }

    const kda = ((totalKills + totalAssists) / Math.max(1, totalDeaths)).toFixed(2);

    // Stats display
    const statsY = 120;
    const statsSpacing = 140;
    
    ctx.fillStyle = "#BBBBBB";
    ctx.font = `14px "${FONT_FAMILY}"`;
    
    // Total Kills
    ctx.fillText("TOTAL KILLS", 180, statsY);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 24px "${FONT_FAMILY}"`;
    ctx.fillText(totalKills.toString(), 180, statsY + 30);
    
    // KDA
    ctx.fillStyle = "#BBBBBB";
    ctx.font = `14px "${FONT_FAMILY}"`;
    ctx.fillText("KDA", 180 + statsSpacing, statsY);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 24px "${FONT_FAMILY}"`;
    ctx.fillText(kda, 180 + statsSpacing, statsY + 30);
    
    // Total Obj Time
    ctx.fillStyle = "#BBBBBB";
    ctx.font = `14px "${FONT_FAMILY}"`;
    ctx.fillText("OBJ TIME", 180 + statsSpacing * 2, statsY);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `bold 24px "${FONT_FAMILY}"`;
    const objTimeMin = Math.floor(totalObjTime / 60);
    const objTimeSec = totalObjTime % 60;
    ctx.fillText(`${objTimeMin}:${objTimeSec.toString().padStart(2, '0')}`, 180 + statsSpacing * 2, statsY + 30);
    
    // MVP
    ctx.fillStyle = "#BBBBBB";
    ctx.font = `14px "${FONT_FAMILY}"`;
    ctx.fillText("MVP", 180 + statsSpacing * 3, statsY);
    ctx.fillStyle = "#FFD700";
    ctx.font = `bold 24px "${FONT_FAMILY}"`;
    ctx.fillText(mvpCount.toString(), 180 + statsSpacing * 3, statsY + 30);

    return canvas.toBuffer("image/png");
  }
}
