import { Capacitor } from "@capacitor/core";
import { CapacitorSQLite, SQLiteConnection } from "@capacitor-community/sqlite";

const TAG = "[SQLite Persistence PoC]";
const DB_NAME = "poc_sqlite_persistence";

// 1. テストデータの保存
export async function savePersistencePoC(): Promise<string> {
  if (Capacitor.getPlatform() !== "ios") {
    throw new Error("iOS only");
  }

  const sqlite = new SQLiteConnection(CapacitorSQLite);

  const db = await sqlite.createConnection(
    DB_NAME,
    false,
    "no-encryption",
    1,
    false,
  );

  try {
    await db.open();

    await db.execute(`
      CREATE TABLE IF NOT EXISTS poc_persistence (
        id INTEGER PRIMARY KEY,
        puzzle_id TEXT NOT NULL,
        clear_time_ms INTEGER NOT NULL,
        saved_at TEXT NOT NULL
      );
    `);

    const savedAt = new Date().toISOString();

    await db.run(
      `INSERT OR REPLACE INTO poc_persistence
       (id, puzzle_id, clear_time_ms, saved_at)
       VALUES (?, ?, ?, ?)`,
      [1, "CLASSIC-001", 12500, savedAt],
    );

    console.log(`${TAG} SAVE PASSED`, {
      puzzleId: "CLASSIC-001",
      clearTimeMs: 12500,
      savedAt,
    });

    return `Saved at: ${savedAt}`;
  } finally {
    await sqlite.closeConnection(DB_NAME, false);
  }
}

// 2. 保存済みデータの読み込み・検証
export async function verifyPersistencePoC(): Promise<string> {
  if (Capacitor.getPlatform() !== "ios") {
    throw new Error("iOS only");
  }

  const sqlite = new SQLiteConnection(CapacitorSQLite);

  const db = await sqlite.createConnection(
    DB_NAME,
    false,
    "no-encryption",
    1,
    false,
  );

  try {
    await db.open();

    const result = await db.query(
      "SELECT * FROM poc_persistence WHERE id = ?",
      [1],
    );

    const row = result.values?.[0];

    if (
      result.values?.length !== 1 ||
      row?.puzzle_id !== "CLASSIC-001" ||
      row?.clear_time_ms !== 12500 ||
      typeof row?.saved_at !== "string" ||
      !Number.isFinite(Date.parse(row.saved_at))
    ) {
      throw new Error("Persistence verification failed");
    }

    console.log(`${TAG} READ PASSED`, row);
    console.log(`${TAG} PERSISTENCE DATA VERIFIED`);

    return `Saved at: ${row.saved_at}`;
  } finally {
    await sqlite.closeConnection(DB_NAME, false);
  }
}
