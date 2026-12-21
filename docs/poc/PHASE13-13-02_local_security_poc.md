# PHASE 13-13-02：端末保存・認証鍵 PoC 実機検証手順

## 実機での確認順序（すべて未実施）

| 順番 | 操作 | 合格条件 |
|---|---|---|
| 1 | 起動 | Platform: ios / Security bridge: ready |
| 2 | CRUD & Transaction Test、Migration Test | 両方 PASS。再実行でも PASS |
| 3 | Save Persistence Data | PASS、保存時刻を撮影 |
| 4 | SQLite File Protection | DB・WAL・SHMの属性確認、PASS |
| 5 | Keychain CRUD | 保存・取得・更新・削除、端末限定属性 PASS |
| 6 | Keychain Save Dummy Data | SHA-256の表示を撮影 |
| 7 | Generate / Sign / Verify | Secure Enclave P-256署名・改変拒否・秘密鍵出力不可、公開鍵ハッシュを撮影 |
| 8 | アプリ完全終了、機内モード・Wi-Fi OFF、再起動 | オフラインで起動 |
| 9 | Verify Persistence Data / SQLite Check Protection Only | 時刻一致・属性維持 |
| 10 | Keychain Verify After Restart / Verify Existing Key After Restart | 先ほどのハッシュと一致、再生成なし |
| 11 | Rotate Test Key | 新しい公開鍵ハッシュに変更 |
| 12 | Delete Test Key / Keychain Delete Test Data | PASS。削除後のVerifyは想定どおりFAIL |
| 13 | 通常ゲームを起動 | タイトル・タッチ・音・オフライン・Safe Area等確認 |

再起動後は保存・鍵生成を先に押さないこと。画面ロック中アクセス、OSバックアップ・別端末復元、再インストール、異常時マイグレーション、署名のサーバー相互運用は別途検証が必要です。実機1台の個人データを消去してまで復元試験しないこと。

以下は技術詳細と再現手順です。

# PHASE 13-13-02 Local Storage & Security PoC
2026-12-21 / baseline 6b5bee855d85d66daeaf18960c695a0c823c54dc

## Scope and decisions
- Existing game and existing architecture/detail design documents unchanged. SQLite v9.0.0, Capacitor v9.2.0 and lockfile unchanged.
- Existing Codemagic unsigned Debug workflow unchanged (Node 24.8.0, Xcode 27.2, VITE_SQLITE_POC=true).
- Local Swift bridge, registered by CAPBridgeViewController.capacitorDidLoad, compiled only in DEBUG. No extra npm dependency or Apple entitlement added. Test-only fixed names and data, no general-purpose secret retrieval/signing API.
- Keychain: generic-password item, WhenUnlockedThisDeviceOnly, nonsynchronizable. Native random dummy data; JS only receives digest/error. CRUD uses a separate item from persistence.
- Secure Enclave: Security framework-generated persistent P-256 key, hardware token required, no automatic software fallback; only public-key SHA-256 is returned to JS. ecdsaSignatureMessageX962SHA256 (DER) verified with CryptoKit/public X9.63 representation; modified message must be rejected and private external representation must be unavailable. Verify existing key never recreates it. Test key rotation/deletion isolated.
- SQLite: dedicated Library/OneStrokeSQLite directory, iosExcludeFromBackup=true, no SQLCipher password/encryption for this test. Installed plugin still depends on SQLCipher. On first creation of that directory the plugin may move existing SQLite files from Documents; there is no signed production SQLite app yet. This is a candidate, not approval of a production migration. Native protection test sets Complete on the test directory and persistence DB plus observed WAL/SHM, verifies actual file attributes, then checks without resetting them. Actual OS restore is not proven by an attribute.
- Fixes: explicit initial SQLite user_version=1; reset only the migration test DB, fresh connection after deletion; rollback expects a specific CHECK error only after a successful write; native-only calls reject rather than report success on web.
- PoC-enabled bundle opens the console; "通常ゲームを起動" can run the normal game without another build; force-quit and restart to return. Normal build omits the PoC chunk (VITE_SQLITE_POC unset). Do not publish this Debug/test build.

