# ONE STROKE ONLINE — PHASE 14-01 本実装・DEVコア基盤

2026-12-22 JST。今回添付の最新ZIP（認証・SQLite・同期ランキング・収益化PoCを含む）を基準に実装した差分。PHASE 14-01という工程名は今回の作業管理用。過去の9設計書は書き換えない。添付ZIPに含まれていなかった13-16最終レビュー報告書も追加した。LUX名称とKMS追加料金の許容は上様の合意を反映。未承認の退会例外保持や締切条件等は本番決定しない。

## 1. 構成

    game/
      src/
        features/                 既存のプレイヤー・一筆書きエンジン・ローカル保存
        screens/                  既存画面、LUX名称とショップ表示の仕様整合
        services/online/apiClient.ts   型付き通信基盤（まだ画面やKeychainに未接続）
      backend/
        poc/                      既存PoCをそのまま保存。正式APIから利用しない
        src/
          contract.cjs/routes.json   24本のAPI台帳、商品・報酬の定数
          core.cjs                 入力検証、ECDSA、操作ID、CAS計画
          store.cjs                DynamoDB強整合取得・条件付きトランザクション
          rate.cjs                 短期レート制御
          auth.cjs/cognito.cjs     登録予約・Cognito custom auth・端末session
          users.cjs                正式情報・プロフィール・同期・復元
          ranking.cjs              JST大会時刻、採点・順位キー、大会参照
          competition.cjs          再エントリー・凍結後報酬の内部ロジック（未公開）
          ledger.cjs               LUX交換／lot／台帳の内部ロジック（未公開）
          api.cjs                  HTTP API Lambda handler
          stage-manifest.json      実際のcatalogのステージID→進捗ブロック
        test/                      ローカル模擬DBと実装回帰試験
      infra/
        src/app.ts                 既存の使い捨て認証PoC（変更なし）
        src/dev-app.ts             新しい正式DEVコア用スタック
        scripts/check-dev-template.cjs   synthテンプレートのガードレール
      docs/architecture/           9設計書と最終レビュー
      docs/implementation/         実装進捗、残ゲートの記録

Lambdaの新規業務コードはPoCからの移行・Nodeで直接テスト可能にするため、今回は CommonJS を用いた（上位設計の TypeScript Lambda とは実装言語表記が異なる）。CDKとフロントはTypeScript。将来LambdaをTypeScript化する場合は共有契約と回帰テストを維持する。Lambdaパッケージには現在ランタイムのAWS SDK v3を利用するので、正式公開前には依存版固定・同梱を行う。AWS公式も同梱を推奨：https://docs.aws.amazon.com/lambda/latest/dg/nodejs-handler.html

## 2. AWS DEV構成（synthのみ、デプロイしていない）

    iOS (将来の接続)
      ├─ Cognito CUSTOM_AUTH / token refresh
      └─ API Gateway HTTP API / JWT
           ├─ Registration Lambda        公開登録にのみCognito管理権限
           └─ API Lambda                 token_use・origin_jti・世代／ACTIVE
                 ├─ USER_TBL
                 └─ RANKING_TBL（読み取りのみ）
    Cognito → Auth Trigger Lambda → USER_TBL

- 東京、oso-dev-core、DynamoDB 2表（pk/sk）、GSI 2本（RankingIndexは複合String SK、PlayerHistoryIndex）、標準保存時暗号化、オンデマンド、expiresAt TTL。
- Cognito Essentials、自己登録OFF、CUSTOM_AUTH、Refresh rotation、access/id 60分、refresh 30日。旧PoCで失敗したLite設定へ戻さない。
- JWT認証＋強整合の本人状態・現有効端末世代・origin_jti拘束の二段階。秘密鍵/トークン/署名をログに出さない。
- 3 LambdaごとにRole・CloudWatch log group（14日）・予約同時実行数（2/2/5）を分離。SDK DDB transaction permissions はAWS公式に基づきPutItem/GetItem/ConditionCheckItem等を使用。参照 https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html
- 新スタックは標準CDK assetsの仕組みを利用するため、実際のデプロイには正式DEVアカウント側のbootstrap/IAM検討が必要。PoC用IAMアクセススタックを流用したデプロイは指示しない。
- DEV対象アカウントIDは明示必須。ただし文字列の検査だけで実際にDEVアカウントか、利用者が適切な権限を持つかは検証できないため、正式なアカウント分離・予算確認前にデプロイしない。
- KMS専用キー、S3問題バケット、日次/月次Scheduler、DLQ、PRODのPITR/RETAIN、秘密保管、監視アラームは今回未作成。後工程で必要な時に構築する。
- DEVスタックはテストデータを対象とし削除ポリシーDESTROY。退会ワーカー未完成のため実ユーザーを登録しない。
- APIの CORS/ネイティブ通信設定は実際のDEV origin/Bundle IDの確認と併せて導入する。

