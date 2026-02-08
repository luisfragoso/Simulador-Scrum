from __future__ import annotations

import math
import random
import statistics
import os
import sqlite3
import time
from typing import Any, Dict, List, Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


StoryPoints = Literal[1, 2, 3, 5, 8, 13]
UserStoryStatus = Literal["backlog", "sprint", "in_progress", "qa", "done"]
TaskStatus = Literal["todo", "in_progress", "done", "blocked"]
EventType = Literal["positive", "negative", "neutral"]
Difficulty = Literal["easy", "normal", "hard"]
TaskRole = Literal[
    "dev",
    "dev_sr",
    "dev_jr",
    "qa",
    "qa_sr",
    "qa_jr",
    "architect",
    "po",
    "ux",
    "scrum_master",
]


class UserStory(BaseModel):
    id: int
    title: str
    description: str
    story_points: StoryPoints
    priority: int = Field(ge=1, le=100)
    status: UserStoryStatus = "backlog"
    depends_on: List[int] = Field(default_factory=list)
    dependencies: List["StoryDependency"] = Field(default_factory=list)
    kind: Literal["feature", "defect", "business_dependency"] = "feature"
    defect_id: Optional[int] = None
    assigned_role: Optional[TaskRole] = None
    assigned_to: Optional[str] = None
    assigned_to_list: List[str] = Field(default_factory=list)


class Task(BaseModel):
    id: int
    story_id: int
    description: str
    role: TaskRole = "dev_jr"
    hours_estimate: float = Field(gt=0)
    status: TaskStatus = "todo"
    assigned_to: Optional[str] = None


class Collaborator(BaseModel):
    id: str
    name: str
    role: TaskRole
    availability: float = Field(default=1.0, ge=0.0, le=1.0)


class Impediment(BaseModel):
    id: int
    type: Optional[str] = None
    reason: Optional[str] = None
    description: str
    impact_days: int = Field(ge=0)
    affected_tasks: List[int] = Field(default_factory=list)


DependencyType = Literal["api", "datos", "ux", "infra", "negocio"]


class StoryDependency(BaseModel):
    story_id: int
    type: DependencyType
    reason: str


UserStory.model_rebuild()


class ImpedimentCard(BaseModel):
    name: str
    description: str
    effect: Dict[str, Any] = Field(default_factory=dict)


class EventCard(BaseModel):
    type: EventType
    description: str
    effect: Dict[str, Any] = Field(default_factory=dict)


class Defect(BaseModel):
    id: int
    title: str
    description: str
    severity: Literal["low", "medium", "high"] = "low"
    story_id: Optional[int] = None
    work_item_story_id: Optional[int] = None
    status: Literal["open", "fixed"] = "open"


class GameState(BaseModel):
    backlog: List[UserStory] = Field(default_factory=list)
    sprint_backlog: List[UserStory] = Field(default_factory=list)
    in_progress: List[UserStory] = Field(default_factory=list)
    qa: List[UserStory] = Field(default_factory=list)
    done: List[UserStory] = Field(default_factory=list)

    completed_story_ids: List[int] = Field(default_factory=list)

    tasks: List[Task] = Field(default_factory=list)
    task_remaining_hours: Dict[int, float] = Field(default_factory=dict)
    impediments: List[Impediment] = Field(default_factory=list)
    impediment_remaining_days: Dict[int, int] = Field(default_factory=dict)
    recent_events: List[EventCard] = Field(default_factory=list)

    event_deck: List[EventCard] = Field(default_factory=list)
    event_discard: List[EventCard] = Field(default_factory=list)
    impediment_deck: List[ImpedimentCard] = Field(default_factory=list)
    impediment_discard: List[ImpedimentCard] = Field(default_factory=list)

    capacity_penalties: List[Dict[str, Any]] = Field(default_factory=list)
    current_sprint_velocity_bonus: float = 0.0
    next_sprint_velocity_bonus: float = 0.0

    current_sprint_days: int = 0
    sprint_length_days: int = 10
    team_capacity_hours_per_day: float = 24.0

    sim_accumulated_team_hours: float = 0.0

    hours_per_person_per_day: float = 6.0
    team_members: Dict[TaskRole, int] = Field(
        default_factory=lambda: {"dev_jr": 4, "qa_jr": 1, "architect": 1, "ux": 0}
    )

    role_availability: Dict[TaskRole, float] = Field(default_factory=dict)

    team_roster: List[Collaborator] = Field(default_factory=list)
    story_assignees: Dict[int, str] = Field(default_factory=dict)

    backlog_size_setting: int = 40

    project_total_sprints: int = 1

    role_capacity_ratios: Dict[TaskRole, float] = Field(
        default_factory=lambda: {"dev": 0.7, "qa": 0.2, "architect": 0.1, "ux": 0.0}
    )

    velocity_history: List[float] = Field(default_factory=list)
    burndown_data: List[Dict[str, Any]] = Field(default_factory=list)

    team_happiness: float = 100.0

    wip_limit_in_progress: int = 3
    wip_limit_qa: int = 2
    multitasking_penalty_per_extra: float = 0.15
    last_daily_effects: Dict[str, Any] = Field(default_factory=dict)

    difficulty: Difficulty = "normal"

    dod_strictness: float = 0.65
    tech_debt: float = 0.0
    defects: List[Defect] = Field(default_factory=list)
    defect_history: List[Dict[str, Any]] = Field(default_factory=list)

    stakeholder_mood: float = 70.0
    scope_creep_count: int = 0

    score_history: List[Dict[str, Any]] = Field(default_factory=list)

    unlocked_achievements: List[str] = Field(default_factory=list)
    achievement_history: List[Dict[str, Any]] = Field(default_factory=list)

    sprint_active: bool = False
    sprint_committed_story_ids: List[int] = Field(default_factory=list)
    sprint_committed_points: int = 0
    rng_seed: Optional[int] = None

    next_story_id: int = 1
    next_task_id: int = 1
    next_impediment_id: int = 1
    next_defect_id: int = 1


class NewGameRequest(BaseModel):
    team_capacity_hours_per_day: float = Field(default=24.0, gt=0)
    hours_per_person_per_day: float = Field(default=6.0, gt=0)
    team_members: Dict[TaskRole, int] = Field(default_factory=dict)
    role_availability: Dict[TaskRole, float] = Field(default_factory=dict)
    difficulty: Difficulty = "normal"
    sprint_length_days: int = 10
    backlog_size: int = Field(default=40, gt=0)
    wip_limit_in_progress: Optional[int] = Field(default=None, ge=0, le=20)
    wip_limit_qa: Optional[int] = Field(default=None, ge=0, le=20)


class SetDifficultyRequest(BaseModel):
    difficulty: Difficulty


class AddStoryRequest(BaseModel):
    title: str
    description: str
    story_points: StoryPoints
    priority: int = Field(ge=1, le=100)


class StartSprintRequest(BaseModel):
    selected_story_ids: List[int] = Field(default_factory=list)
    sprint_length_days: int = Field(default=10, gt=0)
    buffer: float = Field(default=0.15, ge=0.0, le=1.0)
    seed: Optional[int] = None
    story_roles: Dict[int, TaskRole] = Field(default_factory=dict)


class AdvanceDayRequest(BaseModel):
    seed: Optional[int] = None


class EndSprintRequest(BaseModel):
    seed: Optional[int] = None


class ResolveImpedimentRequest(BaseModel):
    id: int
    reduce_days: int = Field(default=1, gt=0)


class RetroImprovementRequest(BaseModel):
    text: str


ColumnName = Literal["backlog", "sprint_backlog", "in_progress", "qa", "done"]


class MoveCardRequest(BaseModel):
    column_from: ColumnName
    column_to: ColumnName
    card_id: int


class EstimateStoryPointsRequest(BaseModel):
    story_id: int
    story_points: StoryPoints


class UpdateTaskProgressRequest(BaseModel):
    task_id: int
    percent_complete: float = Field(ge=0.0, le=100.0)


class SimulateTickRequest(BaseModel):
    seconds: float = Field(gt=0.0, le=60.0)


class AssignStoryCollaboratorRequest(BaseModel):
    story_id: int
    collaborator_id: Optional[str] = None


class ModifyStoryCollaboratorsRequest(BaseModel):
    story_id: int
    collaborator_id: str


class AssignStoryTasksRequest(BaseModel):
    story_id: int


