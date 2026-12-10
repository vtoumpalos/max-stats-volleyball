import { db } from './db'
import { publishLocalData, requireEditorAccess } from './cloud'
import type { GameSet, ID, Match, Player, Position, Team } from './types'

// --- Teams ---

export async function createTeam(name: string, isMine: boolean): Promise<Team> {
  requireEditorAccess()
  const team: Team = {
    id: crypto.randomUUID(),
    name: name.trim(),
    isMine,
    createdAt: Date.now(),
  }
  await db.teams.add(team)
  await publishLocalData()
  return team
}

export async function renameTeam(id: ID, name: string): Promise<void> {
  requireEditorAccess()
  await db.teams.update(id, { name: name.trim() })
  await publishLocalData()
}

export async function deleteTeam(id: ID): Promise<void> {
  requireEditorAccess()
  // Remove the team together with its roster
  await db.transaction('rw', db.teams, db.players, db.setLineups, async () => {
    await db.setLineups.where('teamId').equals(id).delete()
    await db.players.where('teamId').equals(id).delete()
    await db.teams.delete(id)
  })
  await publishLocalData()
}

// --- Players ---

export async function createPlayer(
  teamId: ID,
  number: number,
  name?: string,
  position?: Position,
): Promise<Player> {
  requireEditorAccess()
  const player: Player = {
    id: crypto.randomUUID(),
    teamId,
    number,
    name: name?.trim() || undefined,
    position,
    active: true,
  }
  await db.players.add(player)
  await publishLocalData()
  return player
}

export async function updatePlayer(
  id: ID,
  changes: Partial<Pick<Player, 'number' | 'name' | 'position' | 'active'>>,
): Promise<void> {
  requireEditorAccess()
  await db.players.update(id, changes)
  await publishLocalData()
}

export async function deletePlayer(id: ID): Promise<void> {
  requireEditorAccess()
  await db.players.delete(id)
  await publishLocalData()
}

// --- Matches ---

export async function createMatch(
  homeTeamId: ID,
  awayTeamId: ID,
  bestOf: 3 | 5,
  location?: string,
): Promise<Match> {
  requireEditorAccess()
  const match: Match = {
    id: crypto.randomUUID(),
    date: Date.now(),
    location: location?.trim() || undefined,
    homeTeamId,
    awayTeamId,
    bestOf,
    status: 'in_progress',
  }
  const firstSet: GameSet = {
    id: crypto.randomUUID(),
    matchId: match.id,
    number: 1,
    pointsToWin: 25,
    status: 'in_progress',
  }
  await db.transaction('rw', db.matches, db.sets, async () => {
    await db.matches.add(match)
    await db.sets.add(firstSet)
  })
  await publishLocalData()
  return match
}

export async function deleteMatch(id: ID): Promise<void> {
  requireEditorAccess()
  // Remove the match together with all of its recorded data
  await db.transaction(
    'rw',
    [db.matches, db.sets, db.setLineups, db.rallies, db.contacts, db.timeouts],
    async () => {
      await db.contacts.where('matchId').equals(id).delete()
      await db.rallies.where('matchId').equals(id).delete()
      await db.timeouts.where('matchId').equals(id).delete()
      const sets = await db.sets.where('matchId').equals(id).toArray()
      for (const set of sets) {
        await db.setLineups.where('setId').equals(set.id).delete()
      }
      await db.sets.where('matchId').equals(id).delete()
      await db.matches.delete(id)
    },
  )
  await publishLocalData()
}
