declare module 'sql.js' {
  export type SqlValue = number | string | Uint8Array | null;

  export interface Statement {
    bind(values?: SqlValue[] | Record<string, SqlValue>): boolean;
    step(): boolean;
    getAsObject(params?: SqlValue[] | Record<string, SqlValue>): Record<string, SqlValue>;
    free(): boolean;
  }

  export interface Database {
    exec(sql: string): unknown[];
    run(sql: string, params?: SqlValue[] | Record<string, SqlValue>): Database;
    prepare(sql: string): Statement;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayLike<number> | Buffer | null) => Database;
  }

  export default function initSqlJs(config?: { locateFile?: (file: string) => string }): Promise<SqlJsStatic>;
}