app = FastAPI(title="Simulador Scrum API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


GAME_STATE = GameState()


def _db_path() -> str:
    return os.getenv("GAME_DB_PATH", os.path.join("data", "game.db"))


def _init_db() -> None:
    path = _db_path()
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with sqlite3.connect(path) as conn:
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
        except Exception:
            pass
        conn.execute(
            "CREATE TABLE IF NOT EXISTS game_state (id INTEGER PRIMARY KEY AUTOINCREMENT, state_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"
        )
        conn.commit()


def _open_defects_count() -> int:
    return sum(1 for d in GAME_STATE.defects if d.status == "open")


def _difficulty_config() -> Dict[str, float]:
    d = GAME_STATE.difficulty
    if d == "easy":
        return {
            "event_chance": 0.22,
            "impediment_chance": 0.28,
            "bug_base": 0.05,
            "multitasking_penalty_mult": 0.85,
        }

    if d == "hard":
        return {
            "event_chance": 0.40,
            "impediment_chance": 0.48,
            "bug_base": 0.11,
            "multitasking_penalty_mult": 1.15,
        }

    return {
        "event_chance": 0.30,
        "impediment_chance": 0.35,
        "bug_base": 0.08,
        "multitasking_penalty_mult": 1.0,
    }


def _capacity_bucket_for_role(role: TaskRole) -> TaskRole:
    if role in ("dev_sr", "dev_jr"):
        return "dev"
    if role in ("qa_sr", "qa_jr"):
        return "qa"
    if role in ("po", "scrum_master"):
        return None
    return role


def _hours_multiplier_for_role(role: TaskRole) -> float:
    if role == "dev_sr":
        return 0.8
    if role == "dev_jr":
        return 1.25
    if role == "qa_sr":
        return 0.9
    if role == "qa_jr":
        return 1.15
    # PO / Scrum Master should have very low delivery throughput.
    # Keep them in roster for realism, but they should not be used as primary assignees
    # for delivery tasks.
    if role == "po":
        return 5.0
    if role == "scrum_master":
        return 6.5
    return 1.0


def _role_capacity_budgets() -> Dict[TaskRole, float]:
    total = float(GAME_STATE.team_capacity_hours_per_day) * float(_current_capacity_multiplier())

    roster = list(GAME_STATE.team_roster or [])
    if roster:
        # Use actual roster composition and availability to compute role budgets.
        per_bucket: Dict[str, float] = {"dev": 0.0, "qa": 0.0, "architect": 0.0, "ux": 0.0}
        for c in roster:
            bucket = _capacity_bucket_for_role(getattr(c, "role", "dev"))
            if bucket not in per_bucket:
                continue
            per_bucket[bucket] += max(0.0, min(1.0, float(getattr(c, "availability", 1.0))))
        s = sum(per_bucket.values())
        if s <= 0:
            return {"dev": 0.0, "qa": 0.0, "architect": 0.0, "ux": 0.0}
        return {
            "dev": round(total * (per_bucket["dev"] / s), 2),
            "qa": round(total * (per_bucket["qa"] / s), 2),
            "architect": round(total * (per_bucket["architect"] / s), 2),
            "ux": round(total * (per_bucket["ux"] / s), 2),
        }

    ratios = GAME_STATE.role_capacity_ratios or {"dev": 0.7, "qa": 0.2, "architect": 0.1, "ux": 0.0}
    dev = max(0.0, float(ratios.get("dev", 0.0)))
    qa = max(0.0, float(ratios.get("qa", 0.0)))
    arch = max(0.0, float(ratios.get("architect", 0.0)))
    ux = max(0.0, float(ratios.get("ux", 0.0)))
    s = dev + qa + arch + ux
    if s <= 0:
        dev, qa, arch, ux, s = 0.7, 0.2, 0.1, 0.0, 1.0
    return {
        "dev": round(total * dev, 2),
        "qa": round(total * qa, 2),
        "architect": round(total * arch, 2),
        "ux": round(total * ux, 2),
    }


def _speed_multiplier_for_collaborator_role(role: TaskRole) -> float:
    # Convert an hours-multiplier (hours needed) into a speed multiplier (work per hour).
    # dev_sr needs fewer hours -> higher speed; dev_jr needs more hours -> lower speed.
    hm = float(_hours_multiplier_for_role(role))
    if hm <= 0:
        return 1.0
    return 1.0 / hm


def _complexity_multiplier_for_story_points(sp: int) -> float:
    # Scale time by story points (Fibonacci): lower SP -> faster, higher SP -> slower.
    # Baseline at 5 pts.
    try:
        v = float(sp)
    except Exception:
        v = 5.0
    return max(0.2, v / 5.0)


def _advance_calendar_day(seed: Optional[int] = None) -> None:
    # Calendar-only day advance: applies events/impediment ticking and daily effects,
    # but does NOT burn task_remaining_hours. Task burning is handled by simulate-tick.
    if not GAME_STATE.sprint_active:
        return

    if GAME_STATE.current_sprint_days >= GAME_STATE.sprint_length_days:
        return

    GAME_STATE.current_sprint_days += 1
    rng = _rng_for(day=GAME_STATE.current_sprint_days, seed_override=seed)

    _maybe_spawn_business_dependency(rng=rng)

    GAME_STATE.recent_events = []
    GAME_STATE.last_daily_effects = {}

    blocked_by_dependency_story_ids: set[int] = set()
    blocked_by_dependency_details: list[dict[str, Any]] = []
    done_ids = {int(s.id) for s in GAME_STATE.done}
    done_ids |= {int(sid) for sid in (GAME_STATE.completed_story_ids or [])}
    for s in GAME_STATE.in_progress + GAME_STATE.qa + GAME_STATE.sprint_backlog:
        deps_objs = list(getattr(s, "dependencies", None) or [])
        deps_ids = list(getattr(s, "depends_on", None) or [])
        if deps_objs and not deps_ids:
            try:
                deps_ids = [int(d.story_id) for d in deps_objs]
            except Exception:
                deps_ids = deps_ids

        missing_ids = [int(d) for d in deps_ids if int(d) not in done_ids]
        missing_deps: list[dict[str, Any]] = []
        if deps_objs:
            try:
                for d in deps_objs:
                    sid = int(getattr(d, "story_id", 0))
                    if sid in done_ids:
                        continue
                    missing_deps.append(
                        {
                            "story_id": sid,
                            "type": getattr(d, "type", None),
                            "reason": getattr(d, "reason", None),
                        }
                    )
            except Exception:
                missing_deps = []

        if missing_ids:
            blocked_by_dependency_story_ids.add(int(s.id))
            blocked_by_dependency_details.append(
                {
                    "story_id": int(s.id),
                    "missing_dependency_story_ids": sorted(missing_ids),
                    "missing_dependencies": missing_deps,
                }
            )
    if blocked_by_dependency_story_ids:
        GAME_STATE.last_daily_effects["blocked_by_dependency_story_ids"] = sorted(
            list(blocked_by_dependency_story_ids)
        )
        GAME_STATE.last_daily_effects["blocked_by_dependency"] = sorted(
            blocked_by_dependency_details, key=lambda x: int(x.get("story_id", 0))
        )

    _tick_capacity_penalties()

    if rng.random() < float(_difficulty_config()["event_chance"]):
        card = draw_random_event_internal(rng=rng)
        if card is not None:
            if isinstance(card, EventCard):
                GAME_STATE.recent_events.append(card)
            else:
                GAME_STATE.recent_events.append(
                    EventCard(type="negative", description=card.description, effect=card.effect)
                )

    velocity_bonus = 0.0
    for e in GAME_STATE.recent_events:
        v = e.effect.get("velocity_bonus")
        if v is not None:
            velocity_bonus += float(v)

    # Tick impediments down by 1 day
    for imp in list(GAME_STATE.impediments):
        remaining = GAME_STATE.impediment_remaining_days.get(imp.id, imp.impact_days)
        if remaining > 0:
            GAME_STATE.impediment_remaining_days[imp.id] = remaining - 1
        else:
            GAME_STATE.impediment_remaining_days.pop(imp.id, None)

    progress_multiplier = (1.0 + velocity_bonus + GAME_STATE.current_sprint_velocity_bonus) * _current_capacity_multiplier()
    progress_multiplier *= _defect_rework_multiplier()

    role_budgets = _role_capacity_budgets()
    GAME_STATE.last_daily_effects["role_capacity_budgets"] = {
        k: round(v, 2) for k, v in role_budgets.items()
    }

    in_progress_count = len(GAME_STATE.in_progress)
    qa_count = len(GAME_STATE.qa)
    wip_limit_in_progress = int(GAME_STATE.wip_limit_in_progress)
    wip_limit_qa = int(getattr(GAME_STATE, "wip_limit_qa", 2) or 2)
    qa_wip_exceeded = qa_count > wip_limit_qa
    total_wip = in_progress_count + qa_count
    total_wip_limit = max(0, wip_limit_in_progress) + max(0, wip_limit_qa)
    if total_wip > total_wip_limit:
        extras = total_wip - total_wip_limit
        penalty = float(GAME_STATE.multitasking_penalty_per_extra) * float(extras)
        penalty *= float(_difficulty_config()["multitasking_penalty_mult"])
        penalty = max(0.0, min(0.9, penalty))
        progress_multiplier *= 1.0 - penalty
        GAME_STATE.team_happiness = max(0.0, GAME_STATE.team_happiness - (2.0 * extras))
        GAME_STATE.last_daily_effects.update(
            {
                "wip_exceeded": True,
                "wip_limit_in_progress": wip_limit_in_progress,
                "wip_limit_qa": wip_limit_qa,
                "in_progress": in_progress_count,
                "qa": qa_count,
                "wip_total": total_wip,
                "wip_total_limit": total_wip_limit,
                "multitasking_penalty": round(penalty, 3),
                "difficulty": GAME_STATE.difficulty,
            }
        )
    else:
        GAME_STATE.last_daily_effects.update(
            {
                "wip_exceeded": False,
                "wip_limit_in_progress": wip_limit_in_progress,
                "wip_limit_qa": wip_limit_qa,
                "in_progress": in_progress_count,
                "qa": qa_count,
                "wip_total": total_wip,
                "wip_total_limit": total_wip_limit,
                "multitasking_penalty": 0.0,
                "difficulty": GAME_STATE.difficulty,
            }
        )

    _recalculate_burndown()


def _compute_insights(
    *,
    accepted_story_points: int,
    open_defects: int,
    score_breakdown: Dict[str, Any],
) -> List[Dict[str, Any]]:
    insights: List[Dict[str, Any]] = []

    committed_total = max(0, int(GAME_STATE.sprint_committed_points))
    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    committed_feature_points = sum(
        s.story_points
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.qa + GAME_STATE.done)
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    committed_feature_points = max(0, int(committed_feature_points))
    accepted = max(0, int(accepted_story_points))
    predictability = (
        (float(accepted) / float(committed_feature_points))
        if committed_feature_points > 0
        else 0.0
    )

    capacity_points = float(_points_capacity_estimate(int(GAME_STATE.sprint_length_days)))
    overcommit_ratio = (float(committed_total) / capacity_points) if capacity_points > 0 else 0.0

    stakeholder_mood = float(GAME_STATE.stakeholder_mood)
    tech_debt = float(GAME_STATE.tech_debt)
    scope_creep_count = int(GAME_STATE.scope_creep_count)
    happiness = float(GAME_STATE.team_happiness)

    committed_story_count = len(committed_set)
    done_story_count = len([s for s in GAME_STATE.done if s.id in committed_set])
    completion_ratio = (float(done_story_count) / float(committed_story_count)) if committed_story_count > 0 else 0.0

    done_committed_ids = {s.id for s in GAME_STATE.done if s.id in committed_set}
    carryover_story_ids = [sid for sid in committed_set if sid not in done_committed_ids]
    carryover_story_count = max(0, int(len(carryover_story_ids)))
    carryover_points = int(
        sum(
            int(getattr(_find_story_by_id(int(sid)), "story_points", 0) or 0)
            for sid in carryover_story_ids
            if _find_story_by_id(int(sid)) is not None
        )
    )

    # QA bottleneck signal: QA work remaining in committed stories
    qa_remaining = 0.0
    for t in GAME_STATE.tasks:
        if t.story_id not in committed_set:
            continue
        if getattr(t, "role", "dev") != "qa":
            continue
        rem = float(GAME_STATE.task_remaining_hours.get(t.id, 0.0))
        if rem > 0:
            qa_remaining += rem

    if overcommit_ratio > 1.2:
        insights.append(
            {
                "level": "warning",
                "title": "Sobrecompromiso",
                "message": f"Comprometiste {committed_total} pts vs capacidad ~{int(round(capacity_points))} pts.",
                "recommendation": "Compromete más cerca de la capacidad (o reduce el scope creep) para mejorar la predictibilidad.",
            }
        )

    if committed_feature_points > 0 and predictability < 0.75:
        insights.append(
            {
                "level": "warning",
                "title": "Baja predictibilidad",
                "message": f"Aceptado/Comprometido es {round(predictability, 2)}.",
                "recommendation": "Reduce WIP, limita el scope creep y haz historias más pequeñas.",
            }
        )

    if committed_story_count > 0 and completion_ratio < 0.5:
        insights.append(
            {
                "level": "warning",
                "title": "Bajo cumplimiento",
                "message": f"Se completaron {done_story_count}/{committed_story_count} historias comprometidas ({int(round(completion_ratio * 100))}%).",
                "recommendation": "Reduce el compromiso y el WIP. Prioriza terminar historias antes de iniciar nuevas (y evita acumular QA).",
            }
        )

    if int(open_defects) > 0:
        insights.append(
            {
                "level": "warning",
                "title": "Defectos abiertos",
                "message": f"Hay {int(open_defects)} defectos abiertos que generan retrabajo.",
                "recommendation": "Reserva tiempo para corregir defectos y mejorar la Definición de Hecho (pruebas/automatización de QA).",
            }
        )

    if tech_debt >= 12.0:
        insights.append(
            {
                "level": "warning",
                "title": "Deuda técnica alta",
                "message": f"La deuda técnica es {round(tech_debt, 1)}.",
                "recommendation": "Agrega tareas de refactorización y evita apresurar historias sin Definición de Hecho.",
            }
        )

    if len(GAME_STATE.defect_history) >= 2:
        last = float(GAME_STATE.defect_history[-1].get("tech_debt", tech_debt))
        prev = float(GAME_STATE.defect_history[-2].get("tech_debt", tech_debt))
        if last > prev + 1.0:
            insights.append(
                {
                    "level": "info",
                    "title": "Deuda en aumento",
                    "message": f"La deuda técnica aumentó de {round(prev, 1)} a {round(last, 1)}.",
                    "recommendation": "Considera un sprint de mantenimiento o dedicar capacidad a refactorizar.",
                }
            )

    if stakeholder_mood < 45.0:
        insights.append(
            {
                "level": "warning",
                "title": "Ánimo bajo de stakeholders",
                "message": f"El ánimo de stakeholders es {round(stakeholder_mood, 0)}.",
                "recommendation": "Entrega incrementos más pequeños y protege el sprint del scope creep.",
            }
        )
    elif stakeholder_mood > 80.0:
        insights.append(
            {
                "level": "good",
                "title": "Stakeholders satisfechos",
                "message": f"El ánimo de stakeholders es {round(stakeholder_mood, 0)}.",
                "recommendation": "Mantén alta la predictibilidad y la calidad para sostener la confianza.",
            }
        )

    if scope_creep_count >= 2:
        insights.append(
            {
                "level": "info",
                "title": "Scope creep detectado",
                "message": f"El scope creep agregó {scope_creep_count} historias en este sprint.",
                "recommendation": "Negocia trade-offs: intercambia alcance en vez de solo agregarlo.",
            }
        )

    if qa_remaining >= 6.0:
        insights.append(
            {
                "level": "warning",
                "title": "Cuello de botella en QA",
                "message": f"Trabajo restante de QA: ~{round(qa_remaining, 1)} horas.",
                "recommendation": "Reduce WIP, apoya a QA (pairing) y evita iniciar nuevo trabajo de desarrollo hasta que QA se ponga al día.",
            }
        )

    if happiness < 55.0:
        insights.append(
            {
                "level": "warning",
                "title": "Riesgo de sostenibilidad del equipo",
                "message": f"La felicidad del equipo es {round(happiness, 0)}.",
                "recommendation": "Reduce el sobrecompromiso y las interrupciones; refuerza límites WIP.",
            }
        )

    total_score = int(score_breakdown.get("total_score", 0))
    if (
        total_score >= 420
        and committed_feature_points > 0
        and predictability >= 0.90
        and completion_ratio >= 0.90
        and carryover_story_count == 0
    ):
        insights.append(
            {
                "level": "good",
                "title": "Sprint excelente",
                "message": f"Puntaje total: {total_score}.",
                "recommendation": "Sigue haciendo lo que funciona: alcance estable + calidad + predictibilidad.",
            }
        )
    elif total_score >= 420 and (carryover_story_count > 0 or completion_ratio < 0.90):
        insights.append(
            {
                "level": "info",
                "title": "Puntaje alto, pero con trabajo sin terminar",
                "message": f"Puntaje total: {total_score}. Cumplimiento: {int(round(completion_ratio * 100))}%. Quedaron {carryover_story_count} historias sin completar (≈{carryover_points} pts).",
                "recommendation": "Para que el sprint sea realmente 'excelente', reduce WIP y termina historias antes de iniciar nuevas (especialmente si se acumula QA).",
            }
        )

    if not insights:
        insights.append(
            {
                "level": "info",
                "title": "Sin riesgos mayores detectados",
                "message": "Tu sprint luce estable.",
                "recommendation": "Intenta mejorar la predictibilidad y reducir la deuda técnica con el tiempo.",
            }
        )

    return insights


def _evaluate_achievements(
    *,
    sprint_number: int,
    committed_points: int,
    accepted_points: int,
    open_defects: int,
    tech_debt: float,
    happiness: float,
    scope_creep_count: int,
    total_score: int,
    sprint_length_days: int,
) -> List[str]:
    newly_unlocked: List[str] = []
    already = set(GAME_STATE.unlocked_achievements)

    committed = max(0, int(committed_points))
    accepted = max(0, int(accepted_points))
    predictability_ratio = (float(accepted) / float(committed)) if committed > 0 else 0.0

    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    committed_story_count = len(committed_set)
    done_story_count = len([s for s in GAME_STATE.done if s.id in committed_set])
    completion_ratio = (float(done_story_count) / float(committed_story_count)) if committed_story_count > 0 else 0.0

    # Umbrales de entrega: sin un mínimo de cumplimiento, no tiene sentido premiar alcance/calidad/sostenibilidad.
    min_delivery_ok = completion_ratio >= 0.70
    high_delivery_ok = completion_ratio >= 0.90

    rules: List[tuple[str, bool]] = [
        ("First Sprint", sprint_number >= 1),
        ("Predictable", high_delivery_ok and predictability_ratio >= 0.90),
        ("Quality First", min_delivery_ok and int(open_defects) == 0 and float(tech_debt) <= 8.0),
        ("Sustainable", min_delivery_ok and float(happiness) >= 80.0),
        (
            "No Overcommit",
            min_delivery_ok
            and committed <= int(_points_capacity_estimate(int(sprint_length_days)) * 1.05)
            and predictability_ratio >= 0.80,
        ),
        ("Scope Guard", min_delivery_ok and int(scope_creep_count) == 0),
        ("High Score", min_delivery_ok and int(total_score) >= 350),
    ]

    for name, ok in rules:
        if ok and name not in already:
            newly_unlocked.append(name)
            already.add(name)

    return newly_unlocked


def _recalculate_last_sprint_achievements() -> None:
    # Recalcula logros usando el estado actual (típicamente post end-sprint).
    sprint_number = int(len(GAME_STATE.velocity_history))

    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    committed_feature_points = sum(
        s.story_points
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.qa + GAME_STATE.done)
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    committed_feature_points = max(0, int(committed_feature_points))

    open_defects = _open_defects_count()
    acceptance_rate = 1.0 - (0.04 * open_defects) - (0.15 * (1.0 - float(GAME_STATE.dod_strictness)))
    acceptance_rate = max(0.4, min(1.0, acceptance_rate))

    done_points = sum(
        s.story_points
        for s in GAME_STATE.done
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    accepted_points = int(round(float(done_points) * acceptance_rate))

    committed_story_count = len(committed_set)
    done_story_count = len([s for s in GAME_STATE.done if s.id in committed_set])
    completion_ratio = (
        (float(done_story_count) / float(committed_story_count)) if committed_story_count > 0 else 0.0
    )

    score_breakdown = _compute_score_breakdown(
        committed_points=int(committed_feature_points),
        accepted_points=int(accepted_points),
        completion_ratio=float(completion_ratio),
        open_defects=int(open_defects),
        tech_debt=float(GAME_STATE.tech_debt),
        happiness=float(GAME_STATE.team_happiness),
        stakeholder_mood=float(GAME_STATE.stakeholder_mood),
        scope_creep_count=int(GAME_STATE.scope_creep_count),
    )

    newly_unlocked = _evaluate_achievements(
        sprint_number=int(sprint_number),
        committed_points=int(GAME_STATE.sprint_committed_points),
        accepted_points=int(accepted_points),
        open_defects=int(open_defects),
        tech_debt=float(GAME_STATE.tech_debt),
        happiness=float(GAME_STATE.team_happiness),
        scope_creep_count=int(GAME_STATE.scope_creep_count),
        total_score=int(score_breakdown["total_score"]),
        sprint_length_days=int(GAME_STATE.sprint_length_days),
    )

    # Reemplaza los logros de este sprint en el historial.
    GAME_STATE.achievement_history = [
        a
        for a in (GAME_STATE.achievement_history or [])
        if int(a.get("sprint", -1)) != int(sprint_number)
    ]
    for a in newly_unlocked:
        GAME_STATE.achievement_history.append({"sprint": int(sprint_number), "achievement": a})

    # Reconstruye la lista de logros desbloqueados a partir del historial.
    uniq: List[str] = []
    seen: set[str] = set()
    for a in (GAME_STATE.achievement_history or []):
        name = a.get("achievement")
        if not name:
            continue
        name = str(name)
        if name in seen:
            continue
        seen.add(name)
        uniq.append(name)
    GAME_STATE.unlocked_achievements = uniq


@app.post("/recalculate-last-sprint-achievements", response_model=GameState)
def recalculate_last_sprint_achievements() -> GameState:
    _recalculate_last_sprint_achievements()
    _save_state()
    return GAME_STATE


@app.post("/add-story-collaborator", response_model=GameState)
def add_story_collaborator(payload: ModifyStoryCollaboratorsRequest) -> GameState:
    story = _find_story_by_id(int(payload.story_id))
    if story is None:
        raise HTTPException(status_code=404, detail="Story not found")

    collab = next((c for c in GAME_STATE.team_roster if c.id == payload.collaborator_id), None)
    if collab is None:
        raise HTTPException(status_code=404, detail="Collaborator not found")

    if str(getattr(story, "kind", "feature")) == "business_dependency" and str(collab.role) != "scrum_master":
        raise HTTPException(
            status_code=400,
            detail={
                "message": "En una Dependencia de negocio solo puedes asignar al Scrum Master.",
                "story_id": story.id,
                "collaborator_role": collab.role,
            },
        )

    # Reuse the same role validation rules as /assign-story-collaborator
    if getattr(story, "status", None) == "qa" and collab.role != "qa":
        qa_count = len(GAME_STATE.qa)
        wip_limit_qa = int(getattr(GAME_STATE, "wip_limit_qa", 2) or 2)
        qa_wip_exceeded = qa_count > wip_limit_qa
        if not qa_wip_exceeded or str(collab.role) not in ("dev", "dev_sr", "dev_jr"):
            raise HTTPException(
                status_code=400,
                detail={
                    "message": (
                        "En QA solo puedes asignar un colaborador QA. "
                        "Solo si el WIP de QA está excedido puedes asignar un DEV como apoyo."
                    ),
                    "story_id": story.id,
                    "collaborator_role": collab.role,
                    "qa_wip": qa_count,
                    "wip_limit_qa": wip_limit_qa,
                },
            )
    if getattr(story, "status", None) == "in_progress" and collab.role not in (
        "dev",
        "dev_sr",
        "dev_jr",
        "architect",
        "po",
        "scrum_master",
    ):
        raise HTTPException(
            status_code=400,
            detail={
                "message": "En progreso solo puedes asignar un colaborador DEV o Arquitecto",
                "story_id": story.id,
                "collaborator_role": collab.role,
            },
        )

    current = list(getattr(story, "assigned_to_list", None) or [])
    if not current and getattr(story, "assigned_to", None):
        current = [str(story.assigned_to)]
    current = [str(x) for x in current if str(x).strip()]
    if str(collab.id) not in set(current):
        current.append(str(collab.id))
    story.assigned_to_list = current
    story.assigned_to = current[0] if current else None
    if story.assigned_to is not None:
        GAME_STATE.story_assignees[int(story.id)] = story.assigned_to

    _save_state()
    return GAME_STATE


@app.post("/remove-story-collaborator", response_model=GameState)
def remove_story_collaborator(payload: ModifyStoryCollaboratorsRequest) -> GameState:
    story = _find_story_by_id(int(payload.story_id))
    if story is None:
        raise HTTPException(status_code=404, detail="Story not found")

    current = list(getattr(story, "assigned_to_list", None) or [])
    if not current and getattr(story, "assigned_to", None):
        current = [str(story.assigned_to)]
    current = [str(x) for x in current if str(x).strip()]

    current = [x for x in current if str(x) != str(payload.collaborator_id)]
    story.assigned_to_list = current
    story.assigned_to = current[0] if current else None
    if story.assigned_to is None:
        GAME_STATE.story_assignees.pop(int(story.id), None)
    else:
        GAME_STATE.story_assignees[int(story.id)] = story.assigned_to

    for t in GAME_STATE.tasks:
        if int(t.story_id) != int(story.id):
            continue
        if story.assigned_to is None:
            t.assigned_to = None
        else:
            t.assigned_to = story.assigned_to

    _save_state()
    return GAME_STATE


@app.post("/assign-story-tasks", response_model=GameState)
def assign_story_tasks(payload: AssignStoryTasksRequest) -> GameState:
    if not GAME_STATE.sprint_active:
        raise HTTPException(status_code=400, detail="No active sprint")

    story_id = int(payload.story_id)
    story = _find_story_by_id(story_id)
    if story is None:
        raise HTTPException(status_code=404, detail="Story not found")

    if getattr(story, "status", None) in ("backlog", "done"):
        raise HTTPException(
            status_code=400,
            detail={
                "message": "Story must be in sprint to assign tasks",
                "story_id": story_id,
                "status": getattr(story, "status", None),
            },
        )

    existing = [t for t in GAME_STATE.tasks if int(t.story_id) == story_id]
    if existing:
        return GAME_STATE

    rng = _rng_for(day=int(GAME_STATE.current_sprint_days or 0), seed_override=None)
    tasks = _create_tasks_for_story(story, rng=rng)
    GAME_STATE.tasks.extend(tasks)
    for t in tasks:
        GAME_STATE.task_remaining_hours[t.id] = float(t.hours_estimate)
        if getattr(story, "assigned_to", None):
            t.assigned_to = story.assigned_to

    if getattr(story, "assigned_to", None):
        GAME_STATE.story_assignees[int(story.id)] = story.assigned_to

    _save_state()
    return GAME_STATE


def _compute_score_breakdown(
    *,
    committed_points: int,
    accepted_points: int,
    completion_ratio: float,
    open_defects: int,
    tech_debt: float,
    happiness: float,
    stakeholder_mood: float,
    scope_creep_count: int,
) -> Dict[str, Any]:
    committed = max(0, int(committed_points))
    accepted = max(0, int(accepted_points))

    predictability_ratio = (float(accepted) / float(committed)) if committed > 0 else 0.0
    predictability = max(0.0, min(100.0, predictability_ratio * 100.0))

    value = float(accepted) * 10.0

    quality = 100.0
    quality -= float(open_defects) * 10.0
    quality -= float(tech_debt) * 2.0
    quality = max(0.0, min(100.0, quality))

    sustainability = max(0.0, min(100.0, float(happiness)))
    stakeholders = max(0.0, min(100.0, float(stakeholder_mood)))

    scope_creep_penalty = float(max(0, int(scope_creep_count))) * 5.0

    # Penalización por bajo cumplimiento (historias completadas / historias comprometidas).
    # Mantiene el score interpretable: 0% => 0.5x, 100% => 1.0x.
    delivery_ratio = max(0.0, min(1.0, float(completion_ratio)))
    delivery_multiplier = 0.5 + (0.5 * delivery_ratio)

    total = (value + predictability + quality + sustainability + stakeholders - scope_creep_penalty) * delivery_multiplier
    total = max(0.0, total)

    return {
        "value": round(value, 2),
        "predictability": round(predictability, 2),
        "quality": round(quality, 2),
        "sustainability": round(sustainability, 2),
        "stakeholders": round(stakeholders, 2),
        "scope_creep_penalty": round(scope_creep_penalty, 2),
        "delivery_multiplier": round(delivery_multiplier, 3),
        "total_score": int(round(total)),
    }


def _quality_bug_probability() -> float:
    # Higher tech debt and looser DoD increases defect probability.
    base = float(_difficulty_config()["bug_base"])
    dod = max(0.0, min(1.0, float(GAME_STATE.dod_strictness)))
    debt = max(0.0, float(GAME_STATE.tech_debt))
    p = base + ((1.0 - dod) * 0.25) + (debt * 0.01)
    return max(0.02, min(0.6, p))


def _create_defect_for_story(story_id: int, rng: random.Random) -> Defect:
    severity_roll = rng.random()
    if severity_roll < 0.15:
        severity: Literal["low", "medium", "high"] = "high"
    elif severity_roll < 0.45:
        severity = "medium"
    else:
        severity = "low"
    d = Defect(
        id=GAME_STATE.next_defect_id,
        title=f"Defect #{GAME_STATE.next_defect_id}",
        description="Bug found after completion. Requires rework.",
        severity=severity,
        story_id=story_id,
        work_item_story_id=None,
        status="open",
    )
    GAME_STATE.next_defect_id += 1
    return d


def _qa_defect_probability() -> float:
    # UX request: fixed probability of finding a defect during QA.
    return 0.35


def _reset_tasks_for_story(story: UserStory, *, rng: random.Random) -> None:
    story_id = int(story.id)
    to_remove_task_ids = [t.id for t in GAME_STATE.tasks if t.story_id == story_id]
    if to_remove_task_ids:
        GAME_STATE.tasks = [t for t in GAME_STATE.tasks if t.story_id != story_id]
        for tid in to_remove_task_ids:
            GAME_STATE.task_remaining_hours.pop(tid, None)

    new_tasks = _create_tasks_for_story(story, rng=rng)
    GAME_STATE.tasks.extend(new_tasks)
    for t in new_tasks:
        GAME_STATE.task_remaining_hours[t.id] = float(t.hours_estimate)


def _remove_story_everywhere(story_id: int) -> None:
    GAME_STATE.backlog = [s for s in GAME_STATE.backlog if s.id != story_id]
    GAME_STATE.sprint_backlog = [s for s in GAME_STATE.sprint_backlog if s.id != story_id]
    GAME_STATE.in_progress = [s for s in GAME_STATE.in_progress if s.id != story_id]
    GAME_STATE.qa = [s for s in GAME_STATE.qa if s.id != story_id]
    GAME_STATE.done = [s for s in GAME_STATE.done if s.id != story_id]
    # Remove tasks and remaining-hours for that story.
    to_remove_task_ids = [t.id for t in GAME_STATE.tasks if t.story_id == story_id]
    if to_remove_task_ids:
        GAME_STATE.tasks = [t for t in GAME_STATE.tasks if t.story_id != story_id]
        for tid in to_remove_task_ids:
            GAME_STATE.task_remaining_hours.pop(tid, None)


def _defect_rework_multiplier() -> float:
    # Open defects consume capacity; severity has more impact.
    open_defects = [d for d in GAME_STATE.defects if d.status == "open"]
    if not open_defects:
        return 1.0
    penalty = 0.0
    for d in open_defects:
        if d.severity == "high":
            penalty += 0.10
        elif d.severity == "medium":
            penalty += 0.06
        else:
            penalty += 0.03
    return max(0.6, 1.0 - min(0.4, penalty))


def _apply_quality_on_newly_done_stories(rng: random.Random, story_ids: List[int]) -> None:
    if not story_ids:
        return

    bug_p = _quality_bug_probability()
    for sid in story_ids:
        if rng.random() < bug_p:
            defect = _create_defect_for_story(sid, rng=rng)
            GAME_STATE.defects.append(defect)
            GAME_STATE.team_happiness = max(0.0, GAME_STATE.team_happiness - 2.0)

            # Add a defect-fix backlog item.
            if defect.severity == "high":
                sp: StoryPoints = 3
                prio = 2
            elif defect.severity == "medium":
                sp = 2
                prio = 5
            else:
                sp = 1
                prio = 10

            wi = UserStory(
                id=GAME_STATE.next_story_id,
                title=f"Fix {defect.title}",
                description=defect.description,
                story_points=sp,
                priority=prio,
                status="backlog",
                depends_on=[],
                kind="defect",
                defect_id=defect.id,
            )
            GAME_STATE.next_story_id += 1
            defect.work_item_story_id = wi.id
            GAME_STATE.backlog.append(wi)
            GAME_STATE.backlog.sort(key=lambda s: s.priority)

    # Opportunistic defect fixing during the sprint.
    if GAME_STATE.defects and rng.random() < 0.25:
        open_defects = [d for d in GAME_STATE.defects if d.status == "open"]
        if open_defects:
            to_fix = rng.choice(open_defects)
            to_fix.status = "fixed"
            GAME_STATE.team_happiness = min(100.0, GAME_STATE.team_happiness + 1.0)
            if to_fix.work_item_story_id is not None:
                _remove_story_everywhere(int(to_fix.work_item_story_id))


def _save_state() -> None:
    path = _db_path()
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    payload = GAME_STATE.model_dump_json()
    last_err: Optional[Exception] = None
    for _ in range(3):
        try:
            with sqlite3.connect(path) as conn:
                try:
                    conn.execute("PRAGMA journal_mode=WAL")
                    conn.execute("PRAGMA synchronous=NORMAL")
                except Exception:
                    pass

                cur = conn.execute("SELECT id FROM game_state ORDER BY id DESC LIMIT 1")
                row = cur.fetchone()
                if row and row[0] is not None:
                    conn.execute(
                        "UPDATE game_state SET state_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (payload, int(row[0])),
                    )
                else:
                    conn.execute("INSERT INTO game_state(state_json) VALUES (?)", (payload,))
                conn.commit()
            return
        except sqlite3.OperationalError as e:
            last_err = e
            time.sleep(0.05)
    if last_err is not None:
        raise last_err


def _load_state() -> None:
    global GAME_STATE
    path = _db_path()
    if not os.path.exists(path):
        return
    try:
        with sqlite3.connect(path) as conn:
            cur = conn.execute(
                "SELECT state_json FROM game_state ORDER BY id DESC LIMIT 1"
            )
            row = cur.fetchone()
            if row and row[0]:
                GAME_STATE = GameState.model_validate_json(row[0])
                try:
                    # Backwards compatibility: old saves may use role key "po".
                    if isinstance(getattr(GAME_STATE, "team_members", None), dict):
                        tm = dict(GAME_STATE.team_members)
                        if "dev" in tm:
                            tm["dev_jr"] = int(tm.get("dev_jr", 0) or 0) + int(tm.get("dev", 0) or 0)
                            tm.pop("dev", None)
                        if "qa" in tm:
                            tm["qa_jr"] = int(tm.get("qa_jr", 0) or 0) + int(tm.get("qa", 0) or 0)
                            tm.pop("qa", None)
                        if "po" in tm and "architect" not in tm:
                            tm["architect"] = int(tm.get("po", 0) or 0)
                        if "po" in tm:
                            tm.pop("po", None)
                        GAME_STATE.team_members = tm

                    if isinstance(getattr(GAME_STATE, "role_availability", None), dict):
                        ra = dict(GAME_STATE.role_availability)
                        if "dev" in ra and "dev_jr" not in ra:
                            ra["dev_jr"] = float(ra.get("dev", 1.0) or 1.0)
                        ra.pop("dev", None)
                        if "qa" in ra and "qa_jr" not in ra:
                            ra["qa_jr"] = float(ra.get("qa", 1.0) or 1.0)
                        ra.pop("qa", None)
                        GAME_STATE.role_availability = ra

                    if isinstance(getattr(GAME_STATE, "role_capacity_ratios", None), dict):
                        rr = dict(GAME_STATE.role_capacity_ratios)
                        if "po" in rr and "architect" not in rr:
                            rr["architect"] = float(rr.get("po", 0.0) or 0.0)
                        if "po" in rr:
                            rr.pop("po", None)
                        GAME_STATE.role_capacity_ratios = rr

                    if isinstance(getattr(GAME_STATE, "team_roster", None), list):
                        for c in list(GAME_STATE.team_roster or []):
                            if getattr(c, "role", None) == "po":
                                c.role = "architect"
                            if getattr(c, "role", None) == "dev":
                                c.role = "dev_jr"
                            if getattr(c, "role", None) == "qa":
                                c.role = "qa_jr"

                    if isinstance(getattr(GAME_STATE, "tasks", None), list):
                        for t in list(GAME_STATE.tasks or []):
                            if getattr(t, "role", None) == "po":
                                t.role = "architect"
                            if getattr(t, "role", None) == "dev":
                                t.role = "dev_jr"
                            if getattr(t, "role", None) == "qa":
                                t.role = "qa_jr"

                    if getattr(GAME_STATE, "wip_limit_qa", None) is None:
                        GAME_STATE.wip_limit_qa = 2

                    for lst in [
                        GAME_STATE.backlog,
                        GAME_STATE.sprint_backlog,
                        GAME_STATE.in_progress,
                        GAME_STATE.qa,
                        GAME_STATE.done,
                    ]:
                        for s in list(lst or []):
                            if getattr(s, "assigned_role", None) == "po":
                                s.assigned_role = "architect"
                            if getattr(s, "assigned_role", None) == "dev":
                                s.assigned_role = "dev_jr"
                            if getattr(s, "assigned_role", None) == "qa":
                                s.assigned_role = "qa_jr"

                    for lst in [
                        GAME_STATE.backlog,
                        GAME_STATE.sprint_backlog,
                        GAME_STATE.in_progress,
                        GAME_STATE.qa,
                        GAME_STATE.done,
                    ]:
                        for s in list(lst or []):
                            deps_ids = list(getattr(s, "depends_on", None) or [])
                            deps_objs = list(getattr(s, "dependencies", None) or [])
                            if deps_ids and not deps_objs:
                                inferred: list[StoryDependency] = []
                                for dep_id in deps_ids:
                                    dep_i = int(dep_id)
                                    if dep_i == 1:
                                        inferred.append(
                                            StoryDependency(
                                                story_id=dep_i,
                                                type="api",
                                                reason="Requiere API base disponible",
                                            )
                                        )
                                    elif dep_i == 6:
                                        inferred.append(
                                            StoryDependency(
                                                story_id=dep_i,
                                                type="datos",
                                                reason="Requiere modelo/contrato de datos",
                                            )
                                        )
                                    else:
                                        inferred.append(
                                            StoryDependency(
                                                story_id=dep_i,
                                                type="negocio",
                                                reason=f"Requiere completar HU #{dep_i}",
                                            )
                                        )
                                s.dependencies = inferred
                    for imp in list(GAME_STATE.impediments or []):
                        if getattr(imp, "type", None) is None:
                            imp.type = "entorno"
                        if getattr(imp, "reason", None) is None:
                            imp.reason = "Bloqueo temporal (ej. CI/entorno/requisitos)"
                except Exception:
                    pass
    except Exception:
        return


@app.on_event("startup")
def _startup() -> None:
    _init_db()
    _load_state()


def _reset_state(capacity: float) -> None:
    global GAME_STATE
    GAME_STATE = GameState(team_capacity_hours_per_day=capacity)
    _save_state()


def _sample_backlog(n: int) -> List[UserStory]:
    n = int(n)
    if n <= 0:
        return []
    stories: List[UserStory] = []
    for i in range(1, n + 1):
        sp: StoryPoints = random.choice([1, 2, 3, 5, 8, 13])
        stories.append(
            UserStory(
                id=i,
                title=f"User Story #{i}",
                description=f"Como usuario, quiero la funcionalidad #{i} para obtener valor.",
                story_points=sp,
                priority=min(100, i * 5),
                status="backlog",
                depends_on=[],
                dependencies=[],
            )
        )
    return stories


def _sample_backlog_20() -> List[UserStory]:
    return _sample_backlog(20)


def _compute_project_total_sprints() -> int:
    backlog_items = int(getattr(GAME_STATE, "backlog_size_setting", 0) or 0)
    if backlog_items <= 0:
        backlog_items = int(
            len(GAME_STATE.backlog)
            + len(GAME_STATE.sprint_backlog)
            + len(GAME_STATE.in_progress)
            + len(GAME_STATE.qa)
            + len(GAME_STATE.done)
        )
    backlog_points_estimate = float(backlog_items) * 3.0
    sprint_days = int(GAME_STATE.sprint_length_days)
    cap_hours_per_day = float(GAME_STATE.team_capacity_hours_per_day)
    hours_per_point = 6.0
    capacity_pts_per_sprint = (cap_hours_per_day * float(sprint_days)) / hours_per_point if sprint_days > 0 else 0.0
    effective_pts_per_sprint = max(1.0, capacity_pts_per_sprint * 0.8)
    return max(1, int(math.ceil(backlog_points_estimate / effective_pts_per_sprint)))


@app.get("/game-state", response_model=GameState)
def get_game_state() -> GameState:
    try:
        computed = int(_compute_project_total_sprints())
    except Exception:
        computed = int(getattr(GAME_STATE, "project_total_sprints", 1) or 1)
    current = int(getattr(GAME_STATE, "project_total_sprints", 1) or 1)
    if current <= 1 and computed > 1:
        GAME_STATE.project_total_sprints = computed
        _save_state()
    return GAME_STATE


@app.post("/new-game", response_model=GameState)
def new_game(payload: NewGameRequest) -> GameState:
    base_roles: List[TaskRole] = [
        "dev_sr",
        "dev_jr",
        "qa_sr",
        "qa_jr",
        "ux",
        "architect",
        "po",
        "scrum_master",
    ]
    provided_team_members = dict(payload.team_members or {})
    if "dev" in provided_team_members:
        provided_team_members["dev_jr"] = int(provided_team_members.get("dev_jr", 0) or 0) + int(
            provided_team_members.get("dev", 0) or 0
        )
        provided_team_members.pop("dev", None)
    if "qa" in provided_team_members:
        provided_team_members["qa_jr"] = int(provided_team_members.get("qa_jr", 0) or 0) + int(
            provided_team_members.get("qa", 0) or 0
        )
        provided_team_members.pop("qa", None)

    counts: Dict[TaskRole, int] = {}
    for r in base_roles:
        v = provided_team_members.get(r)
        if v is None:
            continue
        n = int(v)
        if n < 0:
            raise HTTPException(status_code=400, detail="team_members counts must be >= 0")
        counts[r] = n

    if counts:
        hours_per_person = float(payload.hours_per_person_per_day)
        role_av = dict(payload.role_availability or {})
        if "dev" in role_av and "dev_jr" not in role_av:
            role_av["dev_jr"] = role_av.get("dev", 1.0)
        role_av.pop("dev", None)
        if "qa" in role_av and "qa_jr" not in role_av:
            role_av["qa_jr"] = role_av.get("qa", 1.0)
        role_av.pop("qa", None)

        effective_people = 0.0
        productive_roles: List[TaskRole] = [
            "dev_sr",
            "dev_jr",
            "qa_sr",
            "qa_jr",
            "ux",
            "architect",
        ]
        for r in productive_roles:
            n = float(int(counts.get(r, 0)))
            av = float(role_av.get(r, 1.0))
            av = max(0.0, min(1.0, av))
            effective_people += n * av
        if effective_people <= 0:
            raise HTTPException(status_code=400, detail="team_members must include at least one person")
        capacity_hours_per_day = float(effective_people) * hours_per_person
        _reset_state(capacity_hours_per_day)
        GAME_STATE.hours_per_person_per_day = hours_per_person
        GAME_STATE.team_members = {r: int(counts.get(r, 0)) for r in base_roles}
        GAME_STATE.role_availability = {k: max(0.0, min(1.0, float(v))) for k, v in (role_av or {}).items()}

        total_people = sum(int(counts.get(r, 0)) for r in base_roles)
        if total_people > 0:
            dev_bucket = int(counts.get("dev_sr", 0)) + int(counts.get("dev_jr", 0))
            qa_bucket = int(counts.get("qa_sr", 0)) + int(counts.get("qa_jr", 0))
            arch_bucket = int(counts.get("architect", 0))
            ux_bucket = int(counts.get("ux", 0))
            core_total = max(1, dev_bucket + qa_bucket + arch_bucket + ux_bucket)
            GAME_STATE.role_capacity_ratios = {
                "dev": float(dev_bucket) / float(core_total),
                "qa": float(qa_bucket) / float(core_total),
                "architect": float(arch_bucket) / float(core_total),
                "ux": float(ux_bucket) / float(core_total),
            }
    else:
        _reset_state(payload.team_capacity_hours_per_day)

    if payload.wip_limit_in_progress is not None:
        v = int(payload.wip_limit_in_progress)
        if v < 0 or v > 20:
            raise HTTPException(status_code=400, detail="wip_limit_in_progress must be between 0 and 20")
        GAME_STATE.wip_limit_in_progress = v

    if payload.wip_limit_qa is not None:
        v = int(payload.wip_limit_qa)
        if v < 0 or v > 20:
            raise HTTPException(status_code=400, detail="wip_limit_qa must be between 0 and 20")
        GAME_STATE.wip_limit_qa = v

    roster: List[Collaborator] = []
    tm = GAME_STATE.team_members or {}
    role_av = GAME_STATE.role_availability or {}
    for role in [
        "dev_sr",
        "dev_jr",
        "qa_sr",
        "qa_jr",
        "ux",
        "architect",
        "po",
        "scrum_master",
    ]:
        n = int(tm.get(role, 0) or 0)
        av = float(role_av.get(role, 1.0))
        av = max(0.0, min(1.0, av))
        for i in range(n):
            cid = f"{role}-{i + 1}"
            label = str(role).upper().replace("_", " ")
            roster.append(
                Collaborator(
                    id=cid,
                    name=f"{label} {i + 1}",
                    role=role,
                    availability=av,
                )
            )
    GAME_STATE.team_roster = roster
    GAME_STATE.story_assignees = {}

    GAME_STATE.difficulty = payload.difficulty

    sprint_len = int(payload.sprint_length_days)
    if sprint_len not in (5, 10, 15, 20):
        raise HTTPException(status_code=400, detail="sprint_length_days must be one of: 5, 10, 15, 20")
    GAME_STATE.sprint_length_days = sprint_len

    backlog_size = int(payload.backlog_size)
    if backlog_size < 10 or backlog_size > 200:
        raise HTTPException(status_code=400, detail="backlog_size must be between 10 and 200")
    GAME_STATE.backlog_size_setting = backlog_size

    _init_decks(seed_override=None)

    backlog = _sample_backlog(GAME_STATE.backlog_size_setting)
    GAME_STATE.backlog = backlog
    GAME_STATE.next_story_id = max(s.id for s in backlog) + 1 if backlog else 1

    GAME_STATE.project_total_sprints = _compute_project_total_sprints()

    GAME_STATE.burndown_data = [
        {
            "day": 0,
            "remaining_story_points": sum(s.story_points for s in GAME_STATE.backlog),
            "remaining_stories": len(GAME_STATE.backlog),
        }
    ]

    _save_state()
    return GAME_STATE


def _base_event_cards() -> List[EventCard]:
    return [
        EventCard(type="positive", description="Buena retrospectiva", effect={"next_sprint_velocity_bonus": 0.15}),
        EventCard(type="positive", description="Día de pair programming", effect={"velocity_bonus": 0.08, "happiness_delta": 2}),
        EventCard(type="positive", description="Criterios de aceptación claros", effect={"velocity_bonus": 0.06}),
        EventCard(type="positive", description="Mejora en pruebas automatizadas", effect={"velocity_bonus": 0.10}),
        EventCard(type="positive", description="Arquitecto disponible", effect={"velocity_bonus": 0.05}),
        EventCard(type="positive", description="Comida de equipo", effect={"happiness_delta": 5}),
        EventCard(type="positive", description="Soporte de DevOps", effect={"velocity_bonus": 0.07}),
        EventCard(type="positive", description="Menos reuniones", effect={"velocity_bonus": 0.05, "capacity_multiplier": 1.05}),
        EventCard(type="positive", description="Refactor con payoff", effect={"velocity_bonus": 0.06}),
        EventCard(type="positive", description="Reconocimiento del stakeholder", effect={"happiness_delta": 4}),

        EventCard(type="negative", description="Urgencia del stakeholder", effect={"add_high_priority_story": True}),
        EventCard(type="negative", description="Build en rojo", effect={"block_days": 1, "happiness_delta": -3}),
        EventCard(type="negative", description="Caída del entorno", effect={"capacity_multiplier": 0.8, "days": 1}),
        EventCard(type="negative", description="Maratón inesperado de reuniones", effect={"capacity_multiplier": 0.85, "days": 2}),
        EventCard(type="negative", description="Conflictos de merge", effect={"block_days": 1}),
        EventCard(type="negative", description="Trampa de código legacy", effect={"capacity_multiplier": 0.9, "days": 2}),
        EventCard(type="negative", description="Alta tasa de defectos", effect={"capacity_multiplier": 0.85, "days": 2, "happiness_delta": -4}),
        EventCard(type="negative", description="Incidente en producción", effect={"block_days": 2, "happiness_delta": -5}),
        EventCard(type="negative", description="Presión de scope creep", effect={"scope_creep": True}),
        EventCard(type="negative", description="Dependencia clave bloqueada", effect={"capacity_multiplier": 0.75, "days": 1, "happiness_delta": -3}),

        EventCard(type="neutral", description="Check-in con stakeholders", effect={}),
        EventCard(type="neutral", description="Discusión de arquitectura", effect={"happiness_delta": 1}),
        EventCard(type="neutral", description="Refinamiento de backlog", effect={"velocity_bonus": 0.03}),
        EventCard(type="neutral", description="Onboarding de nuevo integrante", effect={"capacity_multiplier": 0.9, "days": 2}),
        EventCard(type="neutral", description="Revisión de seguridad", effect={"capacity_multiplier": 0.95, "days": 1}),
        EventCard(type="neutral", description="Feedback de UX", effect={"happiness_delta": 1}),
        EventCard(type="neutral", description="Tech talk", effect={"happiness_delta": 2}),
        EventCard(type="neutral", description="Ensayo de demo del sprint", effect={"capacity_multiplier": 0.95, "days": 1}),
        EventCard(type="neutral", description="Día de documentación", effect={"capacity_multiplier": 0.95, "days": 1}),
        EventCard(type="neutral", description="Sync cross-team", effect={"happiness_delta": 0}),
    ]


def _base_impediment_cards() -> List[ImpedimentCard]:
    return [
        ImpedimentCard(name="Desarrollador enfermo", description="Un desarrollador está enfermo", effect={"capacity_multiplier": 0.7, "days": 2}),
        ImpedimentCard(name="Arquitecto no disponible", description="El arquitecto de software no está disponible", effect={"capacity_multiplier": 0.85, "days": 2}),
        ImpedimentCard(name="CI inestable", description="El pipeline de CI está inestable", effect={"block_days": 1}),
        ImpedimentCard(name="Problemas de VPN", description="Problemas de conectividad ralentizan el avance", effect={"capacity_multiplier": 0.9, "days": 2}),
        ImpedimentCard(name="Cuello de botella en QA", description="QA está saturado", effect={"capacity_multiplier": 0.9, "days": 2}),
        ImpedimentCard(name="Requerimientos poco claros", description="Trabajo bloqueado por requerimientos poco claros", effect={"block_days": 1}),
        ImpedimentCard(name="Incidente de producción", description="El equipo se desvía para atender un incidente", effect={"capacity_multiplier": 0.8, "days": 1}),
    ]


def _init_decks(seed_override: Optional[int] = None) -> None:
    rng = _rng_for(day=0, seed_override=seed_override)
    GAME_STATE.event_deck = _base_event_cards()
    rng.shuffle(GAME_STATE.event_deck)
    GAME_STATE.event_discard = []

    GAME_STATE.impediment_deck = _base_impediment_cards()
    rng.shuffle(GAME_STATE.impediment_deck)
    GAME_STATE.impediment_discard = []


def _current_capacity_multiplier() -> float:
    mult = 1.0
    for p in GAME_STATE.capacity_penalties:
        m = float(p.get("capacity_multiplier", 1.0))
        mult *= m
    return max(0.1, mult)


def _tick_capacity_penalties() -> None:
    updated: List[Dict[str, Any]] = []
    for p in GAME_STATE.capacity_penalties:
        days = int(p.get("days", 0))
        if days > 1:
            p["days"] = days - 1
            updated.append(p)
    GAME_STATE.capacity_penalties = updated


def _apply_event_effect(effect: Dict[str, Any], rng: random.Random, source_description: Optional[str] = None) -> None:
    happiness_delta = float(effect.get("happiness_delta", 0.0))
    if happiness_delta != 0:
        GAME_STATE.team_happiness = max(0.0, min(100.0, GAME_STATE.team_happiness + happiness_delta))

    if effect.get("add_high_priority_story") is True:
        sp: StoryPoints = rng.choice([1, 2, 3, 5, 8])
        urgency = UserStory(
            id=GAME_STATE.next_story_id,
            title=f"Urgent request #{GAME_STATE.next_story_id}",
            description="Stakeholder urgent request added.",
            story_points=sp,
            priority=1,
            status="sprint" if GAME_STATE.sprint_active else "backlog",
        )
        GAME_STATE.next_story_id += 1
        if GAME_STATE.sprint_active:
            GAME_STATE.sprint_backlog.append(urgency)
            GAME_STATE.sprint_committed_story_ids.append(urgency.id)
            GAME_STATE.sprint_committed_points += int(urgency.story_points)
            GAME_STATE.scope_creep_count += 1
            tasks = _create_tasks_for_story(urgency, rng=rng)
            GAME_STATE.tasks.extend(tasks)
            for t in tasks:
                GAME_STATE.task_remaining_hours[t.id] = float(t.hours_estimate)
        else:
            GAME_STATE.backlog.append(urgency)
            GAME_STATE.backlog.sort(key=lambda s: s.priority)

    if effect.get("scope_creep") is True and GAME_STATE.sprint_active:
        sp: StoryPoints = rng.choice([1, 2, 3, 5, 8])
        creep = UserStory(
            id=GAME_STATE.next_story_id,
            title=f"Scope creep story #{GAME_STATE.next_story_id}",
            description="Nuevo requisito entra durante el sprint.",
            story_points=sp,
            priority=rng.randint(1, 100),
            status="sprint",
        )
        GAME_STATE.next_story_id += 1
        GAME_STATE.sprint_backlog.append(creep)
        GAME_STATE.sprint_committed_story_ids.append(creep.id)
        GAME_STATE.sprint_committed_points += int(creep.story_points)
        GAME_STATE.scope_creep_count += 1

        tasks = _create_tasks_for_story(creep, rng=rng)
        GAME_STATE.tasks.extend(tasks)
        for t in tasks:
            GAME_STATE.task_remaining_hours[t.id] = float(t.hours_estimate)
        GAME_STATE.team_happiness = max(0.0, GAME_STATE.team_happiness - 7.0)

    cap_mult = effect.get("capacity_multiplier")
    if cap_mult is not None:
        days = int(effect.get("days", 1))
        GAME_STATE.capacity_penalties.append({"capacity_multiplier": float(cap_mult), "days": days})

    next_bonus = effect.get("next_sprint_velocity_bonus")
    if next_bonus is not None:
        GAME_STATE.next_sprint_velocity_bonus = max(-0.5, min(0.5, GAME_STATE.next_sprint_velocity_bonus + float(next_bonus)))

    block_days = effect.get("block_days")
    if block_days is not None and GAME_STATE.tasks:
        victim = rng.choice(GAME_STATE.tasks)
        block_days_i = int(block_days)
        happiness_delta = effect.get("happiness_delta")
        happiness_part = ""
        if happiness_delta is not None:
            try:
                happiness_part = f" · felicidad: {int(happiness_delta)}"
            except Exception:
                happiness_part = f" · felicidad: {happiness_delta}"

        src = (source_description or "").strip()
        imp_type: Optional[str] = None
        imp_reason: Optional[str] = src if src else None
        src_l = src.lower()
        if "build" in src_l or "ci" in src_l or "pipeline" in src_l:
            imp_type = "ci"
        elif "merge" in src_l:
            imp_type = "merge"
        elif "incidente" in src_l or "producción" in src_l or "produccion" in src_l:
            imp_type = "incidente"
        elif "entorno" in src_l or "vpn" in src_l:
            imp_type = "entorno"
        elif "requis" in src_l or "po" in src_l or "stakeholder" in src_l:
            imp_type = "requisitos"
        imp = Impediment(
            id=GAME_STATE.next_impediment_id,
            type=imp_type,
            reason=imp_reason,
            description=f"Tarea bloqueada #{victim.id} · días: {block_days_i}{happiness_part}",
            impact_days=block_days_i,
            affected_tasks=[victim.id],
        )
        GAME_STATE.next_impediment_id += 1
        GAME_STATE.impediments.append(imp)
        GAME_STATE.impediment_remaining_days[imp.id] = block_days_i


def _points_capacity_estimate(sprint_length_days: int) -> float:
    hours_per_point = 6.0
    return (GAME_STATE.team_capacity_hours_per_day * sprint_length_days) / hours_per_point


def _avg_velocity_per_day() -> float:
    if not GAME_STATE.velocity_history:
        return 0.0
    return float(statistics.mean(GAME_STATE.velocity_history))


def _rng_for(day: int, seed_override: Optional[int] = None) -> random.Random:
    seed = seed_override if seed_override is not None else GAME_STATE.rng_seed
    if seed is None:
        seed = random.SystemRandom().randint(1, 2_000_000_000)
        GAME_STATE.rng_seed = seed
    return random.Random((seed * 1_000_003) + day)


def _recalculate_burndown() -> None:
    committed_points = int(GAME_STATE.sprint_committed_points)
    done_points = int(
        sum(
            s.story_points
            for s in GAME_STATE.done
            if s.id in set(GAME_STATE.sprint_committed_story_ids)
        )
    )
    remaining_points = max(0, committed_points - done_points)
    GAME_STATE.burndown_data.append(
        {
            "day": GAME_STATE.current_sprint_days,
            "remaining_story_points": remaining_points,
            "done_story_points": done_points,
            "committed_story_points": committed_points,
        }
    )


def _create_tasks_for_story(story: UserStory, rng: random.Random) -> List[Task]:
    if str(getattr(story, "kind", "feature")) == "business_dependency":
        tasks: List[Task] = []
        role: TaskRole = "scrum_master"
        num_tasks = rng.randint(1, 2)
        base_hours = max(1.0, rng.uniform(2.0, 5.5))
        for i in range(num_tasks):
            hours = base_hours * rng.uniform(0.7, 1.2)
            t = Task(
                id=GAME_STATE.next_task_id,
                story_id=story.id,
                description=f"Resolver dependencia de negocio ({i + 1}/{num_tasks})",
                role=role,
                hours_estimate=round(hours, 1),
                status="todo",
                assigned_to=None,
            )
            GAME_STATE.next_task_id += 1
            tasks.append(t)
        return tasks

    num_tasks = rng.randint(2, 4)
    tasks: List[Task] = []
    dev_role: TaskRole = story.assigned_role or "dev_jr"
    if dev_role not in ("dev", "dev_sr", "dev_jr"):
        dev_role = "dev_jr"

    base_hours = max(2.0, float(story.story_points) * rng.uniform(2.0, 4.0))
    base_hours *= float(_hours_multiplier_for_role(dev_role))
    weights = [rng.uniform(0.6, 1.4) for _ in range(num_tasks)]
    total_w = sum(weights)
    for i in range(num_tasks):
        hours = max(1.0, base_hours * (weights[i] / total_w))
        t = Task(
            id=GAME_STATE.next_task_id,
            story_id=story.id,
            description=f"Task {i + 1} for story {story.id}",
            role=dev_role,
            hours_estimate=round(hours, 1),
            status="todo",
            assigned_to=None,
        )
        GAME_STATE.next_task_id += 1
        tasks.append(t)

    # QA gate task (bottleneck)
    qa_hours = max(1.0, float(story.story_points) * rng.uniform(0.8, 1.6))
    qa_task = Task(
        id=GAME_STATE.next_task_id,
        story_id=story.id,
        description=f"QA validation for story {story.id}",
        role="qa_jr",
        hours_estimate=round(qa_hours, 1),
        status="todo",
        assigned_to=None,
    )
    GAME_STATE.next_task_id += 1
    tasks.append(qa_task)
    return tasks


def _maybe_spawn_business_dependency(*, rng: random.Random) -> None:
    # Spawns a new "business dependency" work item during an active sprint.
    # It is NOT part of the planned/selected backlog (not committed points).
    if not GAME_STATE.sprint_active:
        return

    # Avoid spawning too many per sprint.
    existing = [
        s
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.qa)
        if str(getattr(s, "kind", "feature")) == "business_dependency"
    ]
    max_per_sprint = 3
    if len(existing) >= max_per_sprint:
        return

    # Chance to spawn per day.
    # Keep it moderate so it feels occasional and manageable.
    chance = 0.18
    if rng.random() >= chance:
        return

    dependency_id = int(GAME_STATE.next_story_id)
    GAME_STATE.next_story_id += 1

    role: TaskRole = "scrum_master"
    dep = UserStory(
        id=dependency_id,
        title=f"Dependencia de negocio #{dependency_id}",
        description="Actividad de coordinación/decisión de negocio requerida para desbloquear HUs.",
        story_points=1,
        priority=1,
        status="sprint",
        depends_on=[],
        dependencies=[],
        kind="business_dependency",
        defect_id=None,
        assigned_role=role,
        assigned_to=None,
        assigned_to_list=[],
    )
    GAME_STATE.sprint_backlog.append(dep)

    # Create its tasks immediately so SM/PO can start working.
    tasks = _create_tasks_for_story(dep, rng=rng)
    GAME_STATE.tasks.extend(tasks)
    for t in tasks:
        GAME_STATE.task_remaining_hours[t.id] = float(t.hours_estimate)

    # Attach this dependency to a few committed feature stories to simulate blocking.
    committed_set = set(int(x) for x in (GAME_STATE.sprint_committed_story_ids or []))
    candidates: List[UserStory] = [
        s
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.qa)
        if int(getattr(s, "id", -1)) in committed_set
        and str(getattr(s, "kind", "feature")) == "feature"
        and int(getattr(s, "id", -1)) != dependency_id
    ]
    candidates = [s for s in candidates if dependency_id not in list(getattr(s, "depends_on", None) or [])]
    if not candidates:
        return

    # Prefer stories not started yet (sprint backlog first).
    candidates.sort(key=lambda s: (0 if getattr(s, "status", None) == "sprint" else 1, int(getattr(s, "priority", 999))))
    k = min(len(candidates), rng.randint(1, 3))
    chosen = candidates[:k]
    for s in chosen:
        deps_ids = list(getattr(s, "depends_on", None) or [])
        deps_ids.append(dependency_id)
        s.depends_on = sorted({int(x) for x in deps_ids})
        deps_objs = list(getattr(s, "dependencies", None) or [])
        deps_objs.append(
            StoryDependency(
                story_id=dependency_id,
                type="negocio",
                reason="Requiere resolución de dependencia de negocio",
            )
        )
        s.dependencies = deps_objs

    return


