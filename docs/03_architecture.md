# ONE STROKE ONLINE — アーキテクチャ基本設計書

| 管理項目 | 内容 |
|---|---|
| バージョン | 0.1 |
| 作成日 | 2026-12-15 |
| 対象 | iOS 初期リリース |
| 状態 | 基本方針合意・詳細設計前 |
| 根拠 | 本プロジェクトの設計協議。最新ソースとの突合は未実施 |

## 1. 設計原則

端末内でゲームを実行し、共有・永続化・検証が必要な処理だけクラウドに配置する。常時稼働する自前サーバーを持たず、低利用時の固定費と運用負荷を抑える。技術選定はアクセスパターンと負荷試験に基づく。

## 2. 決定事項（ADR）

| ID | 決定 | 理由 | 状態 |
|---|---|---|---|
| ADR-001 | CLASSIC・CHALLENGEの問題JSONをアプリ同梱 | 通信・配信機構の削減 | 合意 |
| ADR-002 | DAILY・RANKINGの問題は必要時に取得。S3を配信元候補とする | 大会ごとの更新・事前公開防止 | 方針合意 |
| ADR-003 | 問題生成・品質管理・採用は開発PCのPython/Puzzle Studio | 常時稼働不要 | 合意 |
| ADR-004 | 固定問題の追加はアプリ更新で対応 | 差分配信の複雑性回避 | 合意 |
| ADR-005 | プレイ中の描画・操作・音響は端末処理 | 通信遅延の影響を排除 | 方針合意 |
| ADR-006 | サーバーレスを第一候補とする | 固定費・運用負荷削減 | 提案 |
| ADR-007 | 経済データ・競技結果の正式管理はサーバー側 | 改ざん・二重付与対策 | 提案 |

## 3. 論理構成

```mermaid
flowchart TD
  PC[開発PC: Python / Puzzle Studio] -->|固定問題| BUILD[iOSビルド・署名]
  BUILD --> STORE[App Store]
  STORE --> APP[iOSアプリ: TS / Vite / Capacitor候補]
  PC -->|大会問題登録| S3[非公開S3]
  APP -->|認証・必要時通信| API[API Gateway HTTP API候補]
  AUTH[認証基盤: Cognito候補] --> API
  API --> L[Lambda候補]
  L --> DB[DB: DynamoDB / PostgreSQL比較]
  L --> S3
  S3 -->|認可済み問題取得| APP
  SCH[EventBridge Scheduler候補] --> L
```

| 領域 | 責務 |
|---|---|
| iOS | UI、操作、描画、音響、暫定クリア・スコア計算、固定問題、キャッシュ、設定 |
| API | 認証・認可、進捗検証、アイテム・EXP確定、大会参加、順位・報酬・購入検証 |
| DB | ユーザー、進捗、残高、参加、スコア、取引・報酬履歴 |
| S3 | 非公開大会問題。固定問題のサーバー検証用データの配置先は未決定 |
| 開発PC | 生成・採用・品質確認・登録・開発。公開後のサービス稼働には不要 |

## 4. 技術選定台帳

| 要素 | 候補・現状 | 状態 |
|---|---|---|
| ゲーム | TypeScript / Vite / HTML / CSS / Web Audio | 既存資産 |
| iOS化 | Capacitor、macOS/Xcodeビルド環境 | 実機検証・環境選定待ち |
| API | API Gateway HTTP API + Lambda / TypeScript | 第一候補 |
| DB | DynamoDB On-demand または PostgreSQL | 未決定 |
| 認証 | Cognito等、Keychainによる認証情報保持 | 未決定 |
| 問題配信 | 非公開S3、短期署名URLまたはAPI経由 | 取得方式未決定 |
| 大会集計 | EventBridge Scheduler + Lambda | 候補 |
| 運用 | IAM、CloudWatch、AWS Budgets、バックアップ | 詳細未決定 |
| IaC / CI | CDK / GitHub Actions | 候補 |
| 広告・課金 | AdMob候補 / StoreKit / サーバー検証 | 未決定 |
| 配布 | Apple Developer Program / TestFlight / App Store | 準備待ち |

初期非採用案：EC2常時稼働、ECS/EKS、NAT Gateway、Redis、WebSocket、CloudFront、マルチリージョン、マイクロサービス、クラウド問題生成、固定問題差分配信。負荷・要件に応じ再評価する。

## 5. 設定値台帳

