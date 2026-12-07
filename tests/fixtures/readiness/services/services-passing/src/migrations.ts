export const migrate = (db: { exec: (sql: string) => void }) => db.exec("PRAGMA user_version = 5");
