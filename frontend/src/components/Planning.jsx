import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000'

const fib = [1, 2, 3, 5, 8, 13]

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n))
}

function formatStartSprintError(detail) {
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object') {
    const rawMsg = detail?.message != null ? String(detail.message) : ''
    const msgLower = rawMsg.toLowerCase()
    if (msgLower.includes('over planning limit')) {
      const committed = detail?.committed_points
      const limit = detail?.planning_limit
      const committedStr = committed != null ? String(committed) : 'N/A'
      const limitNum = Number(limit)
      const limitStr = Number.isFinite(limitNum) ? limitNum.toFixed(1) : limit != null ? String(limit) : 'N/A'
      return [
        'Excedes el límite de planeación.',
        '',
        `Puntos comprometidos: ${committedStr}`,
        `Límite de planeación: ${limitStr}`,
        '',
        'Sugerencia: reduce historias o ajusta estimaciones antes de iniciar el sprint.',
      ].join('\n')
    }

    if (rawMsg) {
      const extras = Object.entries(detail)
        .filter(([k]) => k !== 'message')
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      return [rawMsg, ...extras].join(extras.length ? '\n' : '')
    }

    try {
      return Object.entries(detail)
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join('\n')
    } catch {
      return 'No se pudo iniciar el sprint.'
    }
  }
  return 'No se pudo iniciar el sprint.'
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

function RoleBadge({ label, count, className }) {
  if (!count || Number(count) <= 0) return null
  return (
    <div className={'flex items-center gap-2 rounded-full px-3 py-1 text-xs ring-1 ring-white/10 ' + className}>
      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-black/30 text-[11px] font-bold">
        {label}
      </div>
      <div className="font-semibold">x{count}</div>
    </div>
  )
}

