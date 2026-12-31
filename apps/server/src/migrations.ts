import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SqlDatabase } from './database.ts'

const defaultMigrationsDirectory = fileURLToPath(new URL('../migrations', import.meta.url))

export async function runMigrations(
  database: SqlDatabase,
  migrationsDirectory = defaultMigrationsDirectory,
): Promise<string[]> {
  await database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `)

  const appliedResult = await database.query<{ name: string }>(
    'SELECT name FROM schema_migrations ORDER BY name',
  )
  const applied = new Set(appliedResult.rows.map((row) => row.name))
  const files = (await readdir(migrationsDirectory))
    .filter((name) => name.endsWith('.sql'))
    .sort((left, right) => left.localeCompare(right))

  const newlyApplied: string[] = []
  for (const file of files) {
    if (applied.has(file)) {
      continue
    }

    const sql = await readFile(path.join(migrationsDirectory, file), 'utf8')
    await database.transaction(async (connection) => {
      await connection.exec(sql)
      await connection.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
    })
    newlyApplied.push(file)
  }

  return newlyApplied
}
