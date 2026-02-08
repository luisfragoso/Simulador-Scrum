import { useEffect, useMemo, useState } from 'react'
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

export default function Setup({ onConfigured }) {
  const api = useMemo(() => axios.create({ baseURL: API_BASE, timeout: 8000 }), [])

  const [loading, setLoading] = useState(false)
  const [gameState, setGameState] = useState(null)

  const [stopConfirmOpen, setStopConfirmOpen] = useState(false)

  const [difficulty, setDifficulty] = useState('normal')
  const [sprintLengthDays, setSprintLengthDays] = useState(10)
  const [backlogSize, setBacklogSize] = useState(40)

  const [hoursPerPersonPerDay, setHoursPerPersonPerDay] = useState(6)
  const [teamDevSr, setTeamDevSr] = useState(0)
  const [teamDevJr, setTeamDevJr] = useState(0)
  const [teamQaSr, setTeamQaSr] = useState(0)
  const [teamQaJr, setTeamQaJr] = useState(0)
  const [teamArchitect, setTeamArchitect] = useState(1)
  const [teamUx, setTeamUx] = useState(0)

  const [teamPo, setTeamPo] = useState(0)
  const [teamScrumMaster, setTeamScrumMaster] = useState(0)

  const [availabilityDevSr, setAvailabilityDevSr] = useState(1)
  const [availabilityDevJr, setAvailabilityDevJr] = useState(1)
  const [availabilityQaSr, setAvailabilityQaSr] = useState(1)
  const [availabilityQaJr, setAvailabilityQaJr] = useState(1)
  const [availabilityUx, setAvailabilityUx] = useState(1)
  const [availabilityArchitect, setAvailabilityArchitect] = useState(1)
  const [availabilityPo, setAvailabilityPo] = useState(1)
  const [availabilityScrumMaster, setAvailabilityScrumMaster] = useState(1)

  const [wipLimitInProgress, setWipLimitInProgress] = useState('3')
  const [wipLimitQa, setWipLimitQa] = useState('2')

  function sanitizeIntInput(raw) {
    const s = String(raw ?? '')
    const digits = s.replace(/[^0-9]/g, '')
    if (digits.length === 0) return ''
    const trimmed = digits.replace(/^0+(?=\d)/, '')
    return trimmed
  }

  async function fetchState() {
    try {
      const gs = await api.get('/game-state')
      setGameState(gs.data)
      if (gs.data?.difficulty) setDifficulty(gs.data.difficulty)
      if (gs.data?.sprint_length_days) setSprintLengthDays(Number(gs.data.sprint_length_days))
      if (gs.data?.backlog_size_setting) setBacklogSize(Number(gs.data.backlog_size_setting))
      if (gs.data?.hours_per_person_per_day) setHoursPerPersonPerDay(Number(gs.data.hours_per_person_per_day))
      if (gs.data?.wip_limit_in_progress != null) setWipLimitInProgress(String(Number(gs.data.wip_limit_in_progress)))
      if (gs.data?.wip_limit_qa != null) setWipLimitQa(String(Number(gs.data.wip_limit_qa)))
      if (gs.data?.team_members) {
        const tm = gs.data.team_members
        if (tm.dev_sr != null) setTeamDevSr(Number(tm.dev_sr))
        if (tm.dev_jr != null) setTeamDevJr(Number(tm.dev_jr))
        if (tm.qa_sr != null) setTeamQaSr(Number(tm.qa_sr))
        if (tm.qa_jr != null) setTeamQaJr(Number(tm.qa_jr))
        if (tm.architect != null) setTeamArchitect(Number(tm.architect))
        if (tm.ux != null) setTeamUx(Number(tm.ux))
        if (tm.po != null) setTeamPo(Number(tm.po))
        if (tm.scrum_master != null) setTeamScrumMaster(Number(tm.scrum_master))
      }

      const ra = gs.data?.role_availability || {}
      if (ra.dev_sr != null) setAvailabilityDevSr(Number(ra.dev_sr))
      if (ra.dev_jr != null) setAvailabilityDevJr(Number(ra.dev_jr))
      if (ra.qa_sr != null) setAvailabilityQaSr(Number(ra.qa_sr))
      if (ra.qa_jr != null) setAvailabilityQaJr(Number(ra.qa_jr))
      if (ra.ux != null) setAvailabilityUx(Number(ra.ux))
      if (ra.architect != null) setAvailabilityArchitect(Number(ra.architect))
      if (ra.po != null) setAvailabilityPo(Number(ra.po))
      if (ra.scrum_master != null) setAvailabilityScrumMaster(Number(ra.scrum_master))
    } catch {
      // ignore
    }
  }

  async function stopSprint() {
    setLoading(true)
    try {
      await api.post('/end-sprint', {})
      await fetchState()
    } catch (e) {
      const detail = e?.response?.data?.detail
      alert(detail ? String(detail) : 'No se pudo detener el sprint')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchState()
  }, [])

  async function startSimulation() {
    setLoading(true)
    try {
      await api.post('/new-game', {
        team_capacity_hours_per_day: 24,
        hours_per_person_per_day: Number(hoursPerPersonPerDay),
        team_members: {
          dev_sr: Number(teamDevSr),
          dev_jr: Number(teamDevJr),
          qa_sr: Number(teamQaSr),
          qa_jr: Number(teamQaJr),
          architect: Number(teamArchitect),
          ux: Number(teamUx),
          po: Number(teamPo),
          scrum_master: Number(teamScrumMaster),
        },
        role_availability: {
          dev_sr: Number(availabilityDevSr),
          dev_jr: Number(availabilityDevJr),
          qa_sr: Number(availabilityQaSr),
          qa_jr: Number(availabilityQaJr),
          ux: Number(availabilityUx),
          architect: Number(availabilityArchitect),
          po: Number(availabilityPo),
          scrum_master: Number(availabilityScrumMaster),
        },
        wip_limit_in_progress: Number(sanitizeIntInput(wipLimitInProgress) || 0),
        wip_limit_qa: Number(sanitizeIntInput(wipLimitQa) || 0),
        difficulty,
        sprint_length_days: Number(sprintLengthDays),
        backlog_size: Number(backlogSize),
      })
      await fetchState()
      onConfigured?.()
    } catch (e) {
      const detail = e?.response?.data?.detail
      alert(detail ? String(detail) : 'No se pudo iniciar la simulación')
    } finally {
      setLoading(false)
    }
  }

  const totalBacklogPoints = useMemo(() => {
    const items = Array.isArray(gameState?.backlog) ? gameState.backlog : []
    const sum = items.reduce((acc, s) => acc + Number(s?.story_points || 0), 0)
    return Math.max(0, sum)
  }, [gameState])

  const recommendedSprints = useMemo(() => {
    // Defined from setup inputs: backlog size + team composition + availability.
    // Keep it deterministic and stable.
    const avgPointsPerStory = 3
    const backlogPts = Math.max(0, Number(backlogSize || 0)) * avgPointsPerStory
    const totalPeople =
      Math.max(0, Number(teamDevSr || 0)) +
      Math.max(0, Number(teamDevJr || 0)) +
      Math.max(0, Number(teamQaSr || 0)) +
      Math.max(0, Number(teamQaJr || 0)) +
      Math.max(0, Number(teamUx || 0)) +
      Math.max(0, Number(teamArchitect || 0))
    const capHoursPerDay = totalPeople * Math.max(0, Number(hoursPerPersonPerDay || 0))
    const days = Number(sprintLengthDays || 0)
    const hoursPerPoint = 6
    const capacityPtsPerSprint = capHoursPerDay > 0 && days > 0 ? (capHoursPerDay * days) / hoursPerPoint : 0
    const effectivePtsPerSprint = Math.max(1, capacityPtsPerSprint * 0.8)
    return Math.max(1, Math.ceil(backlogPts / effectivePtsPerSprint))
  }, [backlogSize, hoursPerPersonPerDay, sprintLengthDays, teamArchitect, teamDevJr, teamDevSr, teamQaJr, teamQaSr, teamUx])

  const showPreviewState = !gameState || !(Array.isArray(gameState?.backlog) && gameState.backlog.length > 0)

  return (
    <div className="mx-auto max-w-[1400px] p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Configuración</div>
          <div className="text-xs text-slate-400">Configura el simulador antes de la Planeación del Sprint</div>
        </div>
        <div className="flex items-center gap-2">
          {loading ? <div className="text-xs text-slate-400">Procesando…</div> : null}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-7">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Configuración</div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Dificultad</div>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                  className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                >
                  <option value="easy">fácil</option>
                  <option value="normal">normal</option>
                  <option value="hard">difícil</option>
                </select>
              </div>

              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Duración del sprint (días)</div>
                <select
                  value={sprintLengthDays}
                  onChange={(e) => setSprintLengthDays(Number(e.target.value))}
                  className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                >
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={20}>20</option>
                </select>
              </div>

              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Tamaño del backlog</div>
                <select
                  value={backlogSize}
                  onChange={(e) => setBacklogSize(Number(e.target.value))}
                  className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                >
                  <option value={20}>20</option>
                  <option value={40}>40</option>
                  <option value={60}>60</option>
                  <option value={100}>100</option>
                </select>
              </div>

              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Horas por persona / día</div>
                <input
                  type="number"
                  min={1}
                  step={0.5}
                  value={hoursPerPersonPerDay}
                  onChange={(e) => setHoursPerPersonPerDay(Number(e.target.value))}
                  className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                />
              </div>

              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Límites WIP</div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[11px] text-slate-300">En progreso</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={wipLimitInProgress}
                      onChange={(e) => setWipLimitInProgress(sanitizeIntInput(e.target.value))}
                      onBlur={() => {
                        const v = sanitizeIntInput(wipLimitInProgress)
                        setWipLimitInProgress(v === '' ? '0' : v)
                      }}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-300">QA</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={wipLimitQa}
                      onChange={(e) => setWipLimitQa(sanitizeIntInput(e.target.value))}
                      onBlur={() => {
                        const v = sanitizeIntInput(wipLimitQa)
                        setWipLimitQa(v === '' ? '0' : v)
                      }}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                  </div>
                </div>
              </div>

              <div className="col-span-2 rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Tamaño del equipo (composición)</div>

                <div className="mt-2 grid grid-cols-4 gap-2">
                  <div>
                    <div className="text-[11px] text-slate-300">DEV Sr</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamDevSr}
                      onChange={(e) => setTeamDevSr(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityDevSr}
                      onChange={(e) => setAvailabilityDevSr(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-300">DEV Jr</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamDevJr}
                      onChange={(e) => setTeamDevJr(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityDevJr}
                      onChange={(e) => setAvailabilityDevJr(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-300">QA Sr</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamQaSr}
                      onChange={(e) => setTeamQaSr(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityQaSr}
                      onChange={(e) => setAvailabilityQaSr(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2">
                  <div>
                    <div className="text-[11px] text-slate-300">QA Jr</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamQaJr}
                      onChange={(e) => setTeamQaJr(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityQaJr}
                      onChange={(e) => setAvailabilityQaJr(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-300">UX</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamUx}
                      onChange={(e) => setTeamUx(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityUx}
                      onChange={(e) => setAvailabilityUx(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-300">Arquitecto</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamArchitect}
                      onChange={(e) => setTeamArchitect(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityArchitect}
                      onChange={(e) => setAvailabilityArchitect(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-300">PO</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamPo}
                      onChange={(e) => setTeamPo(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityPo}
                      onChange={(e) => setAvailabilityPo(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-300">Scrum Master</div>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={teamScrumMaster}
                      onChange={(e) => setTeamScrumMaster(Number(e.target.value))}
                      className="mt-1 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    />
                    <select
                      value={availabilityScrumMaster}
                      onChange={(e) => setAvailabilityScrumMaster(Number(e.target.value))}
                      className="mt-2 w-full rounded-md bg-slate-800 px-2 py-2 text-xs text-slate-200 ring-1 ring-white/10"
                    >
                      <option value={1}>Full-time</option>
                      <option value={0.5}>Medio tiempo</option>
                    </select>
                  </div>
                </div>

                <div className="mt-2 text-[11px] text-slate-400">
                  La capacidad y los presupuestos por rol se calcularán con estos conteos y disponibilidad.
                </div>
              </div>

              <div className="col-span-2 rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Sprints recomendados</div>
                <div className="mt-2 text-sm text-slate-100 font-semibold">{recommendedSprints}</div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Estimación basada en puntos del backlog y capacidad del equipo (con 20% de buffer).
                </div>
              </div>

              <div className="rounded-lg bg-slate-950/50 p-3 ring-1 ring-white/10">
                <div className="text-xs font-semibold text-slate-200">Selección actual</div>
                <div className="mt-2 text-xs text-slate-300">
                  Sprint: {sprintLengthDays} días
                  <br />
                  Backlog: {backlogSize} items
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="col-span-5">
          <div className="rounded-xl bg-slate-900/40 p-4 ring-1 ring-white/10">
            <div className="text-sm font-semibold">Estado actual</div>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Dificultad</span>
                <span className="text-slate-100">{showPreviewState ? difficulty : gameState?.difficulty ?? '-'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Duración del sprint</span>
                <span className="text-slate-100">
                  {showPreviewState ? sprintLengthDays : gameState?.sprint_length_days ?? '-'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Items en backlog</span>
                <span className="text-slate-100">
                  {showPreviewState ? backlogSize : (gameState?.backlog || []).length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-300">Equipo (dev/qa/ux/arq)</span>
                <span className="text-slate-100">
                  {showPreviewState
                    ? `${teamDevSr}/${teamDevJr}/${teamQaSr}/${teamQaJr}/${teamUx}/${teamArchitect}/${teamPo}/${teamScrumMaster}`
                    : `${gameState?.team_members?.dev_sr ?? 0}/${gameState?.team_members?.dev_jr ?? 0}/${gameState?.team_members?.qa_sr ?? 0}/${gameState?.team_members?.qa_jr ?? 0}/${gameState?.team_members?.ux ?? 0}/${gameState?.team_members?.architect ?? 0}/${gameState?.team_members?.po ?? 0}/${gameState?.team_members?.scrum_master ?? 0}`}
                </span>
              </div>
            </div>
            <div className="mt-3 rounded-lg bg-slate-950/60 p-3 text-xs text-slate-300 ring-1 ring-white/10">
              Después de iniciar, ve a Planeación y selecciona items del backlog.
            </div>

            <div className="mt-4 flex flex-col gap-2">
              {gameState?.sprint_active ? (
                <button
                  disabled={loading}
                  onClick={() => setStopConfirmOpen(true)}
                  className="w-full rounded-md bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
                >
                  Detener sprint
                </button>
              ) : (
                <button
                  disabled={loading}
                  onClick={startSimulation}
                  className="w-full rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
                >
                  Iniciar simulación
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <Modal open={stopConfirmOpen} title="Detener sprint" onClose={() => setStopConfirmOpen(false)}>
        <div className="text-sm text-slate-200">
          ¿Quieres detener (finalizar) el sprint actual? Esto cerrará el sprint y actualizará métricas.
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            onClick={() => setStopConfirmOpen(false)}
            className="rounded-md bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            disabled={loading}
          >
            Cancelar
          </button>
          <button
            onClick={async () => {
              setStopConfirmOpen(false)
              await stopSprint()
            }}
            className="rounded-md bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
            disabled={loading}
          >
            Aceptar
          </button>
        </div>
      </Modal>
    </div>
  )
}
