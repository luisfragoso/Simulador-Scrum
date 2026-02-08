import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000'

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

function Toast({ show, message }) {
  if (!show) return null
  return (
    <div className="fixed bottom-4 right-4 z-50 rounded-lg bg-slate-900 px-4 py-3 text-sm text-slate-100 shadow-lg ring-1 ring-white/10">
      {message}
    </div>
  )
}

function UserIcon({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 12c2.761 0 5-2.462 5-5.5S14.761 1 12 1 7 3.462 7 6.5 9.239 12 12 12Zm0 2c-5.33 0-10 2.667-10 6v2h20v-2c0-3.333-4.67-6-10-6Z" />
    </svg>
  )
}

export default function Daily() {
  const api = useMemo(() => axios.create({ baseURL: API_BASE, timeout: 8000 }), [])

  const [gameState, setGameState] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [loading, setLoading] = useState(false)

  const [impModalOpen, setImpModalOpen] = useState(false)
  const [impToResolve, setImpToResolve] = useState(null)

  const [toast, setToast] = useState({ show: false, message: '' })
  const toastTimerRef = useRef(null)

  const lastEventsKeyRef = useRef('')

  async function fetchAll() {
    setLoading(true)
    try {
      const [gsRes, mRes] = await Promise.all([
        api.get('/game-state'),
        api.get('/sprint-metrics').catch(() => ({ data: null })),
      ])
      setGameState(gsRes.data)
      setMetrics(mRes.data)

      const events = (gsRes.data && gsRes.data.recent_events) || []
      const key = JSON.stringify({ day: gsRes.data?.current_sprint_days, events })
      if (events.length > 0 && key !== lastEventsKeyRef.current) {
        lastEventsKeyRef.current = key
        showToast('Nuevo evento / impedimento')
      }
      if (events.length === 0) lastEventsKeyRef.current = key

      const hasBlocked = (gsRes.data?.tasks || []).some((t) => t.status === 'blocked')
      if (hasBlocked && !impModalOpen) {
        const impIds = Object.keys(gsRes.data?.impediment_remaining_days || {})
        if (impIds.length) {
          setImpToResolve(Number(impIds[0]))
          setImpModalOpen(true)
        }
      }
    } finally {
      setLoading(false)
    }
  }

  function showToast(message) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ show: true, message })
    toastTimerRef.current = setTimeout(() => setToast({ show: false, message: '' }), 2500)
  }

  useEffect(() => {
    fetchAll()
    const t = setInterval(fetchAll, 5000)
    return () => {
      clearInterval(t)
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  const impediments = useMemo(() => {
    return Array.isArray(gameState?.impediments) ? gameState.impediments : []
  }, [gameState])

  const openDefects = useMemo(() => {
    const defects = Array.isArray(gameState?.defects) ? gameState.defects : []
    return defects
      .filter((d) => String(d?.status) === 'open')
      .slice()
      .sort((a, b) => Number(a?.id ?? 0) - Number(b?.id ?? 0))
  }, [gameState])

  const storyById = useMemo(() => {
    const map = new Map()
    const lists = [
      gameState?.backlog,
      gameState?.sprint_backlog,
      gameState?.in_progress,
      gameState?.qa,
      gameState?.done,
    ]
    for (const arr of lists) {
      if (!Array.isArray(arr)) continue
      for (const s of arr) {
        const id = Number(s?.id)
        if (!Number.isFinite(id)) continue
        map.set(id, s)
      }
    }
    return map
  }, [gameState])

  const doneStoryIds = useMemo(() => {
    const ids = new Set()
    const done = Array.isArray(gameState?.done) ? gameState.done : []
    for (const s of done) {
      const id = Number(s?.id)
      if (Number.isFinite(id)) ids.add(id)
    }
    return ids
  }, [gameState])

  const impedimentRemainingDays = useMemo(() => {
    return gameState?.impediment_remaining_days || {}
  }, [gameState])

  async function resolveImpediment() {
    if (!impToResolve) return
    await api.post('/resolve-impediment', { id: impToResolve, reduce_days: 1 })
    setImpModalOpen(false)
    setImpToResolve(null)
    await fetchAll()
  }

  const burndown = metrics?.burndown_data || []
  const dailyEffects = gameState?.last_daily_effects

  const committedStoryIdSet = useMemo(() => {
    const ids = Array.isArray(gameState?.sprint_committed_story_ids)
      ? gameState.sprint_committed_story_ids
      : []
    return new Set(ids.map((x) => Number(x)).filter((n) => Number.isFinite(n)))
  }, [gameState])

  const doneCommittedStories = useMemo(() => {
    const done = Array.isArray(gameState?.done) ? gameState.done : []
    return done
      .filter((s) => committedStoryIdSet.has(Number(s?.id)))
      .slice()
      .sort((a, b) => Number(a?.priority ?? 0) - Number(b?.priority ?? 0))
  }, [gameState, committedStoryIdSet])

  const dependencyBlockedStoryIds = useMemo(() => {
    const raw = dailyEffects?.blocked_by_dependency_story_ids
    if (!Array.isArray(raw)) return []
    return raw
      .map((x) => Number(x))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b)
  }, [dailyEffects])

  const dependencyBlockedDetails = useMemo(() => {
    const raw = dailyEffects?.blocked_by_dependency
    if (!Array.isArray(raw)) return []
    return raw
      .map((x) => {
        const storyId = Number(x?.story_id)
        const missing = Array.isArray(x?.missing_dependency_story_ids) ? x.missing_dependency_story_ids : []
        const missingIds = missing
          .map((m) => Number(m))
          .filter((n) => Number.isFinite(n))
          .sort((a, b) => a - b)
        return { story_id: storyId, missing_dependency_story_ids: missingIds }
      })
      .filter((x) => Number.isFinite(x.story_id) && x.missing_dependency_story_ids.length > 0)
      .sort((a, b) => a.story_id - b.story_id)
  }, [dailyEffects])

  const dependencyBlockedDetailsFallback = useMemo(() => {
    if (dependencyBlockedDetails.length > 0) return []
    if (!Array.isArray(dependencyBlockedStoryIds) || dependencyBlockedStoryIds.length === 0) return []
    return dependencyBlockedStoryIds
      .map((storyId) => {
        const story = storyById.get(Number(storyId))
        const deps = Array.isArray(story?.depends_on) ? story.depends_on : []
        const depsObjs = Array.isArray(story?.dependencies) ? story.dependencies : []
        const missing = deps
          .map((d) => Number(d))
          .filter((n) => Number.isFinite(n) && !doneStoryIds.has(n))
          .sort((a, b) => a - b)
        const missingDeps = depsObjs
          .map((d) => ({
            story_id: Number(d?.story_id),
            type: d?.type,
            reason: d?.reason,
          }))
          .filter((d) => Number.isFinite(d.story_id) && !doneStoryIds.has(d.story_id))
          .sort((a, b) => a.story_id - b.story_id)
        return {
          story_id: Number(storyId),
          missing_dependency_story_ids: missing,
          missing_dependencies: missingDeps,
        }
      })
      .filter((x) => Number.isFinite(x.story_id) && x.missing_dependency_story_ids.length > 0)
      .sort((a, b) => a.story_id - b.story_id)
  }, [dependencyBlockedDetails, dependencyBlockedStoryIds, doneStoryIds, storyById])

  const dependencyRowsToRender = useMemo(() => {
    return dependencyBlockedDetails.length > 0 ? dependencyBlockedDetails : dependencyBlockedDetailsFallback
  }, [dependencyBlockedDetails, dependencyBlockedDetailsFallback])

  const dependencyTypeLabel = useMemo(() => {
    return (t) => {
      const k = String(t || '').toLowerCase()
      if (k === 'api') return 'API'
      if (k === 'datos') return 'Datos'
      if (k === 'ux') return 'UX'
      if (k === 'infra') return 'Infra'
      if (k === 'negocio') return 'Negocio'
      return null
    }
  }, [])

  const impedimentTypeLabel = useMemo(() => {
    return (t) => {
      const k = String(t || '').toLowerCase()
      if (k === 'ci') return 'CI'
      if (k === 'entorno') return 'Entorno'
      if (k === 'merge') return 'Merge'
      if (k === 'incidente') return 'Incidente'
      if (k === 'requisitos') return 'Requisitos'
      return null
    }
  }, [])

  const formatImpedimentText = useMemo(() => {
    function parseInlineEffect(text) {
      const str = String(text || '')
      const m = str.match(/\{([^}]*)\}/)
      if (!m) return { clean: str, effects: {} }
      const inner = m[1]
      const effects = {}
      for (const part of inner.split(',')) {
        const p = part.trim()
        if (!p) continue
        const kv = p.split(':')
        if (kv.length < 2) continue
        const key = kv[0].trim()
        const valueRaw = kv.slice(1).join(':').trim()
        const n = Number(valueRaw)
        effects[key] = Number.isFinite(n) ? n : valueRaw
      }
      const clean = str.replace(m[0], '').replace(/\s+/g, ' ').trim()
      return { clean, effects }
    }

    function explainEffects(effects) {
      const lines = []
      if (effects.block_days != null) {
        const n = Number(effects.block_days)
        const days = Number.isFinite(n) ? n : effects.block_days
        lines.push(`Bloqueo: ${days} día(s)`)
      }
      if (effects.happiness_delta != null) {
        const n = Number(effects.happiness_delta)
        const delta = Number.isFinite(n) ? n : effects.happiness_delta
        lines.push(`Impacto en felicidad: ${delta}`)
      }
      return lines
    }

    return (imp) => {
      const titleRaw = String(imp?.name ?? imp?.description ?? '')
      const descRaw = imp?.description
      const parsedTitle = parseInlineEffect(titleRaw)
      const title = parsedTitle.clean
        .replace(/^Blocked task\s*/i, 'Tarea bloqueada ')
        .replace(/^Blocked\s*/i, 'Bloqueado ')
        .trim()
      const parsedDesc = parseInlineEffect(descRaw)
      const effectLines = explainEffects({ ...parsedTitle.effects, ...parsedDesc.effects })
      const cleanDesc = parsedDesc.clean
        .replace(/^Blocked task\s*/i, 'Tarea bloqueada ')
        .replace(/^Blocked\s*/i, 'Bloqueado ')
        .trim()

      const extraExplanation =
        effectLines.length > 0
          ? `\n${effectLines.map((l) => `• ${l}`).join('\n')}`
          : ''

      if (cleanDesc && cleanDesc !== title) {
        return { title, description: `${cleanDesc}${extraExplanation}` }
      }
      if (extraExplanation) {
        return { title, description: extraExplanation.trim() }
      }
      return { title, description: null }
    }
  }, [])

  const burndownChartData = useMemo(() => {
    const raw = Array.isArray(burndown) ? burndown : []
    const byDay = new Map()
    for (const p of raw) {
      const day = Number(p?.day)
      if (!Number.isFinite(day)) continue
      byDay.set(day, p)
    }
    const lastDay = Math.max(
      0,
      ...Array.from(byDay.keys()),
      Number.isFinite(Number(metrics?.day)) ? Number(metrics?.day) : 0
    )

    const days = []
    for (let d = 0; d <= lastDay; d += 1) days.push(d)

    const committed = Number(metrics?.committed_story_points ?? byDay.get(0)?.committed_story_points ?? 0)
    const sprintLen = Number(metrics?.sprint_length_days ?? 0)

    let lastKnown = byDay.get(0) || {
      day: 0,
      remaining_story_points: committed,
      done_story_points: 0,
      committed_story_points: committed,
    }

    return days.map((d) => {
      const p = byDay.get(d) || lastKnown
      if (byDay.has(d)) lastKnown = p
      const remaining = Number(p?.remaining_story_points ?? 0)
      const remainingPct = committed > 0 ? (remaining / committed) * 100 : 0
      let ideal = null
      if (sprintLen > 0) {
        const frac = Math.max(0, Math.min(1, d / sprintLen))
        ideal = Math.max(0, committed * (1 - frac))
      }
      const idealPct = committed > 0 && ideal != null ? (ideal / committed) * 100 : null
      return {
        ...p,
        day: d,
        remaining_pct: Math.max(0, Math.min(100, remainingPct)),
        ideal_remaining_pct: idealPct == null ? null : Math.max(0, Math.min(100, idealPct)),
      }
    })
  }, [burndown, metrics])

  const burnupChartData = useMemo(() => {
    const data = Array.isArray(burndownChartData) ? burndownChartData : []
    return data.map((p) => {
      const day = Number(p?.day)
      const scope = Number(p?.committed_story_points ?? metrics?.committed_story_points ?? 0)
      const done = Number(p?.done_story_points ?? 0)
      return {
        day: Number.isFinite(day) ? day : 0,
        scope_points: Math.max(0, scope),
        done_points: Math.max(0, done),
      }
    })
  }, [burndownChartData, metrics])

  const sprintLabel = useMemo(() => {
    const n = metrics?.sprint_number
    const day = Number(metrics?.day)
    const len = Number(metrics?.sprint_length_days)
    if (n == null) return null

    const planned = Number(gameState?.project_total_sprints)
    const isAdditional = Number.isFinite(planned) && planned > 0 && Number(n) > Math.floor(planned)
    const extraTag = isAdditional ? ' · Sprint adicional' : ''

    if (Number.isFinite(day) && Number.isFinite(len) && len > 0) {
      return `Sprint ${n} · Día ${day}/${len}${metrics?.sprint_active ? '' : ' (finalizado)'}${extraTag}`
    }
    return `Sprint ${n}${metrics?.sprint_active ? '' : ' (finalizado)'}${extraTag}`
  }, [metrics, gameState])

  return (
    <div className="mx-auto max-w-[1400px] p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Daily Scrum</div>
          <div className="text-xs text-slate-400">Revisa el burndown • eventos • impedimentos</div>
          {sprintLabel ? <div className="mt-1 text-xs text-slate-300">{sprintLabel}</div> : null}
        </div>
        <div className="flex items-center gap-2">
          {loading ? <div className="text-xs text-slate-400">Cargando…</div> : null}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-8">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Burndown</div>
            <div className="mt-3 h-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={burndownChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis
                    dataKey="day"
                    stroke="rgba(226,232,240,0.7)"
                    tickFormatter={(v) => String(v)}
                    label={{ value: 'Día', position: 'insideBottomRight', offset: -5, fill: 'rgba(226,232,240,0.6)', fontSize: 11 }}
                  />
                  <YAxis
                    stroke="rgba(226,232,240,0.7)"
                    domain={[0, 100]}
                    tickFormatter={(v) => `${Math.round(Number(v))}%`}
                    label={{ value: '% restante', angle: -90, position: 'insideLeft', fill: 'rgba(226,232,240,0.6)', fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'rgba(15,23,42,0.95)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 8,
                    }}
                    labelStyle={{ color: 'rgba(226,232,240,0.9)' }}
                    labelFormatter={(v) => `Día ${v}`}
                    formatter={(value, name) => {
                      const n = Number(value)
                      const label = String(name)
                      if (!Number.isFinite(n)) return [String(value), label]
                      return [`${n.toFixed(1)}%`, label]
                    }}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="remaining_pct"
                    stroke="#a78bfa"
                    strokeWidth={2}
                    dot={false}
                    name="Real"
                  />
                  <Line
                    type="monotone"
                    dataKey="ideal_remaining_pct"
                    stroke="rgba(226,232,240,0.55)"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    dot={false}
                    isAnimationActive={false}
                    name="Ideal"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-2 text-xs text-slate-400">
              Muestra el % de puntos restantes del sprint por día (Real) y una guía lineal (Ideal). Si el Real se queda
              plano, sube o cae hasta el final, suele indicar WIP excesivo, bloqueos o acumulación en QA.
            </div>

            <div className="mt-4 border-t border-white/10 pt-4">
              <div className="text-sm font-semibold">Burnup</div>
              <div className="mt-3 h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={burnupChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis
                      dataKey="day"
                      stroke="rgba(226,232,240,0.7)"
                      tickFormatter={(v) => String(v)}
                      label={{ value: 'Día', position: 'insideBottomRight', offset: -5, fill: 'rgba(226,232,240,0.6)', fontSize: 11 }}
                    />
                    <YAxis
                      stroke="rgba(226,232,240,0.7)"
                      tickFormatter={(v) => String(Math.round(Number(v)))}
                      label={{ value: 'Story points', angle: -90, position: 'insideLeft', fill: 'rgba(226,232,240,0.6)', fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'rgba(15,23,42,0.95)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        borderRadius: 8,
                      }}
                      labelStyle={{ color: 'rgba(226,232,240,0.9)' }}
                      labelFormatter={(v) => `Día ${v}`}
                      formatter={(value, name) => {
                        const n = Number(value)
                        const label = String(name)
                        if (!Number.isFinite(n)) return [String(value), label]
                        return [String(Math.round(n)), label]
                      }}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="scope_points"
                      stroke="#facc15"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                      name="Alcance"
                    />
                    <Line
                      type="monotone"
                      dataKey="done_points"
                      stroke="#22c55e"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                      name="Hecho"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-2 text-xs text-slate-400">
                Compara el alcance comprometido (Alcance) contra lo que se va terminando (Hecho). Si Alcance sube
                durante el sprint hay scope creep; si Hecho se queda muy abajo, reduce compromiso, limita WIP y divide
                historias grandes.
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs text-slate-300">Felicidad</div>
                <div className="mt-1 font-semibold text-slate-100">{Math.round(gameState?.team_happiness ?? 0)}</div>
              </div>
              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs text-slate-300">Día</div>
                <div className="mt-1 font-semibold text-slate-100">
                  {metrics ? `${metrics.day}/${metrics.sprint_length_days}` : '-'}
                </div>
              </div>
            </div>

            {dailyEffects ? (
              <div className="mt-3 rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                <div className="font-semibold text-slate-100">Efectos de hoy</div>
                <div className="mt-1">
                  {(() => {
                    const wipTotal = dailyEffects.wip_total ?? dailyEffects.in_progress
                    const wipLimitTotal = dailyEffects.wip_total_limit ?? dailyEffects.wip_limit
                    const limIp = dailyEffects.wip_limit_in_progress
                    const limQa = dailyEffects.wip_limit_qa
                    const ip = dailyEffects.in_progress
                    const qa = dailyEffects.qa
                    const parts = []
                    if (wipTotal != null && wipLimitTotal != null) parts.push(`WIP total: ${wipTotal}/${wipLimitTotal}`)
                    if (ip != null && limIp != null) parts.push(`En progreso: ${ip}/${limIp}`)
                    if (qa != null && limQa != null) parts.push(`QA: ${qa}/${limQa}`)
                    return parts.join(' · ')
                  })()}
                  {' · '}Penalización por multitarea: {Math.round((dailyEffects.multitasking_penalty || 0) * 100)}%
                </div>
                {dailyEffects.role_capacity_budgets ? (
                  <div className="mt-2">
                    Presupuesto por rol (hrs): dev {dailyEffects.role_capacity_budgets.dev ?? '-'} · qa{' '}
                    {dailyEffects.role_capacity_budgets.qa ?? '-'} · ux {dailyEffects.role_capacity_budgets.ux ?? '-'} · arq{' '}
                    {dailyEffects.role_capacity_budgets.architect ?? dailyEffects.role_capacity_budgets.po ?? '-'}
                  </div>
                ) : null}
                {Array.isArray(dailyEffects.blocked_by_dependency_story_ids) &&
                dailyEffects.blocked_by_dependency_story_ids.length > 0 ? (
                  <div className="mt-2">
                    Bloqueado por dependencias: {dailyEffects.blocked_by_dependency_story_ids.join(', ')}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

        </div>

        <div className="col-span-4">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Eventos recientes</div>
            <div className="mt-3 space-y-2">
              {(gameState?.recent_events || []).map((e, i) => (
                <div key={i} className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="font-semibold">{e.type}</div>
                  <div className="mt-1">{e.description}</div>
                </div>
              ))}
              {(gameState?.recent_events || []).length === 0 ? (
                <div className="text-sm text-slate-400">Sin eventos hoy.</div>
              ) : null}
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Defectos (bugs)</div>
            <div className="mt-1 text-[11px] text-slate-400">
              Defectos abiertos detectados (por QA o por calidad). Generan retrabajo y bajan la aceptación.
            </div>
            <div className="mt-3 space-y-2">
              {openDefects.map((d) => (
                <div key={d.id} className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100">{d.title}</div>
                      <div className="mt-1 text-slate-300">{d.description}</div>
                      {Number.isFinite(Number(d.story_id)) ? (
                        <div className="mt-1 text-[11px] text-slate-400">HU asociada: #{Number(d.story_id)}</div>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <div
                        className={
                          'rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ' +
                          (String(d.severity) === 'high'
                            ? 'bg-red-950/40 text-red-200 ring-red-500/30'
                            : String(d.severity) === 'medium'
                              ? 'bg-amber-950/30 text-amber-200 ring-amber-500/20'
                              : 'bg-slate-800 text-slate-200 ring-white/10')
                        }
                      >
                        {String(d.severity || 'low').toUpperCase()}
                      </div>
                      <div className="mt-2 text-[11px] text-slate-400">estado: {d.status}</div>
                    </div>
                  </div>
                </div>
              ))}
              {openDefects.length === 0 ? (
                <div className="text-sm text-slate-400">No hay defectos abiertos.</div>
              ) : null}
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">HUs terminadas</div>
            <div className="mt-1 text-[11px] text-slate-400">
              Historias del sprint actual que ya están en Done.
            </div>
            <div className="mt-3 space-y-2">
              {doneCommittedStories.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100">HU #{s.id}</div>
                      <div className="mt-1 truncate text-slate-300">{s.title}</div>
                    </div>
                    <div className="shrink-0 rounded-md bg-emerald-950/40 px-2 py-1 text-[11px] text-emerald-100 ring-1 ring-emerald-500/20">
                      {s.story_points} pts
                    </div>
                  </div>
                </div>
              ))}
              {doneCommittedStories.length === 0 ? (
                <div className="text-sm text-slate-400">Aún no hay historias terminadas en este sprint.</div>
              ) : null}
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Dependencias</div>
            <div className="mt-3 space-y-2">
              {dependencyRowsToRender.length > 0 ? (
                <div className="space-y-2">
                  {dependencyRowsToRender.map((row) => (
                    <div
                      key={row.story_id}
                      className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <div className="font-semibold text-slate-100">HU #{row.story_id} bloqueada por dependencia</div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-300">Falta:</span>
                        {row.missing_dependency_story_ids.map((id) => (
                          <span
                            key={id}
                            className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-100 ring-1 ring-white/10"
                          >
                            #{id}
                          </span>
                        ))}
                      </div>

                      {Array.isArray(row?.missing_dependencies) && row.missing_dependencies.length > 0 ? (
                        <div className="mt-2 space-y-1 text-[11px] text-slate-300">
                          {row.missing_dependencies.map((d, idx) => (
                            <div key={`${row.story_id}-${idx}`}>
                              {`#${d?.story_id}`}
                              {dependencyTypeLabel(d?.type) ? ` · Tipo: ${dependencyTypeLabel(d?.type)}` : ''}
                              {d?.reason ? ` · Motivo: ${d.reason}` : ''}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : dependencyBlockedStoryIds.length > 0 ? (
                <div className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="text-slate-300">HUs bloqueadas por dependencias</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {dependencyBlockedStoryIds.map((id) => (
                      <span
                        key={id}
                        className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-100 ring-1 ring-white/10"
                      >
                        #{id}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-slate-400">Sin dependencias bloqueantes hoy.</div>
              )}
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Impedimentos</div>
            <div className="mt-3 space-y-2">
              {impediments.map((imp) => (
                <div key={imp.id} className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-100">{formatImpedimentText(imp).title}</div>
                      {impedimentTypeLabel(imp?.type) || imp?.reason ? (
                        <div className="mt-1 text-[11px] text-slate-300">
                          {impedimentTypeLabel(imp?.type) ? `Tipo: ${impedimentTypeLabel(imp?.type)}` : null}
                          {impedimentTypeLabel(imp?.type) && imp?.reason ? ' · ' : null}
                          {imp?.reason ? `Motivo: ${imp.reason}` : null}
                        </div>
                      ) : null}
                      {formatImpedimentText(imp).description ? (
                        <div className="mt-1 whitespace-pre-line text-slate-300">{formatImpedimentText(imp).description}</div>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <div className="text-slate-300">días</div>
                      <div className="font-semibold text-slate-100">
                        {impedimentRemainingDays?.[imp.id] ?? imp.impact_days}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              {impediments.length === 0 ? (
                <div className="text-sm text-slate-400">Sin impedimentos activos.</div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={impModalOpen}
        title="Resolver impedimento"
        onClose={() => setImpModalOpen(false)}
      >
        <div className="space-y-3">
          <div className="text-sm text-slate-200">
            Una tarea está bloqueada. Resuelve un impedimento para desbloquear el avance.
          </div>
          <button
            className="w-full rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            onClick={resolveImpediment}
          >
            Resolver (reducir 1 día)
          </button>
        </div>
      </Modal>

      <Toast show={toast.show} message={toast.message} />
    </div>
  )
}