| ID | 設定 | 値 | 状態 |
|---|---|---|---|
| CFG-001 | DAILY問題数 | 3問/難易度 | 合意 |
| CFG-002 | RANKING（月次）問題数 | 10問/難易度 | 合意 |
| CFG-003 | DAILY開催 | 毎日03:00〜翌日00:00 | 合意（TZ未確定） |
| CFG-004 | 月次開催 | 1日10:00〜翌月1日00:00 | 合意（TZ未確定） |
| CFG-005 | 大会タイムゾーン | Asia/Tokyo | 暫定 |
| CFG-006 | 大会難易度 | NORMAL / HARD / EXPERT / MASTER | 合意 |
| CFG-007 | GEM報酬対象 | 各大会・各難易度TOP3 | 合意（報酬量未定） |
| CFG-008 | 大会参加 | 1大会1有効難易度、変更時に旧記録破棄 | 合意 |
| CFG-009 | 再挑戦 | 無制限、同一コースの自己ベスト保持 | 合意 |
| CFG-010 | 大会問題取得 | 難易度単位一括取得、端末保存 | 提案 |
| CFG-011 | 描画 | 60fps、約16.7ms/フレーム | 暫定目標 |
| CFG-012 | 通常API p95 | 300ms以内 | 暫定目標 |
| CFG-013 | 順位取得 p95 | 500ms以内 | 暫定目標 |
| CFG-014 | 可用性 | 99.9% | 暫定目標 |
| CFG-015 | 常時稼働自前サーバー | 0台 | 設計目標 |
| CFG-016 | 固定問題の配信通信 | 0回/プレイ | 設計目標 |
| CFG-017 | 報酬・課金の二重反映 | 0件 | 整合性要件 |
| CFG-018 | DAU/MAU・ピーク負荷・月額予算 | 未定 | 要策定 |
| CFG-019 | AWSリージョン・環境分離・ログ保持期間 | 未定 | 要策定 |
| CFG-020 | キャッシュ保持期間・APIタイムアウト・再試行 | 未定 | 要策定 |

設定値は実装時に型付き設定・大会設定・IaCパラメータへ分類する。秘密情報は設計書やGitに記載しない。ゲームバランス値の全件台帳は最新ソースと突合して別途作成する。

## 6. 通信・データ整合性

固定問題は端末から読み込む。大会参加時にサーバー時刻・参加資格を確認し、開催中の問題のみ取得を許可する。競技開始時にプレイIDを発行し、結果送信時に問題バージョン、操作履歴、参加状態、時間等を検証する。描画中は原則通信しない。再送時の冪等性、複数端末競合、切断時の扱い、課金・報酬の原子的更新を詳細設計する。オフライン進捗の正式反映可否は未決定。

論理データ：PLAYER、PLAYER_STATUS、INVENTORY、STAGE_PROGRESS、PLAY_SESSION、TOURNAMENT、TOURNAMENT_PUZZLE、TOURNAMENT_ENTRY、RANKING_SCORE、REWARD_HISTORY、TRANSACTION。物理テーブル数は未決定。

## 7. 設計レビュー・リスク

| リスク | 対応・検証 |
|---|---|
| DynamoDBで正確な順位取得が高コストになる | PostgreSQLと比較し、上位・自分の順位・人数・難易度変更・締め処理を試作 |
| 自動解答・タイマー改ざん | サーバー検証、異常検知、App Attest候補。操作履歴だけでは人間操作を証明できない |
| WebView性能・音響・広告復帰 | Capacitor実機PoCを早期実施 |
| オフライン・複数端末・再送 | 正式データの管理元、冪等キー、競合解決を設計 |
| 大会問題の事前漏洩 | S3非公開、開催時刻・権限チェック、短期取得許可 |
| 大会締め処理の失敗 | 再実行可能な集計、確定状態、二重配布防止 |
| 旧アプリとの互換性 | 問題ID・バージョン・API互換性を管理 |
| コスト急増 | リクエスト制限、監視、予算通知。Budgetsは支出の強制上限ではない |

## 8. PHASE 13 設計タスク

- [x] 01 全体方針
- [x] 02 問題配置・配信方針
- [ ] 03 責務分担の確定
- [ ] 04 非機能要件・想定負荷
- [ ] 05 AWSサービス選定
- [ ] 06 認証・アカウント
- [ ] 07 DB選定・データモデル
- [ ] 08 API
- [ ] 09 端末保存・同期
- [ ] 10 大会・ランキング
- [ ] 11 セキュリティ・不正対策
- [ ] 12 広告・課金
- [ ] 13 iOS化方式・実機PoC
- [ ] 14 コスト試算
- [ ] 15 監視・バックアップ・CI/CD
- [ ] 16 最終レビュー

## 9. 参考資料・改訂管理

公式資料（参照先。今回の最新版照合・料金確認は未実施）：
- https://capacitorjs.com/docs
- https://developer.apple.com/documentation/foundation/bundle
- https://docs.aws.amazon.com/lambda/
- https://docs.aws.amazon.com/amazondynamodb/
- https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html
- https://docs.aws.amazon.com/scheduler/

| 版 | 日付 | 変更 |
|---|---|---|
| 0.1 | 2026-12-15 | 設計協議の初回文書化。合意・候補・暫定目標・未決定を区別 |

本書は基本設計の初版であり、実装済み構成の証明、性能保証、正式な料金見積もりではない。
