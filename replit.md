# Discord Bot - Team Score Tracker

## Overview
This is a Discord bot built with NestJS and TypeScript that automatically tracks game match scores from screenshots. The bot uses Google Cloud Vision for OCR text extraction and OpenAI for intelligent scoreboard parsing and point assignment.

## Purpose
- Automatically extracts player stats from game scoreboard screenshots
- Assigns points to players based on performance
- Maintains a leaderboard with pagination
- Provides slash commands for manual score management

## Current State
✅ **Fully functional and running**
- Bot successfully connected to Discord as "AxL Store#8584"
- All slash commands registered
- Auto-update leaderboard task running (60-second interval)
- System dependencies installed for canvas rendering

## Recent Changes (October 7, 2025)
- Fixed package.json: Updated Google Cloud Vision from v3.2.0 to v4.3.3
- Added missing dependencies: openai, reflect-metadata, rxjs
- Moved NestJS packages from devDependencies to dependencies
- Removed "type": "module" to match CommonJS configuration
- Fixed TypeScript issues: Added missing constants (IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY)
- Added OpenAI configuration constants (OPENAI_API_URL, OPENAI_MODEL)
- Fixed Discord.js type guards: Added isChatInputCommand() check for proper interaction handling
- Installed system dependencies for canvas: libuuid, cairo, pango, libpng, libjpeg, giflib, pixman
- Created .gitignore for Node.js project
- Configured workflow to run Discord bot

## Project Architecture

### Tech Stack
- **Framework**: NestJS with TypeScript
- **Discord**: discord.js v14
- **AI/ML**: OpenAI API (gpt-4o-mini), Google Cloud Vision API
- **Rendering**: Canvas API for leaderboard images
- **Runtime**: Node.js 20 with ts-node

### Directory Structure
```
src/
├── commands/          # Command implementations (unused in current setup)
├── config/            # Configuration constants
│   ├── constants.ts   # Bot and image rendering config
│   └── openai.config.ts # OpenAI API configuration
├── database/          # JSON file storage for points
│   └── points.json    # Player points data
├── services/          # Core services
│   ├── discord.service.ts      # Main bot logic
│   ├── google-vision.service.ts # OCR text extraction
│   ├── openai.service.ts       # AI scoreboard parsing
│   ├── points.service.ts       # Point management
│   ├── render.service.ts       # Leaderboard image rendering
│   └── logs.service.ts         # Logging utility
├── tasks/             # Background tasks
│   └── leaderboard-updater.task.ts # Auto-update leaderboard
├── utils/             # Utility functions
├── app.module.ts      # NestJS module configuration
└── main.ts            # Application entry point

assets/
└── fonts/             # Custom fonts for rendering
```

### Core Features

#### 1. Automatic Score Tracking
- Monitors RESULTS_CHANNEL_ID for screenshot uploads
- Uses Google Cloud Vision OCR to extract text from images
- Uses OpenAI to parse scoreboard data and validate format
- Automatically assigns points (-15 to +15) based on player performance
- Updates leaderboard and logs results

#### 2. Slash Commands
- `/leaderboard` - Display current leaderboard as an image
- `/setign <ign>` - Link Discord account to in-game name
- `/addpoints <ign> <points>` - Add points to a player
- `/editpoints <ign> <points>` - Set exact points for a player
- `/removepoints <ign>` - Remove player from leaderboard
- `/recordscoreboard <data>` - Manually record scoreboard (JSON format)

#### 3. Leaderboard System
- Persistent JSON storage for player points
- Paginated display (10 players per page)
- Auto-updates every 60 seconds
- Interactive navigation with ◀ ▶ buttons
- Custom rendered images using Canvas

## Environment Variables

### Required Secrets (Already Configured)
- `DISCORD_TOKEN` - Discord bot authentication token
- `BOT_CLIENT_ID` - Discord bot application ID
- `RESULTS_CHANNEL_ID` - Channel for match results
- `LOG_CHANNEL_ID` - Channel for bot logs
- `OPENAI_API_KEY` - OpenAI API key
- `GOOGLE_APPLICATION_CREDENTIALS` - Path to Google Cloud credentials JSON

### Optional Configuration
- `UPDATE_INTERVAL_SECONDS` - Leaderboard update interval (default: 60)

## How It Works

1. **Image Upload**: User posts a game scoreboard screenshot in the results channel
2. **OCR Processing**: Google Cloud Vision extracts text from the image
3. **AI Parsing**: OpenAI analyzes the text and extracts player stats (name, kills, deaths, assists)
4. **Point Assignment**: OpenAI assigns points based on performance (-15 to +15)
5. **Storage**: Points are added to the player's total in points.json
6. **Logging**: Match details are logged to the log channel
7. **Update**: Leaderboard is automatically updated and displayed

## Running the Bot

The bot runs automatically via the configured workflow:
```bash
npm start
```

This executes: `ts-node -r tsconfig-paths/register src/main.ts`

## Development Notes

### TypeScript Configuration
- Module system: CommonJS
- Target: ES2020
- Decorators enabled for NestJS
- Strict mode: disabled for flexibility

### Dependencies
- Canvas rendering requires system libraries (installed via Nix)
- Google Cloud Vision v4.x (not v3.x as originally specified)
- OpenAI SDK for AI features
- Discord.js v14 with proper type guards

## User Preferences
None specified yet.