def _story_is_done(story_id: int) -> bool:
    story_task_ids = [t.id for t in GAME_STATE.tasks if t.story_id == story_id]
    if not story_task_ids:
        return False
    for task_id in story_task_ids:
        remaining = GAME_STATE.task_remaining_hours.get(task_id, 0.0)
        if remaining > 0:
            return False
    return True


def _story_dev_work_done(story_id: int) -> bool:
    story_tasks = [t for t in GAME_STATE.tasks if t.story_id == story_id]
    if not story_tasks:
        return False
    non_qa = [t for t in story_tasks if str(getattr(t, "role", "dev")) not in ("qa", "qa_sr", "qa_jr")]
    if not non_qa:
        return False
    for t in non_qa:
        remaining = float(GAME_STATE.task_remaining_hours.get(t.id, 0.0))
        if remaining > 0:
            return False
    return True


def _story_qa_work_done(story_id: int) -> bool:
    story_tasks = [t for t in GAME_STATE.tasks if t.story_id == story_id]
    if not story_tasks:
        return False
    qa_tasks = [t for t in story_tasks if str(getattr(t, "role", "dev")) in ("qa", "qa_sr", "qa_jr")]
    if not qa_tasks:
        return False
    for t in qa_tasks:
        remaining = float(GAME_STATE.task_remaining_hours.get(t.id, 0.0))
        if remaining > 0:
            return False
    return True


