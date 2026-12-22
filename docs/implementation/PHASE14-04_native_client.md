# PHASE14-04 iOSクライアント認証・保存接続

2026-12-23 / PHASE14-03適用後の差分。既存の確定設計に従う。
**ソース実装済み・Windows相当のNode/TS試験済み。Xcodeでのビルド、iOS実機の実動作、AWS DEV実API接続は未検証。**
今回、AWSリソース作成、Codemagic実行、新しい依存関係の追加は行わない。

## 1. 環境と適用確認

パッチはリポジトリ直下に解凍（既存ファイルを上書き）。通常のGit Bash手順:

```bash
cd /c/work/game
npm run build
cd infra
npm run test:core
cd ..
npm run dev:local
```

通常ビルド・PREVIEW・LOCAL APIの用途は従来と同じ。LOCALの既存データは消去しない。
開発ブラウザで既存登録→HOME→1ステージ→結果→設定の手動同期→再読込を確認する。

AWS DEV向けは `.env.aws-dev.local`（公開設定3項目のみ）を使う。
`npm run build:aws-dev` でiOSに入れるWeb資材を生成し、後日 `npx cap sync ios` とXcode/Codemagic署名付き検証を行う。
既存のpreviewのunsigned workflowで実機認証が検証されるわけではない。署名付きAWS DEVビルドの環境設定は後日構成する。
WindowsのブラウザでAWS DEV画面を直接使わない。実機でNative bridge/SQLiteが使えない場合は起動停止。
この段階で本番環境への接続（aws-prod）は解放しない。

## 2. 実装責務

- session.ts: 前工程の登録・セッションbind・差分同期・再送・バックアップ照会・正式プロフィール取得を共通化。localSession.tsはブラウザ開発専用、nativeSession.tsはiOS専用。通信の前/結果確定前に永続化完了を待つ。WebViewには秘密鍵やトークンを返さない。
- OsoNativePlugin.swift: P-256 Secure Enclaveの永続秘密鍵、非移行属性、公開JWK、用途限定DER署名。Cognito CUSTOM_AUTH / GetTokensFromRefreshToken / Refresh Token Rotation、KeychainのWhenUnlockedThisDeviceOnly、アクセストークンはSwiftメモリのみ。登録済みIDの鍵が失われた場合はソフトウェア鍵で代替しない。ネイティブHTTPSにより指定の東京リージョンのAPI Gateway/Cognitoのみを使用。Cookie/cache/リダイレクトを無効化し、公開・保護APIを許可リストで制限。
- nativeStorage.ts / nativeStorageModel.ts: SQLite v1を専用フォルダに作成。明示的user_version、WAL・FULL同期、DB本体とWAL/SHM等にComplete File Protectionとバックアップ除外を適用・確認。SQLCipherの追加DB暗号化は採用せずiOSファイル保護で管理する実装案（実機要評価）。DB環境識別子が不一致、未対応版、不明な保存行は停止して消去・再作成しない。
- 8論理テーブルの物理DDLはrecord_key TEXT PRIMARY KEY NOT NULL / payload TEXT NOT NULLの行構成（1有効インストール専用、現段階では複数アカウント切替なし）。既存DTOの再利用と原子性を優先。固定問題を格納しない。将来の更新は明示的マイグレーションを必要とする。
  - player_state: 既存プレイヤー・スタミナ等
  - stage_progress: CLASSIC/CHALLENGE別進捗と問題別集約履歴
  - free_inventory: HINT/UNDO
  - official_assets: LUX正式値キャッシュのみ
  - sync_state: 環境、登録・同期状態、未確定クリア
  - sync_outbox: 操作ID・送信内容・スナップショット
  - reward_receipts / ranking_sessions: 予約領域（receipt本実装・正式競技は次工程）
- repository.ts: iOS起動時のSQLite読込→従来ゲームエンジンのメモリキャッシュへ。変更されたキー単位のSQL、executeSet(..., true)のトランザクションで更新。非同期キューで順序保証し、登録・SYNC・スタミナ消費・HINT/UNDO消費・クリア結果画面の前にflushを待つ。保存拒否を検知したら通信・操作を止め、再起動案内。途中でOS強制終了したときの完全保証は実機検証が必要。
- UserDefaults: 言語・BGM/SE・音量・振動・演出のみ。ゲーム資産と分離。Preferences専用プライバシーマニフェストのCA92.1を追加（アプリ自身の設定に限定）。アプリ全体や第三者SDKの審査要件を満たしたという意味ではない。
- CapacitorView.swift: Native bridgeをDebug/Release両方に登録。旧NativeSecurityPoCPluginはDebug限定。プロジェクトのCompile Sources/Resourcesを更新。

## 3. 今回の検証

- 通常の npm run build: PASS
- ダミー公開設定の npm run build:aws-dev: PASS（AWSへ接続していない）
- AWS DEV bundleにNative bridgeがあり、LOCAL鍵/認証ルートがないこと、通常PREVIEW bundleにNative認証コードがないこと: PASS
- npm run test:core: 35/35 PASS（以前31 + 今回4）
  - DTO/8テーブル/設定分離の往復。
  - 環境不一致、未知の行、outbox不整合の拒否。未登録状態の再開。
  - Nodeの実SQLiteで差分SQL・トランザクションrollbackを検査。
  - 非同期保存キューの順序、atomic中断、flush待ち、書込失敗で後続停止を検査。
- 実機Nativeコードそのもの、プラグインの実SQLite/ファイル属性、Secure Enclave・Keychain・JWT refresh・実機通信、App Store審査、署名はPASS扱いにしない。

## 4. 実装・受入の残り

- 正式ランキング（大会配信・エントリー・プレイ・スコア送信・順位・報酬）、正式報酬receiptとACK、有料消費高水位とStoreKit/AdMob、LUX交換、退会・Apple連携・機種変更、明示的バックアップ復元。
- SQLite v2以降のマイグレーション・破損/容量不足・強制終了・端末ロック/バックグラウンド・端末移行、鍵/トークン削除、再インストール・同期なし進捗の紛失説明、全SDKのプライバシー申告。
- AWS DEV実環境の構築と正式APIの結合、iOS署名/実機テスト、全体UIデザイン刷新、問題制作、総合テスト、審査、リリース。
- 今回は新規バージョンのDDL・初回環境固定のみ。過去ブラウザ・PoCのデータを正式領域へ自動移行しない。正式競技/報酬/購入/機種変更をfake成功させない。

参照: local_sync_design / security_design / API design / PHASE14-03 / 既存PoC。
Apple: https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly
Apple: https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitype
AWS: https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html
