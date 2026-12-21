import { Capacitor, registerPlugin } from "@capacitor/core";
import { CapacitorSQLite, SQLiteConnection } from "@capacitor-community/sqlite";

type Result = { detail: string };
interface NativeSecurityPoCPlugin {
  keychainCRUD(): Promise<Result>;
  keychainSave(): Promise<Result>;
  keychainVerify(): Promise<Result>;
  keychainDelete(): Promise<Result>;
  enclaveCreate(): Promise<Result>;
  enclaveVerify(): Promise<Result>;
  enclaveRotate(): Promise<Result>;
  enclaveDelete(): Promise<Result>;
  sqliteProtection(): Promise<Result>;
  sqliteProtectionCheck(): Promise<Result>;
}

const native = registerPlugin<NativeSecurityPoCPlugin>("NativeSecurityPoC");

export function securityBridgeAvailable(): boolean {
  return Capacitor.getPlatform() === "ios" &&
    Capacitor.isPluginAvailable("NativeSecurityPoC");
}

export async function nativeTest(method: keyof NativeSecurityPoCPlugin): Promise<string> {
  if (!securityBridgeAvailable()) throw new Error("NativeSecurityPoC bridge unavailable (Debug iOS required)");
  return (await native[method]()).detail;
}

// Keep the connection open to check real WAL/SHM when present.
// Uses only the persistence test DB; never rewrites its saved test marker.
export async function verifySQLiteProtectionPoC(): Promise<string> {
  if (!securityBridgeAvailable()) throw new Error("Native security bridge unavailable");
  const database = "poc_sqlite_persistence";
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  if (!(await sqlite.isDatabase(database)).result) {
    throw new Error("Save Persistence Data before checking protection");
  }
  const db = await sqlite.createConnection(database, false, "no-encryption", 1, false);
  let details: string;
  try {
    await db.open();
    const mode = await db.query("PRAGMA journal_mode=WAL;");
    const journalMode = String(mode.values?.[0]?.journal_mode ?? "").toLowerCase();
    if (journalMode !== "wal") throw new Error("WAL mode was not enabled");
    // A separate PoC metadata table causes WAL activity without altering
    // the saved persistence row that is compared across restarts.
    await db.execute("CREATE TABLE IF NOT EXISTS poc_protection (id INTEGER PRIMARY KEY, n INTEGER NOT NULL);");
    await db.run("INSERT INTO poc_protection (id,n) VALUES (1,1) ON CONFLICT(id) DO UPDATE SET n=n+1;");
    details = await nativeTest("sqliteProtection");
    if (!details.includes(".db-wal:") || !details.includes(".db-shm:")) {
      throw new Error("WAL/SHM not both observed while DB was open; inspect native test details: " + details);
    }
  } finally {
    await sqlite.closeConnection(database, false);
  }
  return "WAL open:\n" + details + "\nAfter close:\n" + await nativeTest("sqliteProtectionCheck");
}
