# ChennaiCraft

Build Chennai into a Minecraft Java world one 1 km map cell at a time, inspect it on a local map, and optionally connect a Mineflayer agent to explore and build with you.

ChennaiCraft includes the agent, the Flask grid runner, and the Chennai MBTiles source data. It does not include a Paper server jar, generated world, or anyone's Minecraft save.

## Requirements

- macOS
- Node.js 18 or newer
- Python 3.12
- Java 25 or newer for Paper 26.3
- An internet connection for package installation and the map baselayer

Install the system dependencies with Homebrew:

```bash
brew install node python@3.12 openjdk@25
```

## Get the project

```bash
git clone https://github.com/sivab193/ChennaiCraft.git
cd ChennaiCraft
npm install
cp .env.example .env
```

The Chennai source extract is already in `chennaiData/`. Its source and attribution terms are documented in [`chennaiData/NOTICE.md`](chennaiData/NOTICE.md).

Download a Paper 26.3 server jar from [PaperMC](https://papermc.io/downloads/paper) and place it at the repository root as `paper-26.3-273.jar`. The jar and generated server files stay local and are ignored by Git.

## Generate Chennai cells

Double-click `Start-Chennai-Grid-Runner.command`, or start it from Terminal:

```bash
./Start-Chennai-Grid-Runner.command
```

On first launch the script creates a Python 3.12 environment and installs the runner requirements. It opens the dashboard at <http://127.0.0.1:8765>.

1. Read the [Minecraft EULA](https://www.minecraft.net/en-us/eula). Check the consent box in the dashboard to accept it, then click **Create world** to prepare the separate Chennai Paper world. The runner does not accept the EULA for you.
2. Select a square on the map or search for a cell ID such as `R47-C22`.
3. Click **Generate selected cell**. Completed cells turn green; the coverage bar shows how many cells are done and how many remain.
4. Generate more cells whenever you want. They are added to the same world and the dashboard remembers completion.

The map uses approximately one Minecraft block per ground metre. The 2020 zoom-14 extract includes roads, water, land use, and mapped building footprints; it does not contain aerial imagery, detailed building interiors, or a useful elevation model. Generation is CPU-bound and does not require a GPU.

## Join the generated world

In the dashboard click **Start server**. In TLauncher choose Minecraft Java 26.3 and join:

```text
localhost:25566
```

Enter your player name in the dashboard, then use **Make operator** and **Teleport to selected cell**. Stop the Paper server before generating more cells. The server binds to `127.0.0.1` and uses offline mode for the local test workflow; do not expose it to the internet.

## Connect the agent

The agent joins as a second player. It cannot attach directly to a single-player save. For Minecraft 26.3, use ViaProxy because the Mineflayer protocol version used here targets 26.1.

1. Download [ViaProxy 3.4.14](https://github.com/ViaVersion/ViaProxy/releases/tag/v3.4.14) and run it in a second Terminal window while the Chennai Paper server is running:

   ```bash
   java -jar ViaProxy-3.4.14.jar cli --target-address 127.0.0.1:25566 --target-version 26.3
   ```

   ViaProxy listens on port `25568` by default.
2. In `.env`, point the agent to ViaProxy:

   ```env
   MC_HOST=127.0.0.1
   MC_PORT=25568
   MC_USERNAME=AgentBot
   MC_AUTH=offline
   MC_VERSION=26.1
   ```

3. For natural-language commands, add an LLM API key in `.env`. Supported providers include Experiential Labs, OpenRouter, Groq, Cerebras, OpenAI, and Ollama. The built-in commands such as `chop 4 wood`, `mine 4 stone`, `follow`, and `status` work without an API key.
4. Start the agent:

   ```bash
   npm start
   ```

Issue commands in Minecraft chat or in the terminal prompt. See [How to Command the Bot](#how-to-command-the-bot) below.

## How to Command the Bot

Once `AgentBot` joins, send commands in Minecraft chat (`T`) or at the terminal prompt (`agent>`):

- `demo` — waves, chops two logs, and walks back to you
- `follow me`, `come here`, or `stop`
- `chop 6 oak logs and craft planks`
- `mine 8 stone`
- `guard me`
- `give me 4 oak_planks`
- `status` — shows position, health, food, and inventory

## Keep generated files local

Git ignores `.env`, Python environments, the Paper jar, logs, and the `ChennaiGridServer/` world directory. Your `.env` contains a private API key: do not commit it. The existing Marina world is not part of this repository and is not modified by the grid runner.

## Project layout

- `src/` — Mineflayer agent and deterministic Minecraft skills
- `chennai-grid-runner/` — Flask dashboard and OpenMapTiles-to-Minecraft generator
- `chennaiData/` — Chennai MBTiles input and attribution notice
- `Start-Chennai-Grid-Runner.command` — macOS setup and launch script
