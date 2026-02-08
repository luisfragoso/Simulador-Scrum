# Simulador Scrum

Web simulator to run full Scrum sprints with cards (events + impediments), ceremonies (planning/daily/review/retro) and metrics (velocity/burndown/happiness).

## Tech

- Backend: FastAPI (Python)
- Frontend: React + Vite + Tailwind
- Drag & drop: react-beautiful-dnd
- Charts: Recharts
- Runtime: Docker Compose

## Run with Docker

From project root:

```bash
docker compose up --build
```

- Frontend: http://localhost:3000
- Backend API: http://localhost:8000
- API docs: http://localhost:8000/docs

## Game flow (recommended)

1. Open http://localhost:3000/planning
2. Click **New Game** on Board if needed (or call API `POST /new-game`).
3. In **Planning**:
   - Estimate story points using Fibonacci buttons.
   - Select stories and click **Start Sprint** (calls `POST /start-sprint`).
4. Go to **Board**:
   - Drag stories to `In Progress` / `Done` (calls `POST /move-card`).
5. Go to **Daily**:
   - Click **Advance Day** (calls `POST /advance-day`).
   - Adjust task progress sliders (calls `POST /update-task-progress`).
   - Resolve impediments if a task is blocked (calls `POST /resolve-impediment`).
6. Go to **Review**:
   - See delivered stories and stakeholder feedback.
   - Click **End Sprint** (calls `POST /end-sprint`).
7. Go to **Retro**:
   - Add 3 improvements and apply them (calls `POST /apply-retro-improvement`).
   - Review velocity + burndown charts.

## Demo: 3 sprints (reproducible seeds)

If you want a deterministic demo, use the `seed` field on `POST /start-sprint`.

Example (Sprint 1):

```json
POST /start-sprint
{
  "selected_story_ids": [1,2,3,4,5],
  "sprint_length_days": 10,
  "buffer": 0.15,
  "seed": 101
}
```

Then:

- Call `POST /advance-day` repeatedly (10 times)
- Call `POST /end-sprint`

Repeat with seeds `202` and `303` for Sprint 2 and Sprint 3.

## Persistence

Persistence is **SQLite**.

- DB path (Docker): `./data/game.db` (mounted into the backend container)
- DB path (non-Docker default): `data/game.db`

Restarting containers will keep state.

To reset the game state:

- Use `POST /new-game`, or
- Stop containers and delete `./data/game.db` (and restart).
