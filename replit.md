# Discord Bot - Team Score Tracker

## Overview
This Discord bot, built with NestJS and TypeScript, automatically tracks game match scores from screenshots. It leverages Tesseract.js for free OCR and Groq AI (using llama-3.3-70b-versatile) for intelligent scoreboard parsing and point assignment. Its purpose is to automate player stat extraction, assign points based on performance, maintain a paginated leaderboard, and provide slash commands for manual score management. The project aims to provide a fully functional, 24/7 operational bot that enhances competitive gaming communities by automating scorekeeping and leaderboard management.

## Recent Changes (October 12, 2025)
1. **Google Compute Engine Deployment** - Added comprehensive deployment setup for Google Cloud Platform (GCE) with automated scripts and documentation for 24/7 hosting. Includes PM2 process manager configuration, VM setup automation, and native module compilation on Ubuntu.
2. **Production Deployment Files** - Created `ecosystem.config.js` for PM2 configuration, `deploy-gce.sh` for automated GCE deployment, and `DEPLOYMENT-GCE.md` with comprehensive deployment instructions.
3. **Security Documentation** - Added `SECURITY-WARNING.md` with critical security guidance for handling Google Cloud credentials and removing sensitive data from git history.

## Recent Changes (October 11, 2025)
1. **Google AI Integration** - Added Google AI (Gemini 2.5 Flash) as the primary AI provider for scoreboard extraction and points calculation. Google Cloud Vision API is used for OCR when configured.
2. **AI Provider Switching** - Added `/switchai` slash command (Admin only) to switch between Google AI (Gemini) and Groq (Llama) for intelligent scoreboard parsing and point assignment.
3. **Dual AI Provider Support** - The bot now supports both Google AI and Groq AI, with Google AI set as the default provider. The system automatically falls back to Groq if Google AI is unavailable.

## Recent Changes (October 10, 2025)
1. **Animated Leaderboard with Glowing Avatars** - Implemented GIF animation mode with pulsing glow effects for top 3 players (gold, silver, bronze). Uses gifencoder for smooth 8-frame animations.
2. **Tier Group Display Fix** - Fixed tier groups not showing on leaderboard by ensuring tier roles are assigned before rendering.
3. **Enhanced Logging System** - Added table format logging for better data visualization, with support for success/error/warning/info messages.
4. **Environment Configuration** - Created comprehensive .env.example file documenting all required and optional environment variables.
5. **Documentation** - Created detailed README.md with setup instructions, feature descriptions, and deployment guides.
6. **Unified Match Results Display** - Implemented consistent text line format for all match recording embeds (/manrecord, /recordimage, /sendresults, and auto-record with tagging). Shows player stats (Kills, Deaths, Assists, Obj Time, MVP) with points added in a clean, readable format. Fixed undefined game ID issue by showing 'pending' for game IDs not yet generated.
7. **Result Embed Cleanup** - Simplified result channel embeds to show only image and title (removed footer and timestamp for cleaner display). Added purple color (#8943F9) to match other embeds.
8. **MVP Display Update** - Changed MVP indicator in console log tables from ⭐ to "Yes" for better readability.
9. **Tier Sort Option Added** - Added 'Tier' as a new sorting option in the leaderboard dropdown menu, allowing users to sort players by their tier ranking. When sorted by tier, the leaderboard displays tier names instead of points.
10. **Enhanced Match Result Format** - Updated match result embeds with conditional formatting: non-zero point players show stats in backticks with signed point values (e.g., `K:73` `D:40` `+15 pts`), while zero-point players display plain text (e.g., K:54 D:44 0 pts).

## User Preferences
- Logs should be displayed in table format for better readability
- Top 3 players should have glowing animations in GIF mode
- Environment variables should be well-documented

## System Architecture

### Tech Stack
- **Framework**: NestJS with TypeScript
- **Discord**: discord.js v14
- **AI/ML**: Google AI (Gemini 2.5 Flash - primary), Groq AI (llama-3.3-70b-versatile - optional), Google Cloud Vision API (OCR), Tesseract.js (free OCR)
- **Rendering**: Node-Canvas for leaderboard images with Discord avatars
- **Runtime**: Node.js 20 with ts-node

### Core Features
- **Automatic Score Tracking**: Monitors multiple Discord channels for screenshot uploads, extracts text using configurable OCR (Google Cloud Vision or Tesseract.js), parses scoreboard data with configurable AI (Google AI Gemini or Groq), assigns performance-based points, updates the leaderboard, and logs both results and OCR text to designated channels. Includes 2x image upscaling and noise reduction for enhanced OCR quality. OCR prompt includes "do not root change" instruction for accuracy.
- **Slash Commands**: Comprehensive set of commands for leaderboard display, player management (IGN linking, adding/editing/removing points, blacklisting, hiding), game record editing, manual score recording, and animation toggle.
- **Leaderboard System**: Persistent JSON storage for player data, paginated display with tier grouping and colored backgrounds, auto-updates every 60 seconds, interactive sorting (Points, K/D, Kills, Obj Time, MVP, Tier), custom rendered images with Discord avatars, and visual indicators for top players. Supports both static images and fully animated GIFs with pulsing glow effects for top 3 players (gold for 1st, silver for 2nd, bronze for 3rd).
- **24/7 Uptime Support**: Includes an HTTP server with a `/health` endpoint for external monitoring services like UptimeRobot to ensure continuous operation. Supports deployment to Google Compute Engine with PM2 process management for production-grade 24/7 hosting.
- **Enhanced Match Recording Output**: All match recording methods (automatic, manual, image-based) display results in formatted embeds with unique game IDs for easier tracking and editing. All embeds use consistent color code #8943F9.

### UI/UX Decisions
- Leaderboard uses custom rendered images with Discord avatars, gold/silver/bronze frames for top ranks.
- Interactive sorting is implemented via a dropdown menu for a cleaner user experience.
- Bot status displays live top 3 players with medals.

### System Design Choices
- **Free and Open-Source Focus**: Prioritizes free OCR (Tesseract.js) and cost-effective AI (Groq AI) to avoid recurring billing.
- **Modular NestJS Architecture**: Organizes code into services for Discord interaction, OCR, AI processing, point management, and rendering.
- **Persistent JSON Storage**: Simple, file-based storage for player points and game history.
- **Robust Image Processing**: Implements pre-processing steps like upscaling and noise reduction for reliable OCR.
- **Scalable Monitoring**: Health endpoint allows integration with external services for continuous uptime.
- **Performance Optimization**: Tier roles caching in memory with 5-minute TTL to reduce disk reads and improve performance.

## External Dependencies

- **Discord API**: Via `discord.js` for bot interaction, message handling, and user data.
- **Google AI (Gemini)**: Primary AI provider for intelligent scoreboard parsing and point assignment, using the `gemini-2.5-flash` model. Requires `GOOGLE_API_KEY`.
- **Groq AI**: Optional AI provider for intelligent scoreboard parsing and point assignment, utilizing the `llama-3.3-70b-versatile` model. Requires `GROQ_API_KEY`.
- **Google Cloud Vision API**: Cloud-based OCR for extracting text from images. Uses the same `GOOGLE_API_KEY`.
- **Tesseract.js**: Open-source JavaScript OCR library for extracting text from images (fallback when Google Vision is not configured).
- **Node-Canvas**: Used for rendering custom leaderboard images with avatars and text.