import { useState } from 'react'
import TeamsPage from './features/teams/TeamsPage'
import TeamDetailPage from './features/teams/TeamDetailPage'
import MatchesPage from './features/matches/MatchesPage'
import MatchDetailPage from './features/matches/MatchDetailPage'
import ActionGuidePage from './features/ActionGuidePage'
import type { ID } from './db/types'

type View =
  | { name: 'teams' }
  | { name: 'team'; teamId: ID }
  | { name: 'matches' }
  | { name: 'match'; matchId: ID }
  | { name: 'guide' }

export default function App() {
  const [view, setView] = useState<View>({ name: 'teams' })

  const tab =
    view.name === 'teams' || view.name === 'team'
      ? 'teams'
      : view.name === 'matches' || view.name === 'match'
        ? 'matches'
        : 'guide'

  return (
    <main className="min-h-screen bg-slate-900 text-slate-100">
      <header className="border-b border-slate-800 px-4 py-3">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
          <h1 className="text-base font-bold sm:text-lg">Max Stats Volleyball 🏐</h1>
          <nav className="flex gap-1">
            <TabButton active={tab === 'teams'} onClick={() => setView({ name: 'teams' })}>
              Teams
            </TabButton>
            <TabButton active={tab === 'matches'} onClick={() => setView({ name: 'matches' })}>
              Matches
            </TabButton>
            <TabButton active={tab === 'guide'} onClick={() => setView({ name: 'guide' })}>
              Guide
            </TabButton>
          </nav>
        </div>
      </header>
      {view.name === 'teams' && (
        <TeamsPage onOpenTeam={(teamId) => setView({ name: 'team', teamId })} />
      )}
      {view.name === 'team' && (
        <TeamDetailPage teamId={view.teamId} onBack={() => setView({ name: 'teams' })} />
      )}
      {view.name === 'matches' && (
        <MatchesPage onOpenMatch={(matchId) => setView({ name: 'match', matchId })} />
      )}
      {view.name === 'match' && (
        <MatchDetailPage matchId={view.matchId} onBack={() => setView({ name: 'matches' })} />
      )}
      {view.name === 'guide' && <ActionGuidePage />}
    </main>
  )
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
        active ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {children}
    </button>
  )
}