## Apply and build (Windows Git Bash)
Ensure latest develop HEAD matches baseline and working tree is clean. Extract the changed-files ZIP into game root (not a subfolder), review git status/diff. Do not overwrite a different/newer checkout.

    npm ci
    npm audit
    npm run build
    VITE_SQLITE_POC=true npm run build
    npx cap sync ios
    git -c core.whitespace=cr-at-eol diff --check
    git status --short

If any error, stop. Optionally preview via VITE_SQLITE_POC=true npm run dev (14 native buttons disabled on Web, game button enabled). Check normal mode too. No changes to existing YAML required. Commit only intended files; push develop; manually start the existing Codemagic workflow once after checking remaining free minutes.
Build acceptance: all six steps succeed, BUILD SUCCEEDED, App.app.zip and logs saved with commit and build duration. No real device execution is proven by unsigned compilation.

## Borrowed Mac / actual device
Install Apple-compatible Xcode and Node; clone/pull verified commit using own account. Run npm ci; VITE_SQLITE_POC=true npm run build; npx cap sync ios; npx cap open ios. Select App scheme, Debug configuration, your own Apple development team and iPhone, set a unique bundle ID if signing requires it (different bundle ID/team cannot access prior Keychain items). Enable Developer Mode / USB trust on your device if prompted. Run from Xcode (build #3 unsigned artifact itself is not installable). Do not store signing secrets in Git. Free Personal Team limited; Apple Developer Program required later for TestFlight and certain capabilities.

## Test evidence on iPhone (all pending until executed)
Start console, confirm Platform ios and Security bridge ready.
1. SQLite CRUD & Transaction + Migration Test (repeat both).
2. SQLite Save Persistence (capture saved UTC timestamp). File Protection (after save), confirm directory/DB/WAL/SHM; check-only after close.
3. Keychain CRUD; Save Dummy Data (capture SHA256 fingerprint).
4. Secure Enclave Generate / Sign / Verify (capture public-key fingerprint).
5. Force-quit app; airplane mode + Wi-Fi off; restart. Before any save/generation, Verify Persistence Data (timestamp same), SQLite Check Protection Only, Keychain Verify After Restart (same digest), Verify Existing Key After Restart (same public key hash, new signature verified). Repeat after phone reboot/unlock if feasible.
6. Rotate Test Key: fingerprint must change. Verify Existing Key again, then Delete Test Key. Verify now should fail with no key. Keychain Delete Test Data, then Verify should likewise fail.
7. Launch game from console; check title, navigation, classic/challenge, pointer interactions, Safe Area, BGM/SFX, background/foreground, offline packaged puzzles, resume. Restart returns console. Record device/iOS, commit, results/photos. Never capture real secrets.
8. Remaining separate tests: access while device locked (requires native background/lock test harness), data protection during crash and sidecar regeneration, reinstall/backup/restore/other-device behavior, Secure Enclave unavailable/fallback policy, cross-server signature encoding interoperability, migration failure recovery, other screen sizes/performance. Do not mark those passed just from this console. No destructive restore of a personal phone just for PoC; use a spare test device or defer with explicit acceptance.

## Verification during preparation
- npm ci, npm audit (0 vulnerabilities reported), npm run build (normal), VITE_SQLITE_POC=true npm run build, npx cap sync ios on Linux: success before delivery (rerun as instructed on Windows).
- Checked installed plugin Swift/TypeScript sources, generated config, Xcode source references, YAML syntax and build settings.
- Browser runtime not verified in this workspace (browser executable unavailable). Swift compilation / signed device / Keychain / hardware / backups not verified. No Codemagic usage by assistant.
- Remaining PHASE 13-13-03 through 06 still need actual PoCs. Borrowed Mac can replace Codemagic for later native builds, but there will be more builds as SDKs are added.

## Sources
- Existing design: docs/architecture/ONE_STROKE_ONLINE_{architecture_v0.2,local_sync_design_v0.1,security_design_v0.1}.md; attached source baseline.
- Installed @capacitor/ios@9.2.0 and @capacitor-community/sqlite@9.0.0 source/types (including SqliteConfig, Database, UtilsUpgrade, UtilsFile).
- Capacitor: https://capacitorjs.com/docs/ios/custom-code
- Apple: https://developer.apple.com/documentation/security/protecting-keys-with-the-secure-enclave
- Apple: https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly
- Apple: https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-icloud-backup
