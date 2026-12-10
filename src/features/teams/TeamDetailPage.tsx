import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { createPlayer, deletePlayer, updatePlayer } from '../../db/repo'
import type { ID, Player, Position } from '../../db/types'

const POSITIONS: { value: Position; label: string }[] = [
  { value: 'S', label: 'Setter' },
  { value: 'OHC', label: 'Outside (C)' },
  { value: 'OHF', label: 'Outside (F)' },
  { value: 'OPP', label: 'Opposite' },
  { value: 'MB', label: 'Middle' },
  { value: 'L', label: 'Libero' },
]

interface Props {
  teamId: ID
  onBack: () => void
  readOnly?: boolean
}

export default function TeamDetailPage({ teamId, onBack, readOnly = false }: Props) {
  const team = useLiveQuery(() => db.teams.get(teamId), [teamId])
  const players = useLiveQuery(
    () => db.players.where('teamId').equals(teamId).sortBy('number'),
    [teamId],
  )

  const [number, setNumber] = useState('')
  const [name, setName] = useState('')
  const [position, setPosition] = useState<Position | ''>('')

  if (!team || !players) return null

  const takenNumbers = new Set(players.map((p) => p.number))
  const parsedNumber = number === '' ? null : Number(number)
  const numberTaken = parsedNumber !== null && takenNumbers.has(parsedNumber)

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    if (parsedNumber === null || !Number.isInteger(parsedNumber) || numberTaken) return
    await createPlayer(teamId, parsedNumber, name, position || undefined)
    setNumber('')
    setName('')
    setPosition('')
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <button onClick={onBack} className="mb-4 text-sm text-sky-400 hover:text-sky-300">
        ← Teams
      </button>

      <h2 className="text-2xl font-bold mb-1">{team.name}</h2>
      <p className="text-sm text-slate-400 mb-6">
        {team.isMine ? 'My team' : 'Opponent'} · {players.length} player
        {players.length === 1 ? '' : 's'}
      </p>

      {!readOnly && <form onSubmit={handleAdd} className="flex flex-wrap gap-2 mb-2">
        <input
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          placeholder="#"
          type="number"
          min={0}
          max={99}
          className="w-16 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (optional)"
          className="flex-1 min-w-36 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
        <select
          value={position}
          onChange={(e) => setPosition(e.target.value as Position | '')}
          className="rounded-lg bg-slate-800 border border-slate-700 px-2 py-2 text-slate-300 focus:outline-none focus:border-sky-500"
        >
          <option value="">Position…</option>
          {POSITIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={parsedNumber === null || numberTaken}
          className="rounded-lg bg-sky-600 px-4 py-2 font-semibold hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Add
        </button>
      </form>}
      {numberTaken && (
        <p className="text-sm text-amber-400 mb-4">Number {parsedNumber} is already taken.</p>
      )}

      {players.length === 0 ? (
        <p className="text-sm text-slate-500 mt-6">
          No players yet. Add them by jersey number — name is optional.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {players.map((player) => (
            <PlayerRow
              key={player.id}
              player={player}
              takenNumbers={takenNumbers}
              readOnly={readOnly}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function PlayerRow({
  player,
  takenNumbers,
  readOnly,
}: {
  player: Player
  takenNumbers: Set<number>
  readOnly: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [number, setNumber] = useState(String(player.number))
  const [name, setName] = useState(player.name ?? '')
  const [position, setPosition] = useState<Position | ''>(player.position ?? '')

  const parsedNumber = number === '' ? null : Number(number)
  const numberTaken =
    parsedNumber !== null && parsedNumber !== player.number && takenNumbers.has(parsedNumber)

  function startEdit() {
    setNumber(String(player.number))
    setName(player.name ?? '')
    setPosition(player.position ?? '')
    setEditing(true)
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (parsedNumber === null || !Number.isInteger(parsedNumber) || numberTaken) return
    await updatePlayer(player.id, {
      number: parsedNumber,
      name: name.trim() || undefined,
      position: position || undefined,
    })
    setEditing(false)
  }

  async function handleDelete() {
    if (confirm(`Delete player #${player.number}${player.name ? ` ${player.name}` : ''}?`)) {
      await deletePlayer(player.id)
    }
  }

  const positionLabel = POSITIONS.find((p) => p.value === player.position)?.label

  if (editing && !readOnly) {
    return (
      <li className="rounded-lg bg-slate-800 border border-slate-700 px-3 py-2">
        <form onSubmit={handleSave} className="flex flex-wrap items-center gap-2">
          <input
            autoFocus
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            type="number"
            min={0}
            max={99}
            className="w-16 rounded bg-slate-900 border border-slate-600 px-2 py-1 focus:outline-none focus:border-sky-500"
          />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (optional)"
            className="flex-1 min-w-32 rounded bg-slate-900 border border-slate-600 px-2 py-1 focus:outline-none focus:border-sky-500"
          />
          <select
            value={position}
            onChange={(e) => setPosition(e.target.value as Position | '')}
            className="rounded bg-slate-900 border border-slate-600 px-2 py-1 text-slate-300 focus:outline-none focus:border-sky-500"
          >
            <option value="">No position</option>
            {POSITIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={parsedNumber === null || numberTaken}
            className="text-sm font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="text-sm text-slate-400 hover:text-slate-300"
          >
            Cancel
          </button>
          {numberTaken && <span className="w-full text-sm text-amber-400">Number taken.</span>}
        </form>
      </li>
    )
  }

  return (
    <li
      className={`flex items-center gap-3 rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 ${
        player.active ? '' : 'opacity-50'
      }`}
    >
      <span className="w-10 text-center font-mono font-bold text-sky-400">
        #{player.number}
      </span>
      <span className="flex-1">
        {player.name ?? <span className="text-slate-500 italic">unnamed</span>}
        {positionLabel && (
          <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-xs text-slate-300">
            {positionLabel}
          </span>
        )}
      </span>
      {!readOnly && (
        <>
          <label className="flex items-center gap-1.5 text-xs text-slate-400 select-none">
            <input
              type="checkbox"
              checked={player.active}
              onChange={(e) => updatePlayer(player.id, { active: e.target.checked })}
              className="size-3.5 accent-sky-500"
            />
            Active
          </label>
          <button onClick={startEdit} className="text-sm text-slate-400 hover:text-slate-200">
            Edit
          </button>
          <button onClick={handleDelete} className="text-sm text-red-400 hover:text-red-300">
            Delete
          </button>
        </>
      )}
    </li>
  )
}
