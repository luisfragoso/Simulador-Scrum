import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { BrowserRouter } from 'react-router-dom'
import Board from './components/Board.jsx'
import Daily from './components/Daily.jsx'
import Planning from './components/Planning.jsx'
import Retrospective from './components/Retrospective.jsx'
import Review from './components/Review.jsx'
import Setup from './components/Setup.jsx'

function NavButton({ to, label }) {
  const loc = useLocation()
  const active = loc.pathname === to
  return (
    <Link
      to={to}
      className={
        'rounded-md px-3 py-2 text-xs ' +
        (active ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700')
      }
    >
      {label}
    </Link>
  )
}

function PlanningRoute() {
  const navigate = useNavigate()
  return <Planning onStarted={() => navigate('/board')} />
}

function SetupRoute() {
  const navigate = useNavigate()
  return <Setup onConfigured={() => navigate('/planning')} />
}

function ReviewRoute() {
  const navigate = useNavigate()
  return <Review onEnded={() => navigate('/retro')} />
}

function Layout() {
  return (
    <div className="min-h-screen">
      <div className="sticky top-0 z-10 border-b border-white/10 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between p-3">
          <div className="text-sm font-semibold text-slate-100">Simulador Scrum</div>
          <div className="flex items-center gap-2">
            <NavButton to="/setup" label="Setup" />
            <NavButton to="/planning" label="Planning" />
            <NavButton to="/board" label="Board" />
            <NavButton to="/daily" label="Daily" />
            <NavButton to="/review" label="Review" />
            <NavButton to="/retro" label="Retro" />
          </div>
        </div>
      </div>

      <Routes>
        <Route path="/" element={<Navigate to="/setup" replace />} />
        <Route path="/setup" element={<SetupRoute />} />
        <Route path="/planning" element={<PlanningRoute />} />
        <Route path="/board" element={<Board />} />
        <Route path="/daily" element={<Daily />} />
        <Route path="/review" element={<ReviewRoute />} />
        <Route path="/retro" element={<Retrospective />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout />
    </BrowserRouter>
  )
}
