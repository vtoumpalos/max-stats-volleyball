import { db } from './db'
import type { ID, Player, Position, Team } from './types'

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
  await db.transaction('rw', db.teams, db.players, async () => {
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
