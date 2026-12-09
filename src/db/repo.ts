import { db } from './db'
import type { GameSet, ID, Match, Player, Position, Team } from './types'

// --- Teams ---

export async function createTeam(name: string, isMine: boolean): Promise<Team> {
  const team: Team = {
    id: crypto.randomUUID(),
    name: name.trim(),
    isMine,
    createdAt: Date.now(),
  }
  await db.teams.add(team)
  return team
}

export async function renameTeam(id: ID, name: string): Promise<void> {
  await db.teams.update(id, { name: name.trim() })
}

export async function deleteTeam(id: ID): Promise<void> {
  // Remove the team together with its roster
  await db.transaction('rw', db.teams, db.players, db.setLineups, async () => {
    await db.setLineups.where('teamId').equals(id).delete()
    await db.players.where('teamId').equals(id).delete()
    await db.teams.delete(id)
  })
}

// --- Players ---

export async function createPlayer(
  teamId: ID,
  number: number,
  name?: string,
  position?: Position,
): Promise<Player> {
  const player: Player = {
    id: crypto.randomUUID(),
    teamId,
    number,
    name: name?.trim() || undefined,
    position,
    active: true,
  }
  await db.players.add(player)
  return player
}

export async function updatePlayer(
  id: ID,
  changes: Partial<Pick<Player, 'number' | 'name' | 'position' | 'active'>>,
): Promise<void> {
  await db.players.update(id, changes)
}

export async function deletePlayer(id: ID): Promise<void> {
  await db.players.delete(id)
}

// --- Matches ---

export async function createMatch(
  homeTeamId: ID,
  awayTeamId: ID,
  bestOf: 3 | 5,
  location?: string,
): Promise<Match> {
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
  return match
}

export async function deleteMatch(id: ID): Promise<void> {
  // Remove the match together with all of its recorded data
  await db.transaction(
    'rw',
    db.matches,
    db.sets,
    db.setLineups,
    db.rallies,
    db.contacts,
    async () => {
      await db.contacts.where('matchId').equals(id).delete()
      await db.rallies.where('matchId').equals(id).delete()
      const sets = await db.sets.where('matchId').equals(id).toArray()
      for (const set of sets) {
        await db.setLineups.where('setId').equals(set.id).delete()
      }
      await db.sets.where('matchId').equals(id).delete()
      await db.matches.delete(id)
    },
  )
}
