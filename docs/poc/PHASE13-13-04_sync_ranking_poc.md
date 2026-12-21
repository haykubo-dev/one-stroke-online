# PHASE 13-13-04 同期・ランキング技術PoC

## 位置付け

確定済みアーキテクチャ・API・DB・端末同期・ランキング・セキュリティ設計を維持。
既存のゲーム、認証PoC、package.json、CDK認証スタック、IAM認証スタックは変更しない。
このPoCは本番API/本番状態の実装ではない。No.14/18/19/20と報酬処理の重要なデータ整合性・既存ゲームルール再利用・DynamoDBの成立性を検証する。
前工程のクラウド認証PoCはソフトウェア鍵で合格済み、iOS実機結合は別途。

## 04A ローカル（AWS通信なし）

Windows Git Bash / Node.js 24、既存 infra の依存関係を利用する。新規npmパッケージ、Docker、Java、Mac、Codemagic不要。
リポジトリのルートにZIPを展開し、以下を実施する。

```bash
cd /c/work/game/infra
node scripts/sync-ranking-poc.cjs --local
```

既存の TypeScript コンパイラで src/features/puzzle の実エンジン・ルールを infra/build にコンパイルする。
Node SQLite の実DBに outbox を保存し、再オープンを含めて検証。
サーバーの永続化は別のSQLiteのトランザクションモデルで代替する。DynamoDB実機・Capacitor SQLite実機の合格を意味しない。
終了時に一時ファイルを削除する。infra/build は既存 .gitignore 対象。

### ローカル検証の記録（作成者環境）

Node.js 24.24.0、16シナリオ成功。
現行カタログ CLASSIC 60、CHALLENGE 27 に合計1,000件の合成進捗を追加（合計1,087件）。
リクエストJSON 96,627 bytes、12ブロック、最大論理JSONブロック11,134 bytes（カタログ・フィールドに依存）。
1つの原子的同期、同一ベース版の並行書き込み、TTL削除を模した高水位、SQLite outboxの保存・旧ACK、正式資産注入拒否。
採点式 89.9/90.0/90.1秒の設計値 77,157/77,133/77,109、
既存PuzzleEngineで合法経路・不正経路・HINT上限・RETRY/UNDO・方向/順序/鍵/ワープを検証。
再エントリーの世代・参加者数、悪い自己ベストの不採用、同点キー1,000件の比較、GEM二重付与防止、跨テーブル原子性を確認（ローカルモデル）。

## 04B 実DynamoDB（04A成功後、別途開始）

AWS東京リージョンの検証専用テーブル2つだけを作る。
CloudFormation用JSON: infra/admin/oso-sync-ranking-poc.json
スタック名: oso-sync-ranking-poc
- oso-sync-ranking-poc-users (PK/SK、GSIなし)
- oso-sync-ranking-poc-rankings (PK/SK、RankingIndex/PlayerHistoryIndex)
- RankingIndexは設計書の複合 String 順位キー案、PlayerHistoryIndexは個人/開催日時。
- on-demand、TTL expiresAt、有界スループット設定、テスト終了時には削除。
- IAM managed policy oso-sync-ranking-poc-tester を既存 one-stroke-dev に一時アタッチ。
- 該当の2テーブルと2インデックスのみ。ユーザー/ロール新設、Admin権限付与、既存認証PoC設定変更なし。
- API Gateway / Lambda / Cognito / S3 / Scheduler / キー発行なし。公開URLなし。
- GSI projection はPoC専用の data/version。正式な最小投影は本番実装で評価する。

管理者の AWS Console で東京リージョンを選択し、既存テンプレートファイルをアップロード。
IAMリソース作成を確認して、既存の認証PoCとは独立した新規スタックとして作成する。
CREATE_COMPLETE 後に one-stroke-dev の既存 CLI login profile を使用:
```bash
cd /c/work/game/infra
AWS_PROFILE=oso-dev node scripts/sync-ranking-poc.cjs --run-disposable-cloud
```
固定テーブル名、東京、IAMユーザー、タグ、スキーマ、ACTIVE を確認。実ユーザー情報は使わない。
同一シナリオを実 DynamoDB TransactWriteItems / GetItem / Query で実行する。
GSI反映は最大約27秒の有界ポーリングで待機（PoC限定、本番の常時ポーリングではない）。
結果が成功でも失敗でも、スタック oso-sync-ranking-poc のみを管理コンソールから削除し DELETE_COMPLETE を確認。IAMポリシーもスタック管理で削除。既存 oso-auth-poc-access、他のAWS資産は削除しない。
オンデマンドのリクエスト課金および保存料は発生し得る。無料や厳密な費用上限は保証しない。
成功応答で返った消費容量を出力するが、失敗分やその他費用を含まないため請求額ではない。予算アラートは強制停止ではない。
クラウドモードは作成者環境で未実行。上様のAWS環境で実施後に結果を記録する。

## PoCでの実装上の限定・今後の確認

- 同期: status、無料アイテム、固定ステージ進捗に限定。正式報酬ACK、購入消費累計、全ローカル統計の同期は未実装。未対応入力は勝手に破棄せず拒否。
- 認可: 信頼済みサーバー認可コンテキストをfixtureとして投入。実JWT認可とのAPI結合は前工程の個別結果と別。
- TTLは明示削除fixtureで検証。実TTLバックグラウンドの経過待ちはしない。
- 全ての本番フィールド・値域・安定マニフェスト・正式報酬適用/ACK・復元・エラー共通DTOは未確定/別途実装。256 KiB受信ガード等はPoC暫定値であり本番制限ではない。
- ranking: 3/10問の採点関数、3問の実リプレイfixture。意味イベントの形式はPoC案。正規問題packはfixture。S3配布・実大会・実競技時計・App Attest・署名・ロード/締切時刻との厳密な照合は未検証。
- server時刻による受付前チェック、OPEN条件付き確定を検証するが、実壁時計の締切をまたぐトランザクション確定の保証/SETTLINGとの競合、未検証受理状態の処理は別PoC。
- GEMの確定順位は元ENTRYを強整合で読み、fixtureで順位を固定。正式バッチ全体、EXP/HINT発行、引継ぎ・退会との総合試験、実負荷性能は未検証。GSIは正式集計の根拠にしない。
- ローカルモデルはDynamoDBの完全なエミュレータではない。実DynamoDBのトランザクション・索引伝播・課金容量は04Bで確認。
- 256 KiB body、90 action、300 KiB AV JSON、3 MiB aggregate等は仮の保守的ガード。AWSの400 KB/item、100 action / 4 MBとは区別。値のサイズはJSON概算で本番計量とは別。
- 変更ファイルは全部新規。iOSビルド不要、既存認証の成果に影響しない。
- 参照: AWS DynamoDB TransactWriteItems API、Using IAM with DynamoDB transactions、DynamoDB on-demand capacity、CloudFormation DynamoDB Table/GSI/OnDemandThroughput 公式資料。

## AWS実環境検証結果

- CLOUD SYNC/RANKING POC PASS
- 16/16シナリオ合格
- 実DynamoDBでの検証成功
