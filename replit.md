# Discord Bot - Team Score Tracker

## Overview
This Discord bot, built with NestJS and TypeScript, automatically tracks game match scores from screenshots. It leverages Tesseract.js for free OCR and Groq AI (using llama-3.3-70b-versatile) for intelligent scoreboard parsing and point assignment. Its purpose is to automate player stat extraction, assign points based on performance, maintain a paginated leaderboard, and provide slash commands for manual score management. The project aims to provide a fully functional, 24/7 operational bot that enhances competitive gaming communities by automating scorekeeping and leaderboard management.

## User Preferences
None specified yet.

## System Architecture

### Tech Stack
- **Framework**: NestJS with TypeScript
- **Discord**: discord.js v14
- **AI/ML**: Groq AI (llama-3.3-70b-versatile), Tesseract.js (free OCR)
- **Rendering**: Node-Canvas for leaderboard images with Discord avatars
- **Runtime**: Node.js 20 with ts-node

### Core Features
- **Automatic Score Tracking**: Monitors multiple Discord channels for screenshot uploads, extracts text using Tesseract.js, parses scoreboard data with Groq AI, assigns performance-based points, updates the leaderboard, and logs results. Includes 2x image upscaling and noise reduction for enhanced OCR quality.
- **Slash Commands**: Comprehensive set of commands for leaderboard display, player management (IGN linking, adding/editing/removing points, blacklisting, hiding), game record editing, and manual score recording.
- **Leaderboard System**: Persistent JSON storage for player data, paginated display, auto-updates every 60 seconds, interactive sorting (Points, K/D, Kills, Obj Time, MVP), custom rendered images with Discord avatars, and visual indicators for top players.
- **24/7 Uptime Support**: Includes an HTTP server with a `/health` endpoint for external monitoring services like UptimeRobot to ensure continuous operation.
- **Enhanced Match Recording Output**: All match recording methods (automatic, manual, image-based) display results in formatted embeds with unique game IDs for easier tracking and editing.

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

## External Dependencies

- **Discord API**: Via `discord.js` for bot interaction, message handling, and user data.
- **Groq AI**: Used for intelligent scoreboard parsing and point assignment, utilizing the `llama-3.3-70b-versatile` model. Requires `GROQ_API_KEY`.
- **Tesseract.js**: Open-source JavaScript OCR library for extracting text from images.
- **Node-Canvas**: Used for rendering custom leaderboard images with avatars and text.