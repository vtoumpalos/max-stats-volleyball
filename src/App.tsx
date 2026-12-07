import { useState } from 'react'
import TeamsPage from './features/teams/TeamsPage'
import TeamDetailPage from './features/teams/TeamDetailPage'
import type { ID } from './db/types'

type View = { name: 'teams' } | { name: 'team'; teamId: ID }

export default function App() {
  const [view, setView] = useState<View>({ name: 'teams' })

  return (
    <main className="min-h-screen bg-slate-900 text-slate-100">
      <header className="border-b border-slate-800 px-4 py-3">
        <h1 className="mx-auto max-w-2xl text-lg font-bold">Max Stats Volleyball 🏐</h1>
      </header>
      {view.name === 'teams' && (
        <TeamsPage onOpenTeam={(teamId) => setView({ name: 'team', teamId })} />
      )}
      {view.name === 'team' && (
        <TeamDetailPage teamId={view.teamId} onBack={() => setView({ name: 'teams' })} />
      )}
    </main>
  )
}