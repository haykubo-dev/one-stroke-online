import { Capacitor } from "@capacitor/core";

import { runSQLitePoC } from "./sqlite.poc";
import { runSQLiteMigrationPoC } from "./sqliteMigration.poc";

import {
  savePersistencePoC,
  verifyPersistencePoC,
} from "./sqlitePersistence.poc";

export function mountSQLitePoCConsole(): void {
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
    <p>SQLite Technical PoC</p>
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

  platform.textContent = `Platform: ${Capacitor.getPlatform()}`;

  function writeLog(message: string): void {
    const time = new Date().toLocaleTimeString();

    log.textContent += `[${time}] ${message}\n`;
  }

  function setBusy(busy: boolean): void {
    buttons.querySelectorAll("button").forEach((button) => {
      button.disabled = busy || !isIOS;
    });
  }

  function addTestButton(
    label: string,
    test: () => Promise<void | string>,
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

    button.disabled = !isIOS;

    button.addEventListener("click", async () => {
      setBusy(true);

      writeLog(`START: ${label}`);

      try {
        const result = await test();

        if (typeof result === "string") {
          writeLog(result);
        }

        writeLog(`PASS: ${label}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        writeLog(`FAIL: ${label}`);
        writeLog(message);
      } finally {
        setBusy(false);
      }
    });

    buttons.appendChild(button);
  }

  addTestButton("CRUD & Transaction Test", runSQLitePoC);

  addTestButton("Migration Test", runSQLiteMigrationPoC);

  addTestButton("Save Persistence Data", savePersistencePoC);

  addTestButton("Verify Persistence Data", verifyPersistencePoC);

  writeLog("System initialized.");

  if (!isIOS) {
    writeLog("Native iOS environment required.");
    writeLog("SQLite tests are disabled.");
  } else {
    writeLog("Waiting for test execution...");
  }
}
