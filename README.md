# minecraft-agent

Fast LLM-powered Minecraft companion agent built on **Mineflayer** and **OpenAI-compatible fast LLM APIs** (OpenRouter, Groq, Cerebras, OpenAI, Ollama, etc.).

Unlike slow screen-scraping / virtual-mouse bots, `minecraft-agent` connects as a second player over the Minecraft Java protocol:
- **50ms real-time body** (`mineflayer`, `mineflayer-pathfinder`, `mineflayer-collectblock`) handles movement, pathfinding, block mining, swimming, and eating.
- **Fast LLM tool-calling brain** translates natural language instructions into multi-step actions (gather -> craft -> place -> give -> guard).

## Features

- **Dual instruction channels:** Command the bot from **in-game Minecraft chat (`T`)** or directly from the **terminal (`agent>`)**.
- **Works with any fast OpenAI-compatible API:** Configured for **OpenRouter** (`google/gemini-2.5-flash`) out of the box; swap `LLM_BASE_URL` and `LLM_MODEL` for Groq, Cerebras, Together, OpenAI, or local Ollama.
- **Zero-API-key quick commands:** Test movement and gathering immediately without an LLM key using `demo`, `wave`, `come`, `follow`, `guard`, `chop 4 wood`, `mine 4 stone`, `status`, or `stop`.
- **Lightweight survival reflexes:** Automatically eats food from inventory when hungry and swims up in water.

## Quick Setup (macOS / Linux / Windows)

### 1. Prerequisites
- **Node.js 18+** (tested on Node 20+ and Node 26)
- **Minecraft: Java Edition**

### 2. Install
```bash
git clone https://github.com/sivab193/minecraft-agent.git
cd minecraft-agent
npm install
cp .env.example .env
```

### 3. Configure `.env`
Add your OpenRouter (or other fast LLM) API key to `.env`:

```env
MC_HOST=localhost
MC_PORT=25565
MC_USERNAME=AgentBot
MC_AUTH=offline

LLM_API_KEY=sk-or-v1-your-key-here
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=google/gemini-2.5-flash
```

> **Note for Singleplayer ("Open to LAN"):**  
> Vanilla Java Edition *Open to LAN* enforces Microsoft auth (`online-mode=true`), which rejects `MC_AUTH=offline` bots (and signing the bot into your own Microsoft account kicks you out). Either:
> - **Recommended:** Run a local **PaperMC** or vanilla `server.jar` with `online-mode=false` in `server.properties` (you can copy your singleplayer world from `~/Library/Application Support/minecraft/saves/<World>` on macOS), **or**
> - Install a client LAN mod (such as **LAN Server Properties**) to allow `online-mode=false` on Open to LAN and set `MC_PORT` in `.env` to your LAN port.

### 4. Run
```bash
npm start
```

## How to Command the Bot

Once `AgentBot` spawns in your world, type instructions either in **Minecraft chat (`T`)** or the **terminal prompt (`agent>`)**:

- `demo` — waves at you, chops 2 logs, and walks back to you
- `follow me` / `come here` / `stop`
- `chop 6 oak logs and craft planks`
- `mine 8 stone`
- `guard me` — follows you and attacks nearby hostile mobs
- `give me 4 oak_planks`
- `status` — prints position, health, food, and inventory

## Architecture

- `src/index.js` — Mineflayer connection lifecycle, survival reflexes, chat & CLI input.
- `src/agent.js` — OpenAI-compatible multi-step tool-calling loop and fast built-in commands.
- `src/skills.js` — Deterministic Mineflayer skills (`collectBlocks`, `craftItem`, `followPlayer`, `startGuardMode`, `placeBlockNear`, `giveItemsToPlayer`, `getStateSummary`, etc.).
