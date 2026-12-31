import { PGlite } from '@electric-sql/pglite'
import type { SqlConnection, SqlDatabase, SqlQueryResult } from '../src/database.ts'
import { runMigrations } from '../src/migrations.ts'
import { PostgresStore } from '../src/postgres-store.ts'

/** In-memory PostgreSQL WASM database used only by the server test suite. */
export class PGliteDatabase implements SqlDatabase {
  private constructor(private readonly client: PGlite) {}

  static async create(): Promise<PGliteDatabase> {
    return new PGliteDatabase(await PGlite.create())
  }

  async query<Row>(sql: string, params: unknown[] = []): Promise<SqlQueryResult<Row>> {
    const result = await this.client.query<Row>(sql, params)
    return {
      rows: result.rows,
      rowCount: result.rowCount ?? result.affectedRows ?? result.rows.length,
    }
  }

  async exec(sql: string): Promise<void> {
    await this.client.exec(sql)
  }

  async transaction<T>(work: (connection: SqlConnection) => Promise<T>): Promise<T> {
    await this.client.exec('BEGIN')
    try {
      const result = await work(this)
      await this.client.exec('COMMIT')
      return result
    } catch (error) {
      await this.client.exec('ROLLBACK')
      throw error
    }
  }

  async close(): Promise<void> {
    await this.client.close()
  }
}

export async function createPGliteStore(): Promise<{
  database: PGliteDatabase
  store: PostgresStore
}> {
  const database = await PGliteDatabase.create()
  await runMigrations(database)
  return { database, store: new PostgresStore(database) }
}
