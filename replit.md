# Discord Bot - Team Score Tracker

## Overview
This is a Discord bot built with NestJS and TypeScript that automatically tracks game match scores from screenshots. The bot uses Tesseract.js for free OCR text extraction and Groq AI (with llama-3.3-70b-versatile) for intelligent scoreboard parsing and point assignment.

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

### Latest Updates (Session 6)
- **Multiple Results Channels Support**: Bot can now monitor multiple channels for match screenshots
  - New `/setresultschannels` command allows setting up to 5 results channels
  - Bot monitors all configured channels simultaneously for automatic match detection
  - Admin-only command for flexible multi-channel setup
- **24/7 Uptime Support**: Added HTTP server with health endpoint for external monitoring
  - Health endpoint available at `/health` 
  - Returns bot status, uptime, and timestamp
  - Can be used with UptimeRobot or similar services to keep bot alive 24/7
  - URL displayed in console on startup: `https://workspace.anxpme.repl.co/health`
- **Enhanced Match Recording Output**: All match recording methods now display results in embeds with game IDs
  - `/recmanual` command now shows results in a formatted embed instead of plain text
  - Auto match record, `/recmanual`, and `/recordimage` all display game IDs for each player
  - Game IDs can be used with `/editgame` command to edit specific match records later
  - Makes it easier to track and correct match data

### Earlier Updates (Session 5)
- **Enhanced addpoints/editpoints Commands**: Added optional stat tracking
  - New optional parameters: kills, obj_time, mvp
  - Allows manual stat updates alongside point adjustments
  - Stats are stored in game history with unique IDs
- **Player Visibility Management**: New commands for controlling player visibility
  - `/unblacklist <ign>` - Remove player from blacklist
  - `/hide <ign> <action>` - Hide/unhide player from leaderboard
  - Hidden and blacklisted players automatically filtered from leaderboard
  - Visibility controls integrated with existing player management
- **Game Record Editing**: Ability to edit historical match records
  - `/editgame <game_id> <ign>` - Modify game record by unique ID
  - Can update kills, deaths, assists, obj_time, and MVP status
  - Every game record now has unique timestamp-based ID
  - Enables correction of data entry errors
- **Enhanced Data Structure**: Improved player record system
  - Added `blacklisted` and `hidden` flags to PlayerRecord
  - Unique game IDs generated for all match records (format: `game_<timestamp>_<random>`)
  - Better history tracking with persistent game identifiers

### Earlier Updates (Session 4)
- **Replaced Gemini with Groq AI**: Switched from Google Gemini to Groq AI for faster inference
  - Using llama-3.3-70b-versatile model for scoreboard parsing and point decisions
  - Groq provides ultra-fast inference speeds (hundreds of tokens/second)
  - Integrated groq-sdk package for Node.js
  - All AI functionality (OCR parsing and point assignment) now uses Groq
- **Added Leaderboard Sort Dropdown**: Interactive sorting options with emojis
  - Replaced button-based sorting with dropdown menu for cleaner UX
  - Sort by: Points 🏆, K/D ⚔️, Kills 🎯, Obj Time ⏱️, MVP 👑
  - Dropdown selection updates leaderboard display
  - Leaderboard title shows current sort mode

### Earlier Updates (Session 3)
- **Replaced Google Cloud Vision with Tesseract.js**: Switched to completely free OCR
  - Google Cloud Vision required billing to be enabled
  - Tesseract.js is open-source, works on Replit, no API key needed
  - Fully offline OCR processing with no costs
- **Using Gemini Free Tier**: Confirmed using Google Gemini API with free tier (15 requests/min, 1M tokens/day)
  - Gemini integration works natively on Replit
  - Optimized for JSON structured output with gemini-2.5-flash model
  - No API costs within free tier limits
- **Removed Crown Visual**: Removed gold crown decoration from 1st place leaderboard avatar
  - Simplified leaderboard rendering
  - Kept gold/silver/bronze frame colors for top 3 ranks