def _unassign_story(story_id: int) -> None:
    story = _find_story_by_id(int(story_id))
    if story is not None:
        story.assigned_to = None
        story.assigned_to_list = []
    GAME_STATE.story_assignees.pop(int(story_id), None)
    for t in GAME_STATE.tasks:
        if t.story_id == int(story_id):
            t.assigned_to = None


def _story_dependencies_met(story: UserStory) -> bool:
    deps_ids = list(getattr(story, "depends_on", None) or [])
    deps_objs = list(getattr(story, "dependencies", None) or [])
    if deps_objs and not deps_ids:
        try:
            deps_ids = [int(d.story_id) for d in deps_objs]
        except Exception:
            deps_ids = deps_ids
    if not deps_ids:
        return True
    done_ids = {int(s.id) for s in GAME_STATE.done}
    done_ids |= {int(sid) for sid in (GAME_STATE.completed_story_ids or [])}
    for dep in deps_ids:
        try:
            dep_i = int(dep)
        except Exception:
            return False
        if dep_i not in done_ids:
            return False
    return True


def _get_column_list(column: ColumnName) -> List[UserStory]:
    if column == "backlog":
        return GAME_STATE.backlog
    if column == "sprint_backlog":
        return GAME_STATE.sprint_backlog
    if column == "in_progress":
        return GAME_STATE.in_progress
    if column == "qa":
        return GAME_STATE.qa
    return GAME_STATE.done


