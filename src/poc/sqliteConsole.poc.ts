import { Capacitor } from "@capacitor/core";

import { runSQLitePoC } from "./sqlite.poc";
import { runSQLiteMigrationPoC } from "./sqliteMigration.poc";

import {
  savePersistencePoC,
  verifyPersistencePoC,
} from "./sqlitePersistence.poc";

import { nativeTest, securityBridgeAvailable, verifySQLiteProtectionPoC } from "./nativeSecurity.poc";

export function mountSQLitePoCConsole(onGame: () => Promise<void>): void {
  const root = document.createElement("div");

  root.style.cssText = `
    position: fixed;
    inset: 0;
    z-index: 99999;
    overflow-y: auto;
    box-sizing: border-box;
    background: #080e1c;
    color: #d4eaff;
    font-family: monospace;
    padding:
      calc(24px + env(safe-area-inset-top))
      calc(20px + env(safe-area-inset-right))
      calc(24px + env(safe-area-inset-bottom))
      calc(20px + env(safe-area-inset-left));
  `;

  root.innerHTML = `
    <h2>ONE STROKE ONLINE</h2>
    <p>Local Storage & Security Technical PoC</p>
    <p>検証専用・実ユーザーデータや本物の認証情報は使用しません。</p>
    <p id="poc-platform"></p>

    <div id="poc-buttons"></div>

    <h3>TEST CONSOLE</h3>

    <pre id="poc-log" style="
      background: #050910;
      padding: 16px;
      border-radius: 8px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      min-height: 160px;
      color: #7dd3ac;
    "></pre>
  `;

  document.body.appendChild(root);

  const platform = root.querySelector<HTMLElement>("#poc-platform")!;

  const buttons = root.querySelector<HTMLElement>("#poc-buttons")!;

  const log = root.querySelector<HTMLElement>("#poc-log")!;

  const isIOS = Capacitor.getPlatform() === "ios";

  const bridgeAvailable = securityBridgeAvailable();
  platform.textContent = `Platform: ${Capacitor.getPlatform()} | Security bridge: ${bridgeAvailable ? "ready" : "unavailable"}`;

  function writeLog(message: string): void {
    const time = new Date().toLocaleTimeString();

    log.textContent += `[${time}] ${message}\n`;
    if (message.startsWith("PASS:") || message.startsWith("FAIL:")) {
      log.scrollIntoView({ block: "end", behavior: "auto" });
    }
  }

  function setBusy(busy: boolean): void {
    buttons.querySelectorAll("button").forEach((button) => {
      button.disabled = busy || button.dataset.available !== "true";
    });
  }

  function section(title: string): void {
    const heading = document.createElement("h3");
    heading.textContent = title;
    buttons.appendChild(heading);
  }

  function addTestButton(
    label: string,
    test: () => Promise<void | string>,
    available = isIOS,
    isGame = false,
  ): void {
    const button = document.createElement("button");

    button.textContent = label;

    button.style.cssText = `
      display: block;
      width: 100%;
      min-height: 48px;
      margin: 12px 0;
      padding: 14px;
      background: #101b2d;
      color: #d4eaff;
      border: 1px solid #365778;
      border-radius: 8px;
      font-size: 15px;
      cursor: pointer;
    `;

    button.type = "button";
    button.dataset.available = String(available);
    button.disabled = !available;

    button.addEventListener("click", async () => {
      setBusy(true);

      writeLog(`START: ${label}`);

      try {
        if (isGame) root.remove();
        const result = await test();

        if (typeof result === "string") {
          writeLog(result);
        }

        writeLog(`PASS: ${label}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        writeLog(`FAIL: ${label}`);
        writeLog(message);
        if (isGame) {
          document.body.appendChild(root);
        }
      } finally {
        setBusy(false);
      }
    });

    buttons.appendChild(button);
  }

  addTestButton("通常ゲームを起動（戻るにはアプリ再起動）", onGame, true, true);

  section("SQLite");
  addTestButton("CRUD & Transaction Test", runSQLitePoC);

  addTestButton("Migration Test", runSQLiteMigrationPoC);

  addTestButton("Save Persistence Data", savePersistencePoC);

  addTestButton("Verify Persistence Data", verifyPersistencePoC);

  addTestButton("SQLite File Protection (after save)", verifySQLiteProtectionPoC, bridgeAvailable);

  addTestButton("SQLite Check Protection Only", () => nativeTest("sqliteProtectionCheck"), bridgeAvailable);

  section("Keychain");
  addTestButton("Keychain CRUD", () => nativeTest("keychainCRUD"), bridgeAvailable);
  addTestButton("Keychain Save Dummy Data", () => nativeTest("keychainSave"), bridgeAvailable);
  addTestButton("Keychain Verify After Restart", () => nativeTest("keychainVerify"), bridgeAvailable);
  addTestButton("Keychain Delete Test Data", () => nativeTest("keychainDelete"), bridgeAvailable);

  section("Secure Enclave");
  addTestButton("Generate / Sign / Verify", () => nativeTest("enclaveCreate"), bridgeAvailable);
  addTestButton("Verify Existing Key After Restart", () => nativeTest("enclaveVerify"), bridgeAvailable);
  addTestButton("Rotate Test Key", () => nativeTest("enclaveRotate"), bridgeAvailable);
  addTestButton("Delete Test Key", () => nativeTest("enclaveDelete"), bridgeAvailable);

  // Keep the output visible when running tests from the bottom of the list.
  const results = root.querySelector("#poc-log")!;
  results.setAttribute("aria-live", "polite");

  writeLog("System initialized.");

  if (!isIOS) {
    writeLog("Native iOS environment required.");
    writeLog("Native tests are disabled.");
  } else {
    if (!bridgeAvailable) writeLog("Security bridge missing: check native Debug registration.");
    writeLog("Waiting for test execution...");
  }
}
