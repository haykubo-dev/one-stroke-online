# PHASE 14-08B–D: AWS DEV実行基盤・退会消去・iOS連携（2026-12-23）

## パッチ適用

このZIPは前回の PHASE14-08 account_core の上に適用する差分のみ。既存ルートから相対パスを保って上書きする。削除対象ファイルなし。Windows PowerShell例（プロジェクト直下で実行、ZIPのパスはダウンロード先に合わせる）。

```powershell
Expand-Archive -Path "$HOME\Downloads\ONE_STROKE_ONLINE_phase14-08_account_runtime_patch.zip" -DestinationPath . -Force
npm ci
npm run build
node --test backend/test/*.test.cjs
Push-Location infra
npm ci
npm run build
Pop-Location
```

**AWS deploy / bootstrap / Secrets Manager 作成の操作は含まない。** 実際のAWS接続は未実施。

## 実装済み

- API 05–11 のDEV専用Lambda構成、JWT必須の05/06/10と認証不要・専用証明を要する07/08/09/11の振り分け。定期worker、認証通知Webhook、専用KMS、削除除外テーブル、最小限のIAM、workerエラーアラーム。
- Apple交換のクライアントシークレットは ES256 / 5分。既存KMS adapter に接続し、平文を永続化しない。Apple通知はApp Store課金通知と別ルート。
- 新規書き込みは消去対象の登録、認証challenge、ランキングENTRY/PLAY/PROOF/操作、引継ぎ、購入取引参照を記録。所有行と参照を同じトランザクションで管理。退会中は通常の書き込みをAUTH状態で抑止。
- workerで消去を小分けし、障害後も再開可能。OPENランキングの人数調整、SETTLING中の消去延期、CLOSEDの確定順位・集計値を改変しない。不明な参照はエラーとして保留。AUTH等を消す前に外部失効と内部消去を再確認。
- 確定した購入取引はプレイヤーID・appAccountTokenを除いた最低限の取引記録として切り離す。再付与を拒否し、後続通知は保持記録のみ更新。保持期間は未承認のため削除TTL未設定（確定後に改修する）。取引ID自体も保護対象であり完全匿名化とは断定しない。
- 退会除外HMAC用に別DynamoDBテーブル、期限の短縮を防ぐ条件更新、強整合照合、42日論理期限・TTL設定。KMS/除外テーブルはRetain、除外テーブルは削除保護。
- iOSネイティブブリッジにアカウント機能フラグ、ルートallowlist、署名用途allowlist、proof/receiptヘッダー、Sign in with Apple認証（nonce、scopeなし）を追加。設定画面にApple連携状況確認、連携・解除、解除確認ダイアログ。サーバーのプロフィール（報酬含む）を再取得し既存の受領処理を利用。フラグの初期値はfalse。

## 検証結果（ローカルのみ）

- Node全回帰: **78/78 PASS**（前回74 + 今回4）
- TypeScript/Vite: PASS
- CDK TypeScript: PASS
- 架空のDEVアカウントIDおよび架空のSecret ARNで、CDK synth と check-dev-template を3構成でPASS（全機能OFF、アカウントのみON、ランキング・経済・課金・広告・アカウントON）。リソースは作成していない。
- 新規消去テスト: 分割再開、他ユーザー非影響、購入分離、SETTLINGの延期、未審査旧アカウント拒否、ES256署名、HMAC記録期限の条件更新。

## 次の必須工程（未完了のため申請前に実施）

1. AWSの既存ユーザーは過去の参照が漏れている可能性がある。erasureIndexVersion=1を新規登録時だけ付与する。旧アカウントは退会申請を503で保留する。過去の所有行・購入・認証・ランキング・転送の全件照合、参照再構築、authUsername補完、更新中の旧Lambdaとの競合防止、検証後だけマーカーを設定する移行ツールが必要。手動でマーカーを付けて進めない。
2. HMACの42日は論理期限。DynamoDB TTLは非同期で、正確に42日で物理削除される保証はない。物理削除の期限監視・追加削除、バックアップ復元(PITR)時の照合・運用ゲートを別途実装する。この機能はまだ復元運用まで含めた退会要件を満たさない。
3. 購入取引記録の保持期間およびアクセス権・削除運用の正式承認。
4. iOSのSign in with Apple capability/entitlements、Apple Developer側のApp ID/鍵/通知URL、Codemagic署名、実機・実Apple認証検証。今回Xcodeプロジェクトに署名設定を強制追加していない（未設定の既存ビルドを壊さないため）。SwiftコンパイルはこのLinux環境では未実施。設定UIはフラグをtrueにしない限り従来通り。
5. **データ引継ぎと退会の端末フローは未開放。** 新鍵の安全な保留、引継ぎ確認、バックアップの原子的切替、Keychainに削除確認秘密を先行保存しアプリ再起動後に処理継続、完了後のSQLite/Keychain初期化が必要。通信契約・ネイティブrouteは準備済みだが操作UIは未接続。誤消去やデータ喪失を避けるため完了確認なしのリセットは実装しない。
6. 実AWSの権限、Apple revoke/通知順序、GSI反映、処理中断、ロールバック、セキュリティレビュー。削除済み取引照合と未紐付け通知の長期保管は別途確認。

## CDK有効化の条件

既定はOFF。`accountDev=true` には `accountIndexReady=true` と東京region・同一DEVアカウントの専用Secretの完全ARN `appleAuthSecretArn` / `deletionHmacSecretArn` が必須。**現時点では indexReady を実環境で設定しないこと。** Secretの実体や値はパッチに含めない。Apple認証Secretは clientId/teamId/keyId/privateKey、削除HMAC Secretは32byte以上（現行adapterは32byte）のbase64url key。Apple認証の通知URLはCDK出力で確認後にApple Developer側で登録する。

## 公式資料
- https://developer.apple.com/documentation/signinwithapple/verifying-a-user
- https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts
- https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html
- https://docs.aws.amazon.com/kms/latest/developerguide/encrypt_context.html