def _status_for_column(column: ColumnName) -> UserStoryStatus:
    if column == "backlog":
        return "backlog"
    if column == "sprint_backlog":
        return "sprint"
    if column == "in_progress":
        return "in_progress"
    if column == "qa":
        return "qa"
    return "done"


def _sync_story_lists_after_task_updates() -> None:
    done_story_ids = {s.id for s in GAME_STATE.done}
    in_prog_story_ids = {s.id for s in GAME_STATE.in_progress}

    qa_story_ids = {s.id for s in GAME_STATE.qa}

    # Important: do NOT auto-move sprint_backlog stories into in_progress.
    # Sprint backlog is the committed queue; only the user moving cards should start work.
    # In progress -> QA when DEV work is done (free dev assignee)
    for story in list(GAME_STATE.in_progress):
        if story.id in done_story_ids:
            continue
        if _story_dev_work_done(story.id):
            _unassign_story(story.id)
            if str(getattr(story, "kind", "feature")) == "business_dependency":
                story.status = "done"
                GAME_STATE.in_progress = [s for s in GAME_STATE.in_progress if s.id != story.id]
                GAME_STATE.done.append(story)
                GAME_STATE.completed_story_ids = sorted(
                    set(int(sid) for sid in (GAME_STATE.completed_story_ids or [])) | {int(story.id)}
                )
            else:
                story.status = "qa"
                GAME_STATE.in_progress = [s for s in GAME_STATE.in_progress if s.id != story.id]
                if story.id not in qa_story_ids:
                    GAME_STATE.qa.append(story)
        else:
            story.status = "in_progress"

    # QA -> Done when QA work is done (free qa assignee)
    for story in list(GAME_STATE.qa):
        if story.id in done_story_ids:
            continue
        if _story_qa_work_done(story.id):
            rng = _rng_for(day=GAME_STATE.current_sprint_days, seed_override=None)
            if rng.random() < float(_qa_defect_probability()):
                defect = _create_defect_for_story(int(story.id), rng=rng)
                defect.title = f"QA Defect #{defect.id}"
                defect.description = "Bug found in QA. Requires rework before acceptance."
                GAME_STATE.defects.append(defect)

                try:
                    story.defect_id = int(defect.id)
                except Exception:
                    pass

                _unassign_story(story.id)
                story.status = "sprint"
                GAME_STATE.qa = [s for s in GAME_STATE.qa if s.id != story.id]
                GAME_STATE.sprint_backlog = [s for s in GAME_STATE.sprint_backlog if s.id != story.id]
                GAME_STATE.in_progress = [s for s in GAME_STATE.in_progress if s.id != story.id]
                GAME_STATE.sprint_backlog.append(story)

                _reset_tasks_for_story(story, rng=rng)
            else:
                # If this story had an open defect, mark it as fixed when it passes QA.
                for d in GAME_STATE.defects:
                    if d.status == "open" and int(getattr(d, "story_id", -1) or -1) == int(story.id):
                        d.status = "fixed"
                _unassign_story(story.id)
                story.status = "done"
                GAME_STATE.qa = [s for s in GAME_STATE.qa if s.id != story.id]
                GAME_STATE.done.append(story)
                GAME_STATE.completed_story_ids = sorted(
                    set(int(sid) for sid in (GAME_STATE.completed_story_ids or [])) | {int(story.id)}
                )
        else:
            story.status = "qa"
            # Ensure it stays in QA until QA work is complete.
            # Also ensure it is not duplicated in in_progress.
            GAME_STATE.in_progress = [s for s in GAME_STATE.in_progress if s.id != story.id]
            if story.id not in {s.id for s in GAME_STATE.qa}:
                GAME_STATE.qa.append(story)


