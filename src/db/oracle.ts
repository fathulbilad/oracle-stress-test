import { env } from '../config/env.js';

export type OracleExecuteOptions = {
  autoCommit?: boolean;
  outFormat?: unknown;
};

export type OracleExecuteResult<Row = unknown> = {
  rows?: Row[];
  rowsAffected?: number;
};

export type OracleConnection = {
  execute<Row = unknown>(
    sql: string,
    binds?: Record<string, unknown>,
    options?: OracleExecuteOptions
  ): Promise<OracleExecuteResult<Row>>;
  close(): Promise<void>;
};

export type OraclePool = {
  getConnection(): Promise<OracleConnection>;
  close(drainTime?: number): Promise<void>;
};

type OracleDbModule = {
  OUT_FORMAT_OBJECT: unknown;
  createPool(options: {
    user: string;
    password: string;
    connectString: string;
    poolMin: number;
    poolMax: number;
    poolIncrement: number;
  }): Promise<OraclePool>;
};

export const oracledb = require('oracledb') as OracleDbModule;

let pool: OraclePool | undefined;

export async function getOraclePool(): Promise<OraclePool> {
  if (!pool) {
    pool = await oracledb.createPool({
      user: env.ORACLE_USER,
      password: env.ORACLE_PASSWORD,
      connectString: env.ORACLE_CONNECT_STRING,
      poolMin: 1,
      poolMax: 10,
      poolIncrement: 1
    });
  }

  return pool;
}

export async function getOracleConnection(): Promise<OracleConnection> {
  const oraclePool = await getOraclePool();
  return oraclePool.getConnection();
}

export async function withOracleConnection<T>(
  callback: (connection: OracleConnection) => Promise<T>
): Promise<T> {
  const connection = await getOracleConnection();

  try {
    return await callback(connection);
  } finally {
    await connection.close();
  }
}

export async function closeOraclePool(): Promise<void> {
  if (!pool) {
    return;
  }

  const currentPool = pool;
  pool = undefined;
  await currentPool.close(10);
}
