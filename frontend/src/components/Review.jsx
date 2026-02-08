import { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'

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

function randomFeedback(seed) {
  const positive = [
    'Los stakeholders están contentos con el incremento.',
    'Gran avance, mantengan el ritmo.',
    'La demo fue clara y aportó valor.',
    'Los usuarios amaron la mejora.',
  ]
  const negative = [
    'Los stakeholders están preocupados por el alcance y la predictibilidad.',
    'El incremento no cumplió expectativas clave.',
    'Se notaron problemas de calidad durante la demo.',
    'Hubo demasiadas sorpresas en este sprint.',
  ]

  // tiny deterministic-ish RNG from seed
  const x = Math.abs(Math.sin((seed || Date.now()) * 999))
  const isPositive = x > 0.45
  const arr = isPositive ? positive : negative
  const idx = Math.floor(x * arr.length) % arr.length
  return { sentiment: isPositive ? 'positive' : 'negative', text: arr[idx] }
}

function stakeholderFeedback({
  rngSeed,
  sprintNumber,
  stakeholderMood,
  scopeCreepCount,
  openDefects,
  deliveredRatio,
}) {
  const positive = [
    'Los stakeholders están contentos con el incremento.',
    'Gran avance, mantengan el ritmo.',
    'La demo fue clara y aportó valor.',
    'Los usuarios amaron la mejora.',
    'Buena predictibilidad: se nota el control del alcance.',
  ]
  const neutral = [
    'Los stakeholders ven valor, pero esperan más consistencia.',
    'La entrega fue aceptable, pero hay puntos a mejorar en predictibilidad.',
    'El incremento fue útil; cuiden el enfoque y reduzcan sorpresas.',
  ]
  const negative = [
    'Los stakeholders están preocupados por el alcance y la predictibilidad.',
    'El incremento no cumplió expectativas clave.',
    'Se notaron problemas de calidad durante la demo.',
    'Hubo demasiadas sorpresas en este sprint.',
    'El scope creep complicó la entrega y afectó la confianza.',
  ]

  const mood = Number(stakeholderMood)
  const defects = Number(openDefects)
  const scope = Number(scopeCreepCount)
  const ratio = Number(deliveredRatio)

  let sentiment = 'neutral'

  // If this sprint was clearly successful, don't show a negative message just because
  // stakeholder_mood is low from previous sprints (mood is cumulative in backend).
  if (Number.isFinite(ratio) && ratio >= 0.9) {
    if ((Number.isFinite(defects) ? defects : 0) <= 0 && (Number.isFinite(scope) ? scope : 0) <= 0) {
      sentiment = 'positive'
    } else if ((Number.isFinite(defects) ? defects : 0) < 2 && (Number.isFinite(scope) ? scope : 0) < 2) {
      sentiment = 'neutral'
    }
  }

  if (Number.isFinite(mood)) {
    if (mood >= 80) sentiment = 'positive'
    else if (mood <= 45 && sentiment !== 'positive') sentiment = 'negative'
  }
  if (sentiment === 'neutral') {
    if ((Number.isFinite(defects) && defects >= 2) || (Number.isFinite(scope) && scope >= 2)) {
      sentiment = 'negative'
    } else if (Number.isFinite(ratio) && ratio >= 0.9) {
      sentiment = 'positive'
    }
  }

  const stableSeed =
    Number(rngSeed || 0) * 1_000_003 +
    Number(sprintNumber || 0) * 97 +
    Math.round((Number.isFinite(mood) ? mood : 0) * 13) +
    Math.round((Number.isFinite(ratio) ? ratio : 0) * 10_000) +
    Number(scope || 0) * 37 +
    Number(defects || 0) * 53

  const x = Math.abs(Math.sin(stableSeed * 0.0001) * 10000)
  const pick = (arr) => arr[Math.floor(x) % arr.length]

  if (sentiment === 'positive') return { sentiment: 'positive', text: pick(positive) }
  if (sentiment === 'negative') return { sentiment: 'negative', text: pick(negative) }
  return { sentiment: 'neutral', text: pick(neutral) }
}

export default function Review({ onEnded }) {
  const api = useMemo(() => axios.create({ baseURL: API_BASE, timeout: 8000 }), [])

  const [gameState, setGameState] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [loading, setLoading] = useState(false)

  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  const [feedback, setFeedback] = useState(null)

  const [endModalOpen, setEndModalOpen] = useState(false)
  const [endScore, setEndScore] = useState(null)

  const feedbackSeedRef = useRef(Date.now())

  async function fetchAll() {
    setLoading(true)
    try {
      const [gsRes, mRes] = await Promise.all([
        api.get('/game-state'),
        api.get('/sprint-metrics').catch(() => ({ data: null })),
      ])
      setGameState(gsRes.data)
      setMetrics(mRes.data)

      const seed = gsRes.data?.rng_seed || feedbackSeedRef.current
      const m = mRes.data

      const committed = Number(m?.committed_feature_points ?? m?.committed_story_points ?? 0)
      const accepted = Number(m?.accepted_story_points ?? 0)
      const deliveredRatio = committed > 0 ? accepted / committed : 0

      setFeedback(
        stakeholderFeedback({
          rngSeed: seed,
          sprintNumber: m?.sprint_number,
          stakeholderMood: m?.stakeholder_mood,
          scopeCreepCount: m?.scope_creep_count,
          openDefects: m?.open_defects,
          deliveredRatio,
        })
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    }
  }, [])

  const doneStories = useMemo(() => gameState?.done || [], [gameState])

  const carryoverStories = useMemo(() => {
    const events = Array.isArray(gameState?.recent_events) ? gameState.recent_events : []
    const carryIds = new Set(
      events
        .flatMap((e) => (Array.isArray(e?.effect?.carryover_story_ids) ? e.effect.carryover_story_ids : []))
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v))
    )
    if (carryIds.size === 0) return []

    const pools = [
      ...(gameState?.backlog || []),
      ...(gameState?.sprint_backlog || []),
      ...(gameState?.in_progress || []),
      ...(gameState?.qa || []),
    ]
    const byId = new Map(pools.map((s) => [Number(s.id), s]))
    return Array.from(carryIds)
      .map((id) => byId.get(id))
      .filter(Boolean)
  }, [gameState])

  const carryoverPoints = useMemo(() => {
    return carryoverStories.reduce((acc, s) => acc + Number(s?.story_points || 0), 0)
  }, [carryoverStories])

  const deliveredPoints = useMemo(() => {
    return doneStories.reduce((acc, s) => acc + Number(s.story_points || 0), 0)
  }, [doneStories])

  const acceptedPoints = metrics?.accepted_story_points ?? null
  const openDefects = metrics?.open_defects ?? null
  const techDebt = metrics?.tech_debt ?? null
  const dodStrictness = metrics?.dod_strictness ?? null
  const stakeholderMood = metrics?.stakeholder_mood ?? null
  const scopeCreepCount = metrics?.scope_creep_count ?? null
  const totalScore = metrics?.total_score ?? null
  const scoreBreakdown = metrics?.score_breakdown ?? null

  const canEndSprint = Boolean(metrics?.sprint_active)

  const committedFeaturePoints = metrics?.committed_feature_points ?? null

  const committedPointsUi = !canEndSprint
    ? deliveredPoints + carryoverPoints
    : typeof committedFeaturePoints === 'number'
      ? committedFeaturePoints
      : null

  const notDeliveredPointsUi = !canEndSprint ? carryoverPoints : null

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

  const coachingText = useMemo(() => {
    return {
      techDebt:
        'Deuda técnica: a mayor valor, más fricción y más riesgo de defectos. Reducirla mejora la sostenibilidad.',
      dod:
        'DoD: qué tan estrictos son los criterios de calidad. Más alto reduce defectos, pero puede bajar velocidad.',
      stakeholder:
        'Ánimo del stakeholder: percepción del valor entregado y la confianza. Depende de puntos aceptados, defectos y sorpresas.',
      score:
        'Puntaje: resumen del desempeño del sprint (valor, predictibilidad, calidad y sostenibilidad).',
    }
  }, [])

  function showToast(type, message) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ type, message })
    toastTimerRef.current = setTimeout(() => setToast(null), 4500)
  }

  async function endSprint() {
    setLoading(true)
    try {
      await api.post('/end-sprint', {})

      const [gsRes, mRes] = await Promise.all([
        api.get('/game-state'),
        api.get('/sprint-metrics').catch(() => ({ data: null })),
      ])
      setGameState(gsRes.data)
      setMetrics(mRes.data)

      const happiness = Number(gsRes.data?.team_happiness ?? 0)
      const delivered = Number((gsRes.data?.done || []).reduce((acc, s) => acc + Number(s.story_points || 0), 0))
      const score = Number(mRes?.data?.total_score ?? Math.round(happiness + delivered * 10))

      setEndScore({ happiness: Math.round(happiness), deliveredPoints: delivered, score })
      setEndModalOpen(true)
      showToast('success', 'Sprint finalizado. Revisa el resumen y continúa a la retrospectiva.')
      onEnded?.()
    } catch (err) {
      const msg =
        err?.response?.data?.detail?.message ||
        err?.response?.data?.detail ||
        err?.message ||
        'No se pudo finalizar el sprint.'
      showToast('error', String(msg))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px] p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Sprint Review</div>
          <div className="text-xs text-slate-400">Revisa lo entregado y la retroalimentación del stakeholder</div>
          {sprintLabel ? <div className="mt-1 text-xs text-slate-300">{sprintLabel}</div> : null}
        </div>
        <div className="flex items-center gap-2">
          {canEndSprint ? (
            <button
              onClick={endSprint}
              disabled={loading}
              className="rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Finalizar Sprint
            </button>
          ) : (
            <div className="rounded-md bg-slate-900 px-3 py-2 text-xs text-slate-400 ring-1 ring-white/10">
              Sprint terminado
            </div>
          )}
          {loading ? <div className="text-xs text-slate-400">Cargando…</div> : null}
        </div>
      </div>

      {toast ? (
        <div
          className={
            'mb-4 rounded-lg px-3 py-2 text-sm ring-1 ' +
            (toast.type === 'success'
              ? 'bg-emerald-950/30 text-emerald-200 ring-emerald-500/20'
              : 'bg-red-950/30 text-red-200 ring-red-500/20')
          }
        >
          {toast.message}
        </div>
      ) : null}

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-8">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-semibold">Historias terminadas</div>
              <div className="text-xs text-slate-300">{doneStories.length} historias</div>
            </div>

            <div className="space-y-3">
              {doneStories.map((s) => (
                <div key={s.id} className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-100">{s.title}</div>
                      <div className="mt-1 line-clamp-2 text-xs text-slate-300">{s.description}</div>
                    </div>
                    <div className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200">
                      {s.story_points} pts
                    </div>
                  </div>
                </div>
              ))}
              {doneStories.length === 0 ? (
                <div className="rounded-lg bg-slate-950/50 p-4 text-sm text-slate-300 ring-1 ring-white/10">
                  Aún no hay entregables. Mueve historias a Done en el Board o avanza tareas en Daily.
                </div>
              ) : null}
            </div>
          </div>

          {!canEndSprint && carryoverStories.length > 0 ? (
            <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-sm font-semibold">Historias no completadas (carryover)</div>
                <div className="text-xs text-slate-300">
                  {carryoverStories.length} historias · {carryoverPoints} pts
                </div>
              </div>
              <div className="mb-3 text-xs text-slate-400">
                Estas historias no alcanzaron a pasar a Done y regresaron al Backlog para planearse en el siguiente sprint.
              </div>
              <div className="space-y-3">
                {carryoverStories.map((s) => (
                  <div key={s.id} className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-100">{s.title}</div>
                        <div className="mt-1 line-clamp-2 text-xs text-slate-300">{s.description}</div>
                      </div>
                      <div className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200">{s.story_points} pts</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="col-span-4">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Resumen</div>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Puntos entregados</span>
                <span className="text-slate-100 font-semibold">{deliveredPoints}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Puntos aceptados</span>
                <span className="text-slate-100 font-semibold">{acceptedPoints ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Puntos comprometidos</span>
                <span className="text-slate-100 font-semibold">{committedPointsUi ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Puntos no entregados</span>
                <span className="text-slate-100 font-semibold">{notDeliveredPointsUi ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Felicidad</span>
                <span className="text-slate-100 font-semibold">{Math.round(gameState?.team_happiness ?? 0)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Defectos abiertos</span>
                <span className="text-slate-100 font-semibold">{openDefects ?? '-'}</span>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">Deuda técnica</span>
                  <span className="text-slate-100 font-semibold">{techDebt ?? '-'}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{coachingText.techDebt}</div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">Estrictitud DoD</span>
                  <span className="text-slate-100 font-semibold">
                    {typeof dodStrictness === 'number' ? `${Math.round(dodStrictness * 100)}%` : '-'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{coachingText.dod}</div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">Ánimo del stakeholder</span>
                  <span className="text-slate-100 font-semibold">
                    {typeof stakeholderMood === 'number' ? Math.round(stakeholderMood) : '-'}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{coachingText.stakeholder}</div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Scope creep</span>
                <span className="text-slate-100 font-semibold">{scopeCreepCount ?? '-'}</span>
              </div>

              <div className="mt-3 rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs text-slate-300">Puntaje</div>
                <div className="mt-1 text-[11px] text-slate-400">{coachingText.score}</div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-slate-300">Total</span>
                  <span className="text-slate-100 font-semibold">{totalScore ?? '-'}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Puntaje máximo a obtener (este sprint):{' '}
                  <span className="text-slate-200 font-semibold">
                    {typeof committedPointsUi === 'number' ? Math.round(committedPointsUi * 10 + 400) : '-'}
                  </span>
                </div>
                {scoreBreakdown ? (
                  <div className="mt-2 space-y-1 text-xs text-slate-300">
                    <div className="flex items-center justify-between"><span>Valor</span><span className="text-slate-100">{scoreBreakdown.value}</span></div>
                    <div className="flex items-center justify-between"><span>Predictibilidad</span><span className="text-slate-100">{scoreBreakdown.predictability}</span></div>
                    <div className="flex items-center justify-between"><span>Calidad</span><span className="text-slate-100">{scoreBreakdown.quality}</span></div>
                    <div className="flex items-center justify-between"><span>Sostenibilidad</span><span className="text-slate-100">{scoreBreakdown.sustainability}</span></div>
                    <div className="flex items-center justify-between"><span>Stakeholders</span><span className="text-slate-100">{scoreBreakdown.stakeholders}</span></div>
                    <div className="flex items-center justify-between"><span>Penalización por scope</span><span className="text-slate-100">-{scoreBreakdown.scope_creep_penalty}</span></div>
                  </div>
                ) : null}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Día</span>
                <span className="text-slate-100">
                  {metrics ? `${metrics.day}/${metrics.sprint_length_days}${metrics?.sprint_active ? '' : ' (finalizado)'}` : '-'}
                </span>
              </div>

              <div className="mt-3 rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs text-slate-300">Feedback del stakeholder</div>
                {feedback ? (
                  <div
                    className={
                      'mt-2 rounded-md px-3 py-2 text-sm ' +
                      (feedback.sentiment === 'positive'
                        ? 'bg-emerald-950/30 text-emerald-200 ring-1 ring-emerald-500/20'
                        : 'bg-red-950/30 text-red-200 ring-1 ring-red-500/20')
                    }
                  >
                    {feedback.text}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Siguiente</div>
            <div className="mt-2 text-xs text-slate-400">
              Después de finalizar el sprint, ve a Retrospective para registrar mejoras.
            </div>
          </div>
        </div>
      </div>

      <Modal open={endModalOpen} title="Fin de Sprint" onClose={() => setEndModalOpen(false)}>
        {endScore ? (
          <div className="space-y-2">
            <div className="text-sm text-slate-200">Puntaje final:</div>
            <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
              <div className="text-sm">Felicidad: {endScore.happiness}</div>
              <div className="text-sm">Puntos entregados: {endScore.deliveredPoints}</div>
              <div className="mt-2 text-lg font-semibold">Puntaje: {endScore.score}</div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