def _assign_story_collaborator(payload: AssignStoryCollaboratorRequest) -> GameState:
    story = _find_story_by_id(int(payload.story_id))
    if story is None:
        raise HTTPException(status_code=404, detail="Story not found")

    if payload.collaborator_id is None or str(payload.collaborator_id).strip() == "":
        story.assigned_to = None
        story.assigned_to_list = []
        GAME_STATE.story_assignees.pop(int(story.id), None)
        for t in GAME_STATE.tasks:
            if t.story_id == story.id:
                t.assigned_to = None
        _save_state()
        return GAME_STATE

    collab = next((c for c in GAME_STATE.team_roster if c.id == payload.collaborator_id), None)
    if collab is None:
        raise HTTPException(status_code=404, detail="Collaborator not found")

    # Validate role by column/status
    if getattr(story, "status", None) == "qa" and str(collab.role) not in ("qa_sr", "qa_jr"):
        qa_count = len(GAME_STATE.qa)
        wip_limit_qa = int(getattr(GAME_STATE, "wip_limit_qa", 2) or 2)
        qa_wip_exceeded = qa_count > wip_limit_qa

        # If there is no DEV work left (sprint backlog + in progress empty), allow swarming
        # so DEV/Architect can help finish QA.
        no_dev_work_left = len(GAME_STATE.sprint_backlog or []) == 0 and len(GAME_STATE.in_progress or []) == 0
        if no_dev_work_left and str(collab.role) in ("dev_sr", "dev_jr", "architect"):
            pass
        elif qa_wip_exceeded and str(collab.role) in ("dev_sr", "dev_jr"):
            pass
        else:
            raise HTTPException(
                status_code=400,
                detail={
                    "message": (
                        "En QA solo puedes asignar un colaborador QA. "
                        "Si el WIP de QA está excedido puedes asignar un DEV como apoyo. "
                        "Si ya no queda trabajo en Sprint Backlog/En progreso, también puedes asignar DEV/Arquitecto para cerrar el sprint."
                    ),
                    "story_id": story.id,
                    "collaborator_role": collab.role,
                    "qa_wip": qa_count,
                    "wip_limit_qa": wip_limit_qa,
                },
            )
    if getattr(story, "status", None) == "in_progress" and collab.role not in (
        "dev_sr",
        "dev_jr",
        "architect",
        "po",
    ):
        raise HTTPException(
            status_code=400,
            detail={
                "message": "En progreso solo puedes asignar un colaborador DEV o Arquitecto",
                "story_id": story.id,
                "collaborator_role": collab.role,
            },
        )
    if str(getattr(story, "kind", "feature")) == "business_dependency" and collab.role != "scrum_master":
        raise HTTPException(
            status_code=400,
            detail={
                "message": "Solo puedes asignar un Scrum Master a una historia de dependencia de negocio",
                "story_id": story.id,
                "collaborator_role": collab.role,
            },
        )

    story.assigned_to = collab.id
    story.assigned_to_list = [collab.id]
    GAME_STATE.story_assignees[int(story.id)] = collab.id

    for t in GAME_STATE.tasks:
        if t.story_id == story.id:
            t.assigned_to = collab.id

    _save_state()
    return GAME_STATE


@app.post("/simulate-tick", response_model=GameState)
def simulate_tick(payload: SimulateTickRequest) -> GameState:
    if not GAME_STATE.sprint_active:
        raise HTTPException(status_code=400, detail="No active sprint")

    # Map real time to simulated time: 1s = 0.5 simulated hours
    seconds = float(payload.seconds)
    simulated_hours_per_person = max(0.0, seconds * 0.5)

    done_story_ids = {s.id for s in GAME_STATE.done}
    roster_by_id = {c.id: c for c in (GAME_STATE.team_roster or [])}

    blocked_by_dependency_story_ids: set[int] = set()
    for s in GAME_STATE.in_progress + GAME_STATE.qa:
        if not _story_dependencies_met(s):
            blocked_by_dependency_story_ids.add(s.id)

    blocked_task_ids: set[int] = set()
    for imp in list(GAME_STATE.impediments):
        remaining = GAME_STATE.impediment_remaining_days.get(imp.id, imp.impact_days)
        if remaining > 0:
            blocked_task_ids.update(imp.affected_tasks)

    active_stories: List[UserStory] = []
    active_collaborator_ids: set[str] = set()
    for s in (GAME_STATE.in_progress + GAME_STATE.qa):
        if s.id in done_story_ids:
            continue
        assignees = list(getattr(s, "assigned_to_list", None) or [])
        if not assignees and getattr(s, "assigned_to", None):
            assignees = [str(s.assigned_to)]
        assignees = [str(x) for x in assignees if str(x).strip()]
        if not assignees:
            continue
        active_stories.append(s)
        active_collaborator_ids.update(assignees)

    GAME_STATE.sim_accumulated_team_hours += simulated_hours_per_person * float(
        sum(max(0.0, min(1.0, float(getattr(roster_by_id.get(cid), "availability", 1.0)))) for cid in active_collaborator_ids)
    )

    # Burn work for each active story according to assignee speed and story complexity.
    for story in active_stories:
        if story.id in blocked_by_dependency_story_ids:
            continue

        assignees = list(getattr(story, "assigned_to_list", None) or [])
        if not assignees and getattr(story, "assigned_to", None):
            assignees = [str(story.assigned_to)]
        assignees = [str(x) for x in assignees if str(x).strip()]
        if not assignees:
            continue

        speed_mults: List[float] = []
        for aid in assignees:
            collab = roster_by_id.get(str(aid))
            if collab is None:
                continue
            speed_mults.append(float(_speed_multiplier_for_collaborator_role(collab.role)))
        if not speed_mults:
            continue

        speed_mult = float(sum(speed_mults) / float(len(speed_mults)))
        complexity_mult = _complexity_multiplier_for_story_points(int(getattr(story, "story_points", 5)))

        time_budget = float(simulated_hours_per_person) * float(
            sum(max(0.0, min(1.0, float(getattr(roster_by_id.get(cid), "availability", 1.0)))) for cid in assignees)
        )
        if time_budget <= 0.0:
            continue

        # Only burn tasks relevant to the current column.
        if str(getattr(story, "kind", "feature")) == "business_dependency":
            allowed_roles = {"scrum_master"}
        elif getattr(story, "status", None) == "qa":
            allowed_roles = {"qa", "qa_sr", "qa_jr"}
        else:
            allowed_roles = {"dev", "dev_sr", "dev_jr", "architect"}

        for task in [t for t in GAME_STATE.tasks if t.story_id == story.id]:
            if task.id in blocked_task_ids:
                task.status = "blocked"
                continue
            if task.story_id in blocked_by_dependency_story_ids:
                task.status = "blocked"
                continue

            role = getattr(task, "role", "dev")
            if str(role) not in allowed_roles:
                continue

            remaining = float(GAME_STATE.task_remaining_hours.get(task.id, float(task.hours_estimate)))
            if remaining <= 0.0:
                task.status = "done"
                continue

            # time_needed = remaining_work * complexity / speed
            time_needed = (remaining * complexity_mult) / max(0.01, speed_mult)
            if time_needed <= 0.0:
                task.status = "done"
                GAME_STATE.task_remaining_hours[task.id] = 0.0
                continue

            time_spent = min(time_budget, time_needed)
            burn = (time_spent * speed_mult) / complexity_mult

            new_remaining = max(0.0, remaining - burn)
            GAME_STATE.task_remaining_hours[task.id] = new_remaining
            time_budget = max(0.0, time_budget - time_spent)

            if new_remaining <= 0.0:
                task.status = "done"
            else:
                task.status = "in_progress"

            if time_budget <= 0.0:
                break

    _sync_story_lists_after_task_updates()
    _recalculate_burndown()

    # If we've simulated a full team-day, advance the calendar day (events/impediments/WIP effects)
    while (
        GAME_STATE.sim_accumulated_team_hours >= float(GAME_STATE.team_capacity_hours_per_day)
        and GAME_STATE.sprint_active
        and GAME_STATE.current_sprint_days < GAME_STATE.sprint_length_days
    ):
        GAME_STATE.sim_accumulated_team_hours -= float(GAME_STATE.team_capacity_hours_per_day)
        _advance_calendar_day(seed=None)

    _save_state()
    return GAME_STATE


def _find_story_by_id(story_id: int) -> Optional[UserStory]:
    for lst in (
        GAME_STATE.backlog,
        GAME_STATE.sprint_backlog,
        GAME_STATE.in_progress,
        GAME_STATE.qa,
        GAME_STATE.done,
    ):
        for s in lst:
            if s.id == story_id:
                return s
    return None


@app.post("/assign-story-collaborator", response_model=GameState)
def assign_story_collaborator(payload: AssignStoryCollaboratorRequest) -> GameState:
    story = _find_story_by_id(int(payload.story_id))
    if story is None:
        raise HTTPException(status_code=404, detail="Story not found")

    if payload.collaborator_id is None or str(payload.collaborator_id).strip() == "":
        story.assigned_to = None
        story.assigned_to_list = []
        GAME_STATE.story_assignees.pop(int(story.id), None)
        for t in GAME_STATE.tasks:
            if t.story_id == story.id:
                t.assigned_to = None
        _save_state()
        return GAME_STATE

    collab = next((c for c in GAME_STATE.team_roster if c.id == payload.collaborator_id), None)
    if collab is None:
        raise HTTPException(status_code=404, detail="Collaborator not found")

    # Validate role by column/status
    if getattr(story, "status", None) == "qa" and str(collab.role) not in ("qa_sr", "qa_jr"):
        qa_count = len(GAME_STATE.qa)
        wip_limit_qa = int(getattr(GAME_STATE, "wip_limit_qa", 2) or 2)
        qa_wip_exceeded = qa_count > wip_limit_qa

        # If there is no DEV work left (sprint backlog + in progress empty), allow swarming
        # so DEV/Architect can help finish QA.
        no_dev_work_left = len(GAME_STATE.sprint_backlog or []) == 0 and len(GAME_STATE.in_progress or []) == 0
        if no_dev_work_left and str(collab.role) in ("dev_sr", "dev_jr", "architect"):
            pass
        elif qa_wip_exceeded and str(collab.role) in ("dev_sr", "dev_jr"):
            pass
        else:
            raise HTTPException(
                status_code=400,
                detail={
                    "message": (
                        "En QA solo puedes asignar un colaborador QA. "
                        "Si el WIP de QA está excedido puedes asignar un DEV como apoyo. "
                        "Si ya no queda trabajo en Sprint Backlog/En progreso, también puedes asignar DEV/Arquitecto para cerrar el sprint."
                    ),
                    "story_id": story.id,
                    "collaborator_role": collab.role,
                    "qa_wip": qa_count,
                    "wip_limit_qa": wip_limit_qa,
                },
            )
    if getattr(story, "status", None) == "in_progress" and collab.role not in (
        "dev_sr",
        "dev_jr",
        "architect",
        "po",
    ):
        raise HTTPException(
            status_code=400,
            detail={
                "message": "En progreso solo puedes asignar un colaborador DEV o Arquitecto",
                "story_id": story.id,
                "collaborator_role": collab.role,
            },
        )

    story.assigned_to = collab.id
    story.assigned_to_list = [collab.id]
    GAME_STATE.story_assignees[int(story.id)] = collab.id

    for t in GAME_STATE.tasks:
        if t.story_id == story.id:
            t.assigned_to = collab.id

    _save_state()
    return GAME_STATE