## 3. APIの実装範囲（24本の正式台帳は維持）

| No. | 範囲 | 状態 |
|---|---|---|
| 1,2 | ゲスト登録チャレンジ、鍵証明、Nano ID予約、Cognito主体・AUTH_LOOKUP作成 | handler実装、ローカルテスト済 |
| 3,4 | SESSION_BINDチャレンジ・session確立 | handler実装、ローカルテスト済。Apple用途・重要操作再確認は未公開 |
| 5–11 | Apple連携/解除、機種変更、退会と完了確認 | 未公開、実装残 |
| 12 | 正式情報、LUX、購入資産、pending rewards | handler実装、ローカルテスト済 |
| 13 | アイコン更新と同名再送、正式プロフィール | handler実装。名前変更料金の最終契約が残るため別名更新は拒否 |
| 14 | 差分同期＋購入消費高水位＋報酬ACKを単一transactionで確定 | handler実装、ローカルテスト済 |
| 15 | 版変化を検知するバックアップ復元読取り | handler実装、ローカルテスト済。実機SQLite切替は未接続 |
| 16–17 | JST大会概要・詳細、正式報酬予定、pack未登録時の非開催表示 | handler実装、ローカルテスト済 |
| 18 | コース参加/再参加の内部計画 | 内部ロジック・テスト済、未公開 |
| 19–22 | 競技開始/問題URL・結果/証跡・順位/履歴取得 | 未公開、正式実装残 |
| 23 | StoreKit JWS取引検証・付与・返金通知 | 未公開、真正Apple検証/環境分離残 |
| 24 | LUX交換、earned-first/FIFO、購入アイテム、pendingスタミナ付与 | 内部ロジック・テスト済、未公開 |

有効なルートは10本のsynth設定。14本はCDKでルートを生成しない。未実装操作を成功と返すfake実装はない。内部のランキング報酬配布は凍結済みの元ENTRY/SETTLEMENTを根拠とするが、その正式凍結バッチと競技結果受理は未完成。実際の資産発行はまだ行わない。

### 重要な実装補完事項

- 既存PoCのorigin_jtiを不変sessionキーとして利用、旧世代への再bindを拒否。session binding記録はTTLで自動消去しない。通常クライアントのrefresh/鍵/端末変更は実機で再確認。
- registrationのCognito処理に外部障害が出ても同じ予約済みusernameで再開する。同一署名/operationの再送で新ユーザーを作らない。未完予約の自動回収worker、7日を超える完了応答消失の運用、退会は別途実装し、実ユーザーの運用前に試験。
- 名前は既存画面の1〜20コードポイントに基づき、制御/書式文字と山括弧を拒否する初期案。変更費用を無料化しない。
- Syncは実際のcatalog IDのみ許可。自由資産のバックアップから正式LUX/購入資産を生成しない。既存の同期設計例に対し clearCount を正式候補として必須、削除/ACKの正式資産反映は実機で継続検証。
- 通常同期の上限は256 KiB、90アクション/シリアライズ済みアイテム300 KiB/合計3 MiBの保守的なローカル検査を採用。これはDynamoDBによる実際の容量判定を代替しない。長期未同期・1000件を超える報酬/取得・分割ステージング・精確なサイズ計測は残る。溢れた場合は明示エラー。ack単独先行は拒否。
- 報酬発行のすべての経路は REWARD_STATE version を更新し、復元読取りの二重version照合に組み込む。既存PoCのDB形式とは異なり、正式DEVは新規テストデータで始める。
- rate制御は短い固定windowでHMAC識別値を記録。再送も入口回数に数えるDEV初期案であり、実測後に調整する。IPのハッシュを匿名情報と断定しない。直接Cognitoアクセスのレート制御・アラームは追加検証が必要。

## 4. フロントの扱い

