import { createRequire } from 'node:module';
import Database from 'better-sqlite3';

export type RunResult = { changes: number; lastInsertRowid: number | bigint };
export interface PreparedStatement {
  get(...values: unknown[]): unknown;
  all(...values: unknown[]): unknown[];
  run(...values: unknown[]): RunResult;
}
export type Transaction<T> = ((...args: never[]) => T) & { immediate: (...args: never[]) => T };
export interface DatabaseAdapter {
  prepare(sql: string): PreparedStatement;
  exec(sql: string): void;
  pragma(sql: string, options?: { simple?: boolean }): unknown;
  transaction<T>(callback: (...args: never[]) => T): Transaction<T>;
  close(callback?: () => void): void;
}

function pgSql(sql: string, values?: unknown[]) {
  let statement = sql.replace(/\bBLOB\b/gi, 'BYTEA');
  const ignore = /^\s*INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(statement);
  if (ignore) statement = statement.replace(/INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO').replace(/;\s*$/, '') + ' ON CONFLICT DO NOTHING';
  if (!values) return statement;
  let index = 0;
  statement = statement.replace(/\?/g, () => `$${++index}`);
  return statement;
}

class PostgresAdapter implements DatabaseAdapter {
  private readonly client: {
    connectSync(connectionString: string): void;
    querySync(sql: string, values?: unknown[]): Record<string, unknown>[];
    end(): void;
  };
  private transactionDepth = 0;

  constructor(connectionString: string) {
    const require = createRequire(`${process.cwd()}/package.json`);
    const NativeClient = require('pg-native') as new () => PostgresAdapter['client'];
    this.client = new NativeClient();
    this.client.connectSync(connectionString);
    this.client.querySync('SET TIME ZONE \'UTC\'');
  }

  prepare(sql: string): PreparedStatement {
    const normalized = sql.trim();
    if (/FROM\s+sqlite_master/i.test(normalized)) {
      return {
        get: (...values) => {
          // SQLite metadata queries use both bound and literal table names.
          const literalName = /\bname\s*=\s*'((?:''|[^'])*)'/i.exec(normalized)?.[1];
          const table = literalName === undefined ? String(values[0] ?? '') : literalName.replaceAll("''", "'");
          const sqlText: Record<string, string> = {
            messages: "CREATE TABLE messages (type TEXT CHECK(type IN ('text','image','video','location','points','call'))) ",
            message_media: "CREATE TABLE message_media (mime TEXT CHECK(mime IN ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm'))) ",
            coin_transactions: "CREATE TABLE coin_transactions (type TEXT CHECK(type IN ('purchase','transfer_sent','transfer_received','withdrawal_hold','withdrawal_refund','voucher_created','voucher_redeemed','voucher_cancelled','call_unlock','mail_send'))) ",
          };
          return sqlText[table] ? { sql: sqlText[table] } : undefined;
        },
        all: () => [],
        run: () => ({ changes: 0, lastInsertRowid: 0 }),
      };
    }
    return {
      get: (...values) => this.client.querySync(pgSql(normalized, values), values)[0],
      all: (...values) => this.client.querySync(pgSql(normalized, values), values),
      run: (...values) => {
        let command = pgSql(normalized, values).replace(/;\s*$/, '');
        if (/^(INSERT|UPDATE|DELETE)\b/i.test(command) && !/\bRETURNING\b/i.test(command)) command += ' RETURNING 1 AS __changed';
        const rows = this.client.querySync(command, values);
        return { changes: rows.length, lastInsertRowid: 0 };
      },
    };
  }

  exec(sql: string) {
    const statements = sql.split(';').map(part => part.trim()).filter(Boolean);
    for (const raw of statements) {
      const ignore = /^INSERT\s+OR\s+IGNORE\s+INTO\b/i.test(raw);
      const statement = ignore
        ? raw.replace(/INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO') + ' ON CONFLICT DO NOTHING'
        : raw;
      this.client.querySync(pgSql(statement));
    }
  }

  pragma(sql: string, options?: { simple?: boolean }) {
    const tableInfo = /^table_info\(([^)]+)\)$/i.exec(sql.trim());
    if (tableInfo) {
      const rows = this.client.querySync(
        'SELECT column_name AS name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1 ORDER BY ordinal_position',
        [tableInfo[1].replaceAll('"', '')],
      );
      return rows;
    }
    if (/^foreign_key_check(?:\(.+\))?$/i.test(sql.trim())) return [];
    if (options?.simple) return undefined;
    return [];
  }

  transaction<T>(callback: (...args: never[]) => T): Transaction<T> {
    const run = (...args: never[]) => {
      const depth = this.transactionDepth++;
      const savepoint = `bloom_nested_${depth}`;
      this.client.querySync(depth ? `SAVEPOINT ${savepoint}` : 'BEGIN');
      try {
        const result = callback(...args);
        this.client.querySync(depth ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT');
        return result;
      } catch (error) {
        this.client.querySync(depth ? `ROLLBACK TO SAVEPOINT ${savepoint}` : 'ROLLBACK');
        throw error;
      } finally {
        this.transactionDepth--;
      }
    };
    return Object.assign(run, { immediate: run });
  }

  close(callback?: () => void) {
    this.client.end();
    callback?.();
  }
}

export function createDatabase(dataFile: string, connectionString?: string): DatabaseAdapter {
  return connectionString ? new PostgresAdapter(connectionString) : new Database(dataFile) as unknown as DatabaseAdapter;
}