@app.post("/add-story-to-backlog", response_model=GameState)
def add_story_to_backlog(payload: AddStoryRequest) -> GameState:
    if not GAME_STATE.backlog and GAME_STATE.next_story_id == 1:
        # If user didn't call /new-game yet, initialize a clean state.
        _reset_state(GAME_STATE.team_capacity_hours_per_day)

    story = UserStory(
        id=GAME_STATE.next_story_id,
        title=payload.title,
        description=payload.description,
        story_points=payload.story_points,
        priority=payload.priority,
        status="backlog",
    )
    GAME_STATE.next_story_id += 1

    GAME_STATE.backlog.append(story)
    _save_state()
    return GAME_STATE


@app.post("/move-card", response_model=GameState)
def move_card(payload: MoveCardRequest) -> GameState:
    source = _get_column_list(payload.column_from)
    target = _get_column_list(payload.column_to)

    idx = next((i for i, s in enumerate(source) if s.id == payload.card_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Card not found in source column")

    story_preview = source[idx]

    if payload.column_from != "backlog" and payload.column_to == "backlog" and GAME_STATE.sprint_active:
        raise HTTPException(status_code=400, detail="Cannot move committed sprint stories back to backlog during active sprint")

    if payload.column_to == "in_progress":
        limit = int(GAME_STATE.wip_limit_in_progress)
        current = len(GAME_STATE.in_progress)
        if payload.column_from != "in_progress" and current >= limit:
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "WIP limit reached for In Progress",
                    "column_to": "in_progress",
                    "wip_limit": limit,
                    "current": current,
                },
            )

    if payload.column_to == "qa":
        limit = int(getattr(GAME_STATE, "wip_limit_qa", 2) or 2)
        current = len(GAME_STATE.qa)
        if payload.column_from != "qa" and current >= limit:
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "WIP limit reached for QA",
                    "column_to": "qa",
                    "wip_limit": limit,
                    "current": current,
                },
            )

        if not _story_dependencies_met(story_preview):
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "Blocked by dependency",
                    "story_id": story_preview.id,
                    "depends_on": story_preview.depends_on,
                },
            )

    if payload.column_to == "done":
        is_business_dep = str(getattr(story_preview, "kind", "feature")) == "business_dependency"
        if not is_business_dep and payload.column_from != "qa":
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "Cannot mark Done: story must pass through QA",
                    "story_id": story_preview.id,
                },
            )
        if is_business_dep and payload.column_from != "in_progress":
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "Cannot mark Done: business dependency must be in progress",
                    "story_id": story_preview.id,
                },
            )
        if not _story_dependencies_met(story_preview):
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "Cannot mark Done: blocked by dependency",
                    "story_id": story_preview.id,
                    "depends_on": story_preview.depends_on,
                },
            )

        if not _story_is_done(story_preview.id):
            raise HTTPException(
                status_code=400,
                detail={
                    "message": "Cannot mark Done: tasks incomplete",
                    "story_id": story_preview.id,
                },
            )

    story = source.pop(idx)
    story.status = _status_for_column(payload.column_to)
    target.append(story)

    if payload.column_to == "done":
        GAME_STATE.completed_story_ids = sorted(
            set(int(sid) for sid in (GAME_STATE.completed_story_ids or [])) | {int(story.id)}
        )

    _save_state()
    return GAME_STATE


@app.post("/start-sprint", response_model=GameState)
def start_sprint(payload: StartSprintRequest) -> GameState:
    if GAME_STATE.sprint_active:
        raise HTTPException(status_code=400, detail="Sprint already active")

    if not GAME_STATE.backlog and GAME_STATE.next_story_id == 1:
        _reset_state(GAME_STATE.team_capacity_hours_per_day)
        GAME_STATE.backlog = _sample_backlog_20()
        GAME_STATE.next_story_id = max(s.id for s in GAME_STATE.backlog) + 1

    GAME_STATE.sprint_length_days = payload.sprint_length_days
    GAME_STATE.current_sprint_days = 0
    GAME_STATE.rng_seed = payload.seed if payload.seed is not None else GAME_STATE.rng_seed
    GAME_STATE.scope_creep_count = 0

    if not GAME_STATE.event_deck and not GAME_STATE.impediment_deck:
        _init_decks(seed_override=payload.seed)

    GAME_STATE.current_sprint_velocity_bonus = GAME_STATE.next_sprint_velocity_bonus
    GAME_STATE.next_sprint_velocity_bonus = 0.0

    rng = _rng_for(day=0, seed_override=payload.seed)

    backlog_by_id = {s.id: s for s in GAME_STATE.backlog}
    selected: List[UserStory] = []
    for sid in payload.selected_story_ids:
        story = backlog_by_id.get(sid)
        if story is None:
            raise HTTPException(status_code=404, detail=f"Story id {sid} not found in backlog")
        selected.append(story)

    committed_points = sum(s.story_points for s in selected)

    capacity_points = _points_capacity_estimate(payload.sprint_length_days)
    avg_vel_per_day = _avg_velocity_per_day()
    velocity_points_per_sprint = (avg_vel_per_day * payload.sprint_length_days) if avg_vel_per_day > 0 else 0.0
    base_points = max(float(capacity_points), float(velocity_points_per_sprint))
    planning_limit = base_points * (1.0 + payload.buffer)

    if committed_points > planning_limit:
        raise HTTPException(
            status_code=400,
            detail={
                "message": "Over planning limit",
                "committed_points": committed_points,
                "planning_limit": planning_limit,
            },
        )

    remaining_backlog = [s for s in GAME_STATE.backlog if s.id not in set(payload.selected_story_ids)]
    for s in selected:
        s.status = "sprint"
        role = payload.story_roles.get(int(s.id))
        if role is not None:
            s.assigned_role = role
        if s.assigned_role is None:
            s.assigned_role = "dev_jr"
    GAME_STATE.backlog = remaining_backlog
    GAME_STATE.sprint_backlog = selected
    GAME_STATE.in_progress = []
    GAME_STATE.qa = []

    # Preserve completed stories across sprints for dependency checks.
    if GAME_STATE.done:
        prev_done_ids = {int(s.id) for s in (GAME_STATE.done or [])}
        GAME_STATE.completed_story_ids = sorted(
            set(int(sid) for sid in (GAME_STATE.completed_story_ids or [])) | prev_done_ids
        )
        if GAME_STATE.tasks:
            GAME_STATE.tasks = [t for t in GAME_STATE.tasks if int(t.story_id) not in prev_done_ids]
        if GAME_STATE.task_remaining_hours:
            GAME_STATE.task_remaining_hours = {
                int(tid): float(rem)
                for tid, rem in (GAME_STATE.task_remaining_hours or {}).items()
                if int(tid) in {t.id for t in GAME_STATE.tasks}
            }
    GAME_STATE.done = []

    existing_story_task_counts: Dict[int, int] = {}
    if GAME_STATE.tasks:
        for t in GAME_STATE.tasks:
            existing_story_task_counts[int(t.story_id)] = existing_story_task_counts.get(int(t.story_id), 0) + 1

    for story in selected:
        if existing_story_task_counts.get(int(story.id), 0) > 0:
            for t in [x for x in GAME_STATE.tasks if int(x.story_id) == int(story.id)]:
                if int(t.id) not in GAME_STATE.task_remaining_hours:
                    if str(getattr(t, "status", "")) == "done":
                        GAME_STATE.task_remaining_hours[int(t.id)] = 0.0
                    else:
                        GAME_STATE.task_remaining_hours[int(t.id)] = float(t.hours_estimate)
            continue

        tasks = _create_tasks_for_story(story, rng=rng)
        GAME_STATE.tasks.extend(tasks)
        for t in tasks:
            GAME_STATE.task_remaining_hours[t.id] = float(t.hours_estimate)

    GAME_STATE.impediments = []
    GAME_STATE.impediment_remaining_days = {}
    GAME_STATE.recent_events = []

    GAME_STATE.sprint_active = True
    GAME_STATE.sprint_committed_story_ids = [s.id for s in selected]
    GAME_STATE.sprint_committed_points = int(committed_points)

    GAME_STATE.burndown_data = [
        {
            "day": 0,
            "remaining_story_points": int(committed_points),
            "done_story_points": 0,
            "committed_story_points": int(committed_points),
        }
    ]

    _save_state()
    return GAME_STATE


@app.post("/advance-day", response_model=GameState)
def advance_day(payload: AdvanceDayRequest) -> GameState:
    if not GAME_STATE.sprint_active:
        raise HTTPException(status_code=400, detail="No active sprint")

    if GAME_STATE.current_sprint_days >= GAME_STATE.sprint_length_days:
        raise HTTPException(status_code=400, detail="Sprint already reached sprint_length_days; call /end-sprint")

    GAME_STATE.current_sprint_days += 1
    rng = _rng_for(day=GAME_STATE.current_sprint_days, seed_override=payload.seed)

    _maybe_spawn_business_dependency(rng=rng)

    roster_by_id = {c.id: c for c in (GAME_STATE.team_roster or [])}

    GAME_STATE.recent_events = []
    GAME_STATE.last_daily_effects = {}

    blocked_by_dependency_story_ids: set[int] = set()
    for s in GAME_STATE.in_progress + GAME_STATE.qa + GAME_STATE.sprint_backlog:
        if not _story_dependencies_met(s):
            blocked_by_dependency_story_ids.add(s.id)
    if blocked_by_dependency_story_ids:
        GAME_STATE.last_daily_effects["blocked_by_dependency_story_ids"] = sorted(
            list(blocked_by_dependency_story_ids)
        )

    _tick_capacity_penalties()

    if rng.random() < float(_difficulty_config()["event_chance"]):
        card = draw_random_event_internal(rng=rng)
        if card is not None:
            if isinstance(card, EventCard):
                GAME_STATE.recent_events.append(card)
            else:
                GAME_STATE.recent_events.append(
                    EventCard(type="negative", description=card.description, effect=card.effect)
                )

    velocity_bonus = 0.0
    for e in GAME_STATE.recent_events:
        v = e.effect.get("velocity_bonus")
        if v is not None:
            velocity_bonus += float(v)

    blocked_task_ids: set[int] = set()
    for imp in list(GAME_STATE.impediments):
        remaining = GAME_STATE.impediment_remaining_days.get(imp.id, imp.impact_days)
        if remaining > 0:
            blocked_task_ids.update(imp.affected_tasks)
            GAME_STATE.impediment_remaining_days[imp.id] = remaining - 1
        else:
            GAME_STATE.impediment_remaining_days.pop(imp.id, None)

    progress_multiplier = (1.0 + velocity_bonus + GAME_STATE.current_sprint_velocity_bonus) * _current_capacity_multiplier()
    progress_multiplier *= _defect_rework_multiplier()

    role_budgets = _role_capacity_budgets()
    GAME_STATE.last_daily_effects["role_capacity_budgets"] = {
        k: round(v, 2) for k, v in role_budgets.items()
    }

    in_progress_count = len(GAME_STATE.in_progress)
    qa_count = len(GAME_STATE.qa)
    wip_limit_in_progress = int(GAME_STATE.wip_limit_in_progress)
    wip_limit_qa = int(getattr(GAME_STATE, "wip_limit_qa", 2) or 2)
    total_wip = in_progress_count + qa_count
    total_wip_limit = max(0, wip_limit_in_progress) + max(0, wip_limit_qa)
    if total_wip > total_wip_limit:
        extras = total_wip - total_wip_limit
        penalty = float(GAME_STATE.multitasking_penalty_per_extra) * float(extras)
        penalty *= float(_difficulty_config()["multitasking_penalty_mult"])
        penalty = max(0.0, min(0.9, penalty))
        progress_multiplier *= 1.0 - penalty
        GAME_STATE.team_happiness = max(0.0, GAME_STATE.team_happiness - (2.0 * extras))
        GAME_STATE.last_daily_effects.update(
            {
                "wip_exceeded": True,
                "wip_limit_in_progress": wip_limit_in_progress,
                "wip_limit_qa": wip_limit_qa,
                "in_progress": in_progress_count,
                "qa": qa_count,
                "wip_total": total_wip,
                "wip_total_limit": total_wip_limit,
                "multitasking_penalty": round(penalty, 3),
                "difficulty": GAME_STATE.difficulty,
            }
        )
    else:
        GAME_STATE.last_daily_effects.update(
            {
                "wip_exceeded": False,
                "wip_limit_in_progress": wip_limit_in_progress,
                "wip_limit_qa": wip_limit_qa,
                "in_progress": in_progress_count,
                "qa": qa_count,
                "wip_total": total_wip,
                "wip_total_limit": total_wip_limit,
                "multitasking_penalty": 0.0,
                "difficulty": GAME_STATE.difficulty,
            }
        )

    active_story_ids: set[int] = {
        s.id for s in (GAME_STATE.in_progress + GAME_STATE.qa) if getattr(s, "assigned_to", None)
    }

    dev_roles_for_qa_help: set[str] = {"dev", "dev_sr", "dev_jr"}
    qa_story_ids = {s.id for s in (GAME_STATE.qa or [])}
    qa_assignee_role_by_story_id: Dict[int, str] = {}
    for s in (GAME_STATE.qa or []):
        assignee = getattr(s, "assigned_to", None)
        if not assignee:
            continue
        collab = roster_by_id.get(str(assignee))
        if collab is None:
            continue
        qa_assignee_role_by_story_id[int(s.id)] = str(getattr(collab, "role", ""))

    for task in GAME_STATE.tasks:
        if task.story_id in blocked_by_dependency_story_ids:
            task.status = "blocked"
            continue
        remaining = GAME_STATE.task_remaining_hours.get(task.id, 0.0)
        if remaining <= 0:
            task.status = "done"
            continue

        if task.id in blocked_task_ids:
            task.status = "blocked"
            continue

        if task.story_id not in active_story_ids:
            task.status = "todo"
            continue

        role = getattr(task, "role", "dev")
        bucket = _capacity_bucket_for_role(role)
        if (
            str(role) == "qa"
            and qa_wip_exceeded
            and int(task.story_id) in qa_story_ids
            and qa_assignee_role_by_story_id.get(int(task.story_id)) in dev_roles_for_qa_help
        ):
            bucket = _capacity_bucket_for_role(qa_assignee_role_by_story_id.get(int(task.story_id)))
        if role_budgets.get(bucket, 0.0) <= 0.0:
            # Role capacity exhausted for the day.
            task.status = "todo"
            continue

        task.status = "in_progress"
        daily_fraction = rng.uniform(0.2, 1.0) * progress_multiplier
        burn = max(0.1, daily_fraction * min(remaining, task.hours_estimate))
        burn = min(float(role_budgets.get(bucket, 0.0)), burn)
        role_budgets[bucket] = max(0.0, float(role_budgets.get(bucket, 0.0)) - burn)
        GAME_STATE.task_remaining_hours[task.id] = max(0.0, remaining - burn)
        if GAME_STATE.task_remaining_hours[task.id] <= 0:
            task.status = "done"

    _sync_story_lists_after_task_updates()
    _recalculate_burndown()
    _save_state()
    return GAME_STATE