- デザイン/演出/一筆書きエンジン、既存問題catalog、音、ナビゲーションは原則保持。
- 正規LUX表記、ローカルproto資産luxCount、localStorage schema 1→2への旧gemCount移行。旧新キーが混在し異なる残高ならエラー。旧ローカル残高は正式サーバーのLUX付与に使用しない。
- 旧ショップのBoost/期間広告削除を廃止、LUX 100/210/440と永久広告削除1000円、交換5/10/5の合意済み表示に更新。購入・交換ボタンは正式連携までdisabled。旧ローカル交換を本番課金機能として使わせない。プロフィール等の従来ローカル挙動はまだ正式APIへ接続していない。
- 型付きAPI通信クラスはアクセストークンのメモリ取得関数を外から受けるだけで、実通信の自動発火/永続化はしない。画面やnative bridgeへの接続・各DTO検証・SQLite outboxなどは次工程。
- 旧設計書とPoCのGEM/JEMは歴史比較として保持。新しい正式契約と現行画面はLUX。
- フロントの本格デザイン改修はユーザーのご希望どおり、機能実装後・総合テスト前の独立工程として残す。

## 5. この環境での検証

Node v24.24.0、npm v11.21.3。既存にインストール済みの依存を使い、主要版（Vite 8.4.4、TS 7.0.2、Capacitor 9.2.0、SQLite 9.0.0、CDK 2.279.0/CLI 2.1151.0、AWS SDK DynamoDB 3.1194.0）のlockfile一致を確認。新規依存は追加していない。ネットワークからの npm ci/audit 再実施はしていない。

- root npm run build: PASS
- infra npm run test:core: 24 PASS（登録/認可/同期/復元/内部取引・大会/移行/API client/SDKリクエスト形状、650ステージ＋50ACK fixture）
- infra npm test: 4 PASS（既存認証PoC）
- infra node scripts/sync-ranking-poc.cjs --local: 16 PASS（既存PoC）
- infra node scripts/monetization-poc.cjs --local: 21 PASS（既存PoC）
- infra npm run synth:dev -- --quiet -c devAccount=111111111111: PASS（架空ID、synthのみ）
- infra npm run check:dev: PASS（2表・2GSI・ルート・IAM・未公開機能・catalog）
- infra npm run synth -- --quiet / npm run check:template: PASS（旧認証PoCのテンプレートも再確認）
- 新規と既存のローカル試験合計65件。NodeのMemoryStore/模擬Cognitoは実サービス保証ではない。

最新catalogの登録済み実データはCLASSIC 60問、CHALLENGE 27問、合計87問。650問は検証用fixture/目標であり、制作済みではない。

## 6. ユーザーPCでの適用・検証

差分ZIPはリポジトリルートに展開する。展開前のgit statusがcleanで添付時点から必要なファイルに変更がないことを確認。未コミット編集を上書きしない。既存コードの差分をGitで確認する。展開フォルダを入れ子にしない。

    cd /c/work/game
    npm ci
    npm run build
    cd infra
    npm ci
    npm run test:core
    npm test
    node scripts/sync-ranking-poc.cjs --local
    node scripts/monetization-poc.cjs --local
    npm run synth:dev -- --quiet -c devAccount=111111111111
    npm run check:dev

上記はローカル作業だけ。AWSにデプロイしない。架空のaccount IDはsynth確認専用。CDKのfeature flags noticeはエラーではない。実AWSデプロイやIAM変更、Codemagic再ビルド、App Store設定をここでは実行しない。確認後に必要な差分だけコミットしてpushする。

## 7. 次の作業

1. 正式DEV環境の分離・権限・費用確認、アカウントIDを明示してSDK同梱/CDK assetsデプロイ設計を確定、実AWS登録・認証・同期のテスト（テストユーザーのみ）。
2. Apple連携・機種変更・削除後確認・Keychain Secure Enclave・SQLiteの実装と実機テスト。最終レビューR03–05/R09–11の未決の承認を取る。
3. ランキングの問題pack、S3署名URL、受付締切決定、操作証跡検証/正式結果/順位、バッチ凍結・回収・配布へ接続。
4. Apple真正StoreKit課金・通知・復元・返金・削除後の取引再利用防止、LUX交換の鍵証明と未公開解除、AdMob/UMP、正式資産の復旧証跡。
5. 問題制作、フロントのNEON × CHILL × COOLの全面磨き込み、正式通信の画面接続、総合・負荷・実機・復旧試験、署名/審査。

このパッチは本実装の最初の増分。正式全機能完成・セキュリティ監査・リリース準備完了ではない。
