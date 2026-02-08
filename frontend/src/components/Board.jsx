import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd'

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000'

const columns = [
  { id: 'backlog', title: 'Backlog' },
  { id: 'sprint_backlog', title: 'Por hacer (Sprint Backlog)' },
  { id: 'in_progress', title: 'En progreso' },
  { id: 'qa', title: 'QA' },
  { id: 'done', title: 'Done' },
]

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n))
}

function formatEventType(type) {
  const t = String(type || '').toLowerCase()
  if (t === 'positive') return 'positivo'
  if (t === 'negative') return 'negativo'
  if (t === 'neutral') return 'neutral'
  return type || '-'
}

function formatDifficultyEs(d) {
  const x = String(d || '').toLowerCase()
  if (x === 'easy') return 'fácil'
  if (x === 'normal') return 'normal'
  if (x === 'hard') return 'difícil'
  return d || '-'
}

function formatInsightLevelEs(level) {
  const l = String(level || '').toLowerCase()
  if (l === 'warning') return 'alerta'
  if (l === 'good') return 'bien'
  if (l === 'info') return 'info'
  return level || ''
}

function formatEffectKey(key) {
  const k = String(key || '')
  const map = {
    capacity_multiplier: 'Multiplicador de capacidad',
    days: 'Días',
    block_days: 'Bloqueo (días)',
    happiness_delta: 'Cambio de felicidad',
    velocity_bonus: 'Bono de velocidad',
    next_sprint_velocity_bonus: 'Bono de velocidad (próximo sprint)',
    add_high_priority_story: 'Agregar historia urgente',
    carryover_story_ids: 'Historias que pasan al siguiente sprint',
  }
  return map[k] || k
}

function formatEffectValue(k, v) {
  if (Array.isArray(v)) {
    const items = v
      .map((x) => String(x))
      .filter((s) => s.trim().length > 0)
    return (
      <div className="flex flex-wrap justify-end gap-2">
        {items.map((s) => (
          <span
            key={s}
            className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-100 ring-1 ring-white/10"
          >
            {k === 'carryover_story_ids' ? `#${s}` : s}
          </span>
        ))}
      </div>
    )
  }
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2)
  return String(v)
}

function Modal({ open, title, children, onClose }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-lg rounded-xl bg-slate-900 shadow-xl ring-1 ring-white/10">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="text-sm font-semibold">{title}</div>
          <button
            className="rounded-md bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
            onClick={onClose}
          >
            Cerrar
          </button>
        </div>
        <div className="p-4 text-sm text-slate-200">{children}</div>
      </div>
    </div>
  )
}

function formatTaskStatusEs(status) {
  const s = String(status || '').toLowerCase()
  if (s === 'done') return 'hecha'
  if (s === 'blocked') return 'bloqueada'
  if (s === 'in_progress') return 'en progreso'
  if (s === 'todo') return 'pendiente'
  return status || ''
}

function formatTaskRoleEs(role) {
  const r = String(role || '').toLowerCase()
  if (r === 'qa') return 'QA'
  if (r === 'dev') return 'Desarrollo'
  if (r === 'dev_jr') return 'Desarrollo Jr'
  if (r === 'dev_sr') return 'Desarrollo Sr'
  if (r === 'architect' || r === 'po') return 'Arquitecto de software'
  if (r === 'ux') return 'UX'
  return role || ''
}

function UserIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 12c2.761 0 5-2.462 5-5.5S14.761 1 12 1 7 3.462 7 6.5 9.239 12 12 12Zm0 2c-5.33 0-10 2.667-10 6v2h20v-2c0-3.333-4.67-6-10-6Z" />
    </svg>
  )
}

function CollaboratorAvatar({ collaborator, onDragStart, onDragEnd }) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      title={`${collaborator.name} (${collaborator.role})`}
      className="group flex cursor-grab items-center gap-2 rounded-full bg-slate-900/50 px-3 py-1 ring-1 ring-white/10 hover:bg-slate-900 active:cursor-grabbing"
    >
      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-800 ring-1 ring-white/10">
        <UserIcon className="h-5 w-5 text-slate-200" />
      </div>
      <div className="text-xs text-slate-200">
        <div className="font-semibold leading-4">{collaborator.name}</div>
        <div className="text-[10px] text-slate-400">{collaborator.role}</div>
      </div>
    </div>
  )
}

