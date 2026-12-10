import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { createTeam, deleteTeam, renameTeam } from '../../db/repo'
import type { ID, Team } from '../../db/types'

interface Props {
  onOpenTeam: (teamId: ID) => void
  readOnly?: boolean
}

export default function TeamsPage({ onOpenTeam, readOnly = false }: Props) {
  const teams = useLiveQuery(() => db.teams.orderBy('name').toArray())
  const playerCounts = useLiveQuery(async () => {
    const players = await db.players.toArray()
    const counts: Record<ID, number> = {}
    for (const p of players) counts[p.teamId] = (counts[p.teamId] ?? 0) + 1
    return counts
  })

  const [name, setName] = useState('')
  const [isMine, setIsMine] = useState(false)

  if (!teams) return null

  const myTeams = teams.filter((t) => t.isMine)
  const opponents = teams.filter((t) => !t.isMine)

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    await createTeam(name, isMine)
    setName('')
    setIsMine(false)
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h2 className="text-2xl font-bold mb-4">Teams</h2>

      {!readOnly && <form onSubmit={handleAdd} className="flex flex-wrap gap-2 mb-8">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Team name"
          className="flex-1 min-w-40 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
        <label className="flex items-center gap-2 px-2 text-sm text-slate-300 select-none">
          <input
            type="checkbox"
            checked={isMine}
            onChange={(e) => setIsMine(e.target.checked)}
            className="size-4 accent-sky-500"
          />
          My team
        </label>
        <button
          type="submit"
          disabled={!name.trim()}
          className="rounded-lg bg-sky-600 px-4 py-2 font-semibold hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Add team
        </button>
      </form>}

      <TeamSection
        title="My teams"
        teams={myTeams}
        playerCounts={playerCounts ?? {}}
        onOpenTeam={onOpenTeam}
        emptyHint="Add your own team with the “My team” box checked."
        readOnly={readOnly}
      />
      <TeamSection
        title="Opponents"
        teams={opponents}
        playerCounts={playerCounts ?? {}}
        onOpenTeam={onOpenTeam}
        emptyHint="Opponent teams you track will show up here."
        readOnly={readOnly}
      />
    </div>
  )
}

interface SectionProps {
  title: string
  teams: Team[]
  playerCounts: Record<ID, number>
  onOpenTeam: (teamId: ID) => void
  emptyHint: string
  readOnly: boolean
}

function TeamSection({
  title,
  teams,
  playerCounts,
  onOpenTeam,
  emptyHint,
  readOnly,
}: SectionProps) {
  return (
    <section className="mb-8">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400 mb-2">
        {title}
      </h3>
      {teams.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyHint}</p>
      ) : (
        <ul className="space-y-2">
          {teams.map((team) => (
            <TeamRow
              key={team.id}
              team={team}
              playerCount={playerCounts[team.id] ?? 0}
              onOpen={() => onOpenTeam(team.id)}
              readOnly={readOnly}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function TeamRow({
  team,
  playerCount,
  onOpen,
  readOnly,
}: {
  team: Team
  playerCount: number
  onOpen: () => void
  readOnly: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(team.name)

  async function handleRename(e: FormEvent) {
    e.preventDefault()
    if (draft.trim()) await renameTeam(team.id, draft)
    setEditing(false)
  }

  async function handleDelete() {
    if (confirm(`Delete “${team.name}” and its ${playerCount} player(s)?`)) {
      await deleteTeam(team.id)
    }
  }

  return (
    <li className="flex items-center gap-2 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2">
      {editing && !readOnly ? (
        <form onSubmit={handleRename} className="flex flex-1 gap-2">
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="flex-1 rounded bg-slate-900 border border-slate-600 px-2 py-1 focus:outline-none focus:border-sky-500"
          />
          <button type="submit" className="text-sky-400 hover:text-sky-300 text-sm font-medium">
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(team.name)
              setEditing(false)
            }}
            className="text-slate-400 hover:text-slate-300 text-sm"
          >
            Cancel
          </button>
        </form>
      ) : (
        <>
          <button onClick={onOpen} className="flex-1 text-left hover:text-sky-400">
            <span className="font-medium">{team.name}</span>
            <span className="ml-2 text-xs text-slate-400">
              {playerCount} player{playerCount === 1 ? '' : 's'}
            </span>
          </button>
          {!readOnly && (
            <>
              <button
                onClick={() => setEditing(true)}
                className="text-sm text-slate-400 hover:text-slate-200"
              >
                Rename
              </button>
              <button onClick={handleDelete} className="text-sm text-red-400 hover:text-red-300">
                Delete
              </button>
            </>
          )}
        </>
      )}
    </li>
  )
}