@app.post("/end-sprint", response_model=GameState)
def end_sprint(payload: EndSprintRequest) -> GameState:
    if not GAME_STATE.sprint_active:
        raise HTTPException(status_code=400, detail="No active sprint")

    days = max(1, GAME_STATE.current_sprint_days)
    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    committed_feature_points = sum(
        s.story_points
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.qa + GAME_STATE.done)
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    committed_feature_points = max(0, int(committed_feature_points))
    done_points = sum(
        s.story_points
        for s in GAME_STATE.done
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    velocity = float(done_points) / float(days)

    open_defects = _open_defects_count()
    # Decrease acceptance if there are open defects and low DoD.
    acceptance_rate = 1.0 - (0.04 * open_defects) - (0.15 * (1.0 - float(GAME_STATE.dod_strictness)))
    acceptance_rate = max(0.4, min(1.0, acceptance_rate))
    accepted_points = float(done_points) * acceptance_rate

    # Stakeholder mood responds to accepted value and scope creep.
    delivered_ratio = 0.0
    if float(GAME_STATE.sprint_committed_points) > 0:
        delivered_ratio = float(accepted_points) / float(GAME_STATE.sprint_committed_points)
    mood_delta = (delivered_ratio - 0.7) * 20.0
    mood_delta -= float(GAME_STATE.scope_creep_count) * 2.5
    mood_delta -= float(open_defects) * 1.0
    GAME_STATE.stakeholder_mood = max(0.0, min(100.0, GAME_STATE.stakeholder_mood + mood_delta))

    capacity_points = _points_capacity_estimate(GAME_STATE.sprint_length_days)
    committed_points = float(GAME_STATE.sprint_committed_points)

    if committed_points > (capacity_points * 1.2):
        GAME_STATE.team_happiness = max(0.0, GAME_STATE.team_happiness - 20.0)
        velocity *= 0.9

    # Tech debt trends.
    # Lower DoD increases debt; fixing defects and good practices reduce it.
    debt_increase = max(0.0, (1.0 - float(GAME_STATE.dod_strictness)) * 2.0)
    debt_increase += float(open_defects) * 0.5
    GAME_STATE.tech_debt = max(0.0, GAME_STATE.tech_debt + debt_increase)

    blocked_days = 0
    for remaining in GAME_STATE.impediment_remaining_days.values():
        if remaining > 0:
            blocked_days += remaining
    if blocked_days > 0:
        GAME_STATE.team_happiness = max(0.0, GAME_STATE.team_happiness - (5.0 * min(4, blocked_days)))

    GAME_STATE.velocity_history.append(round(velocity, 3))
    GAME_STATE.defect_history.append(
        {
            "sprint": len(GAME_STATE.velocity_history),
            "open_defects": int(open_defects),
            "tech_debt": round(float(GAME_STATE.tech_debt), 2),
            "done_points": int(done_points),
            "accepted_points": int(round(accepted_points)),
        }
    )

    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    committed_story_count = len(committed_set)
    done_story_count = len([s for s in GAME_STATE.done if s.id in committed_set])
    completion_ratio = (
        (float(done_story_count) / float(committed_story_count)) if committed_story_count > 0 else 0.0
    )

    score_breakdown = _compute_score_breakdown(
        committed_points=int(committed_feature_points),
        accepted_points=int(round(accepted_points)),
        completion_ratio=float(completion_ratio),
        open_defects=int(open_defects),
        tech_debt=float(GAME_STATE.tech_debt),
        happiness=float(GAME_STATE.team_happiness),
        stakeholder_mood=float(GAME_STATE.stakeholder_mood),
        scope_creep_count=int(GAME_STATE.scope_creep_count),
    )
    GAME_STATE.score_history.append(
        {
            "sprint": len(GAME_STATE.velocity_history),
            **score_breakdown,
        }
    )

    newly_unlocked = _evaluate_achievements(
        sprint_number=len(GAME_STATE.velocity_history),
        committed_points=int(GAME_STATE.sprint_committed_points),
        accepted_points=int(round(accepted_points)),
        open_defects=int(open_defects),
        tech_debt=float(GAME_STATE.tech_debt),
        happiness=float(GAME_STATE.team_happiness),
        scope_creep_count=int(GAME_STATE.scope_creep_count),
        total_score=int(score_breakdown["total_score"]),
        sprint_length_days=int(GAME_STATE.sprint_length_days),
    )
    for a in newly_unlocked:
        GAME_STATE.unlocked_achievements.append(a)
        GAME_STATE.achievement_history.append(
            {
                "sprint": len(GAME_STATE.velocity_history),
                "achievement": a,
            }
        )

    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    carryover_keep_ids = {
        s.id
        for s in (GAME_STATE.in_progress + GAME_STATE.qa)
        if s.id in committed_set
    }
    carryover_reset_ids = {
        s.id
        for s in GAME_STATE.sprint_backlog
        if s.id in committed_set
    }

    unfinished = [
        s
        for s in (GAME_STATE.in_progress + GAME_STATE.qa + GAME_STATE.sprint_backlog)
        if s.id in committed_set
    ]
    carryover_ids = sorted({s.id for s in unfinished})
    for s in unfinished:
        s.status = "backlog"
        _unassign_story(s.id)
    if unfinished:
        GAME_STATE.backlog.extend(unfinished)
    GAME_STATE.backlog.sort(key=lambda s: s.priority)

    GAME_STATE.sprint_backlog = []
    GAME_STATE.in_progress = []
    GAME_STATE.qa = []

    if carryover_reset_ids:
        if GAME_STATE.tasks:
            GAME_STATE.tasks = [t for t in GAME_STATE.tasks if int(t.story_id) not in carryover_reset_ids]
        if GAME_STATE.task_remaining_hours:
            GAME_STATE.task_remaining_hours = {
                int(tid): float(rem)
                for tid, rem in (GAME_STATE.task_remaining_hours or {}).items()
                if int(tid) in {t.id for t in GAME_STATE.tasks}
            }

    if carryover_ids:
        GAME_STATE.recent_events = [
            EventCard(
                type="neutral",
                description=(
                    "Sprint cerrado: algunas historias no se completaron. "
                    "Se regresaron al Backlog para planearlas en el siguiente sprint."
                ),
                effect={"carryover_story_ids": carryover_ids},
            )
        ]

    GAME_STATE.sprint_active = False
    _recalculate_burndown()
    _save_state()
    return GAME_STATE


@app.get("/sprint-metrics")
def sprint_metrics() -> Dict[str, Any]:
    committed_set = set(GAME_STATE.sprint_committed_story_ids)
    sprint_number = int(len(GAME_STATE.velocity_history) + (1 if GAME_STATE.sprint_active else 0))
    committed_feature_points = sum(
        s.story_points
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.done)
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    committed_defect_points = sum(
        s.story_points
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.done)
        if s.id in committed_set and getattr(s, "kind", "feature") == "defect"
    )
    done_points = sum(
        s.story_points for s in GAME_STATE.done if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    in_scope_points = sum(
        s.story_points
        for s in (GAME_STATE.sprint_backlog + GAME_STATE.in_progress + GAME_STATE.done)
        if s.id in committed_set and getattr(s, "kind", "feature") == "feature"
    )
    remaining_points = max(0, in_scope_points - done_points)
    open_defects = _open_defects_count()
    acceptance_rate = 1.0 - (0.04 * open_defects) - (0.15 * (1.0 - float(GAME_STATE.dod_strictness)))
    acceptance_rate = max(0.4, min(1.0, acceptance_rate))
    accepted_story_points = int(round(float(done_points) * acceptance_rate))

    committed_story_count = len(committed_set)
    done_story_count = len([s for s in GAME_STATE.done if s.id in committed_set])
    completion_ratio = (
        (float(done_story_count) / float(committed_story_count)) if committed_story_count > 0 else 0.0
    )

    score_breakdown = _compute_score_breakdown(
        committed_points=int(committed_feature_points),
        accepted_points=int(accepted_story_points),
        completion_ratio=float(completion_ratio),
        open_defects=int(open_defects),
        tech_debt=float(GAME_STATE.tech_debt),
        happiness=float(GAME_STATE.team_happiness),
        stakeholder_mood=float(GAME_STATE.stakeholder_mood),
        scope_creep_count=int(GAME_STATE.scope_creep_count),
    )
    return {
        "sprint_number": sprint_number,
        "sprint_active": GAME_STATE.sprint_active,
        "day": GAME_STATE.current_sprint_days,
        "sprint_length_days": GAME_STATE.sprint_length_days,
        "committed_story_points": GAME_STATE.sprint_committed_points,
        "committed_feature_points": int(committed_feature_points),
        "committed_defect_points": int(committed_defect_points),
        "committed_story_count": int(committed_story_count),
        "done_story_count": int(done_story_count),
        "completion_ratio": float(completion_ratio),
        "done_story_points": int(done_points),
        "accepted_story_points": accepted_story_points,
        "remaining_story_points": int(remaining_points),
        "velocity_history": GAME_STATE.velocity_history,
        "burndown_data": GAME_STATE.burndown_data,
        "team_happiness": GAME_STATE.team_happiness,
        "rng_seed": GAME_STATE.rng_seed,
        "recent_events": [e.model_dump() for e in GAME_STATE.recent_events],
        "dod_strictness": GAME_STATE.dod_strictness,
        "tech_debt": GAME_STATE.tech_debt,
        "open_defects": open_defects,
        "defect_history": GAME_STATE.defect_history,
        "stakeholder_mood": GAME_STATE.stakeholder_mood,
        "scope_creep_count": GAME_STATE.scope_creep_count,
        "difficulty": GAME_STATE.difficulty,
        "score_breakdown": {k: v for k, v in score_breakdown.items() if k != "total_score"},
        "total_score": score_breakdown["total_score"],
        "score_history": GAME_STATE.score_history,
        "unlocked_achievements": GAME_STATE.unlocked_achievements,
        "achievement_history": GAME_STATE.achievement_history,
        "last_achievement": (GAME_STATE.achievement_history[-1] if GAME_STATE.achievement_history else None),
        "insights": _compute_insights(
            accepted_story_points=int(accepted_story_points),
            open_defects=int(open_defects),
            score_breakdown=score_breakdown,
        ),
    }


@app.post("/set-difficulty", response_model=GameState)
def set_difficulty(payload: SetDifficultyRequest) -> GameState:
    GAME_STATE.difficulty = payload.difficulty
    _save_state()
    return GAME_STATE


def draw_random_event_internal(rng: Optional[random.Random] = None) -> Optional[Union[EventCard, ImpedimentCard]]:
    if not GAME_STATE.event_deck and not GAME_STATE.impediment_deck:
        _init_decks(seed_override=GAME_STATE.rng_seed)

    draw_impediment = rng.random() < float(_difficulty_config()["impediment_chance"])
    if draw_impediment and GAME_STATE.impediment_deck:
        card = GAME_STATE.impediment_deck.pop()
        GAME_STATE.impediment_discard.append(card)
        _apply_event_effect(card.effect, rng=rng, source_description=str(getattr(card, "name", "") or getattr(card, "description", "")))
        return card
    if GAME_STATE.event_deck:
        card = GAME_STATE.event_deck.pop()
        GAME_STATE.event_discard.append(card)
        _apply_event_effect(card.effect, rng=rng, source_description=str(getattr(card, "description", "")))
        return card

    _init_decks(seed_override=GAME_STATE.rng_seed)
    return None


@app.get("/draw-random-event")
def draw_random_event() -> Dict[str, Any]:
    rng = _rng_for(day=GAME_STATE.current_sprint_days, seed_override=None)
    card = draw_random_event_internal(rng=rng)
    if card is None:
        raise HTTPException(status_code=500, detail="Unable to draw a card")
    if isinstance(card, EventCard):
        _save_state()
        return {"kind": "event", "card": card.model_dump(), "game_state": GAME_STATE}
    _save_state()
    return {"kind": "impediment", "card": card.model_dump(), "game_state": GAME_STATE}


@app.post("/resolve-impediment", response_model=GameState)
def resolve_impediment(payload: ResolveImpedimentRequest) -> GameState:
    if payload.id not in GAME_STATE.impediment_remaining_days:
        raise HTTPException(status_code=404, detail="Impediment not found")
    remaining = int(GAME_STATE.impediment_remaining_days.get(payload.id, 0))
    new_remaining = max(0, remaining - int(payload.reduce_days))
    GAME_STATE.impediment_remaining_days[payload.id] = new_remaining
    if new_remaining == 0:
        GAME_STATE.impediment_remaining_days.pop(payload.id, None)
    _save_state()
    return GAME_STATE


@app.post("/apply-retro-improvement", response_model=GameState)
def apply_retro_improvement(payload: RetroImprovementRequest) -> GameState:
    text = payload.text.lower().strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text is required")

    velocity_bonus = 0.0
    happiness_bonus = 0.0
    if "test" in text or "ci" in text or "automation" in text:
        velocity_bonus += 0.10
    if "pair" in text or "program" in text or "collab" in text:
        velocity_bonus += 0.05
        happiness_bonus += 2.0
    if "meeting" in text or "focus" in text:
        velocity_bonus += 0.05
    if "burnout" in text or "stress" in text or "workload" in text:
        happiness_bonus += 5.0

    # Quality improvements
    if "refactor" in text or "debt" in text or "tech debt" in text:
        GAME_STATE.tech_debt = max(0.0, GAME_STATE.tech_debt - 2.0)
    if "definition of done" in text or "dod" in text or "quality" in text:
        GAME_STATE.dod_strictness = max(0.3, min(0.95, GAME_STATE.dod_strictness + 0.05))
    if "bug" in text or "defect" in text:
        # focus on bug fixing reduces open defects slightly
        for d in GAME_STATE.defects:
            if d.status == "open":
                d.status = "fixed"
                break

    if velocity_bonus == 0.0 and happiness_bonus == 0.0:
        happiness_bonus = 2.0

    GAME_STATE.next_sprint_velocity_bonus = max(-0.5, min(0.5, GAME_STATE.next_sprint_velocity_bonus + velocity_bonus))
    GAME_STATE.team_happiness = max(0.0, min(100.0, GAME_STATE.team_happiness + happiness_bonus))
    _save_state()
    return GAME_STATE


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
