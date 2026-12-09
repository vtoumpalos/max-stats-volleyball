import { useState } from 'react'
import type { DragEvent } from 'react'
import type { ID, Player, SetLineup, Team } from '../../db/types'

export interface SetLineupDraft {
  teamId: ID
  playerIds: [ID, ID, ID, ID, ID, ID]
  liberoId?: ID
}

interface LineupDraft {
  playerIds: (ID | undefined)[]
  liberoId?: ID
}

interface Props {
  mode?: 'setup' | 'substitution'
  setNumber: number
  home: Team
  away: Team
  homePlayers: Player[]
  awayPlayers: Player[]
  existingLineups: SetLineup[]
  substitutionTeamId?: ID
  substitutionPlayerIds?: (ID | undefined)[]
  onCancel?: () => void
  onSave: (lineups: [SetLineupDraft, SetLineupDraft]) => Promise<void>
}

const POSITION_SPOTS = [
  { number: 1, left: '78%', top: '76%' },
  { number: 2, left: '78%', top: '26%' },
  { number: 3, left: '50%', top: '26%' },
  { number: 4, left: '22%', top: '26%' },
  { number: 5, left: '22%', top: '76%' },
  { number: 6, left: '50%', top: '76%' },
]

function emptyDraft(): LineupDraft {
  return { playerIds: Array.from({ length: 6 }, () => undefined) }
}

function draftFromExisting(lineup: SetLineup | undefined): LineupDraft {
  return lineup
    ? { playerIds: [...lineup.playerIds], liberoId: lineup.liberoId }
    : emptyDraft()
}

function completeDraft(draft: LineupDraft, teamId: ID): SetLineupDraft | undefined {
  const [p1, p2, p3, p4, p5, p6] = draft.playerIds
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return undefined
  const playerIds: [ID, ID, ID, ID, ID, ID] = [p1, p2, p3, p4, p5, p6]
  if (new Set(playerIds).size !== playerIds.length || playerIds.includes(draft.liberoId ?? '')) {
    return undefined
  }
  return {
    teamId,
    playerIds,
    liberoId: draft.liberoId,
  }
}

