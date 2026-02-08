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
      <div className="w-full max-w-2xl rounded-xl bg-slate-900 shadow-xl ring-1 ring-white/10">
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

export default function Retrospective() {
  const api = useMemo(() => axios.create({ baseURL: API_BASE, timeout: 8000 }), [])

  const [metrics, setMetrics] = useState(null)
  const [gameState, setGameState] = useState(null)
  const [loading, setLoading] = useState(false)

  const [imp1, setImp1] = useState('')
  const [imp2, setImp2] = useState('')
  const [imp3, setImp3] = useState('')

  const [finalModalOpen, setFinalModalOpen] = useState(false)
  const [finalScore, setFinalScore] = useState(null)

  const didRecalcRef = useRef(false)

  async function fetchAll() {
    setLoading(true)
    try {
      const [mRes, gsRes] = await Promise.all([
        api.get('/sprint-metrics').catch(() => ({ data: null })),
        api.get('/game-state'),
      ])
      setMetrics(mRes.data)
      setGameState(gsRes.data)
      return { metrics: mRes.data, gameState: gsRes.data }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    ;(async () => {
      const res = await fetchAll()
      const m = res?.metrics
      if (!didRecalcRef.current && m && m.sprint_active === false) {
        didRecalcRef.current = true
        await api.post('/recalculate-last-sprint-achievements', {})
        await fetchAll()
      }
    })()
  }, [])

  async function applyImprovements() {
    const texts = [imp1, imp2, imp3].map((t) => t.trim()).filter(Boolean)
    for (const t of texts) {
      await api.post('/apply-retro-improvement', { text: t })
    }
    await fetchAll()

    const happiness = Number(gameState?.team_happiness ?? 0)
    const lastVelocity = (metrics?.velocity_history || []).slice(-1)[0] ?? 0
    const deliveredValue = Number(lastVelocity) * 10
    const score = Math.round(happiness + deliveredValue)
    setFinalScore({ happiness: Math.round(happiness), deliveredValue: Math.round(deliveredValue), score })
    setFinalModalOpen(true)
  }

  const velocityHistoryRaw = metrics?.velocity_history ?? gameState?.velocity_history ?? []
  const defectHistoryRaw = metrics?.defect_history ?? gameState?.defect_history ?? []
  const scoreHistoryRaw = metrics?.score_history ?? gameState?.score_history ?? []

  const velocityHistory = (Array.isArray(velocityHistoryRaw) ? velocityHistoryRaw : []).map((v, i) => ({
    sprint: i + 1,
    velocity: v,
  }))
  const burndown = metrics?.burndown_data || []
  const defectHistory = (Array.isArray(defectHistoryRaw) ? defectHistoryRaw : []).map((d) => ({
    sprint: d.sprint,
    open_defects: d.open_defects,
    tech_debt: d.tech_debt,
  }))
  const scoreHistory = (Array.isArray(scoreHistoryRaw) ? scoreHistoryRaw : []).map((s) => ({
    sprint: s.sprint,
    total_score: s.total_score,
  }))

  const burndownPctData = useMemo(() => {
    if (!Array.isArray(burndown) || burndown.length === 0) return []
    const byDay = new Map()
    for (const row of burndown) {
      const day = Number(row?.day)
      if (!Number.isFinite(day)) continue
      byDay.set(day, row)
    }
    const days = Array.from(byDay.keys()).sort((a, b) => a - b)
    const committed = days
      .map((d) => Number(byDay.get(d)?.committed_story_points))
      .filter((v) => Number.isFinite(v) && v > 0)
      .slice(-1)[0]
    const committedPoints = Number.isFinite(committed) && committed > 0 ? committed : 0
    const maxDay = days.length > 0 ? Math.max(...days) : 0
    return days.map((d) => {
      const row = byDay.get(d) || {}
      const remaining = Number(row?.remaining_story_points ?? 0)
      const remainingPct = committedPoints > 0 ? Math.max(0, Math.min(100, (remaining / committedPoints) * 100)) : 0
      const idealPct = maxDay > 0 ? Math.max(0, Math.min(100, 100 - (d / maxDay) * 100)) : 100
      return {
        day: d,
        remaining_pct: remainingPct,
        ideal_pct: idealPct,
      }
    })
  }, [burndown])

  const levelLabel = useMemo(() => {
    return {
      warning: 'warning',
      good: 'good',
      info: 'info',
    }
  }, [])

  const tooltipStyle = useMemo(
    () => ({
      contentStyle: {
        background: 'rgba(15,23,42,0.95)',
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 8,
      },
      labelStyle: { color: 'rgba(226,232,240,0.9)' },
    }),
    []
  )

  const achievementNameEs = useMemo(() => {
    return {
      'First Sprint': 'Primer sprint',
      Predictable: 'Predecible',
      'Quality First': 'Calidad primero',
      Sustainable: 'Sostenible',
      'No Overcommit': 'Sin sobre-comprometer',
      'Scope Guard': 'Guardia de alcance',
      'High Score': 'Puntaje alto',
    }
  }, [])

  const achievementDescEs = useMemo(() => {
    return {
      'First Sprint': 'Completaste tu primer sprint (hito inicial).',
      Predictable: 'Entrega muy alta (≈90%+) y predictibilidad alta (aceptado/comprometido ≥ 90%).',
      'Quality First': 'Requiere entrega mínima (≈70%+) y buena calidad (0 defectos abiertos y deuda técnica baja).',
      Sustainable: 'Requiere entrega mínima (≈70%+) y un equipo saludable (felicidad alta).',
      'No Overcommit': 'Requiere entrega mínima (≈70%+) y compromiso cercano a la capacidad (sin sobre-planear).',
      'Scope Guard': 'Requiere entrega mínima (≈70%+) y 0 scope creep (no se agregaron historias al sprint).',
      'High Score': 'Requiere entrega mínima (≈70%+) y un puntaje total alto (desempeño global).',
    }
  }, [])

  function translateAchievement(name) {
    if (!name) return ''
    return achievementNameEs[String(name)] || String(name)
  }

  function describeAchievement(name) {
    if (!name) return ''
    return achievementDescEs[String(name)] || ''
  }

  const unlockedAchievements = metrics?.unlocked_achievements || []
  const achievementHistory = metrics?.achievement_history || []

  return (
    <div className="mx-auto max-w-[1400px] p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Retrospectiva</div>
          <div className="text-xs text-slate-400">Analiza el sprint y define mejoras para el siguiente</div>
          {typeof metrics?.sprint_number === 'number' ? (
            <div className="mt-1 text-xs text-slate-300">
              Sprint {metrics.sprint_number}
              {metrics?.sprint_active === false ? ' (finalizado)' : ''}
              {(() => {
                const planned = Number(gameState?.project_total_sprints)
                const isAdditional =
                  Number.isFinite(planned) && planned > 0 && Number(metrics?.sprint_number) > Math.floor(planned)
                return isAdditional ? ' · Sprint adicional' : ''
              })()}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {loading ? <div className="text-xs text-slate-400">Cargando…</div> : null}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-5">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">3 mejoras</div>
            <div className="mt-3 space-y-3">
              <textarea
                className="w-full rounded-lg bg-slate-950/50 p-3 text-sm text-slate-100 ring-1 ring-white/10"
                rows={3}
                placeholder="Mejora #1 (ej. mejorar CI, agregar tests, reducir reuniones)"
                value={imp1}
                onChange={(e) => setImp1(e.target.value)}
              />
              <textarea
                className="w-full rounded-lg bg-slate-950/50 p-3 text-sm text-slate-100 ring-1 ring-white/10"
                rows={3}
                placeholder="Mejora #2"
                value={imp2}
                onChange={(e) => setImp2(e.target.value)}
              />
              <textarea
                className="w-full rounded-lg bg-slate-950/50 p-3 text-sm text-slate-100 ring-1 ring-white/10"
                rows={3}
                placeholder="Mejora #3"
                value={imp3}
                onChange={(e) => setImp3(e.target.value)}
              />

              <button
                onClick={applyImprovements}
                className="w-full rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Aplicar mejoras
              </button>

              <div className="text-xs text-slate-400">
                Tu texto se convierte en bonos (velocidad y/o felicidad) para el siguiente sprint.
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Bonos actuales</div>
            <div className="mt-2 text-sm text-slate-200">
              Bono de velocidad (sig. sprint):{' '}
              <span className="font-semibold">{gameState?.next_sprint_velocity_bonus ?? 0}</span>
            </div>
            <div className="mt-1 text-sm text-slate-200">
              Felicidad: <span className="font-semibold">{Math.round(gameState?.team_happiness ?? 0)}</span>
            </div>
            <div className="mt-3 rounded-lg bg-slate-950/50 p-3 text-sm text-slate-200 ring-1 ring-white/10">
              <div className="text-xs text-slate-300">Calidad</div>
              <div className="mt-1">
                Puntos aceptados: <span className="font-semibold">{metrics?.accepted_story_points ?? '-'}</span>
              </div>
              <div>
                Defectos abiertos: <span className="font-semibold">{metrics?.open_defects ?? '-'}</span>
              </div>
              <div>
                Deuda técnica: <span className="font-semibold">{metrics?.tech_debt ?? '-'}</span>
              </div>
              <div>
                Scope creep: <span className="font-semibold">{metrics?.scope_creep_count ?? '-'}</span>
              </div>
              <div>
                Ánimo del stakeholder:{' '}
                <span className="font-semibold">
                  {typeof metrics?.stakeholder_mood === 'number' ? Math.round(metrics.stakeholder_mood) : '-'}
                </span>
              </div>
              <div>
                Estrictitud DoD:{' '}
                <span className="font-semibold">
                  {typeof metrics?.dod_strictness === 'number' ? `${Math.round(metrics.dod_strictness * 100)}%` : '-'}
                </span>
              </div>
              <div className="mt-2">
                Puntaje total: <span className="font-semibold">{metrics?.total_score ?? '-'}</span>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Rango de puntaje (mín–máx):{' '}
                <span className="text-slate-200 font-semibold">0</span>
                {' – '}
                <span className="text-slate-200 font-semibold">
                  {typeof metrics?.committed_feature_points === 'number'
                    ? Math.round(metrics.committed_feature_points * 10 + 400)
                    : '-'}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Logros</div>
            <div className="mt-2 text-xs text-slate-400">
              Desbloqueados:{' '}
              <span className="text-slate-200 font-semibold">
                {Array.isArray(unlockedAchievements) ? unlockedAchievements.length : 0}
              </span>
            </div>

            <div className="mt-3 space-y-2">
              {Array.isArray(unlockedAchievements) && unlockedAchievements.length > 0 ? (
                <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                  <div className="flex flex-wrap gap-2">
                    {unlockedAchievements.map((a) => (
                      <div
                        key={String(a)}
                        title={describeAchievement(a)}
                        className="rounded-md bg-slate-900/70 px-3 py-2 text-xs text-slate-100 ring-1 ring-white/10"
                      >
                        <div className="font-semibold">{translateAchievement(a)}</div>
                        {describeAchievement(a) ? (
                          <div className="mt-1 text-[11px] text-slate-400">{describeAchievement(a)}</div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-300 ring-1 ring-white/10">
                  Aún no hay logros. Completa sprints con buena predictibilidad y calidad.
                </div>
              )}

              {Array.isArray(achievementHistory) && achievementHistory.length > 0 ? (
                <div className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
                  <div className="text-slate-300">Desbloqueos recientes</div>
                  <div className="mt-2 space-y-1">
                    {achievementHistory.slice(-5).reverse().map((a, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-slate-100 font-semibold">{translateAchievement(a.achievement)}</div>
                          {describeAchievement(a.achievement) ? (
                            <div className="mt-0.5 text-[11px] text-slate-400">{describeAchievement(a.achievement)}</div>
                          ) : null}
                        </div>
                        <span className="shrink-0 text-slate-400">Sprint {a.sprint}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {Array.isArray(metrics?.insights) && metrics.insights.length > 0 ? (
            <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
              <div className="text-sm font-semibold">Coach / Insights</div>
              <div className="mt-3 space-y-2">
                {metrics.insights.map((ins, idx) => (
                  <div key={idx} className="rounded-lg bg-slate-950/50 p-3 text-xs text-slate-200 ring-1 ring-white/10">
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
                        {levelLabel[ins.level] || ins.level}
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

        <div className="col-span-7">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Velocidad (histórico)</div>
            <div className="mt-3 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={velocityHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis
                    dataKey="sprint"
                    stroke="rgba(226,232,240,0.7)"
                    tickFormatter={(v) => `S${v}`}
                    allowDecimals={false}
                  />
                  <YAxis stroke="rgba(226,232,240,0.7)" width={44} />
                  <Tooltip
                    {...tooltipStyle}
                    labelFormatter={(v) => `Sprint ${v}`}
                    formatter={(value) => [Number(value).toFixed(2), 'Velocidad (pts/día)']}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="velocity"
                    name="Velocidad (pts/día)"
                    stroke="#34d399"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Mide cuántos puntos entrega el equipo por día en cada sprint. Úsala para estimar capacidad y evitar el
              sobrecompromiso; busca estabilidad más que picos.
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Burndown (último sprint)</div>
            <div className="mt-3 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={burndownPctData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="day" stroke="rgba(226,232,240,0.7)" allowDecimals={false} />
                  <YAxis
                    stroke="rgba(226,232,240,0.7)"
                    width={44}
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    {...tooltipStyle}
                    labelFormatter={(v) => `Día ${v}`}
                    formatter={(value, name) => [
                      `${Number(value).toFixed(0)}%`,
                      name === 'ideal_pct' ? 'Ideal' : 'Real',
                    ]}
                  />
                  <Legend
                    formatter={(v) => (v === 'ideal_pct' ? 'Ideal' : v === 'remaining_pct' ? 'Real' : v)}
                  />
                  <Line
                    type="monotone"
                    dataKey="remaining_pct"
                    name="Real"
                    stroke="#a78bfa"
                    strokeWidth={2}
                    dot={{ r: 2 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="ideal_pct"
                    name="Ideal"
                    stroke="#94a3b8"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Muestra el % de trabajo restante del sprint (Real) vs una guía lineal (Ideal). Si la línea real se queda
              plana o sube, hay acumulación de WIP, bloqueos o QA saturado.
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Defectos y deuda (histórico)</div>
            <div className="mt-3 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={defectHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis
                    dataKey="sprint"
                    stroke="rgba(226,232,240,0.7)"
                    tickFormatter={(v) => `S${v}`}
                    allowDecimals={false}
                  />
                  <YAxis
                    yAxisId="left"
                    stroke="rgba(226,232,240,0.7)"
                    width={44}
                    allowDecimals={false}
                  />
                  <YAxis yAxisId="right" orientation="right" stroke="rgba(226,232,240,0.7)" width={44} />
                  <Tooltip
                    {...tooltipStyle}
                    labelFormatter={(v) => `Sprint ${v}`}
                    formatter={(value, name) => {
                      if (name === 'open_defects') return [Number(value).toFixed(0), 'Defectos abiertos']
                      if (name === 'tech_debt') return [Number(value).toFixed(2), 'Deuda técnica']
                      return [value, name]
                    }}
                  />
                  <Legend
                    formatter={(v) => (v === 'open_defects' ? 'Defectos abiertos' : v === 'tech_debt' ? 'Deuda técnica' : v)}
                  />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="open_defects"
                    name="Defectos abiertos"
                    stroke="#fb7185"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="tech_debt"
                    name="Deuda técnica"
                    stroke="#fbbf24"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Relaciona calidad con velocidad: más defectos abiertos y más deuda técnica consumen capacidad y bajan la
              satisfacción. Úsalo para decidir cuándo invertir en refactor/QA.
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Puntaje (histórico)</div>
            <div className="mt-3 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={scoreHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis
                    dataKey="sprint"
                    stroke="rgba(226,232,240,0.7)"
                    tickFormatter={(v) => `S${v}`}
                    allowDecimals={false}
                  />
                  <YAxis stroke="rgba(226,232,240,0.7)" width={44} />
                  <Tooltip
                    {...tooltipStyle}
                    labelFormatter={(v) => `Sprint ${v}`}
                    formatter={(value) => [Number(value).toFixed(0), 'Puntaje total']}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="total_score"
                    name="Puntaje total"
                    stroke="#60a5fa"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 text-xs text-slate-400">
              Resume valor entregado, predictibilidad, calidad, sostenibilidad y stakeholders. Ahora también penaliza
              bajo cumplimiento de historias: un puntaje alto sin terminar historias indica WIP excesivo.
            </div>
          </div>
        </div>
      </div>

      <Modal open={finalModalOpen} title="Resumen" onClose={() => setFinalModalOpen(false)}>
        {finalScore ? (
          <div className="space-y-2">
            <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
              <div className="text-sm">Felicidad: {finalScore.happiness}</div>
              <div className="text-sm">Valor entregado: {finalScore.deliveredValue}</div>
              <div className="mt-2 text-lg font-semibold">Puntaje: {finalScore.score}</div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
