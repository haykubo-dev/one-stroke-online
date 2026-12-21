import { Capacitor } from "@capacitor/core";
import { CapacitorSQLite, SQLiteConnection } from "@capacitor-community/sqlite";

export async function runSQLitePoC(): Promise<void> {
  const TAG = "[SQLite PoC]";
  const DB_NAME = "poc_sqlite";

  // iOSネイティブ環境のみ実行
  if (Capacitor.getPlatform() !== "ios") {
    throw new Error("Native iOS required");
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
    // 1. DB接続
    await db.open();
    console.log(`${TAG} DB opened`);

    // 2. テーブル作成
    await db.execute(`
      CREATE TABLE IF NOT EXISTS poc_progress (
        id INTEGER PRIMARY KEY,
        puzzle_id TEXT NOT NULL,
        clear_time_ms INTEGER NOT NULL,
        is_cleared INTEGER NOT NULL
          CHECK (is_cleared IN (0, 1))
      );
    `);

    // 再実行に備えてテストデータを初期化
    await db.run("DELETE FROM poc_progress WHERE id = ?", [1]);

    // 3. INSERT
    await db.run(
      `INSERT INTO poc_progress
        (id, puzzle_id, clear_time_ms, is_cleared)
       VALUES (?, ?, ?, ?)`,
      [1, "CLASSIC-001", 12500, 1],
    );

    // 4. SELECT
    const inserted = await db.query(
      "SELECT * FROM poc_progress WHERE id = ?",
      [1],
    );

    if (
      inserted.values?.length !== 1 ||
      inserted.values[0].puzzle_id !== "CLASSIC-001" ||
      inserted.values[0].clear_time_ms !== 12500 ||
      inserted.values[0].is_cleared !== 1
    ) {
      throw new Error("INSERT / SELECT failed");
    }

    console.log(`${TAG} INSERT / SELECT passed`);

    // 5. UPDATE
    await db.run(
      `UPDATE poc_progress
       SET clear_time_ms = ?
       WHERE id = ?`,
      [9800, 1],
    );

    const updated = await db.query(
      "SELECT * FROM poc_progress WHERE id = ?",
      [1],
    );

    if (updated.values?.[0]?.clear_time_ms !== 9800) {
      throw new Error("UPDATE failed");
    }

    console.log(`${TAG} UPDATE passed`);

    // 6. DELETE
    await db.run("DELETE FROM poc_progress WHERE id = ?", [1]);

    const deleted = await db.query(
      "SELECT * FROM poc_progress WHERE id = ?",
      [1],
    );

    if (deleted.values?.length !== 0) {
      throw new Error("DELETE failed");
    }

    console.log(`${TAG} DELETE passed`);
    console.log(`${TAG} ALL CRUD TESTS PASSED`);

    // 7. トランザクション・COMMIT検証
    await db.run("DELETE FROM poc_progress WHERE id IN (101, 102, 103)");

    await db.beginTransaction();

    try {
      await db.run(
        `INSERT INTO poc_progress
     (id, puzzle_id, clear_time_ms, is_cleared)
     VALUES (?, ?, ?, ?)`,
        [101, "POC-COMMIT", 10000, 1],
        false,
      );

      await db.commitTransaction();
    } catch (error) {
      if ((await db.isTransactionActive()).result) await db.rollbackTransaction();
      throw error;
    }

    const committed = await db.query(
      "SELECT * FROM poc_progress WHERE id = ?",
      [101],
    );

    if (committed.values?.length !== 1) {
      throw new Error("COMMIT failed");
    }

    console.log(`${TAG} COMMIT passed`);

    // A valid write must succeed BEFORE the intentional CHECK violation.
    // Otherwise an unrelated insert failure could falsely pass rollback.
    let expectedErrorOccurred = false;
    await db.beginTransaction();
    try {
      await db.run(
        `INSERT INTO poc_progress
         (id, puzzle_id, clear_time_ms, is_cleared)
         VALUES (?, ?, ?, ?)`,
        [102, "POC-ROLLBACK", 20000, 1],
        false,
      );
      const before = await db.query(
        "SELECT id FROM poc_progress WHERE id = ?", [102],
      );
      if (before.values?.length !== 1) {
        throw new Error("Rollback setup failed");
      }

      try {
        await db.run(
          `INSERT INTO poc_progress
           (id, puzzle_id, clear_time_ms, is_cleared)
           VALUES (?, ?, ?, ?)`,
          [103, "POC-INVALID", 30000, 99],
          false,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/CHECK constraint failed/i.test(message)) throw error;
        expectedErrorOccurred = true;
      }
    } finally {
      // v9 runSQL(transaction=false) leaves the explicit transaction active.
      if ((await db.isTransactionActive()).result) {
        await db.rollbackTransaction();
      }
    }
    if (!expectedErrorOccurred) {
      throw new Error("Expected CHECK constraint error did not occur");
    }

    const rolledBack = await db.query(
      "SELECT * FROM poc_progress WHERE id IN (102, 103)",
    );

    if (rolledBack.values?.length !== 0) {
      throw new Error("ROLLBACK failed");
    }

    console.log(`${TAG} ROLLBACK passed`);

    // 9. テストデータの削除
    await db.run("DELETE FROM poc_progress WHERE id = ?", [101]);

    console.log(`${TAG} ALL TRANSACTION TESTS PASSED`);
  } catch (error) {
    console.error(`${TAG} FAILED`, error);
    throw error;
  } finally {
    await sqlite.closeConnection(DB_NAME, false);
  }
}