export default function SetLineupModal({
  mode = 'setup',
  setNumber,
  home,
  away,
  homePlayers,
  awayPlayers,
  existingLineups,
  substitutionTeamId,
  substitutionPlayerIds,
  onCancel,
  onSave,
}: Props) {
  const [drafts, setDrafts] = useState<[LineupDraft, LineupDraft]>(() => {
    const homeLineup = existingLineups.find((lineup) => lineup.teamId === home.id)
    const awayLineup = existingLineups.find((lineup) => lineup.teamId === away.id)
    const homeDraft = draftFromExisting(homeLineup)
    const awayDraft = draftFromExisting(awayLineup)

    if (mode === 'substitution' && substitutionTeamId) {
      const currentDraft: LineupDraft = {
        playerIds: [
          ...(substitutionPlayerIds ?? (substitutionTeamId === home.id
            ? homeLineup?.playerIds
            : awayLineup?.playerIds) ?? []),
        ],
        liberoId:
          substitutionTeamId === home.id ? homeLineup?.liberoId : awayLineup?.liberoId,
      }
      return substitutionTeamId === home.id
        ? [currentDraft, awayDraft]
        : [homeDraft, currentDraft]
    }

    return [homeDraft, awayDraft]
  })
  const [teamIndex, setTeamIndex] = useState<0 | 1>(
    mode === 'substitution' && substitutionTeamId === away.id ? 1 : 0,
  )
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const isSubstitution = mode === 'substitution'
  const team = teamIndex === 0 ? home : away
  const roster = teamIndex === 0 ? homePlayers : awayPlayers
  const draft = drafts[teamIndex]
  const assignedIds = new Set([...draft.playerIds, draft.liberoId].filter(Boolean))
  const libero = roster.find((player) => player.id === draft.liberoId)
  const availablePlayers = roster
    .filter((player) => player.active && !assignedIds.has(player.id))
    .sort((a, b) => a.number - b.number)
  const currentLineup = completeDraft(draft, team.id)

  function updateCurrentDraft(update: (current: LineupDraft) => LineupDraft) {
    setDrafts((current) =>
      teamIndex === 0
        ? [update(current[0]), current[1]]
        : [current[0], update(current[1])],
    )
  }

  function selectPlayer(player: Player) {
    updateCurrentDraft((current) => {
      if (player.position === 'L') {
        return { ...current, liberoId: player.id }
      }

      const emptyPositions = current.playerIds
        .map((id, index) => (id ? -1 : index))
        .filter((index) => index >= 0)
      if (emptyPositions.length === 0) return current

      const position = emptyPositions[Math.floor(Math.random() * emptyPositions.length)]
      const playerIds = [...current.playerIds]
      playerIds[position] = player.id
      return { ...current, playerIds }
    })
  }

  function movePlayer(playerId: ID, targetPosition: number) {
    const player = roster.find((candidate) => candidate.id === playerId)
    if (!player || player.position === 'L') return

    updateCurrentDraft((current) => {
      const playerIds = [...current.playerIds]
      const previousPosition = playerIds.indexOf(playerId)
      const targetPlayerId = playerIds[targetPosition]
      playerIds[targetPosition] = playerId
      if (previousPosition >= 0) {
        playerIds[previousPosition] = targetPlayerId
      }
      return { ...current, playerIds }
    })
  }

  function removePlayer(playerId: ID) {
    updateCurrentDraft((current) => ({
      ...current,
      playerIds: current.playerIds.map((id) => (id === playerId ? undefined : id)),
      liberoId: current.liberoId === playerId ? undefined : current.liberoId,
    }))
  }

  function startDragging(event: DragEvent, playerId: ID) {
    event.dataTransfer.setData('text/plain', playerId)
    event.dataTransfer.effectAllowed = 'move'
  }

  function handleLiberoDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    const playerId = event.dataTransfer.getData('text/plain')
    if (roster.find((player) => player.id === playerId)?.position === 'L') {
      updateCurrentDraft((current) => ({ ...current, liberoId: playerId }))
    }
  }

  function makeLineup(index: 0 | 1): SetLineupDraft | undefined {
    const currentTeam = index === 0 ? home : away
    return completeDraft(drafts[index], currentTeam.id)
  }

  async function saveLineups() {
    const homeLineup = makeLineup(0)
    const awayLineup = makeLineup(1)
    let lineupsToSave: [SetLineupDraft, SetLineupDraft]
    if (isSubstitution) {
      const currentLineup = teamIndex === 0 ? homeLineup : awayLineup
      if (!currentLineup) return
      const otherLineup = teamIndex === 0 ? awayLineup : homeLineup
      lineupsToSave =
        teamIndex === 0
          ? [currentLineup, otherLineup ?? currentLineup]
          : [otherLineup ?? currentLineup, currentLineup]
    } else {
      if (!homeLineup || !awayLineup) return
      lineupsToSave = [homeLineup, awayLineup]
    }

    setBusy(true)
    setSaveError(null)
    try {
      await onSave(lineupsToSave)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 p-4">
      <section
        aria-labelledby="set-lineup-title"
        aria-modal="true"
        className="mx-auto my-6 w-full max-w-5xl rounded-xl border border-slate-600 bg-slate-900 p-5 text-white shadow-2xl"
        role="dialog"
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="set-lineup-title" className="text-xl font-bold">
              {isSubstitution
                ? `Set ${setNumber} · Substitute players`
                : `Set ${setNumber} lineups`}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              {isSubstitution
                ? 'Drag an available player onto a court position to replace that player. You can make several substitutions before saving.'
                : 'Choose six players, then drag their markers to arrange positions 1–6. Selecting a player places them in a random open position.'}
            </p>
          </div>
          <p className="rounded-full bg-slate-800 px-3 py-1 text-sm font-medium">
            {isSubstitution ? `Substituting · ${team.name}` : `${teamIndex + 1} of 2 · ${team.name}`}
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(15rem,0.7fr)]">
          <div className="relative mx-auto aspect-[1.05/1] w-full max-w-xl rounded-lg border-2 border-white/60 bg-emerald-950">
            <div className="absolute inset-x-0 top-0 h-1/2 border-b-2 border-white/50" />
            <div className="absolute bottom-1/2 left-0 top-0 w-1/2 border-r border-white/25" />
            <div className="absolute bottom-1/2 right-0 top-0 w-1/2 border-l border-white/25" />
            <div className="absolute inset-x-0 top-2 text-center text-xs uppercase tracking-widest text-white/60">
              Net
            </div>
            {POSITION_SPOTS.map(({ number, left, top }, index) => {
              const playerId = draft.playerIds[index]
              const player = playerId
                ? roster.find((candidate) => candidate.id === playerId)
                : undefined
              return (
                <button
                  key={number}
                  aria-label={
                    player
                      ? `Position ${number}, player ${player.number} ${player.name ?? ''}`
                      : `Position ${number}, empty`
                  }
                  className={`absolute flex min-h-16 min-w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-lg border px-2 py-1 text-center text-xs shadow-lg ${
                    player
                      ? 'cursor-grab border-sky-300 bg-sky-700 text-white active:cursor-grabbing'
                      : 'border-dashed border-white/60 bg-slate-900/70 text-slate-300'
                  }`}
                  draggable={Boolean(player)}
                  onDragStart={(event) => {
                    if (player) startDragging(event, player.id)
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault()
                    const draggedPlayerId = event.dataTransfer.getData('text/plain')
                    if (draggedPlayerId) movePlayer(draggedPlayerId, index)
                  }}
                  style={{ left, top }}
                  type="button"
                >
                  {player ? (
                    <>
                      <span className="font-bold">#{player.number} · P{number}</span>
                      <span className="max-w-24 truncate">{player.name || 'Player'}</span>
                    </>
                  ) : (
                    <span>Position {number}</span>
                  )}
                </button>
              )
            })}
          </div>

          <aside className="space-y-4">
            <div
              aria-label="Libero selection, off court"
              className="rounded-lg border border-dashed border-amber-500/70 bg-amber-950/30 p-3"
              onDragOver={(event) => event.preventDefault()}
              onDrop={handleLiberoDrop}
            >
              <p className="text-sm font-semibold text-amber-200">Libero · off court</p>
              {libero ? (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-amber-900/50 px-3 py-2">
                  <span className="truncate text-sm">
                    #{libero.number} {libero.name}
                  </span>
                  <button
                    className="rounded px-2 py-1 text-xs text-amber-100 hover:bg-amber-800"
                    onClick={() => removePlayer(libero.id)}
                    type="button"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-xs text-slate-400">
                  Choose or drop a libero here. This slot is optional.
                </p>
              )}
            </div>

            <div
              className="min-h-20 rounded-lg border border-dashed border-slate-600 bg-slate-800/70 p-3"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                removePlayer(event.dataTransfer.getData('text/plain'))
              }}
            >
              <p className="mb-2 text-sm font-semibold text-slate-200">Available players</p>
              <div className="flex flex-wrap gap-2">
                {availablePlayers.map((player) => (
                  <button
                    key={player.id}
                    className="rounded-md border border-slate-600 bg-slate-900 px-3 py-2 text-left text-sm hover:border-sky-400"
                    draggable
                    onClick={() => selectPlayer(player)}
                    onDragStart={(event) => startDragging(event, player.id)}
                    type="button"
                  >
                    <span className="block font-medium">
                      #{player.number} {player.name || 'Player'}
                    </span>
                    <span className="text-xs text-slate-400">
                      {player.position === 'L'
                        ? 'Select as libero'
                        : draft.playerIds.includes(undefined)
                          ? 'Select for a random position'
                          : 'Drag to replace a court player'}
                    </span>
                  </button>
                ))}
                {availablePlayers.length === 0 && (
                  <p className="text-sm text-slate-400">All active players are assigned.</p>
                )}
              </div>
            </div>
          </aside>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-400">
            {draft.playerIds.filter(Boolean).length} of 6 positions filled
          </p>
          <div className="flex gap-2">
            {isSubstitution ? (
              <button
                className="rounded-lg border border-slate-600 px-4 py-2 text-sm hover:bg-slate-800"
                disabled={busy}
                onClick={onCancel}
                type="button"
              >
                Cancel
              </button>
            ) : teamIndex === 1 && (
              <button
                className="rounded-lg border border-slate-600 px-4 py-2 text-sm hover:bg-slate-800"
                onClick={() => setTeamIndex(0)}
                type="button"
              >
                Back to {home.name}
              </button>
            )}
            {!isSubstitution && teamIndex === 0 ? (
              <button
                className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-40"
                disabled={!currentLineup}
                onClick={() => setTeamIndex(1)}
                type="button"
              >
                Continue to {away.name}
              </button>
            ) : (
              <button
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold hover:bg-emerald-500 disabled:opacity-40"
                disabled={
                  (isSubstitution ? !completeDraft(draft, team.id) : !currentLineup) || busy
                }
                onClick={() => void saveLineups()}
                type="button"
              >
                {busy
                  ? 'Saving…'
                  : isSubstitution
                    ? 'Save substitutions'
                    : 'Save lineups and start set'}
              </button>
            )}
          </div>
        </div>
        {saveError && (
          <p className="mt-3 text-sm text-red-400" role="alert">
            Could not save lineups: {saveError}
          </p>
        )}
      </section>
    </div>
  )
}