### Earlier Updates (Session 2)
- **Fixed Google Cloud Vision OCR**: Set up proper credentials loading for data scraping
  - Added credentials file loading with path resolution
  - OCR now works correctly with Google Cloud Vision API
- **Bot Status with Top 3 Players**: Bot presence shows live leaderboard leaders
  - Displays top 3 players with medals (🥇🥈🥉) and points
  - Shows Discord nicknames instead of user IDs
  - Implements 5-minute username caching to prevent rate limiting
- **Gold Crown on 1st Place Avatar**: Visual indicator for leaderboard leader
  - Custom-drawn crown shape in gold (#FFD700) on top-left of avatar
  - Replaces emoji with canvas paths for reliable rendering on all platforms
- **Profile Command**: Verified and working correctly
  - Shows player stats with avatar, points, KDA, and total kills

### Earlier Updates (Session 1)
- **Replaced OpenAI with Gemini**: Migrated from OpenAI API to Google Gemini (gemini-2.5-flash) for AI features
  - Created new GeminiService replacing OpenAIService
  - Updated scoreboard extraction and point decision logic to use Gemini
  - Removed OpenAI dependencies and added @google/genai package
  - Updated all prompts to work with Gemini's API format
- **Added Discord Avatar Display**: Leaderboard now shows Discord user avatars
  - Fetches and displays user avatars in leaderboard images
  - Falls back to placeholder circles when avatar unavailable
  - Maintains gold/silver/bronze frames for top 3 ranks
- **Enhanced recordscoreboard Command**: Updated to accept comprehensive player stats
  - Now accepts: player_name, kills, deaths, assists, negative (0/1), obj_time, rating
  - Gemini prompt considers K/D ratio, objective time, and rating for point decisions
  
### Earlier Changes
- Fixed package.json: Updated Google Cloud Vision from v3.2.0 to v4.3.3
- Added missing dependencies: reflect-metadata, rxjs
- Moved NestJS packages from devDependencies to dependencies
- Removed "type": "module" to match CommonJS configuration
- Fixed TypeScript issues: Added missing constants (IMAGE_WIDTH, IMAGE_HEIGHT, FONT_FAMILY)
- Fixed Discord.js type guards: Added isChatInputCommand() check for proper interaction handling
- Installed system dependencies for canvas: libuuid, cairo, pango, libpng, libjpeg, giflib, pixman
- Created .gitignore for Node.js project
- Configured workflow to run Discord bot

## Project Architecture

### Tech Stack
- **Framework**: NestJS with TypeScript
- **Discord**: discord.js v14
- **AI/ML**: Groq AI (llama-3.3-70b-versatile), Tesseract.js (free OCR)
- **Rendering**: Canvas API for leaderboard images with Discord avatars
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
│   ├── tesseract.service.ts    # OCR text extraction with Tesseract.js
│   ├── groq.service.ts         # AI scoreboard parsing with Groq
│   ├── points.service.ts       # Point management
│   ├── render.service.ts       # Leaderboard image rendering with avatars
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
- Monitors configured results channels for screenshot uploads (supports multiple channels)
- Uses Tesseract.js OCR to extract text from images
- Uses Groq AI to parse scoreboard data and validate format
- Automatically assigns points (-15 to +15) based on player performance
- Updates leaderboard and logs results

#### 2. Slash Commands
- `/leaderboard [sort_by]` - Display current leaderboard as an image (sort by: points, kd, kills, objective_time, assists, mvp)
- `/setign <ign>` - Link Discord account to in-game name
- `/addpoints <ign> <points> [kills] [obj_time] [mvp]` - Add points to a player with optional stats
- `/editpoints <ign> <points> [kills] [obj_time] [mvp]` - Set exact points for a player with optional stats
- `/removepoints <ign>` - Remove player from leaderboard
- `/unblacklist <ign>` - Remove a player from the blacklist
- `/hide <ign> <action>` - Hide or unhide a player from leaderboard
- `/editgame <game_id> <ign> [kills] [deaths] [assists] [obj_time] [mvp]` - Edit a specific game record by ID
- `/profile [player]` - Show player profile card
- `/recmanual <match_result> <player_stats...>` - Manually record match scoreboard with player stats
- `/recordimage <image> <player_tags...>` - Record match from image with player tagging
- `/blacklist <ign> <action>` - Manage player blacklist (add/remove/hide)
- `/resetleaderboard <category>` - Reset leaderboard by category
- `/setresultschannels <channel1> [channel2] [channel3] [channel4] [channel5]` - Set multiple results channels (Admin only)

#### 3. Leaderboard System
- Persistent JSON storage for player points
- Paginated display (10 players per page)
- Auto-updates every 60 seconds
- Interactive navigation with ◀ ▶ buttons
- **Interactive sorting**: Choose to sort by Points, K/D, Kills, Obj Time, or MVP
- Custom rendered images using Canvas with Discord avatars
- Shows user avatars when linked via /setign command

## Environment Variables

### Required Secrets (Already Configured)
- `DISCORD_TOKEN` - Discord bot authentication token
- `BOT_CLIENT_ID` - Discord bot application ID
- `DISCORD_GUILD_ID` - Discord server/guild ID
- `RESULTS_CHANNEL_ID` - Channel for match results
- `LOG_CHANNEL_ID` - Channel for bot logs
- `OWNER_ID` - Discord user ID of bot owner
- `GROQ_API_KEY` - Groq AI API key for llama-3.3-70b-versatile model

### Optional Configuration
- `UPDATE_INTERVAL_SECONDS` - Leaderboard update interval (default: 60)

## How It Works

1. **Image Upload**: User posts a game scoreboard screenshot in the results channel
2. **OCR Processing**: Tesseract.js extracts text from the image (completely free)
3. **AI Parsing**: Groq AI analyzes the text and extracts player stats (name, kills, deaths, assists, rating, obj_time)
4. **Point Assignment**: Groq AI assigns points based on performance (-15 to +15), considering K/D ratio, objective time, and rating
5. **Storage**: Points are added to the player's total in points.json
6. **Logging**: Match details are logged to the log channel
7. **Update**: Leaderboard is automatically updated and displayed with player avatars

## Running the Bot

The bot runs automatically via the configured workflow:
```bash
npm start
```

This executes: `ts-node -r tsconfig-paths/register src/main.ts`

### Keeping the Bot Alive 24/7

The bot includes an HTTP server with a health endpoint that can be used with monitoring services like UptimeRobot to keep it running continuously:

1. **Health Endpoint**: `https://workspace.anxpme.repl.co/health`
2. **How to use**:
   - Sign up for a free UptimeRobot account at https://uptimerobot.com
   - Create a new monitor with type "HTTP(s)"
   - Add the health endpoint URL
   - Set check interval (e.g., every 5 minutes)
   - The service will ping your bot regularly, keeping it alive 24/7

The health endpoint returns:
- Bot status (`ok`)
- Current timestamp
- Uptime in seconds
- Status message

## Development Notes

### TypeScript Configuration
- Module system: CommonJS
- Target: ES2020
- Decorators enabled for NestJS
- Strict mode: disabled for flexibility

### Dependencies
- Canvas rendering requires system libraries (installed via Nix)
- Tesseract.js for free OCR (no API key needed)
- Groq SDK (groq-sdk) for AI features
- Discord.js v14 with proper type guards

### Setup
1. **Groq AI API**:
   - Get a free API key from https://console.groq.com/
   - Uses llama-3.3-70b-versatile model for ultra-fast inference
   - Set GROQ_API_KEY environment variable
   
2. **Tesseract.js OCR** (completely free):
   - No setup required, works automatically
   - Open-source OCR library, no API keys needed
   - Processes images locally on the server

## User Preferences
None specified yet.
