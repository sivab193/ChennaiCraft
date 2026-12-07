# Chennai Grid Runner

This Flask dashboard turns one selected 1 km cell at a time from the bundled Chennai OpenMapTiles extract into a separate Paper world. It does not include or edit an existing Minecraft save.

## Start

From the ChennaiCraft repository root, double-click `Start-Chennai-Grid-Runner.command` or run:

```bash
./Start-Chennai-Grid-Runner.command
```

The launcher creates a Python 3.12 environment, installs `requirements.txt`, and opens <http://127.0.0.1:8765>. Install Java 25 or newer for Paper 26.3. Put `paper-26.3-273.jar` in the repository root before creating the world.

## Use

1. Read the [Minecraft EULA](https://www.minecraft.net/en-us/eula), check the consent box in the dashboard, then click **Create world**. This creates `ChennaiGridServer/` at the repository root.
2. Select a grid square or search by ID.
3. Click **Generate selected cell**. The completed cells are green, and the coverage bar shows completed and remaining cells across Chennai.
4. Start Paper and join `localhost:25566` from TLauncher.

Stop Paper before generating additional cells. The runner uses a separate `.grid-runner.lock` to keep generator jobs from overlapping; Amulet acquires the world's `session.lock` while it edits the save.

See the [main README](../README.md) for setup, agent connection, map-data attribution, and the full local workflow.
