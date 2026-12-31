import { Pool, type PoolClient } from 'pg'

export interface SqlQueryResult<Row> {
  rows: Row[]
  rowCount: number
}

export interface SqlConnection {
  query<Row>(sql: string, params?: unknown[]): Promise<SqlQueryResult<Row>>
  exec(sql: string): Promise<void>
}

export interface SqlDatabase extends SqlConnection {
  transaction<T>(work: (connection: SqlConnection) => Promise<T>): Promise<T>
  close(): Promise<void>
}

class PgConnection implements SqlConnection {
  constructor(private readonly client: Pool | PoolClient) {}

  async query<Row>(sql: string, params: unknown[] = []): Promise<SqlQueryResult<Row>> {
    const result = await this.client.query(sql, params)
    return { rows: result.rows as Row[], rowCount: result.rowCount ?? 0 }
  }

  async exec(sql: string): Promise<void> {
    await this.client.query(sql)
  }
}

export class PgDatabase implements SqlDatabase {
  private readonly pool: Pool
  private readonly connection: PgConnection

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString })
    this.connection = new PgConnection(this.pool)
  }

  query<Row>(sql: string, params?: unknown[]): Promise<SqlQueryResult<Row>> {
    return this.connection.query<Row>(sql, params)
  }

  exec(sql: string): Promise<void> {
    return this.connection.exec(sql)
  }

  async transaction<T>(work: (connection: SqlConnection) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await work(new PgConnection(client))
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