export default function Planning({ onStarted }) {
  const api = useMemo(() => axios.create({ baseURL: API_BASE, timeout: 8000 }), [])

  const [gameState, setGameState] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [loading, setLoading] = useState(false)

  const [modalOpen, setModalOpen] = useState(false)
  const [modalCard, setModalCard] = useState(null)

  const [errorOpen, setErrorOpen] = useState(false)
  const [errorTitle, setErrorTitle] = useState('')
  const [errorText, setErrorText] = useState('')
  const [startingSprint, setStartingSprint] = useState(false)

  const [filterKind, setFilterKind] = useState('all')

  const roleOptions = useMemo(() => ['dev_sr', 'dev_jr'], [])
  const [storyRoles, setStoryRoles] = useState({})

  async function fetchAll() {
    setLoading(true)
    try {
      const [gsRes, mRes] = await Promise.all([
        api.get('/game-state'),
        api.get('/sprint-metrics').catch(() => ({ data: null })),
      ])
      setGameState(gsRes.data)
      setMetrics(mRes.data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
  }, [])

  const sortedBacklog = useMemo(() => {
    const b = (gameState?.backlog || []).slice()
    const filtered = b.filter((s) => {
      if (filterKind === 'all') return true
      return (s.kind || 'feature') === filterKind
    })
    filtered.sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
    return filtered
  }, [gameState, filterKind])

  const selectedStories = useMemo(() => {
    const map = new Map((gameState?.backlog || []).map((s) => [s.id, s]))
    return Array.from(selectedIds)
      .map((id) => map.get(id))
      .filter(Boolean)
  }, [gameState, selectedIds])

  useEffect(() => {
    // Keep storyRoles only for selected stories, and default missing to 'dev_jr'
    setStoryRoles((prev) => {
      const next = { ...prev }
      const selected = new Set(selectedStories.map((s) => s.id))
      for (const k of Object.keys(next)) {
        const id = Number(k)
        if (!selected.has(id)) delete next[k]
      }
      for (const s of selectedStories) {
        if (!next[String(s.id)]) next[String(s.id)] = 'dev_jr'
      }
      return next
    })
  }, [selectedStories])

  const committedPoints = useMemo(() => {
    return selectedStories.reduce((acc, s) => acc + Number(s.story_points || 0), 0)
  }, [selectedStories])

  const sprintLengthDays = Number(gameState?.sprint_length_days ?? 10)
  const hoursPerPoint = 6
  const capacityPoints = useMemo(() => {
    const capHoursPerDay = Number(gameState?.team_capacity_hours_per_day ?? 24)
    return (capHoursPerDay * sprintLengthDays) / hoursPerPoint
  }, [gameState, sprintLengthDays])

  const planningBuffer = 0.15
  const isOverCapacity = committedPoints > capacityPoints
  const isOverPlanningLimit = committedPoints > capacityPoints * (1 + planningBuffer)

  async function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function setEstimate(storyId, points) {
    await api.post('/estimate-story-points', { story_id: storyId, story_points: points })
    await fetchAll()
  }

  async function startSprint() {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return

    setStartingSprint(true)
    try {
      await api.post('/start-sprint', {
        selected_story_ids: ids,
        sprint_length_days: sprintLengthDays,
        buffer: 0.15,
        story_roles: Object.fromEntries(
          ids.map((id) => [id, storyRoles[String(id)] || 'dev_jr'])
        ),
      })

      // Draw an event at start (optional UX)
      try {
        const drawRes = await api.get('/draw-random-event')
        setModalCard(drawRes.data)
        setModalOpen(true)
      } catch {
        // ignore
      }

      setSelectedIds(new Set())
      setStoryRoles({})
      await fetchAll()
      onStarted?.()
    } catch (e) {
      const detail = e?.response?.data?.detail
      let message = ''
      message = formatStartSprintError(detail)
      setErrorTitle('No se pudo iniciar el sprint')
      setErrorText(message)
      setErrorOpen(true)
    } finally {
      setStartingSprint(false)
    }
  }

  const daysLeft = useMemo(() => {
    if (!metrics?.sprint_active) return sprintLengthDays
    return clamp((metrics?.sprint_length_days ?? 0) - (metrics?.day ?? 0), 0, 10_000)
  }, [metrics, sprintLengthDays])

  const sprintActive = Boolean(metrics?.sprint_active)

  const teamMembers = gameState?.team_members || {}
  const devCount = Number(teamMembers.dev_sr ?? 0) + Number(teamMembers.dev_jr ?? 0)
  const qaCount = Number(teamMembers.qa_sr ?? 0) + Number(teamMembers.qa_jr ?? 0)

  const totalBacklogPoints = useMemo(() => {
    const items = Array.isArray(gameState?.backlog) ? gameState.backlog : []
    const sum = items.reduce((acc, s) => acc + Number(s?.story_points || 0), 0)
    return Math.max(0, sum)
  }, [gameState])

  const recommendedSprints = useMemo(() => {
    const backlogPts = totalBacklogPoints > 0 ? totalBacklogPoints : Math.max(0, sortedBacklog.length) * 5
    const sprintDays = Number(metrics?.sprint_length_days ?? gameState?.sprint_length_days ?? sprintLengthDays ?? 0)
    const capHoursPerDay = Number(gameState?.team_capacity_hours_per_day ?? 0)
    const hoursPerPoint = 6
    const capacityPtsPerSprint = capHoursPerDay > 0 && sprintDays > 0 ? (capHoursPerDay * sprintDays) / hoursPerPoint : 0
    const velHistory = Array.isArray(metrics?.velocity_history) ? metrics.velocity_history : []
    const avgVelPerDay = velHistory.length > 0 ? velHistory.reduce((a, b) => a + Number(b || 0), 0) / velHistory.length : 0
    const velocityPtsPerSprint = avgVelPerDay > 0 && sprintDays > 0 ? avgVelPerDay * sprintDays : 0
    const basePtsPerSprint = Math.max(capacityPtsPerSprint, velocityPtsPerSprint)
    const effectivePtsPerSprint = Math.max(1, basePtsPerSprint * 0.8)
    return Math.max(1, Math.ceil(backlogPts / effectivePtsPerSprint))
  }, [totalBacklogPoints, sortedBacklog.length, metrics, gameState, sprintLengthDays])

  const totalProjectSprints = useMemo(() => {
    const v = Number(gameState?.project_total_sprints)
    if (Number.isFinite(v) && v > 0) return Math.floor(v)
    return recommendedSprints
  }, [gameState, recommendedSprints])

  const currentSprintNumber = useMemo(() => {
    const v = Number(metrics?.sprint_number)
    if (Number.isFinite(v) && v > 0) return Math.floor(v)
    return 1
  }, [metrics])

  const isAdditionalSprint = useMemo(() => {
    const planned = Number(gameState?.project_total_sprints)
    if (!Number.isFinite(planned) || planned <= 0) return false
    return Number(currentSprintNumber) > Math.floor(planned)
  }, [gameState, currentSprintNumber])

  return (
    <div className="mx-auto max-w-[1400px] p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Planeación del Sprint</div>
          <div className="text-xs text-slate-400">Backlog ordenado por prioridad • selecciona historias • estima puntos</div>
        </div>
        <div className="flex items-center gap-2">
          {loading ? <div className="text-xs text-slate-400">Cargando…</div> : null}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-xs font-semibold text-slate-300">Equipo asignado</div>
          <RoleBadge label="DEV" count={devCount} className="bg-indigo-950/40 text-indigo-100" />
          <RoleBadge label="QA" count={qaCount} className="bg-emerald-950/40 text-emerald-100" />
          <RoleBadge label="UX" count={teamMembers.ux} className="bg-fuchsia-950/40 text-fuchsia-100" />
          <RoleBadge label="ARQ" count={teamMembers.architect ?? teamMembers.po} className="bg-amber-950/40 text-amber-100" />
        </div>
        <div className="text-xs text-slate-500">
          Capacidad total: {Math.round(Number(gameState?.team_capacity_hours_per_day ?? 0))} hrs/día
        </div>
      </div>

      <div className="mb-4 rounded-xl bg-slate-900/40 p-3 text-xs text-slate-200 ring-1 ring-white/10">
        <div className="flex items-center justify-between gap-3">
          <div className="text-slate-300">Sprints del proyecto (total)</div>
          <div className="font-semibold text-slate-100">{totalProjectSprints}</div>
        </div>
        <div className="mt-1 text-[11px] text-slate-300">
          Sprint actual: {currentSprintNumber} de {totalProjectSprints}
          {isAdditionalSprint ? (
            <span className="ml-2 rounded-md bg-amber-950/30 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-500/20">
              Sprint adicional
            </span>
          ) : null}
        </div>
        <div className="mt-1 text-[11px] text-slate-400">
          Calculado al iniciar la simulación (valor fijo) usando puntos del backlog inicial y capacidad (con 20% de buffer).
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-8">
          <div className="rounded-xl bg-slate-900/40 p-3 ring-1 ring-white/10">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-semibold">Backlog</div>
              <div className="flex items-center gap-2">
                <select
                  value={filterKind}
                  onChange={(e) => setFilterKind(e.target.value)}
                  className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200 ring-1 ring-white/10"
                >
                  <option value="all">todos</option>
                  <option value="feature">funcionalidades</option>
                  <option value="defect">defectos</option>
                </select>
                <div className="text-xs text-slate-300">{sortedBacklog.length} items</div>
              </div>
            </div>

            <div className="space-y-3">
              {sortedBacklog.map((s) => {
                const selected = selectedIds.has(s.id)
                return (
                  <div
                    key={s.id}
                    className={
                      'rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10 cursor-pointer select-none ' +
                      (selected ? 'ring-indigo-500/40' : '')
                    }
                    onClick={() => toggleSelect(s.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') toggleSelect(s.id)
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <input
                            id={`select-story-${s.id}`}
                            type="checkbox"
                            checked={selected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelect(s.id)}
                            className="h-5 w-5 rounded border border-white/20 bg-slate-900 accent-indigo-500"
                          />
                          <label
                            htmlFor={`select-story-${s.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] font-semibold text-slate-300"
                          >
                            Seleccionar
                          </label>
                          <div className="truncate text-sm font-semibold text-slate-100">{s.title}</div>
                          <div
                            className={
                              'rounded px-2 py-0.5 text-[10px] font-semibold ' +
                              ((s.kind || 'feature') === 'defect'
                                ? 'bg-red-600 text-white'
                                : 'bg-indigo-600 text-white')
                            }
                          >
                            {s.kind || 'feature'}
                          </div>
                        </div>
                        <div className="mt-1 text-xs text-slate-300">priority: {s.priority}</div>
                        <div className="mt-1 line-clamp-2 text-xs text-slate-300">{s.description}</div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-xs text-slate-300">Estimación</div>
                        <div className="mt-2 flex flex-wrap justify-end gap-1">
                          {fib.map((p) => (
                            <button
                              key={p}
                              className={
                                'rounded-md px-2 py-1 text-xs ' +
                                (Number(s.story_points) === p
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700')
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                setEstimate(s.id, p)
                              }}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                        <div className="mt-2 text-xs text-slate-400">actual: {s.story_points} pts</div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        <div className="col-span-4">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Compromiso</div>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Historias seleccionadas</span>
                <span className="text-slate-100">{selectedIds.size}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Puntos comprometidos</span>
                <span
                  className={
                    'font-semibold ' +
                    (isOverPlanningLimit ? 'text-red-400' : isOverCapacity ? 'text-amber-300' : 'text-slate-100')
                  }
                >
                  {committedPoints}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Capacidad (puntos estimados)</span>
                <span className="text-slate-100">{Math.round(capacityPoints)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Días restantes</span>
                <span className="text-slate-100">{daysLeft}</span>
              </div>

              {sprintActive ? (
                <div className="mt-3 rounded-lg bg-slate-950/50 p-3 text-xs text-slate-300 ring-1 ring-white/10">
                  Ya hay un sprint activo. Ve a <span className="font-semibold text-slate-100">Board</span> y
                  <span className="font-semibold text-slate-100"> Daily</span> para ejecutarlo. Para iniciar uno nuevo,
                  primero finaliza el sprint en <span className="font-semibold text-slate-100">Review</span>.
                </div>
              ) : null}

              {selectedStories.length > 0 ? (
                <div className="mt-3 rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="font-semibold text-slate-100">Asignar roles (una vez)</div>
                  <div className="mt-2 space-y-2">
                    {selectedStories
                      .slice()
                      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
                      .map((s) => (
                        <div key={s.id} className="flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate text-slate-200">
                            #{s.id} {s.title}
                          </div>
                          <select
                            value={storyRoles[String(s.id)] || 'dev_jr'}
                            onChange={(e) =>
                              setStoryRoles((prev) => ({ ...prev, [String(s.id)]: e.target.value }))
                            }
                            className="rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-200 ring-1 ring-white/10"
                          >
                            {roleOptions.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                  </div>
                  <div className="mt-2 text-[11px] text-slate-400">
                    Este rol se usará para el esfuerzo de tareas y el avance diario durante todo el sprint.
                  </div>
                </div>
              ) : null}

              {isOverPlanningLimit ? (
                <div className="mt-3 rounded-lg bg-red-950/40 p-3 text-xs text-red-200 ring-1 ring-red-500/30">
                  Excede el límite de planeación: comprometido &gt; capacidad * {(1 + planningBuffer).toFixed(2)}. El backend
                  puede rechazar iniciar el sprint.
                </div>
              ) : isOverCapacity ? (
                <div className="mt-3 rounded-lg bg-amber-950/40 p-3 text-xs text-amber-200 ring-1 ring-amber-500/30">
                  Excede la capacidad: comprometido &gt; capacidad. El riesgo es alto.
                </div>
              ) : (
                <div className="mt-3 rounded-lg bg-emerald-950/30 p-3 text-xs text-emerald-200 ring-1 ring-emerald-500/20">
                  Se ve bien contra la capacidad.
                </div>
              )}

              <button
                className={
                  'mt-2 w-full rounded-md px-3 py-2 text-xs font-semibold ' +
                  (sprintActive || selectedIds.size === 0
                    ? 'bg-slate-800 text-slate-500'
                    : startingSprint
                      ? 'bg-indigo-700 text-white opacity-80'
                      : 'bg-indigo-600 text-white hover:bg-indigo-500')
                }
                disabled={sprintActive || selectedIds.size === 0 || startingSprint}
                onClick={sprintActive ? undefined : startSprint}
              >
                {sprintActive ? 'Sprint en curso' : startingSprint ? 'Iniciando…' : 'Iniciar sprint'}
              </button>

              <div className="mt-3 text-xs text-slate-400">
                Tip: después de iniciar, ve al Tablero para mover historias a Por hacer / En progreso.
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title="Evento (inicio del sprint)"
        onClose={() => setModalOpen(false)}
      >
        {modalCard ? (
          <pre className="overflow-auto rounded-md bg-black/40 p-3 text-[11px] text-slate-200">
            {JSON.stringify(modalCard, null, 2)}
          </pre>
        ) : null}
      </Modal>

      <Modal
        open={errorOpen}
        title={errorTitle || 'Error'}
        onClose={() => setErrorOpen(false)}
      >
        <div className="whitespace-pre-wrap break-words rounded-md bg-slate-950/40 p-3 text-sm leading-relaxed text-slate-200 ring-1 ring-white/10">
          {errorText}
        </div>
      </Modal>
    </div>
  )
}