function StoryCard({
  story,
  blocked,
  depBlocked,
  assignedCollaborators,
  progressPct,
  tasks,
  onDropCollaborator,
  onUnassign,
  onRemoveAssignee,
  onShowBlockedReason,
  onShowDependencyReason,
  onRequestAssignTasks,
}) {
  const taskList = Array.isArray(tasks) ? tasks : []
  const doneCount = taskList.filter((t) => t.status === 'done').length
  const totalCount = taskList.length

  const isDoneStory = story?.status === 'done'

  const assignees = Array.isArray(assignedCollaborators) ? assignedCollaborators.filter(Boolean) : []

  const shouldShowAssignTasks =
    totalCount === 0 &&
    (story?.status === 'sprint' || story?.status === 'in_progress' || story?.status === 'qa')

  return (
    <div
      className="rounded-lg bg-slate-900 p-3 shadow-sm ring-1 ring-white/10"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('application/x-scrum-collaborator')) {
          e.preventDefault()
        }
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.types?.includes('application/x-scrum-collaborator')) return
        Promise.resolve(onDropCollaborator?.(e)).catch(() => {})
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-100">{story.title}</div>
          <div className="mt-1 line-clamp-2 text-xs text-slate-300">{story.description}</div>

          {story?.kind && story.kind !== 'feature' ? (
            <div className="mt-2">
              <span
                className={
                  'inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold ring-1 ' +
                  (story.kind === 'defect'
                    ? 'bg-red-950/40 text-red-200 ring-red-500/30'
                    : story.kind === 'business_dependency'
                      ? 'bg-sky-950/40 text-sky-200 ring-sky-500/20'
                      : 'bg-slate-800 text-slate-200 ring-white/10')
                }
              >
                {story.kind === 'business_dependency' ? 'Dependencia de negocio' : story.kind}
              </span>
            </div>
          ) : null}

          {assignees.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {assignees.map((c) => (
                <div
                  key={c.id}
                  className="inline-flex items-center gap-2 rounded-full bg-slate-950/40 px-2 py-1 text-[11px] text-slate-200 ring-1 ring-white/10"
                >
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 ring-1 ring-white/10">
                    <UserIcon className="h-4 w-4 text-slate-200" />
                  </div>
                  <div className="font-semibold">{c.name}</div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      Promise.resolve(onRemoveAssignee?.(c)).catch(() => {})
                    }}
                    className="ml-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                    title="Quitar colaborador"
                  >
                    X
                  </button>
                </div>
              ))}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  Promise.resolve(onUnassign?.()).catch(() => {})
                }}
                className="rounded-full bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                title="Quitar todas las asignaciones"
              >
                Limpiar
              </button>
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200">
            {story.story_points} pts
          </div>
        </div>
      </div>
      <div className="mt-2 text-[11px] text-slate-400">estado: {story.status}</div>
      {Array.isArray(story.depends_on) && story.depends_on.length > 0 ? (
        <div className="mt-1 text-[11px] text-slate-400">depende de: {story.depends_on.join(', ')}</div>
      ) : null}

      <div className="mt-2">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <div>progreso</div>
          <div>{Math.round(progressPct ?? 0)}%</div>
        </div>
        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800 ring-1 ring-white/10">
          <div
            className="h-full rounded-full bg-emerald-500"
            style={{ width: `${clamp(Number(progressPct ?? 0), 0, 100)}%` }}
          />
        </div>
      </div>

      {totalCount > 0 ? (
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <div>tareas</div>
            <div>
              {doneCount}/{totalCount}
            </div>
          </div>
          <div className="mt-2 space-y-1">
            {taskList.map((t) => (
              <div key={t.id} className="flex items-start gap-2 rounded-md bg-slate-950/40 px-2 py-1 ring-1 ring-white/10">
                <div
                  className={
                    'mt-[3px] h-3 w-3 rounded-sm ring-1 ' +
                    (t.status === 'done'
                      ? 'bg-emerald-500 ring-emerald-500/60'
                      : t.status === 'blocked'
                        ? 'bg-red-600 ring-red-500/60'
                        : 'bg-slate-700 ring-white/10')
                  }
                  title={formatTaskStatusEs(t.status)}
                />
                <div className={"min-w-0 text-[11px] " + (t.status === 'done' ? 'text-slate-400 line-through' : 'text-slate-200')}>
                  {String(t.description || '').trim() || `Tarea #${t.id} (${formatTaskRoleEs(t.role)} · ${t.hours_estimate}h)`}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {!isDoneStory && (blocked || depBlocked || (Array.isArray(story.depends_on) && story.depends_on.length > 0)) ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {blocked ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                Promise.resolve(onShowBlockedReason?.(story)).catch(() => {})
              }}
              className="cursor-pointer rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
              title="Ver motivo del bloqueo"
            >
              BLOQUEADO
            </button>
          ) : null}
          {depBlocked ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                Promise.resolve(onShowDependencyReason?.(story)).catch(() => {})
              }}
              className="cursor-pointer rounded-md bg-amber-500 px-2 py-1 text-[11px] font-semibold text-slate-900 hover:bg-amber-400"
              title="Ver dependencias pendientes"
            >
              BLOQUEADO (DEP)
            </button>
          ) : null}
          {Array.isArray(story.depends_on) && story.depends_on.length > 0 ? (
            <div className="rounded-md bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200">
              DEPENDE
            </div>
          ) : null}
        </div>
      ) : null}

      {shouldShowAssignTasks ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              Promise.resolve(onRequestAssignTasks?.(story)).catch(() => {})
            }}
            className="cursor-pointer rounded-md bg-sky-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
            title="Generar tareas para que esta HU pueda avanzar en el sprint"
          >
            ASIGNAR TAREAS
          </button>
        </div>
      ) : null}
    </div>
  )
}

