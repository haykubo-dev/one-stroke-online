import { Capacitor } from "@capacitor/core";
import { CapacitorSQLite, SQLiteConnection } from "@capacitor-community/sqlite";

export async function runSQLiteMigrationPoC(): Promise<void> {
  const TAG = "[SQLite Migration PoC]";
  const DB_NAME = "poc_sqlite_migration";

  if (Capacitor.getPlatform() !== "ios") {
    console.log(`${TAG} Skipped: iOS only`);
    return;
  }

  const sqlite = new SQLiteConnection(CapacitorSQLite);

  // 1. Version 1のDBに接続
  const dbV1 = await sqlite.createConnection(
    DB_NAME,
    false,
    "no-encryption",
    1,
    false,
  );

  try {
    await dbV1.open();

    // PoC専用DBを初期化
    // 再実行時も同じ条件で検証するため
    await dbV1.delete();
    await dbV1.open();

    await dbV1.execute(`
      CREATE TABLE poc_progress (
        id INTEGER PRIMARY KEY,
        puzzle_id TEXT NOT NULL,
        clear_time_ms INTEGER NOT NULL,
        is_cleared INTEGER NOT NULL
      );
    `);

    await dbV1.run(
      `INSERT INTO poc_progress
       (id, puzzle_id, clear_time_ms, is_cleared)
       VALUES (?, ?, ?, ?)`,
      [1, "CLASSIC-001", 12500, 1],
    );

    console.log(`${TAG} Version 1 created`);
  } finally {
    await sqlite.closeConnection(DB_NAME, false);
  }

  // 2. Version 2へのアップグレード定義
  await sqlite.addUpgradeStatement(DB_NAME, [
    {
      toVersion: 2,
      statements: [
        `ALTER TABLE poc_progress
         ADD COLUMN attempt_count INTEGER
         NOT NULL DEFAULT 0;`,
      ],
    },
  ]);

  // 3. Version 2として接続
  const dbV2 = await sqlite.createConnection(
    DB_NAME,
    false,
    "no-encryption",
    2,
    false,
  );

  try {
    // DBを開く際にマイグレーションを実行
    await dbV2.open();

    // 4. DBバージョン確認
    const version = await dbV2.getVersion();

    if (version.version !== 2) {
      throw new Error("DB version mismatch");
    }

    console.log(`${TAG} Version 2 confirmed`);

    // 5. 既存データの保持確認
    const result = await dbV2.query(
      "SELECT * FROM poc_progress WHERE id = ?",
      [1],
    );

    const row = result.values?.[0];

    if (
      result.values?.length !== 1 ||
      row?.puzzle_id !== "CLASSIC-001" ||
      row?.clear_time_ms !== 12500 ||
      row?.is_cleared !== 1 ||
      row?.attempt_count !== 0
    ) {
      throw new Error("Migration data verification failed");
    }

    console.log(`${TAG} Existing data preserved`);

    // 6. 新規カラムへの書き込み確認
    await dbV2.run(
      `UPDATE poc_progress
       SET attempt_count = ?
       WHERE id = ?`,
      [3, 1],
    );

    const updated = await dbV2.query(
      "SELECT attempt_count FROM poc_progress WHERE id = ?",
      [1],
    );

    if (updated.values?.[0]?.attempt_count !== 3) {
      throw new Error("New column update failed");
    }

    console.log(`${TAG} New column update passed`);
    console.log(`${TAG} ALL MIGRATION TESTS PASSED`);
  } finally {
    await sqlite.closeConnection(DB_NAME, false);
  }
}
