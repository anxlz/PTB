export interface ScoreboardRow {
  player_name: string | null;
  kills: number | null;
  negative?: 0 | 1 | null;
  deaths: number | null;
  assists: number | null;
  rating?: number | null;
  obj_time?: string | null; // mm:ss or null
}

export interface PlayerRecord {
  discordId?: string | null;
  ign: string;
  points: number;
  history?: Array<any>;
  blacklisted?: boolean;
  hidden?: boolean;
}