export default function Board() {
  const [gameState, setGameState] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [loading, setLoading] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalPayload, setModalPayload] = useState([])
  const [isDragging, setIsDragging] = useState(false)
  const [simRunning, setSimRunning] = useState(false)
  const simTimerRef = useRef(null)
  const [errorModalOpen, setErrorModalOpen] = useState(false)
  const [errorModalTitle, setErrorModalTitle] = useState('Error')
  const [errorModalMessage, setErrorModalMessage] = useState('')

  const dragScrollTargetRef = useRef(null)

  const [assignTasksModalOpen, setAssignTasksModalOpen] = useState(false)
  const [assignTasksStory, setAssignTasksStory] = useState(null)


  const lastEventsKeyRef = useRef('')

  const api = useMemo(() => {
    return axios.create({
      baseURL: API_BASE,
      timeout: 8000,
    })
  }, [])

  async function fetchAll(options = {}) {
    const silent = Boolean(options?.silent)
    if (isDragging) return
    if (!silent) setLoading(true)
    try {
      const [gsRes, metricsRes] = await Promise.all([
        api.get('/game-state'),
        api.get('/sprint-metrics').catch(() => ({ data: null })),
      ])
      setGameState(gsRes.data)
      setMetrics(metricsRes.data)

      const nextGameState = gsRes.data
      const nextMetrics = metricsRes.data

      const events = (gsRes.data && gsRes.data.recent_events) || []
      const key = JSON.stringify({ day: gsRes.data?.current_sprint_days, events })
      if (events.length > 0 && key !== lastEventsKeyRef.current) {
        lastEventsKeyRef.current = key
        setModalPayload(events)
        setModalOpen(true)
      }
      if (events.length === 0) {
        lastEventsKeyRef.current = key
      }

      return { gameState: nextGameState, metrics: nextMetrics }
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
    const t = setInterval(() => {
      if (!isDragging) fetchAll({ silent: true })
    }, 5000)
    return () => {
      clearInterval(t)
      if (simTimerRef.current) clearInterval(simTimerRef.current)
      simTimerRef.current = null
    }
  }, [isDragging])

  useEffect(() => {
    const body = document?.body
    if (!body) return
    const prevTouchAction = body.style.touchAction
    const prevUserSelect = body.style.userSelect
    if (isDragging) {
      body.style.touchAction = 'none'
      body.style.userSelect = 'none'
    }
    return () => {
      body.style.touchAction = prevTouchAction
      body.style.userSelect = prevUserSelect
    }
  }, [isDragging])

  useEffect(() => {
    function onWheel(e) {
      if (!isDragging) return
      const el = dragScrollTargetRef.current
      if (!el) return
      e.preventDefault()
      el.scrollBy({
        top: e.deltaY,
        left: e.deltaX,
        behavior: 'auto',
      })
    }

    window.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      window.removeEventListener('wheel', onWheel)
    }
  }, [isDragging])

  useEffect(() => {
    if (!simRunning) {
      if (simTimerRef.current) clearInterval(simTimerRef.current)
      simTimerRef.current = null
      return
    }

    if (simTimerRef.current) clearInterval(simTimerRef.current)
    simTimerRef.current = null

    return () => {
      if (simTimerRef.current) clearInterval(simTimerRef.current)
      simTimerRef.current = null
    }
  }, [simRunning])

  async function advanceOneDayVisual() {
    // If simulation is already running, let it run.
    if (simRunning) return

    setSimRunning(true)
    try {
      const initial = await fetchAll()
      const sprintLen = Number(
        initial?.gameState?.sprint_length_days ?? initial?.metrics?.sprint_length_days ?? metrics?.sprint_length_days ?? 0
      )
      const startDay = Number(initial?.gameState?.current_sprint_days ?? initial?.metrics?.day ?? 0)
      if (sprintLen > 0 && startDay >= sprintLen) {
        showErrorModal('Sprint finalizado', 'Ya se terminaron los días del sprint. No se puede avanzar más.')
        return
      }

      const targetDay = startDay + 1

      const maxTicks = 240
      let ticks = 0
      let lastAccum = Number(initial?.gameState?.sim_accumulated_team_hours ?? 0)
      let stagnation = 0

      while (ticks < maxTicks) {
        ticks += 1
        try {
          await api.post('/simulate-tick', { seconds: 1 })
        } catch (e) {
          const detail = e?.response?.data?.detail
          const msg = typeof detail === 'object' ? detail.message || JSON.stringify(detail) : detail
          showErrorModal('Error al simular', msg ? String(msg) : 'No se pudo simular el tick.')
          break
        }
        const refreshed = await fetchAll({ silent: true })
        const currentDay = Number(
          refreshed?.gameState?.current_sprint_days ?? refreshed?.metrics?.day ?? targetDay
        )
        if (currentDay >= targetDay) break

        const accum = Number(refreshed?.gameState?.sim_accumulated_team_hours ?? lastAccum)
        if (Math.abs(accum - lastAccum) < 1e-6) {
          stagnation += 1
        } else {
          stagnation = 0
        }
        lastAccum = accum

        // If team-hours are not accumulating, there is no active work (no asignaciones / trabajo bloqueado).
        if (stagnation >= 8) {
          const gs = refreshed?.gameState
          const sprintBacklogCount = Array.isArray(gs?.sprint_backlog) ? gs.sprint_backlog.length : 0
          const inProgressCount = Array.isArray(gs?.in_progress) ? gs.in_progress.length : 0
          const qaCount = Array.isArray(gs?.qa) ? gs.qa.length : 0
          const noDevWorkLeft = sprintBacklogCount === 0 && inProgressCount === 0

          showErrorModal(
            'No se pudo avanzar el día',
            noDevWorkLeft && qaCount > 0
              ? 'Ya no hay trabajo en Sprint Backlog ni en En progreso. Solo queda trabajo de QA. El día avanzará cuando asignes colaboradores a QA (y en este caso también puedes asignar un DEV o Arquitecto en QA para apoyar y cerrar el sprint).'
              : 'No hay trabajo activo para simular (por ejemplo, no hay colaboradores asignados en En progreso/QA o todo está bloqueado).'
          )
          break
        }

        await new Promise((r) => setTimeout(r, 150))
      }
    } catch {
      // ignore
    } finally {
      setSimRunning(false)
    }
  }


  const blockedStoryIds = useMemo(() => {
    if (!gameState?.tasks) return new Set()
    const s = new Set()
    for (const t of gameState.tasks) {
      if (t.status === 'blocked') s.add(t.story_id)
    }
    return s
  }, [gameState])

  const doneStoryIds = useMemo(() => {
    const done = (gameState?.done || []).map((s) => Number(s?.id)).filter((n) => Number.isFinite(n))
    const completed = (gameState?.completed_story_ids || [])
      .map((x) => Number(x))
      .filter((n) => Number.isFinite(n))
    return new Set([...done, ...completed])
  }, [gameState])

  const dependencyBlockedDetailsByStoryId = useMemo(() => {
    const m = new Map()
    const raw = gameState?.last_daily_effects?.blocked_by_dependency
    if (!Array.isArray(raw)) return m
    for (const row of raw) {
      const storyId = Number(row?.story_id)
      if (!Number.isFinite(storyId)) continue
      const missingIds = (Array.isArray(row?.missing_dependency_story_ids) ? row.missing_dependency_story_ids : [])
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n))
      const missingDeps = Array.isArray(row?.missing_dependencies) ? row.missing_dependencies : []
      m.set(storyId, {
        story_id: storyId,
        missing_dependency_story_ids: missingIds,
        missing_dependencies: missingDeps,
      })
    }
    return m
  }, [gameState])

  const depBlockedStoryIds = useMemo(() => {
    const s = new Set()
    const all = [
      ...(gameState?.backlog || []),
      ...(gameState?.sprint_backlog || []),
      ...(gameState?.in_progress || []),
      ...(gameState?.qa || []),
      ...(gameState?.done || []),
    ]
    for (const st of all) {
      const deps = st?.depends_on || []
      if (!Array.isArray(deps) || deps.length === 0) continue
      const unmet = deps
        .map((d) => Number(d))
        .filter((n) => Number.isFinite(n))
        .some((n) => !doneStoryIds.has(n))
      if (unmet) s.add(st.id)
    }
    return s
  }, [gameState, doneStoryIds])

  function showErrorModal(title, message) {
    setErrorModalTitle(title || 'Error')
    setErrorModalMessage(message || 'Ocurrió un error')
    setErrorModalOpen(true)
  }

  async function confirmAssignTasks() {
    const storyId = Number(assignTasksStory?.id)
    if (!Number.isFinite(storyId)) {
      setAssignTasksModalOpen(false)
      setAssignTasksStory(null)
      showErrorModal('Asignar tareas', 'No se pudo identificar la historia.')
      return
    }

    try {
      await api.post('/assign-story-tasks', { story_id: storyId })
    } catch (e) {
      const detail = e?.response?.data?.detail
      const msg = typeof detail === 'object' ? detail.message || JSON.stringify(detail) : detail
      showErrorModal('No se pudieron asignar tareas', msg || 'No se pudieron asignar tareas')
    } finally {
      setAssignTasksModalOpen(false)
      setAssignTasksStory(null)
      try {
        await fetchAll({ silent: true })
      } catch {
        // ignore refresh errors
      }
    }
  }

  function showBlockedReason(story) {
    const storyId = Number(story?.id)
    if (!Number.isFinite(storyId)) {
      showErrorModal('Bloqueo', 'No se pudo identificar la historia.')
      return
    }

    const lines = []
    lines.push(`HU #${storyId}`)
    lines.push(String(story?.title || '').trim() || 'Sin título')
    lines.push('')

    const isBlocked = blockedStoryIds.has(storyId)
    const isDepBlocked = depBlockedStoryIds.has(storyId)

    const detail = dependencyBlockedDetailsByStoryId.get(storyId)
    const depends = Array.isArray(story?.depends_on) ? story.depends_on : []
    const depsObjs = Array.isArray(story?.dependencies) ? story.dependencies : []
    const missingFallback = depends
      .map((d) => Number(d))
      .filter((n) => Number.isFinite(n) && !doneStoryIds.has(n))
      .sort((a, b) => a - b)

    const missingDepsFallback = depsObjs
      .map((d) => ({
        story_id: Number(d?.story_id),
        type: d?.type,
        reason: d?.reason,
      }))
      .filter((d) => Number.isFinite(d.story_id) && !doneStoryIds.has(d.story_id))
      .sort((a, b) => a.story_id - b.story_id)

    if ((detail && Array.isArray(detail.missing_dependency_story_ids) && detail.missing_dependency_story_ids.length > 0) || missingFallback.length > 0) {
      const missingIds =
        detail && Array.isArray(detail.missing_dependency_story_ids) && detail.missing_dependency_story_ids.length > 0
          ? detail.missing_dependency_story_ids
          : missingFallback
      lines.push('Motivo: Dependencias pendientes')
      lines.push(`Falta: ${missingIds.map((id) => `#${id}`).join(', ')}`)

      const missingDeps = detail && Array.isArray(detail.missing_dependencies) ? detail.missing_dependencies : missingDepsFallback
      const formatted = missingDeps
        .map((d) => {
          const sid = Number(d?.story_id)
          const sidLabel = Number.isFinite(sid) ? `#${sid}` : ''
          const type = d?.type ? String(d.type) : ''
          const reason = d?.reason ? String(d.reason) : ''
          const parts = [sidLabel]
          if (type) parts.push(`tipo: ${type}`)
          if (reason) parts.push(`motivo: ${reason}`)
          return parts.filter(Boolean).join(' · ')
        })
        .filter((x) => x && x.trim().length > 0)

      if (formatted.length > 0) {
        lines.push('')
        lines.push('Detalles:')
        for (const row of formatted) lines.push(`- ${row}`)
      }
      lines.push('')
    }

    const tasksNormalized = (tasksByStoryId.get(storyId) || []).filter((t) => t.status === 'blocked')
    const tasksRawBlocked = (Array.isArray(gameState?.tasks) ? gameState.tasks : [])
      .filter((t) => Number(t?.story_id) === storyId && String(t?.status) === 'blocked')
    const tasks = tasksNormalized.length > 0 ? tasksNormalized : tasksRawBlocked
    if (tasks.length > 0) {
      const taskIds = new Set(tasks.map((t) => Number(t.id)).filter((n) => Number.isFinite(n)))
      const impediments = Array.isArray(gameState?.impediments) ? gameState.impediments : []
      const remMap = gameState?.impediment_remaining_days || {}
      const activeImps = impediments
        .map((imp) => {
          const impId = imp?.id
          const remaining = Number(remMap?.[impId] ?? imp?.impact_days ?? 0)
          const affected = Array.isArray(imp?.affected_tasks) ? imp.affected_tasks : []
          const hits = affected
            .map((x) => Number(x))
            .filter((n) => Number.isFinite(n) && taskIds.has(n))
          return { imp, remaining, hits }
        })
        .filter((x) => x.remaining > 0 && x.hits.length > 0)

      lines.push('Motivo: Tareas bloqueadas')
      lines.push(`Tareas bloqueadas: ${tasks.length}`)

      const taskLabels = tasks
        .map((t) => String(t?.description || '').trim() || `Tarea #${t?.id}`)
        .filter((x) => x && x.trim().length > 0)
      if (taskLabels.length > 0) {
        lines.push('')
        lines.push('Tareas:')
        for (const label of taskLabels.slice(0, 10)) lines.push(`- ${label}`)
      }

      if (activeImps.length > 0) {
        lines.push('')
        lines.push('Impedimentos activos relacionados:')
        for (const x of activeImps) {
          const imp = x.imp
          const desc = String(imp?.description || imp?.reason || '').trim()
          const label = desc || `Impedimento #${imp?.id}`
          lines.push(`- ${label} (restante: ${x.remaining} día(s))`)
        }
      } else {
        const relatedImps = impediments
          .map((imp) => {
            const impId = imp?.id
            const remaining = Number(remMap?.[impId] ?? imp?.impact_days ?? 0)
            const affected = Array.isArray(imp?.affected_tasks) ? imp.affected_tasks : []
            const hits = affected
              .map((x) => Number(x))
              .filter((n) => Number.isFinite(n) && taskIds.has(n))
            return { imp, remaining, hits }
          })
          .filter((x) => x.hits.length > 0)

        lines.push('')
        if (relatedImps.length > 0) {
          lines.push('Impedimentos relacionados (no activos):')
          for (const x of relatedImps) {
            const imp = x.imp
            const desc = String(imp?.description || imp?.reason || '').trim()
            const label = desc || `Impedimento #${imp?.id}`
            lines.push(`- ${label} (restante: ${x.remaining} día(s))`)
          }
          lines.push('')
          lines.push('Nota: si el restante es 0, el impedimento ya expiró. El bloqueo debería desaparecer al recalcular el estado.')
        } else {
          lines.push('No se encontró un impedimento asociado a estas tareas.')
          lines.push('Posibles causas: bloqueo por dependencias, o estado desactualizado (intenta Avanzar día / refrescar).')
        }
      }
      lines.push('')
    }

    if (lines.length <= 3) {
      if (isBlocked) lines.push('Estado: Bloqueado')
      if (isDepBlocked) lines.push('Estado: Bloqueado por dependencia')
      lines.push('Motivo no disponible (aún).')
      lines.push('Sugerencia: avanza un día o revisa Daily para recalcular bloqueos por dependencias/impedimentos.')
    }

    showErrorModal('Motivo del bloqueo', lines.join('\n'))
  }

  function showDependencyReason(story) {
    const storyId = Number(story?.id)
    if (!Number.isFinite(storyId)) {
      showErrorModal('Dependencias', 'No se pudo identificar la historia.')
      return
    }

    const depends = Array.isArray(story?.depends_on) ? story.depends_on : []
    const detail = dependencyBlockedDetailsByStoryId.get(storyId)
    const depsObjs = Array.isArray(story?.dependencies) ? story.dependencies : []
    const missingFallback = depends
      .map((d) => Number(d))
      .filter((n) => Number.isFinite(n) && !doneStoryIds.has(n))
      .sort((a, b) => a - b)

    const missingIds =
      detail && Array.isArray(detail.missing_dependency_story_ids) && detail.missing_dependency_story_ids.length > 0
        ? detail.missing_dependency_story_ids
        : missingFallback

    const lines = []
    lines.push(`HU #${storyId}`)
    lines.push(String(story?.title || '').trim() || 'Sin título')
    lines.push('')
    if (missingIds.length > 0) {
      lines.push('Dependencias pendientes:')
      lines.push(missingIds.map((id) => `#${id}`).join(', '))
    } else {
      lines.push('No hay dependencias pendientes detectadas (según el estado actual).')
    }

    const missingDeps = detail && Array.isArray(detail.missing_dependencies) ? detail.missing_dependencies : []
    const fallbackDeps = missingDeps.length > 0
      ? missingDeps
      : depsObjs
          .map((d) => ({
            story_id: Number(d?.story_id),
            type: d?.type,
            reason: d?.reason,
          }))
          .filter((d) => Number.isFinite(d.story_id) && !doneStoryIds.has(d.story_id))
          .sort((a, b) => a.story_id - b.story_id)

    const formatted = fallbackDeps
      .map((d) => {
        const sid = Number(d?.story_id)
        const sidLabel = Number.isFinite(sid) ? `#${sid}` : ''
        const type = d?.type ? String(d.type) : ''
        const reason = d?.reason ? String(d.reason) : ''
        const parts = [sidLabel]
        if (type) parts.push(`tipo: ${type}`)
        if (reason) parts.push(`motivo: ${reason}`)
        return parts.filter(Boolean).join(' · ')
      })
      .filter((x) => x && x.trim().length > 0)

    if (formatted.length > 0) {
      lines.push('')
      lines.push('Detalles:')
      for (const row of formatted) lines.push(`- ${row}`)
    }

    showErrorModal('Dependencias pendientes', lines.join('\n'))
  }

  async function onDragEnd(result) {
    const { destination, source, draggableId } = result
    if (!destination) return
    if (destination.droppableId === source.droppableId && destination.index === source.index) return

    const cardId = Number(draggableId)
    const columnFrom = source.droppableId
    const columnTo = destination.droppableId

    try {
      await api.post('/move-card', {
        column_from: columnFrom,
        column_to: columnTo,
        card_id: cardId,
      })
      await fetchAll()
    } catch (e) {
      await fetchAll()
      const detail = e?.response?.data?.detail
      if (detail && typeof detail === 'object') {
        const msg = detail.message || 'Move blocked'
        if (msg.toLowerCase().includes('dependency')) {
          showErrorModal(
            'Bloqueado por dependencia',
            `No se puede mover: hay dependencias pendientes. Depende de: ${(detail.depends_on || []).join(', ')}` 
          )
        } else if (
          (msg.toLowerCase().includes('qa') || msg.toLowerCase().includes('tasks incomplete')) &&
          String(columnTo) === 'done'
        ) {
          showErrorModal('QA gate', 'Para mover a Done, primero termina las tareas de QA de esta historia en Daily.')
        } else if (msg.toLowerCase().includes('wip')) {
          const colTo = String(detail.column_to || columnTo)
          const limit = detail.wip_limit
          const current = detail.current
          const colLabel = colTo === 'qa' ? 'QA' : colTo === 'in_progress' ? 'En progreso' : colTo
          showErrorModal('Límite WIP', `No se puede mover: ${colLabel} llegó a su límite (${current}/${limit}).`)
        } else {
          showErrorModal('Movimiento bloqueado', JSON.stringify(detail))
        }
      } else {
        showErrorModal('No se pudo mover', detail ? String(detail) : 'No se pudo mover la tarjeta.')
      }
    }
  }

  const daysLeft = useMemo(() => {
    if (!metrics?.sprint_active) return null
    return clamp((metrics?.sprint_length_days ?? 0) - (metrics?.day ?? 0), 0, 10_000)
  }, [metrics])

  const sprintActive = Boolean(metrics?.sprint_active)
  const outOfDays = sprintActive && typeof daysLeft === 'number' && daysLeft <= 0

  const roster = useMemo(() => {
    return Array.isArray(gameState?.team_roster) ? gameState.team_roster : []
  }, [gameState])

  const wipLimitInProgress = useMemo(() => {
    return Number(gameState?.wip_limit_in_progress ?? 3)
  }, [gameState])

  const wipLimitQa = useMemo(() => {
    return Number(gameState?.wip_limit_qa ?? 2)
  }, [gameState])

  const wipTotal = useMemo(() => {
    return (gameState?.in_progress?.length || 0) + (gameState?.qa?.length || 0)
  }, [gameState])

  const wipTotalLimit = useMemo(() => {
    const a = Number.isFinite(wipLimitInProgress) ? wipLimitInProgress : 0
    const b = Number.isFinite(wipLimitQa) ? wipLimitQa : 0
    return a + b
  }, [wipLimitInProgress, wipLimitQa])

  const wipTotalExceeded = useMemo(() => {
    return Number.isFinite(wipTotalLimit) ? wipTotal > wipTotalLimit : false
  }, [wipTotal, wipTotalLimit])

  const availableRoster = useMemo(() => {
    const allStories = [
      ...(gameState?.backlog || []),
      ...(gameState?.sprint_backlog || []),
      ...(gameState?.in_progress || []),
      ...(gameState?.qa || []),
      ...(gameState?.done || []),
    ]
    const assigned = new Set(
      allStories
        .flatMap((s) => {
          const lst = Array.isArray(s?.assigned_to_list) ? s.assigned_to_list : []
          const single = s?.assigned_to ? [s.assigned_to] : []
          return [...single, ...lst]
        })
        .filter((v) => v != null && String(v).trim().length > 0)
        .map((v) => String(v))
    )
    return roster.filter((c) => !assigned.has(String(c.id)))
  }, [gameState, roster])

  const rosterById = useMemo(() => {
    const m = new Map()
    for (const c of roster) m.set(c.id, c)
    return m
  }, [roster])

  const storyProgressPctById = useMemo(() => {
    const tasks = Array.isArray(gameState?.tasks) ? gameState.tasks : []
    const remainingMap = gameState?.task_remaining_hours || {}

    const totals = new Map()
    const remainingTotals = new Map()

    for (const t of tasks) {
      const storyId = t.story_id
      const estimate = Number(t.hours_estimate ?? 0)
      const rem = Number(remainingMap[t.id] ?? t.hours_estimate ?? 0)

      totals.set(storyId, (totals.get(storyId) || 0) + estimate)
      remainingTotals.set(storyId, (remainingTotals.get(storyId) || 0) + clamp(rem, 0, estimate || rem || 0))
    }

    const pctById = new Map()
    for (const [storyId, total] of totals.entries()) {
      const remTotal = Number(remainingTotals.get(storyId) || 0)
      const pct = total > 0 ? (1 - remTotal / total) * 100 : 0
      pctById.set(storyId, clamp(pct, 0, 100))
    }

    return pctById
  }, [gameState])

  const tasksByStoryId = useMemo(() => {
    const tasks = Array.isArray(gameState?.tasks) ? gameState.tasks : []
    const remainingMap = gameState?.task_remaining_hours || {}
    const m = new Map()

    for (const t of tasks) {
      const storyId = t.story_id
      const rem = Number(remainingMap[t.id] ?? t.hours_estimate ?? 0)
      const status = rem <= 0 ? 'done' : t.status
      const normalized = { ...t, status }
      if (!m.has(storyId)) m.set(storyId, [])
      m.get(storyId).push(normalized)
    }

    for (const arr of m.values()) {
      arr.sort((a, b) => {
        const aDone = a.status === 'done'
        const bDone = b.status === 'done'
        if (aDone !== bDone) return aDone ? 1 : -1
        return Number(a.id) - Number(b.id)
      })
    }

    return m
  }, [gameState])

  async function assignCollaboratorToStory(storyId, collaboratorId) {
    await api.post('/assign-story-collaborator', {
      story_id: Number(storyId),
      collaborator_id: collaboratorId == null ? null : String(collaboratorId),
    })
  }

  async function addCollaboratorToStory(storyId, collaboratorId) {
    await api.post('/add-story-collaborator', {
      story_id: Number(storyId),
      collaborator_id: String(collaboratorId),
    })
  }

  async function removeCollaboratorFromStory(storyId, collaboratorId) {
    await api.post('/remove-story-collaborator', {
      story_id: Number(storyId),
      collaborator_id: String(collaboratorId),
    })
  }

  function maybeAutoScrollContainer(e, containerEl) {
    if (!containerEl) return
    const rect = containerEl.getBoundingClientRect()
    const y = e.clientY
    const threshold = 60
    const step = 18
    if (y < rect.top + threshold) {
      containerEl.scrollBy({ top: -step, behavior: 'auto' })
    } else if (y > rect.bottom - threshold) {
      containerEl.scrollBy({ top: step, behavior: 'auto' })
    }
  }

  return (
    <div className="mx-auto max-w-[1800px] p-4">
      <Modal
        open={errorModalOpen}
        title={errorModalTitle}
        onClose={() => setErrorModalOpen(false)}
      >
        <div className="whitespace-pre-wrap">{errorModalMessage}</div>
      </Modal>

      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Tablero</div>
          <div className="text-xs text-slate-400">API: {API_BASE}</div>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 md:flex">
            <div className="text-xs font-semibold text-slate-300">Action</div>
            <button
              className="rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
              onClick={advanceOneDayVisual}
              disabled={simRunning || !sprintActive || outOfDays}
              title={!sprintActive ? 'El sprint ya está cerrado.' : outOfDays ? 'Ya se terminaron los días del sprint.' : undefined}
            >
              {simRunning ? 'Avanzando…' : 'Avanzar día'}
            </button>
            {!sprintActive ? (
              <div className="rounded-md bg-slate-900 px-3 py-2 text-xs text-slate-400 ring-1 ring-white/10">
                Sprint terminado
              </div>
            ) : null}
          </div>
          {loading ? <div className="text-xs text-slate-400">Cargando…</div> : null}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-xs font-semibold text-slate-300">Colaboradores disponibles</div>
          {availableRoster.map((c) => (
            <CollaboratorAvatar
              key={c.id}
              collaborator={c}
              onDragStart={(e) => {
                setIsDragging(true)
                e.dataTransfer.setData('application/x-scrum-collaborator', c.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => setIsDragging(false)}
            />
          ))}
          {availableRoster.length === 0 ? (
            <div className="text-xs text-slate-500">No hay colaboradores (ve a Configuración).</div>
          ) : null}
        </div>
        <div className="text-xs text-slate-500">
          Días restantes: {daysLeft ?? '-'}
          {' · '}WIP total: {wipTotal}/{wipTotalLimit}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-10">
          <DragDropContext
            onDragStart={() => setIsDragging(true)}
            onDragEnd={async (result) => {
              try {
                await onDragEnd(result)
              } finally {
                setIsDragging(false)
              }
            }}
          >
            <div className="flex gap-3 overflow-x-auto pb-2">
              {columns.map((col) => {
                const items = gameState?.[col.id] || []
                const isWipCol = col.id === 'in_progress' || col.id === 'qa'
                const wipLimit =
                  col.id === 'qa'
                    ? wipLimitQa
                    : wipLimitInProgress
                const wipCount = items.length
                const wipExceeded = isWipCol && Number.isFinite(wipLimit) ? wipCount > wipLimit : false
                return (
                  <div
                    key={col.id}
                    className="min-w-[270px] rounded-xl bg-slate-900/40 p-3 ring-1 ring-white/10"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-sm font-semibold text-slate-100">
                        {col.title}
                        {isWipCol && typeof wipLimit === 'number' ? (
                          <span className="ml-2 text-xs font-normal text-slate-300">
                            (WIP: {wipCount}/{wipLimit})
                          </span>
                        ) : null}
                      </div>
                      <div className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-300">{items.length}</div>
                    </div>

                    {wipExceeded ? (
                      <div className="mb-3 rounded-lg bg-red-950/40 p-2 text-xs text-red-200 ring-1 ring-red-500/30">
                        Límite WIP excedido en esta columna. No podrás mover más tarjetas aquí.
                      </div>
                    ) : null}

                    {isWipCol && wipTotalExceeded ? (
                      <div className="mb-3 rounded-lg bg-amber-950/30 p-2 text-xs text-amber-200 ring-1 ring-amber-500/20">
                        WIP total excedido (En progreso + QA). El avance se penalizará.
                      </div>
                    ) : null}

                    <Droppable droppableId={col.id}>
                      {(provided, snapshot) => (
                        <div
                          ref={provided.innerRef}
                          {...provided.droppableProps}
                          className={
                            'min-h-[60vh] max-h-[72vh] overflow-y-auto hide-scrollbar space-y-3 rounded-lg p-1 pr-2 ' +
                            (snapshot.isDraggingOver ? 'bg-slate-800/40' : '')
                          }
                          onDragOver={(e) => {
                            if (e.dataTransfer?.types?.includes('application/x-scrum-collaborator')) {
                              e.preventDefault()
                              dragScrollTargetRef.current = e.currentTarget
                              maybeAutoScrollContainer(e, e.currentTarget)
                            }
                          }}
                          onMouseEnter={(e) => {
                            dragScrollTargetRef.current = e.currentTarget
                          }}
                        >
                          {items.map((story, index) => (
                            <Draggable draggableId={String(story.id)} index={index} key={story.id}>
                              {(provided) => (
                                <div
                                  ref={provided.innerRef}
                                  {...provided.draggableProps}
                                  {...provided.dragHandleProps}
                                >
                                  <StoryCard
                                    story={story}
                                    blocked={blockedStoryIds.has(story.id)}
                                    depBlocked={depBlockedStoryIds.has(story.id)}
                                    onShowBlockedReason={showBlockedReason}
                                    onShowDependencyReason={showDependencyReason}
                                    onRequestAssignTasks={(st) => {
                                      setAssignTasksStory(st)
                                      setAssignTasksModalOpen(true)
                                    }}
                                    assignedCollaborators={(() => {
                                      const ids = Array.isArray(story?.assigned_to_list) && story.assigned_to_list.length > 0
                                        ? story.assigned_to_list
                                        : story?.assigned_to
                                          ? [story.assigned_to]
                                          : []
                                      return ids
                                        .map((id) => rosterById.get(String(id)))
                                        .filter(Boolean)
                                    })()}
                                    progressPct={storyProgressPctById.get(story.id) ?? 0}
                                    tasks={tasksByStoryId.get(story.id) || []}
                                    onUnassign={async () => {
                                      try {
                                        await assignCollaboratorToStory(story.id, null)
                                      } catch (e) {
                                        const detail = e?.response?.data?.detail
                                        const msg =
                                          typeof detail === 'object' ? detail.message || JSON.stringify(detail) : detail
                                        showErrorModal('No se pudo desasignar', msg || 'No se pudo desasignar')
                                      } finally {
                                        try {
                                          await fetchAll()
                                        } catch {
                                          // Ignore refresh errors to avoid unhandled promise rejections
                                        }
                                      }
                                    }}
                                    onRemoveAssignee={async (c) => {
                                      try {
                                        await removeCollaboratorFromStory(story.id, c?.id)
                                      } catch (e) {
                                        const detail = e?.response?.data?.detail
                                        const msg =
                                          typeof detail === 'object' ? detail.message || JSON.stringify(detail) : detail
                                        showErrorModal('No se pudo desasignar', msg || 'No se pudo desasignar')
                                      } finally {
                                        try {
                                          await fetchAll()
                                        } catch {
                                          // ignore
                                        }
                                      }
                                    }}
                                    onDropCollaborator={async (e) => {
                                      e.preventDefault()
                                      const collaboratorId = e.dataTransfer.getData(
                                        'application/x-scrum-collaborator'
                                      )
                                      if (!collaboratorId) return
                                      try {
                                        await addCollaboratorToStory(story.id, collaboratorId)
                                      } catch (e) {
                                        const detail = e?.response?.data?.detail
                                        const msg =
                                          typeof detail === 'object' ? detail.message || JSON.stringify(detail) : detail
                                        showErrorModal('No se pudo asignar', msg || 'No se pudo asignar')
                                      } finally {
                                        try {
                                          await fetchAll()
                                        } catch {
                                          // Ignore refresh errors to avoid unhandled promise rejections
                                        }
                                      }
                                    }}
                                  />
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </div>
                )
              })}
            </div>
          </DragDropContext>
        </div>

        <div className="col-span-2">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Metrics</div>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Sprint</span>
                <span className="text-slate-100">{metrics?.sprint_number ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Dificultad</span>
                <span className="text-slate-100">{formatDifficultyEs(metrics?.difficulty || gameState?.difficulty)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Velocidad (histórico)</span>
                <span className="text-slate-100">
                  {(metrics?.velocity_history || []).slice(-1)[0] ?? '-'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Ánimo stakeholders</span>
                <span className="text-slate-100">
                  {typeof metrics?.stakeholder_mood === 'number' ? Math.round(metrics.stakeholder_mood) : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Logros</span>
                <span className="text-slate-100">
                  {Array.isArray(metrics?.unlocked_achievements) ? metrics.unlocked_achievements.length : '-'}
                </span>
              </div>
              {metrics?.last_achievement ? (
                <div className="rounded-lg bg-slate-950/60 p-2 text-xs text-slate-300 ring-1 ring-white/10">
                  Último logro: <span className="text-slate-100 font-semibold">{metrics.last_achievement.achievement}</span>
                  <span className="text-slate-400"> (sprint {metrics.last_achievement.sprint})</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Scope creep</span>
                <span className="text-slate-100">{metrics?.scope_creep_count ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Felicidad</span>
                <span className="text-slate-100">{Math.round(gameState?.team_happiness ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Día</span>
                <span className="text-slate-100">
                  {metrics?.sprint_active ? `${metrics.day}/${metrics.sprint_length_days}` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Días restantes</span>
                <span className="text-slate-100">{daysLeft ?? '-'}</span>
              </div>
              <div className="mt-3 rounded-lg bg-slate-950/60 p-3 text-xs text-slate-300 ring-1 ring-white/10">
                <div className="font-semibold text-slate-200">Sprint</div>
                <div className="mt-1">Comprometido: {metrics?.committed_story_points ?? '-'}</div>
                <div>Terminado: {metrics?.done_story_points ?? '-'}</div>
                <div>Restante: {metrics?.remaining_story_points ?? '-'}</div>
              </div>

              {Array.isArray(metrics?.insights) && metrics.insights.length > 0 ? (
                <div className="mt-3 rounded-lg bg-slate-950/60 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="font-semibold text-slate-200">Coach / Insights</div>
                  <div className="mt-2 space-y-2">
                    {metrics.insights.slice(0, 5).map((ins, idx) => (
                      <div key={idx} className="rounded-md bg-slate-900/40 p-2 ring-1 ring-white/10">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-slate-100 font-semibold">{ins.title}</div>
                          <div
                            className={
                              'rounded px-2 py-0.5 text-[10px] font-semibold ' +
                              (ins.level === 'warning'
                                ? 'bg-red-600 text-white'
                                : ins.level === 'good'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-700 text-slate-100')
                            }
                          >
                            {formatInsightLevelEs(ins.level)}
                          </div>
                        </div>
                        <div className="mt-1 text-slate-300">{ins.message}</div>
                        {ins.recommendation ? (
                          <div className="mt-1 text-slate-200">Recomendación: {ins.recommendation}</div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title="Evento / Impedimento"
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-3">
          {modalPayload.map((e, i) => (
            <div key={i} className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
              <div className="text-xs font-semibold text-slate-100">{formatEventType(e.type)}</div>
              <div className="mt-1 text-sm text-slate-200">{e.description}</div>
              {e.effect && Object.keys(e.effect).length ? (
                <div className="mt-2 space-y-1 rounded-md bg-black/40 p-2 text-[11px] text-slate-200">
                  {Object.entries(e.effect).map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3">
                      <div className="text-slate-300">{formatEffectKey(k)}</div>
                      <div className="font-semibold text-slate-100">
                        {formatEffectValue(k, v)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={assignTasksModalOpen}
        title="Asignar tareas"
        onClose={() => {
          setAssignTasksModalOpen(false)
          setAssignTasksStory(null)
        }}
      >
        <div className="space-y-3">
          <div className="text-sm text-slate-200">
            Esta HU no tiene tareas. Para que pueda avanzar en el sprint, se deben generar y asignar tareas.
          </div>
          <div className="rounded-lg bg-slate-950/40 p-3 text-xs text-slate-300 ring-1 ring-white/10">
            HU: #{assignTasksStory?.id} — {String(assignTasksStory?.title || '').trim() || 'Sin título'}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="rounded-md bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
              onClick={() => {
                setAssignTasksModalOpen(false)
                setAssignTasksStory(null)
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="rounded-md bg-sky-600 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-500"
              onClick={() => {
                Promise.resolve(confirmAssignTasks()).catch(() => {})
              }}
            >
              Asignar
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
