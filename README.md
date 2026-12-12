# makefun-maze-game

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/tehpuxul-tech/makefun-maze-game/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/tehpuxul-tech/makefun-maze-game/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Verdant Gate** — a hedge-maze race against the clock. Explore a procedurally
grown hedge maze by lantern light: the golden gate's beacon is always visible
above the hedges, but the gate stays locked until you carry every Sun Key
hidden in the maze. Gems raise your score, purple bramble patches cost three
seconds, and the parchment map fills in cell by cell as you walk. Every run is
timed to the centisecond and every step is counted, with a par time, time
bonus and best-time tracking per level. Mazes grow level by level (21×10 up to
31×15, two Sun Keys from level 3).

Controls: WASD / arrow keys to walk, mouse hover to preview a dotted route,
click any reachable cell in the maze or on the map to walk there, R restarts
the level, M mutes the synthesized sound effects.

## Run it

```sh
node serve.ts   # then open http://localhost:8080
# or simply open game/index.html in a desktop browser — no network needed
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes game/, screenshots/, dossier.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
