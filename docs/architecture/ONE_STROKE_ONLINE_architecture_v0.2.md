# ONE STROKE ONLINE — アーキテクチャ・認証基本設計書

| 管理項目 | 内容 |
|---|---|
| 版 | v0.2 |
| 作成・改訂日 | 2026-12-18 (JST) |
| 対象 | iOS v1 初期リリース・PHASE 13-01〜13-06 |
| 状態 | 基本設計確定（認証シーケンスを含む）。実装・PoC・詳細設計は別工程 |
| 目的 | 低コスト、快適なローカルプレイ、必要最小限のオンライン機能、データ保護 |
| 旧版 | ONE_STROKE_ONLINE_architecture_v0.1.md / architecture_decisions_phase13_03.md |
| 推奨配置先 | docs/architecture/ONE_STROKE_ONLINE_architecture_v0.2.md |

## 0. 文書の位置付け

本書は、2026-12-18までの設計協議を統合した基本設計ベースラインである。PHASE 13-01〜06の採用方針、運用規模、設定値、認証・アカウントの動作を確定し、認証シーケンスの実装設計に必要な条件を定義する。決定記録（PHASE 13-03）および v0.1 に矛盾がある場合は本書を優先する。旧版は履歴として保存する（v0.1の旧ADR番号は再利用せず、下記はPHASE 13-03のIDを継承する）。ゲーム仕様の旧ドラフトは、後の協議で変更された項目については本書の記載を優先する。

- **確定**：設計協議で合意した仕様・方針、または今回の確定依頼に基づき決定した認証の基本動作。
- **目標**：計測・負荷試験・実機試験で達成を判定する数値。保証値ではない。
- **暫定**：現行・従前設計の値を引き継ぐが後工程で再確認する事項。
- **要PoC**：採用方針は確定、サービス仕様・セキュリティ・実装の成立性を検証する項目。未検証の技術方式を実装済みと扱わない。
- **未決定**：PHASE 13-07以降で確定する事項。勝手に固定しない。

本書はソース確認やAWSリソース作成を伴わない。GitHubへのコミット・pushは未実施。

---

## 1. 設計原則（PHASE 13-01）【確定】

**Local First × Minimal Backend** を採用する。ゲームとしての快適さをサーバーの応答速度に依存させず、オンライン競争やアカウント復元、課金関連に限ってクラウドを利用する。100 MAUでスモールスタートし、1000 MAUまでの成長を設計目標とする。

1. CLASSIC・CHALLENGEはアプリだけで完結。ゲーム画面の操作、描画、音、判定、進行、ローカル保存にサーバー応答を待たない。
2. サーバーは認証・アカウント管理、進捗バックアップ、ランキング・大会報酬、GEM・購入・必要な広告検証を担当する。
3. 通常プレイ中のAPI通信は原則0回。毎ステージ開始・クリア・毎操作・毎EXP付与のAPIは設けない。
4. ローカルに保存した結果を即時に画面へ反映する。同期は変更分の一括処理とし、変更がなければ送らない。ランキング結果や重要資産の正式確定はサーバーを用いる。
5. 常時稼働する自前サーバー0台。従量課金サービスを基本とし、初期の未使用機能や高固定費サービスは導入しない。
6. プレイヤーのパスワード、メールアドレス等の不要な個人情報を運営側に集めない。

### 1.1 ゲームモード

| ホーム表示 | 内容 | 通信 |
|---|---|---|
| CLASSIC | 固定ステージ攻略 | 問題取得・プレイはローカル |
| CHALLENGE | 固定チャレンジ攻略 | 問題取得・プレイはローカル |
| RANKING | 内部にDAILY・月次RANKINGの2大会 | 大会情報・参加・問題取得・記録確定・順位・報酬のみ |

季節・シーズンは将来の運用概念として持ち得るが、初期UIでは不要な表示を隠す。ベースのゲームデザイン・既存UI/SE・BGMは今回のインフラ設計で変更しない。

## 2. 問題配置・運用（PHASE 13-02）【確定】

| 問題種別 | 生成・登録 | 配布元 | 取得・更新 |
|---|---|---|---|
| CLASSIC / CHALLENGE | 開発PC上のPython/Puzzle Studioで生成・品質審査・採用 | iOSアプリ同梱JSON | 端末内で読み込む。問題追加時はアプリアップデート |
| DAILY / 月次RANKING | 開発PC上で生成・審査し、将来分を事前登録可能 | 非公開S3 | 開催・参加条件をサーバーで確認し必要な問題セットを取得、端末にキャッシュ |

開発PCを稼働し続ける必要はない。大会開始・集計・報酬配布はEventBridge Scheduler + Lambdaで自動処理する。将来分が不足した場合に備え、供給不足を監視し、未登録問題を即席生成して公開する設計にはしない。固定問題をS3から毎回取得しない。大会問題は開催前に公開しない。S3はBlock Public Access、アクセスはIAM最小権限。大会の配信方式（短期署名URL/API経由）、問題バージョンとハッシュ、取得期限、検証用問題データの管理はPHASE 13-10で詳細化。

## 3. 責務分担（PHASE 13-03）【確定】

### 3.1 論理アーキテクチャ

```mermaid
flowchart LR
  PC[開発PC: Python / Puzzle Studio] -->|固定問題・アプリソース| BUILD[macOS / Xcode ビルド]
  BUILD --> STORE[App Store / TestFlight]
  STORE --> APP[iOS端末: TS / Vite / Capacitor候補]
  PC -->|大会問題のみ登録| S3[Private S3]
  APP --- LOCAL[ローカル問題・進捗・未同期差分]
  APP --- KEY[Native Keychain / Secure Enclave]
  APP -->|認証時のみ| COG[Cognito User Pool]
  APP -->|必要なAPIのみ| API[API Gateway HTTP API]
  APP -->|ユーザー任意の連携・復元| APPLE[Sign in with Apple]
  COG -->|カスタム認証| L[Lambda / TypeScript]
  API --> L
  L --> DB[DynamoDB]
  L --> S3
  L -->|検証・失効| APPLE
  S3 -.->|認可済み大会問題| APP
  SCHED[EventBridge Scheduler] --> L
  L --> OBS[CloudWatch / 運用監視]
```

### 3.2 データ管理元

| データ・処理 | 端末 | サーバー | 正式な扱い |
|---|---|---|---|
| 描画・入力・BGM/SE・進捗バー | 即時処理 | なし | 端末 |
| CLASSIC / CHALLENGE問題・クリア条件 | 同梱・判定 | 原則API不要 | 同梱版 |
| ステージ解放・星・クリア履歴 | 即時保存 | 差分バックアップ | ローカル先行 |
| EXP・ランク・ランクアップ演出 | 即時計算・更新 | 差分バックアップ | ローカル先行。ただし公式報酬由来の値を二重加算しない |
| 自然回復スタミナ・無料アイテム | 即時計算・利用 | 差分バックアップ | ローカル先行。不正許容範囲をPHASE 13-09で決定 |
| プロフィール（名前・アイコン） | 表示・キャッシュ | アカウント紐付け・ランキング参照 | 同期後のサーバー値 |
| 認証・Apple連携・有効端末 | 認証情報を安全に保存 | 本人性・世代・連携の正式管理 | サーバー |
| 大会参加、順位、正式スコア、報酬 | 進捗・暫定スコア表示 | 検証・確定・配布 | サーバー |
| GEM（購入・大会報酬等） | 残高表示・キャッシュ | 台帳・残高・冪等付与 | サーバー |
| 購入資産・広告報酬 | SDK、結果表示 | 購入検証・必要な広告報酬検証 | 重要資産はサーバー |
| 個別設定（音量・BGM/SE・言語等） | 端末内優先 | 復元対象に含めるか未決定 | 端末優先 |

無料資産由来の進行と、課金・GEM・公式大会報酬由来の資産を混同しない。無料資産もランキング公平性に影響する場合はサーバー側検証の対象を設計する。クラウドバックアップはゲーム内判定のサーバー側再実行を意味しない。

### 3.3 通信契機

| タイミング | 動作 |
|---|---|
| 初回登録 | オンライン認証登録。ローカル保存と登録途中の再開を可能にする |
| 既存プレイヤー起動・HOME | 保存済み端末データで先に表示。プレイ外で必要な認証・差分同期 |
| CLASSIC / CHALLENGEの進行・クリア | ローカルのみ。APIは不要 |
| HOME復帰・バックグラウンド移行 | 変更があれば機会的にまとめて同期（OSの実行制約上、完了保証なし） |
| 設定からの手動同期・機種変更前 | 変更分を送信し、確定済み同期日時を表示 |
| 大会画面・エントリー・開始・結果確定 | 必要情報に限定して通信。対戦中の定期ポーリングなし |
| 購入・広告報酬・連携・解除・退会 | 処理に必要なタイミングで通信 |

未同期差分は永続キューとして保持し、失敗で消さない。成功ACKを受けた操作のみ確定扱いにし、通信再送には操作IDで冪等性を確保する。更新競合、世代切替、保存フォーマット、同期対象・周期・頻度は詳細設計（PHASE 13-09）。

## 4. 非機能要件（PHASE 13-04）

### 4.1 規模と費用目標

| 指標 | 初期運用 | 設計目標 | 状態 |
|---|---:|---:|---|
| MAU | 100人 | 1,000人 | 確定 |
| DAU（MAUの約30%） | 30人 | 300人 | 暫定負荷モデル |
| 同時プレイ（DAUの約10%） | 3人 | 30人 | 暫定負荷モデル |
| 1人1日プレイ数 | 10回 | 10回 | 暫定負荷モデル |
| 自前常時稼働サーバー | 0台 | 0台 | 確定方針 |
| AWS月額目標 | 300円以内 | 1,000円以内 | 目標（税・為替・利用条件等で変動） |

開発・テストAWS月額目標：100円以内。過去協議の松竹梅試算は30/100/300 MAUを約5/15/80円（月、想定リクエスト2,160/14,400/97,200、150円/USDの概算）としたが、当時の試算条件を保存する目的であり、最新料金・総額・固定費・ログ・ストレージ・認証・Apple鍵保管などを全て網羅した保証ではない。Apple Developer Program、GitHub、有料広告SDK等は別途精査。PHASE 13-14で実測リクエストと正式料金を再計算する。AWS Budgetsは通知であって強制的な支出上限ではない。

### 4.2 性能目標（実機・負荷試験で判定）

| 項目 | 目標 |
|---|---|
| 通常プレイ | 60fpsを目標（1フレーム約16.67ms）、対応機種では120fps（約8.33ms）を努力目標 |
| タッチ～描画反映 | 50ms以内を目標 |
| 固定問題読み込み | 300ms以内を目標 |
| 画面遷移 | 300ms以内を目標 |
| 起動から操作可能 | 3秒以内を目標。既存アカウントの起動はオンライン応答を必須としない |
| 通常API | p95 300ms以内を目標 |
| ランキングAPI | p95 500ms以内を目標 |
| オンライン可用性 | 99.9%を目標（SLA保証ではない） |

負荷試験はウォーム/コールドスタート、実端末と実回線条件を区別し、ランキング締切直前の集中も評価する。描画・SE・進捗バーは通信から切り離す。プレイ中に同期処理でメインスレッドを塞がない。120fpsはOS、WebView、端末の画面リフレッシュレートに依存し、ネイティブ化PoCで評価。

### 4.3 互換性・UX

- iPhone小型・標準・大型サイズへの対応。Safe Area、ノッチ/Dynamic Island、ホームインジケーターを考慮。
- PLAY/CLEARはスクロールなし、HOMEは原則スクロールなし。ステージ一覧等の必要画面は許容。
- 日本語/英語切替。エラーや復元・削除なども同じ言語設定に従う。
- 最低対応iOS、iPad/横向きの扱い、実機対象一覧は未決定。PHASE 13-13で確定。
- 障害・圏外でもローカルゲーム継続。オンライン機能にのみ適切な再試行/状態表示。

## 5. AWSサービス・リポジトリ構成（PHASE 13-05）【採用確定】

| レイヤー | 採用・候補 | 責務 |
|---|---|---|
| アプリ | 現行TypeScript / Vite、ネイティブ化Capacitor候補 | ゲーム、端末保存、ネイティブ連携 |
| 認証 | Amazon Cognito User Pool | ゲストカスタム認証、JWT発行・失効 |
| API | Amazon API Gateway HTTP API | JWT検証、ルーティング、スロットリング |
| 実行 | AWS Lambda（Node.js / TypeScript） | 認証トリガー、API、バッチ。常時稼働なし |
| DB | DynamoDB | ユーザー、認証対応、バックアップ、競技、取引。課金モード・物理設計は次工程（On-demand第一候補） |
| ストレージ | S3 Standard（非公開） | 大会用問題管理・配布 |
| スケジュール | EventBridge Scheduler | 大会開催・締切・集計・配布 |
| ログ・監視 | CloudWatch最小構成 | 障害・運用監視。ログに秘密やPIIを出さない |
| コスト | AWS Budgets | 予算通知 |
| 権限 | IAM最小権限 | 用途別権限、秘密への限定アクセス |
| IaC | AWS CDK v2 / TypeScript | インフラコード化・環境再現 |
| VCS / CI/CD | GitHub main / develop、必要時feature、GitHub Actionsは後続 | 設計・コード管理・検証 |
| リージョン | ap-northeast-1（東京） | 初期単一リージョン |

HTTP API採用理由：初期アプリに必要な認証、経路、制限に絞り、REST API固有の追加機能を前提にしない。API Gatewayは入口のJWT検証・ルート/ステージ単位制限、Lambdaはアクセス権限・入力検証・業務ロジック・冪等性・必要な利用者単位制限を担当。アプリにAPIキー/共有シークレットを埋め込まない。AWS WAF、APIキャッシュ、利用プラン等は初期採用しない（将来の要件・悪用に応じ再評価）。

当初非採用：EC2常時稼働、ECS/EKS、NAT Gateway、Redis、WebSocket、CloudFront、マルチリージョン、マイクロサービス、クラウド問題ジェネレータ、固定問題差分配信。Apple署名鍵・トークン等の秘密管理には用途を満たす管理機構（例 KMS暗号化/Secrets Manager）を必要最小限追加し、料金・権限を設計する。機密情報を通常の環境変数値やCDKコンテキスト・平文DB・Gitへ直接保存しない。

### 5.1 リポジトリ（予定）

```text
src/          現行ゲームアプリ
public/       アプリ同梱固定問題・素材
studio/       Puzzle Studio（開発PC運用）
generator/    問題生成・品質管理（開発PC運用）
backend/      Lambda / API / 認証・大会処理（新設予定）
infra/        CDK / 環境別設定（新設予定）
docs/         設計・設定台帳・ADR・運用手順
```

既存構成に合わせ変更可。dev/prodを分離できる設計とし、本番とテストの認証・DB・S3・Apple設定の混用を防ぐ。環境名・アカウント分離方法、CI/CD、ログ保持・バックアップはPHASE 13-15。

---

## 6. 認証・アカウント基本設計（PHASE 13-06）【確定】

### 6.1 基本仕様（13-06-01）

- 初回は **ゲスト開始＋任意のApple連携**。ゲスト登録はゲーム内プレイヤー名と動物アイコンを選択するだけ。
- ゲストも認証済みアカウントとして、CLASSIC、CHALLENGE、DAILY、月次RANKING、課金等に機能制限なし。ゲスト＝匿名で認証がない状態ではない。
- Apple連携はいつでも任意。起動ごとにユーザー操作を要求せず、初回登録でパスワードやAppleサインインを強要しない。
- ゲーム内のユーザー名長さ・重複許容・禁止文字・変更制限は後続のユーザー仕様として未決定。
- プレイヤー名・アイコン・必要な識別子・ゲームデータ以上の情報を原則取得しない。Appleのメール・氏名スコープを要求しない方針。Appleの応答に含まれる不要な属性は保存しない。パスワード、電話番号、住所、生年月日、位置情報、カード番号をゲーム運営側で収集しない。
- 課金の支払情報はAppleの処理に委ねる。購入識別子等の検証・法令上必要な記録は最小限保持する。

### 6.2 ID管理（13-06-02）

| ID | 発行元 | 用途 | 備考 |
|---|---|---|---|
| playerId | アプリで安全な乱数を用いて候補生成、サーバーが予約・確定 | ゲーム内の不変プレイヤー識別子 | Nano ID 12文字、64文字集合A-Z/a-z/0-9/_/-、公開可能だが認証情報ではない |
| Cognito sub | Cognito | 認証主体 | playerIdとサーバー側対応付け。クライアント指定値は信用しない |
| Apple issuer + sub | Apple | Apple連携アカウントの同一性 | トークンを検証した値のみ使用。メールや表示名で同一判定しない |
| installationId | アプリ | インストール・端末管理の識別補助 | 非秘密。これだけで認証/端末証明にしない |
| deviceKeyId | サーバー | 有効な公開鍵の識別 | 秘密鍵そのものではない |
| deviceGeneration | サーバー | 有効端末・旧認証の失効判定 | 機種変更時に原子的に進める。端末から任意に指定した世代は信用しない |
| operationId | クライアント等 | 副作用を伴う処理の重複防止 | 処理主体・種類・リクエスト指紋と関連付け |

playerIdは登録時にDynamoDBの条件付き書き込み等で重複を防ぎ、未確定の衝突時のみ再生成。登録済みIDは端末変更・連携/解除でも変更しない。退会しても同じIDを意図的に再割り当てしない方針（全IDの永久保存は行わない）。新規作成の衝突判定はアクティブなIDに対して行う。Nano ID 12は72ビット相当の空間だが衝突確率はゼロではない。

### 6.3 ゲスト認証（13-06-03）

**Cognito User Pool × 端末固有の非対称鍵**を採用。Cognito Identity Poolは不要。

- iOSネイティブ側でP-256鍵ペアを作成（Secure Enclave対応端末優先）。秘密鍵をアプリJS、サーバー、バックアップへ出さない。公開鍵だけ登録する。鍵の参照・トークンはKeychainの端末限定保護属性を利用する方針。
- Cognito CUSTOM_AUTHでDefine/Create/Verify Auth Challengeの3トリガーを活用。サーバー生成の短寿命・一回限りのチャレンジに対し端末署名を検証。標準の暗号ライブラリ/APIを利用し、自作暗号を実装しない。
- 認証成功後、CognitoがJWT等を発行。Cognitoの認証主体をサーバーでplayerIdに対応させる。
- ゲーム利用者にはパスワードを設けない。Cognito内部ユーザー作成に別途ランダムな認証情報が必要となる場合は、運営DBへ保存しない・利用者入力なし・他のパスワード認証フローを有効化しない条件下でPoCする。自己登録を制限したバックエンド主導の初回登録を基本とする。
- 鍵紛失時、Apple連携なしでは原則として機種変更による復元不可。同一端末再インストール時に旧鍵が残ることは保証しない。
- 初回登録の公開APIは無制限のユーザー作成を許可する設計にしない。書き込みレート、チャレンジ期限、入力、重複・再試行を制御する。App Attest等の導入有無はPHASE 13-11で決定。鍵の所有証明のみで正規端末を保証するものではない。

### 6.4 トークン管理（13-06-04）

| 項目 | 値・方針 | 状態 |
|---|---|---|
| Access token | 60分 | 確定 |
| ID token | 60分 | 確定 |
| Refresh token | 初回発行から30日 | 確定 |
| Access / ID token保存 | メモリ優先 | 確定 |
| Refresh token保存 | iOS Keychain（端末限定） | 確定 |
| 秘密鍵 | Secure Enclave優先、ネイティブKeychain | 確定方針・実機PoC |
| playerId | ローカル保存（非秘密） | 確定 |
| Refresh token rotation | 有効化を基本とする | 今回設計追加・PoC |

APIへ送るのはAccess token。ID tokenを認可に使わない。API Gatewayのissuer/client ID等の検証に加え、Lambda側で `token_use=access`、対象ユーザー、有効端末、操作の権限を確認する。CUSTOM_AUTHで発行されるscopeとHTTP APIの設定をPoCし、想定外のID tokenを拒否する。

Access tokenの期限切れはゲーム終了を意味しない。次にオンライン機能が必要な時だけ更新。並列APIのrefreshはsingle-flight（1つの更新を共有）。ローテーション利用時は新しいRefresh tokenをKeychainに安全に置き換え、更新失敗時には鍵による再認証へ移れるようにする。SDK/APIはローテーション対応の `GetTokensFromRefreshToken` 等を選択（`REFRESH_TOKEN_AUTH` との互換性を確認）。期限・失効を適切に分類し、失効済み端末を自動復帰させない。トークン、チャレンジの回答、署名用秘密鍵、Apple認証情報をlocalStorage・通常ログ・Gitに保存しない。

### 6.5 Apple連携・解除（13-06-05）

| 項目 | 確定仕様 |
|---|---|
| 導線 | SETTINGSから任意で連携・解除、確認ダイアログ、操作結果表示 |
| 連携形態 | ゲームアカウントとAppleアカウントは原則1:1 |
| 連携後 | playerId・進捗・EXP・アイテム・GEM等を維持。ゲスト鍵も維持 |
| 連携報酬 | 初回成功時 スタミナ +5（自然回復上限を越えて付与可能） |
| 報酬制御 | 1ゲームアカウントにつき1回、解除・再連携で再付与なし |
| 重複 | 他のplayerIdに連携済みAppleは自動紐付け・統合・上書きせず案内 |
| 解除 | 本人確認後容易に解除、従来のゲームデータを維持、以降Apple復元不可 |
| Apple認証情報 | Appleの署名・issuer・audience・expiry・nonce等をサーバー検証。サーバー側交換で得た必要な失効用トークンを暗号化しアクセス制限 |

安全性と復元の観点からApple連携・機種変更前に未同期差分の同期処理を行い、同期結果を示す。Apple連携にユーザーの連絡先を必要としない。Apple側で連携を解除された場合の通知・状態検出と対応はPoCおよび詳細設計。サーバーのアカウントリンク方式は、ネイティブのSign in with Appleで得たトークンをAPIで検証してplayerIdに関連付け、ログイン用のCognito認証主体を維持する方式を第一候補とする。Cognito組み込みフェデレーションへのトークン直接投入を前提にしない。Apple認証の失効/解除時にも有効端末鍵を保持してゲスト認証に戻れることを検証する。

### 6.6 データ復元（13-06-06）

機種変更はApple連携済みの場合だけ可能。初回登録画面の「データ引き継ぎ」等の既存データ導線から、新端末でSign in with Appleを実施。正式に同期済みのプロフィール、ステージ進捗・EXP・ランク・無料資産のバックアップ、サーバー管理資産、記録を復元する。個別音量・言語等の設定は端末優先とし、復元対象への追加はPHASE 13-09で決定。未同期データの復元は保証しない。

同一端末の再インストール時、元の鍵とアカウント照合情報が有効ならゲスト再認証の可能性があるが保証しない。鍵消失・端末喪失の場合はApple連携なしでは復元できないことを案内する。ゲームのデータ引き継ぎとStoreKitの購入復元は別の機能とする。

### 6.7 複数端末（13-06-07）

- 同時有効端末は1プレイヤー1台。普段の端末切り替え機能は設けず、「機種変更」として扱う。
- Apple連携および新鮮なApple本人認証を必須とする。機種変更に回数制限・クールダウン・料金は設けない。ただし異常な連続要求・自動化に対する安全なレート制御は別目的で許容する。
- 新端末では新しい鍵を作成。旧端末の秘密鍵を複製・転送しない。新端末への切替は世代チェックと原子的更新により競合を防ぐ。同一playerIdを維持。
- 切替完了後、旧端末でのオンライン更新・大会参加・差分同期はサーバーで拒否する。旧Refresh tokenの失効を実施。署名だけが有効な既発行JWTでも権限が通らない方式を必須とする。
- 旧端末が完全にオフラインの間はリモート停止できない。旧端末のローカルデータを直ちに遠隔消去しない。次回通信で端末失効を検出したら引き継ぎ済み案内へ遷移し、旧進捗を現ユーザーに上書きしない。定期ハートビートは設けない。

### 6.8 アカウント削除（13-06-08）

ゲスト・Apple連携済みにかかわらず、アプリ内SETTINGSから容易に削除できる。削除前に確認し、本人確認を実施。サーバー上のアカウント、プロフィール、保存進捗、認証主体、鍵対応、Apple連携、ランキングの本人記録・個人を識別できるデータを削除する。Apple連携済みは失効用トークンでApple側トークンも失効する。個人に再関連付けできる匿名化は削除の代替にしない。削除後のゲームデータ復元は不可。法令等により必要な最小限の取引記録、アクセス制限下の既存バックアップの消去周期等は例外としてPHASE 13-15/法務確認で明確化し、通常利用・再リンクに使わない。

削除要求の受理時点からオンライン更新を停止する。複数システムにまたがる削除は冪等なワークフローとし、途中失敗の再実行を可能にする。削除完了までの作業情報は最小限かつ期限管理し、完了後に不要な識別情報を残さない。端末データはサーバー削除の成功を確認してから消し、途中の通信断では自己判断で新規登録へ戻らない。既に失効したセッションからの完了確認については、本人確認済み削除要求に紐付く短期・用途限定の完了確認方式をPoCする。Apple側失効失敗時も再試行と運用アラートを設け、ユーザーデータの削除を際限なく留保しない。削除についてはAppleのリリース時点の最新審査要件を確認する。

### 6.9 オフライン認証・プレイ（13-06-09）

| 状況 | CLASSIC / CHALLENGE | RANKING/オンライン処理 |
|---|---|---|
| 既存ゲスト・Apple連携済み、通信なし | 保存済みデータで通常プレイ、解放・EXP・ランクアップ・自然回復・無料HINT/UNDO等対応 | 新規参加・取引・連携/解除・削除不可、通信案内 |
| Access/Refresh期限切れ、ネットワーク障害 | そのままプレイ継続 | 必要時に更新・鍵再認証 |
| 開催中の競技が途中で通信断 | 影響なし | 取得済みの問題でプレイ継続、結果を未送信キューへ。締切後の受理は保証せずPHASE 13-10で確定 |
| 保存なし・初回未登録 | 初回設定途中のデータは保持 | 正式登録には通信が必要。初回完全オフライン起動での仮プレイ許可は未決定 |
| 端末失効・アカウント削除が確認済み | 旧アカウントとして利用不可。誤って既存データを消去せず明示的な状態遷移 | 全て拒否、必要に応じ正規復元・新規登録導線 |

起動時にオンライン認証・同期の成功をHOME表示の前提としない。回線復帰時は有効な認証および端末世代を確認してから未同期差分を処理する。通常のタイムアウト・一時ネットワーク障害と認証失効を区別する。タイムアウト5秒、再試行は最大3回（初回を含め最大4回）、1/2/4秒＋jitterを基本とする。一時的な通信障害・429/5xx等にのみ適用し、Retry-Afterがある場合は尊重する。恒久的な400/403、明示的な端末失効等は機械的に再試行しない。APIの性質に応じ省略/調整し、プレイ中には再試行を起動しない。二重加算や二重登録防止のため副作用のある再試行は同じoperationIdを利用する。

---

## 7. 認証シーケンス設計（13-06-10）【基本動作確定・技術成立性PoC】

### 7.1 登場する構成要素・状態

| 記号 | 役割 |
|---|---|
| APP | iOS UI、ローカル進捗・未同期キュー |
| KEY | ネイティブ鍵保管・署名・Keychain |
| COG | Cognito User Pool、認証トリガー |
| API | HTTP API + Lambda（バックエンド） |
| DB | DynamoDB（正式なアカウント状態・公開鍵・Apple対応・世代・操作台帳） |
| AP | Sign in with Apple |

アカウント状態（論理）：`REGISTERING` → `ACTIVE` → `DELETING` → 物理削除。Apple連携状態は独立して `UNLINKED` / `LINKED` とする（処理中状態は再実行のため許容）。端末状態：`ACTIVE` / `REVOKED`。クライアント状態：未登録、登録中、ローカル利用可/オンライン未認証、オンライン認証済み、引き継ぎ済み（失効確認）、削除処理中。ネットワーク不通や期限切れをアカウント削除扱いにしない。

### 7.2 全保護APIに共通する認可ゲート（旧端末対策）

単なるJWTの署名・期限チェックだけでは、Cognitoで失効した既発行JWTを独立した検証器が受け入れる場合がある。したがって、API Gatewayに加えてLambdaが、信頼できる認証主体とサーバーで管理した有効端末/認証セッションの対応を認可する。以下は確定する**安全性の要件**であり、具体的なCognitoトークンとの紐付け方式は実機・クラウドPoCで成立を確認する。

1. 発行者・クライアント・期限をAPI Gatewayで検証。LambdaでAccess tokenであることをチェックする。
2. トークンの信頼できる `sub` からplayerIdを解決。アカウントが `ACTIVE` か確認する。
3. 認証で実際に証明された鍵と、その時点のサーバー側端末世代をセッションに結び付ける。有効端末の変更後に古いJWT/Refresh token/セッションで更新・参照できないことを確認する。
4. 通常のAPIでは現在有効な端末世代とセッション世代が一致することを確認。単にクライアントが送信したinstallationId・deviceGenerationを照合して合格にはしない。
5. 副作用がある書き込みは、実際の更新時も世代/アカウント状態を条件チェックする（認可後に機種変更・削除される競合を防ぐ）。所有権、入力、冪等性、必要なレート制御も実施。

**初期実装方式（要PoC）**：Cognitoのカスタム認証に成功した後、現在の公開鍵で署名した短寿命のサーバーチャレンジを用い、受領したAccess tokenと端末世代を検証済みサーバーセッションへ結び付ける。Cognitoの署名済みトークン識別子（例 `origin_jti`）で認証系統と世代を関連付け、refresh前後の意味・一貫性が実証できる場合に利用する。クライアント申告メタデータから世代を無条件設定しない。初回セッション登録・必要時の更新は、本来の起動/オンライン処理の中で実行し、プレイ中に通信を追加しない。正当な鍵無しに新旧トークンを現行世代へ再関連付けできてはならない。

PoCでトークン系統の識別が成立しない場合は、署名済みトークン識別子/サーバー発行セッションを検証済み鍵に結び付け、必要なAPIリクエストに現在の鍵によるリクエスト署名（トークン・操作内容・一回性を含む）を添える等の方式に変更する。あるいは端末世代別に認証主体を分離する方式を比較する。これらはCognito標準のトークン失効だけで代用しないことが条件。標準の暗号・シリアライズ規約を用い、追加Lambdaトリガー・Cognito料金プラン・DB読み取りコストを含めて選定する。端末がオフラインの間はこのゲートを呼ばず、旧端末を遠隔で即停止することはできない。

```mermaid
sequenceDiagram
  participant A as APP
  participant G as HTTP API
  participant L as Lambda
  participant D as DB
  A->>G: Access token + request + session proof
  G->>G: JWT issuer/client/exp検証
  G->>L: 信頼済み認証コンテキスト
  L->>D: subからplayerId / ACTIVE / 現在世代確認
  alt 有効な認証・端末・権限
    L->>D: 必要時に条件付き更新・冪等性確認
    L-->>A: 成功 / 現在の正式結果
  else 旧端末・停止・削除 / 不正
    L-->>A: 明示的なエラー（変更なし）
  end
```

### 7.3 SQ-01 初回ゲスト登録

**前提**：正式アカウント未登録。端末に新規登録途中データがある場合は再利用し、同じ登録を安全に再開する。

```mermaid
sequenceDiagram
  actor U as User
  participant A as APP
  participant K as KEY
  participant S as API
  participant D as DB
  participant C as COG
  U->>A: 名前・動物アイコン選択 / JOIN
  A->>K: 端末鍵生成（秘密鍵はネイティブ内）
  A->>A: Nano ID候補・登録操作IDを一時保存
  A->>S: 登録開始（公開鍵・ID候補・登録情報）
  S-->>A: 期限付き一回性チャレンジ
  A->>K: 登録文脈を含めて署名
  A->>S: 登録確定要求（署名・操作ID）
  S->>S: 署名・期限・入力・レート検証
  S->>D: ID/登録操作を条件付き予約（REGISTERING）
  S->>C: ユーザー作成（重複防止）
  S->>D: sub/公開鍵/世代1登録（ACTIVE）
  S-->>A: 登録済みplayerIdと認証開始情報
  A->>C: CUSTOM_AUTH（SQ-03）
  C-->>A: 認証トークン
  A->>S: 有効端末セッション確立 / 初期化結果確認
  A->>A: ローカル保存確定、HOME表示
```

- 登録開始は公開APIとなるため不正作成対策を設ける。チャレンジは登録操作ID、候補ID、公開鍵、目的、期限に結び付け、成功後に再使用させない。
- 初期ユーザー情報を検証してから登録する。CognitoとDynamoDBは共通トランザクションではないため中間状態からの再実行・孤立レコード処理を設計する。既登録のplayerIdに新しい公開鍵を登録する操作を公開登録では許可しない。
- playerId衝突は未登録時のみ候補再生成。同一登録操作の再送は新規アカウントを重複作成しない。アカウントの正式作成前にオンライン参加・課金関連を実施しない。
- 初回ネットワーク断：登録入力・鍵・登録操作IDを保持、復帰後に再開。失敗してもパスワード入力を求めない。

### 7.4 SQ-02 既存ユーザー起動、オフライン、同期復帰

```mermaid
sequenceDiagram
  actor U as User
  participant A as APP
  participant K as KEY
  participant C as COG
  participant S as API
  U->>A: 起動
  A->>A: ローカル進捗・設定・未同期差分読込
  A-->>U: HOME / 遊べる状態（通信を待たない）
  opt オンライン処理が必要かつプレイ外
    A->>K: 保存済み認証情報を取得
    alt トークンが期限切れ
      A->>C: Refresh（SQ-04）または鍵再認証（SQ-03）
    end
    A->>S: 有効端末・アカウント確認（必要なAPIと兼ねる可）
    alt 有効・変更あり
      A->>S: 未同期差分を一括送信（冪等操作ID）
      S-->>A: ACK / 正式情報・同期結果
      A->>A: ACK済み差分のみ確定
    else 有効・変更なし
      A->>A: データ全量同期なし
    else 一時障害
      A->>A: 未同期差分保持 / ローカル継続
    else 明示的な端末失効・削除
      A->>A: 旧アカウントとしての操作停止、案内
    end
  end
  U->>A: CLASSIC / CHALLENGEをプレイ
  A->>A: 操作・クリア・EXP・スタミナを即時ローカル保存
```

アプリを終了・中断してもローカル保存で再開。バックグラウンド同期に失敗しても未同期キューを破棄しない。通常起動で認証・同期が必要ない時に無駄なAPIを呼ばない。

### 7.5 SQ-03 ゲスト鍵による再認証

```mermaid
sequenceDiagram
  participant A as APP
  participant K as KEY
  participant C as COG
  participant T as Auth Triggers
  participant D as DB
  A->>C: InitiateAuth CUSTOM_AUTH（認証主体情報）
  C->>T: DefineAuthChallenge
  T-->>C: CUSTOM_CHALLENGE
  C->>T: CreateAuthChallenge
  T->>D: 現行公開鍵・世代・状態確認 / nonce発行
  T-->>C: publicChallengeParameters / privateChallengeParameters
  C-->>A: challenge + Cognito Session
  A->>K: 文脈付きnonceを署名
  A->>C: RespondToAuthChallenge（署名 + Session）
  C->>T: VerifyAuthChallengeResponse
  T->>D: 有効鍵・世代・有効期限・一回性を確認
  T-->>C: 署名検証結果
  C->>T: DefineAuthChallenge（成功/制限）
  alt 本人・現行端末
    C-->>A: Access / ID / Refresh token
    A->>K: Refresh token安全保存
  else 不正・旧端末・期限切れ
    C-->>A: 認証失敗（トークン発行なし）
  end
```

nonceは安全な乱数、目的、認証主体、鍵/世代、チャレンジ文脈に結び付ける。署名検証と一回性チェックは認証フローの成功回数・期限・試行上限とともに扱う。正確なチャレンジ有効時間・再試行上限・署名形式はPHASE 13-08/11にて固定、PoCで確認。アカウント存在有無の情報漏洩を避け、不正署名にトークンを発行しない。新規ログイン時はSQ-02の認証セッション確立条件も満たす。

### 7.6 SQ-04 Refresh tokenによる更新

```mermaid
sequenceDiagram
  participant A as APP
  participant K as KEY
  participant C as COG
  participant S as API
  A->>A: 必要API直前にAccess token期限確認
  alt まだ有効
    A->>S: 保護API（認可ゲート）
  else 更新必要
    A->>K: Refresh token読出し
    A->>C: GetTokensFromRefreshToken等（single-flight）
    alt 成功
      C-->>A: 新Access/ID/Refresh token
      A->>K: Refresh token置換
      A->>S: 現行世代であることを検証しAPI実行
    else Refresh無効/期限切れ
      A->>C: 有効端末鍵で再認証（SQ-03）
    else 一時ネットワーク障害
      A->>A: 保留、ローカル継続
    end
  end
```

失効・削除された端末は更新に成功しても認可ゲートを通らず、鍵再認証でも復帰させない。新しいセッションの確立には有効鍵の本人性を必須とする。トークン発行から30日を毎回延長する前提を置かない。Refresh token再送・回線断・端末ロック時の挙動をPoCでテスト。

### 7.7 SQ-05 Apple連携・初回スタミナ報酬

```mermaid
sequenceDiagram
  actor U as User
  participant A as APP
  participant S as API
  participant P as Apple
  participant D as DB
  U->>A: SETTINGSからApple連携
  A->>S: 同期・認証確認 / 連携開始
  S-->>A: 短期nonce（本人・目的に紐付け）
  A->>P: Sign in with Apple（ユーザー認証）
  P-->>A: identity token / authorization code
  A->>S: 連携確定（nonce文脈・operationId）
  S->>P: Appleトークン検証・コード交換
  S->>D: issuer/sub未使用または同一IDか確認
  alt 初回連携・他アカウントに未使用
    S->>D: リンク作成 + 初回報酬記録を原子的更新
    S-->>A: 連携済み / スタミナ+5の確定操作
    A->>A: 報酬操作を1回だけ反映、進捗維持
  else 解除後の再連携・同一アカウント
    S->>D: リンクを復元（追加報酬なし）
    S-->>A: 連携済み
  else 別playerIdで連携済み / 検証不合格
    S-->>A: 連携拒否、既存ゲームデータ維持
  end
```

Apple本人性と有効ゲスト本人性の両方を検証する。ユーザーキャンセルやnonce不一致では変更なし。Appleトークン検証では署名のアルゴリズム・鍵・issuer・audience・exp・nonce等を標準ライブラリで検証し、コード交換結果と同一のApple主体であることを確認。連携情報と報酬発行は原子的操作で二重付与を防ぐ。サーバー発行の報酬操作IDをローカルで重複反映しない。オフライン差分とスタミナのマージ詳細はPHASE 13-09で決めるが、+5の正式付与を再送で増やさないことは確定。

### 7.8 SQ-06 Apple連携解除

```mermaid
sequenceDiagram
  actor U as User
  participant A as APP
  participant S as API
  participant D as DB
  participant P as Apple
  U->>A: SETTINGSから連携解除
  A-->>U: 引き継ぎ不可になる旨を確認
  U->>A: 確認
  A->>S: 有効端末 / 最近の本人確認 / 解除要求
  S->>D: 解除処理を記録、Apple経由復元を停止
  S->>P: 対象Apple認証トークン失効（必要な再試行）
  S->>D: Apple紐付け・不要トークン削除
  S-->>A: 解除完了
  A->>A: ゲスト鍵、playerId、ゲームデータを保持
```

解除は退会ではない。解除しても初回報酬済み記録を保持する。ゲスト鍵だけで認証可能であることを確認し、Apple側の失効呼び出しに失敗した場合も安全に復元禁止状態を維持し、再試行して終端させる。再連携中と解除中の競合を排除。Appleが既に失効していても本人確認済みゲストは解除できるようにする。再連携時の新鮮なApple認証は必須。

### 7.9 SQ-07 機種変更（新端末への引き継ぎ）

```mermaid
sequenceDiagram
  actor U as User
  participant O as 旧端末
  participant A as 新端末APP
  participant K as 新KEY
  participant P as Apple
  participant S as API
  participant D as DB
  participant C as COG
  opt 旧端末が利用可能
    O->>S: 手動同期 / 最新バックアップの確認
  end
  U->>A: 初期画面でデータ引き継ぎ
  A->>K: 新端末で秘密鍵生成
  A->>S: 引き継ぎ開始（新公開鍵）
  S-->>A: 短期nonce / 引き継ぎ操作情報
  A->>P: 新鮮なSign in with Apple
  P-->>A: identity token / code
  A->>K: 新鍵所有の署名
  A->>S: Apple証明 + 新鍵証明 + 操作ID
  S->>P: Apple本人認証検証・必要な交換
  S->>D: 対応playerId・現行世代・復元対象確認
  S-->>A: 対象アカウントと最新同期日時 / 引き継ぎ確認
  U->>A: 確認
  A->>S: 引き継ぎ確定
  S->>D: 条件付きで有効端末・世代を入替、旧セッション拒否
  S->>C: 旧認証セッションを失効（新ログインに先行）
  S-->>A: 新端末認証・復元開始可能
  A->>C: 新端末鍵でCUSTOM_AUTH（SQ-03）
  A->>S: 認証済み復元要求
  S-->>A: 確定済みゲームデータ・正式資産
  A->>A: 検証してローカルへ保存
  A-->>U: 引き継ぎ完了
  O->>S: 次のオンライン操作
  S-->>O: DEVICE_REVOKED（更新不可）
```

**競合・中断時の条件**：引き継ぎ前は旧端末を無効化しない。確定時に初めてサーバー世代を更新し、旧端末からの後続書き込みを禁止。成否不明時に二重切替しないよう引き継ぎ操作を冪等化。Cognitoで全セッション失効が必要な場合、新端末のトークン発行前に実施し、処理中に旧鍵・旧セッションがアクセスできない。途中失敗時に同じ引き継ぎ操作を再開可能にする。DB切替後に新端末復元に失敗しても勝手に旧端末へ戻さず、正当な新端末・Apple本人の再試行を案内。複数の引き継ぎ要求の確定は条件付き更新でどちらか一方のみ成功させる。新端末に別アカウントのローカルデータがあれば自動統合・上書きせず確認する。旧端末の未同期差分は復元できない旨を事前に表示。

### 7.10 SQ-08 アカウント削除

```mermaid
sequenceDiagram
  actor U as User
  participant A as APP
  participant S as API
  participant D as DB
  participant C as COG
  participant P as Apple
  U->>A: SETTINGS > アカウント削除
  A-->>U: 消去対象・復元不可の確認
  U->>A: 削除を確定
  A->>S: 鍵等による本人再確認 / delete operationId
  S->>D: DELETINGへ変更、全ゲームAPI停止
  S-->>A: 削除処理受理・完了確認手段
  S->>C: 認証失効・ユーザー削除
  opt Apple連携済み
    S->>P: Appleトークン失効
  end
  S->>D: 本人関連データ・不要認証材料の削除
  S-->>A: 削除完了（用途限定、期限付きの確認）
  A->>A: ローカル進捗・鍵・トークン等の削除
  A-->>U: 初回登録画面
```

削除後はランキングに本人の名前・アイコン・IDを残さない。取消可能な通常の確認段階と、削除開始後の状態を区別する。完了前にアプリが終了しても処理を再開できるようにする。失効後の完了確認は常時ポーリングを要求せず、短期・限定された状態確認の仕組みとする。バックアップ・法令上の保存義務については別途明示し、単なる将来分析を理由にユーザー情報を残さない。

### 7.11 エラー方針と仮のAPI責務

正式なURL・HTTP応答仕様・バリデーションはPHASE 13-08で確定する。以下の名前は設計上の処理単位であり、実装済みのURLではない。

| 処理 | 認証 | 主な責務 |
|---|---|---|
| ゲスト登録開始/確定 | 公開入口＋鍵所有のチャレンジ | ID予約、ゲスト主体・公開鍵作成、再実行制御 |
| CUSTOM_AUTH / refresh | Cognito | 既存鍵認証・トークン更新 |
| セッション確立 | Cognito access token + 端末所有証明 | sub/セッション/世代の安全な結合 |
| 同期・状態確認 | 現行端末認証 | 状態・変更分バックアップ |
| Apple連携開始/確定 | 現行端末認証 + Apple証明 | Apple対応、初回報酬 |
| Apple解除 | 現行端末認証・本人再確認 | Apple対応解除、復元停止 |
| 機種変更開始/確定 | Apple証明 + 新端末鍵 | 端末世代入替・旧認証失効 |
| 復元 | 現行端末認証 | 鍵や他者情報を含めない正式バックアップ |
| 削除要求 / 完了確認 | 本人再確認 / 用途限定の完了確認手段 | 停止・削除・再開 |

| エラー概念 | 代表HTTP | クライアント処理 |
|---|---|---|
| TOKEN_EXPIRED / UNAUTHENTICATED | 401 | 必要時refresh/鍵再認証。むやみに無限再送しない |
| DEVICE_REVOKED / ACCOUNT_INACTIVE | 403 | 旧アカウントとしての更新停止。明示的な案内 |
| APPLE_ALREADY_LINKED / CONFLICT | 409 | 自動統合せずユーザーへ案内 |
| ID_COLLISION | 409 | 未登録時のみ候補再生成 |
| INVALID_REQUEST | 400 | 入力修正。自動再送しない |
| RATE_LIMIT | 429 | Retry-After、バックオフ等を考慮 |
| TRANSIENT_FAILURE / OFFLINE | 5xx / 通信例外 | 未同期データ保持。プレイ外で再試行 |

### 7.12 認証PoC・受入条件（実装着手時の検証ゲート）

| No. | 検証シナリオ | 合格条件 |
|---|---|---|
| AUTH-01 | 初回ゲスト登録 | 名前・アイコンのみ、パスワード不要、同じ操作再送で1アカウント |
| AUTH-02 | Nano ID衝突 | 他者のID・公開鍵を上書きしない |
| AUTH-03 | 偽署名・期限切れ・nonce再使用 | トークン/セッションを発行しない |
| AUTH-04 | Keychain・Secure Enclave | 秘密鍵・Refresh tokenがJS/localStorage・通常ログ・端末移行バックアップへ漏れない（実機） |
| AUTH-05 | トークン更新・並行更新・refresh断 | 有効端末が復旧し、更新競合・重複通信を抑制 |
| AUTH-06 | ID token・他クライアントtoken・他者playerId | 保護APIを拒否 |
| AUTH-07 | Apple連携 | 既存playerId・ゲームデータ維持、不要属性非保存 |
| AUTH-08 | 連携報酬 | 再送、解除・再連携、アプリ再起動で+5が1回だけ |
| AUTH-09 | Appleの二重連携・キャンセル | 他者のアカウントを上書きしない、データ変化なし |
| AUTH-10 | Apple解除 | ゲスト認証・データを維持、Apple復元のみ不可 |
| AUTH-11 | 機種変更 | Apple本人確認必須、新鍵、同一playerId、回数制限なし、同期済み情報復元 |
| AUTH-12 | 旧端末のJWT・Refresh token・偽の世代 | 切替後に期限内JWTや不正な世代指定でも認可されない |
| AUTH-13 | 端末変更と旧同期の競合 | 世代切替後は旧端末差分が上書きしない |
| AUTH-14 | 端末変更途中の失敗・二重要求 | 1有効端末・結果照会・安全再開。未同期差分は誤って復元しない |
| AUTH-15 | ゲスト/Apple双方の削除 | 確認・本人性、処理中遮断・トークン失効・削除・ローカル消去 |
| AUTH-16 | 削除の途中断・再試行 | 再開し、不要な識別情報・リンク・鍵・ランキング本人記録を残さない |
| AUTH-17 | 起動時圏外/期限切れ | 登録済みCLASSIC/CHALLENGEを即プレイ、EXP・ランクアップ等もローカル反映 |
| AUTH-18 | 回線復帰 | 現行世代確認後に必要差分だけ、操作IDで二重反映なし |
| AUTH-19 | 起動・プレイ負荷 | ローカルゲームで毎操作/毎クリアAPIなし、フレーム/タッチ目標を実機計測 |
| AUTH-20 | 認証・Appleの技術構成 | Cognito内部ユーザー作成、CUSTOM_AUTH、ローテーション、世代紐付け、Apple native code交換/失効、Secrets/KMS/IAMの成立と費用を確認 |

重要：AUTH-03/06/12/13/15/16/20の不合格状態でランキング・課金を本番リリースしない。PoCの具体的方式に問題があれば、上記の確定仕様を満たす代替方式をレビューしてADRに記録する。

---

## 8. 大会運用・スコア・ゲームバランスの引継ぎ台帳

PHASE 13-10でサーバー実装の詳細を設計するため、これまでのゲーム設計合意をここに保存する。スコア係数・ゲームバランスは従前案・現行設定の引継ぎであり、最新ソースとの突合および競技バランステスト前。変更時は理由と版を記録する。

### 8.1 大会

| 項目 | DAILY | 月次RANKING |
|---|---|---|
| 開催周期 | 毎日（年365〜366回） | 毎月（年12回） |
| 開催時間 | 03:00〜翌日00:00 | 月初1日10:00〜翌月1日00:00 |
| 問題数 | 3問/コース | 10問/コース |
| 出題 | 全世界共通・専用問題 | 全世界共通・専用問題、将来テーマ更新 |
| 順位 | スコア（合計）・全世界 | 合計スコア・全世界 |
| コース | NORMAL / HARD / EXPERT / MASTER | 同左 |
| 報酬 | EXP、初期各コースTOP3にGEM | EXP・アイテム、初期各コースTOP3にGEM |
| 大会履歴 | 過去記録を閲覧可能 | 同左 |

時刻はAsia/Tokyoを暫定の運用タイムゾーンとして登録する（全世界共通、UTCで保存、最終決定はPHASE 13-10）。毎日の00:00〜03:00、月初00:00〜10:00は集計・次回準備時間。順位対象の期間判定は端末時計に依存しない。1大会で有効な難易度は1つ、難易度変更を許可する再エントリー制（旧コースの記録・順位・進行を破棄）。同一コースの再挑戦は無制限・自己ベスト保持が合意済み。難易度が高いほど報酬は有利に設計、初期はTOP3、利用者増加に応じ拡張。GEMの具体量やEXP/アイテム付与範囲は未決定。ホームは3モードをシンプルに提示、RANKINGの参加状況にはエントリー有無、参加コース、自順位、参加人数、報酬範囲の情報を必要な階層で表示する。競技終了・中断・未完走の扱いは詳細化する。

### 8.2 スコア計算（従前の暫定係数）

加点式。時間を最大の比重とし、0.1秒の差もスコア差に反映できること、リトライは少ないほどボーナス大、ヒント/UNDOは相対的に小さい比重とする。RETRYはプレイ中に何度押してもよいが既経過時間・使用カウンタはリセットしない。通過辺は同じ辺を再通過しても競技内で1回だけ加算する（retryによる稼ぎ禁止）。

| 成分 | 従前の設計値（暫定・調整対象） |
|---|---|
| 線の得点 | 有効加点済みユニーク辺×137 |
| タイム | floor(30000 × B / (B + t))、B＝辺数×2秒（暫定）、t＝競技経過時間（秒、小数を保持） |
| RETRY | 0回で3000、以後 floor(3000 / 2^r)、5回以上は0 |
| HINT | max(0, 1000 - 500×使用回数) |
| UNDO | max(0, 500 - 100×使用回数) |

正式スコアはサーバー側の検証で算出し、端末入力の合計値をそのまま信用しない。時間計測に用いるサーバー開始・終了時刻、端末単調時計・履歴、締切時刻、リトライ時の辺加点済み集合、複数問合計、同点判定、異常スコア検知等はPHASE 13-10/11で詳細化。操作記録だけで人間操作を証明することはできない。負荷試験・実プレイで時間比重とボーナス係数を再確認する。

### 8.3 現行ゲームバランス引継ぎ（要ソース照合）

| 設定 | 暫定の引継ぎ値 |
|---|---|
| ランクアップ必要EXP | 初期150、ランクごとに+25 |
| ランク上限 | 100 |
| CLASSIC等の初回クリアEXP | Beginner 10 / Normal 20 / Hard 30 / Expert 50 / Master 100 |
| 初回獲得星 | +10/新規星 |
| 再クリア基本EXP | 0 |
| スタミナ自然回復 | 上限5、15分で1回復 |
| ランクアップ報酬 | スタミナ+3、自然回復上限超過可 |
| Apple初回連携報酬 | スタミナ+5（確定、旧+1案を廃止）、自然回復上限超過可 |

ランキング難易度は4段階（BEGINNER・NIGHTMAREなし）。通常ステージ難易度の基準・現行コード設定は別ゲーム仕様（最新ソース未照合）。NIGHTMAREはランキングに追加せず、旧ドラフトからの廃止認識とし、全モードへの影響は既存設計・データと突合する。

## 9. 決定記録（ADR、PHASE 13-03の番号を継承）

| ID | 決定 | 状態 |
|---|---|---|
| ADR-001 | Local First × Minimal Backend | 確定 |
| ADR-002 | CLASSIC・CHALLENGEはアプリ内で完結 | 確定 |
| ADR-003 | 通常プレイAPI原則0 | 確定 |
| ADR-004 | EXP・ランク・スタミナ・無料アイテムはローカル管理 | 確定 |
| ADR-005 | 差分同期・一括同期 | 確定 |
| ADR-006 | 変更なしはデータ同期なし | 確定 |
| ADR-007 | 認証・大会・課金・重要資産をサーバー正式管理 | 確定 |
| ADR-008 | 常時稼働サーバー原則0 | 確定 |
| ADR-009 | 固定問題JSONはアプリ同梱 | 確定 |
| ADR-010 | DAILY・RANKING問題をS3で管理 | 確定 |
| ADR-011 | 初期100 MAU、設計1000 MAU、低予算・高レスポンス | 確定、性能費用は目標 |
| ADR-012 | 東京リージョン、HTTP API、Lambda、DynamoDB、S3、Scheduler | 確定 |
| ADR-013 | CDK v2 TSでIaC、GitHub main/develop | 確定 |
| ADR-014 | ゲスト開始＋任意Apple連携、機能制限なし | 確定 |
| ADR-015 | Nano ID 12文字の不変playerId | 確定 |
| ADR-016 | Cognito User Pool × 端末固有鍵、CUSTOM_AUTH | 確定、方式PoC |
| ADR-017 | Access/ID 60分、Refresh 30日、Keychain管理 | 確定 |
| ADR-018 | Apple連携/解除時にデータ維持、初回スタミナ+5 | 確定 |
| ADR-019 | 引き継ぎはApple連携による同期済みデータ復元 | 確定 |
| ADR-020 | 有効端末1台、機種変更のみ、変更回数制限なし | 確定 |
| ADR-021 | アプリ内から本人確認付き削除、運営保有PII原則削除 | 確定 |
| ADR-022 | オフラインでも登録済みゲスト/Appleユーザーのローカルプレイ可能 | 確定 |
| ADR-023 | 認証序列と有効端末・世代ベースの認可、冪等性 | 今回確定、実装方式PoC |

## 10. 主要設定値台帳（旧CFGを維持・追記）

| ID | 項目 | 値 | 状態 |
|---|---|---|---|
| CFG-001 | DAILY問題数 | 3/コース | 確定 |
| CFG-002 | RANKING問題数 | 10/コース | 確定 |
| CFG-003 | DAILY開催 | 03:00〜翌日00:00 | 確定 |
| CFG-004 | 月次開催 | 1日10:00〜翌月1日00:00 | 確定 |
| CFG-005 | 大会時刻TZ | Asia/Tokyo | 暫定 |
| CFG-006 | 大会難易度 | NORMAL / HARD / EXPERT / MASTER | 確定 |
| CFG-007 | GEM報酬対象 | 各大会各コースTOP3 | 確定、金額未定 |
| CFG-008 | 有効難易度 | 1大会につき1つ、変更時旧記録破棄 | 確定 |
| CFG-009 | 再挑戦 | 無制限、同コース自己ベスト | 確定 |
| CFG-010 | 大会問題取得 | コース単位キャッシュ | 方針、方式未定 |
| CFG-011 | 描画 | 60fps、120fps努力 | 目標 |
| CFG-012 | API p95 | 300ms | 目標 |
| CFG-013 | 順位API p95 | 500ms | 目標 |
| CFG-014 | 可用性 | 99.9% | 目標 |
| CFG-015 | 常時稼働サーバー | 0 | 確定 |
| CFG-016 | 固定問題取得通信 | 0/プレイ | 確定 |
| CFG-017 | 重要報酬/課金二重反映 | 0件 | 整合性要件 |
| CFG-018 | MAU/DAU/費用 | §4.1 | MAU確定、他は目標/想定 |
| CFG-019 | リージョン・環境 | ap-northeast-1, dev/prod分離 | 方針確定、ログ保持未定 |
| CFG-020 | APIタイムアウト/リトライ | 5秒/最大3回, 1/2/4秒+jitter | 基本値確定、特殊API調整 |
| CFG-021 | playerId | Nano ID 12文字 | 確定 |
| CFG-022 | Access token TTL | 60分 | 確定 |
| CFG-023 | ID token TTL | 60分 | 確定 |
| CFG-024 | Refresh token TTL | 30日 | 確定 |
| CFG-025 | Apple初回連携 | スタミナ+5、1回限り | 確定 |
| CFG-026 | 有効端末 | 1台 | 確定 |
| CFG-027 | 機種変更頻度 | 無制限、Apple本人性必須 | 確定 |
| CFG-028 | タッチ反映 | 50ms | 目標 |
| CFG-029 | 固定問題ロード・画面遷移 | 各300ms | 目標 |
| CFG-030 | 起動操作可能 | 3秒 | 目標 |
| CFG-031 | スコア係数 | §8.2 | 暫定 |
| CFG-032 | EXP・スタミナのバランス | §8.3 | 現行想定・要照合 |
| CFG-033 | Refresh rotation | 有効化を基本方針 | 今回追加・要PoC |
| CFG-034 | キャッシュTTL、チャレンジTTL、端末セッションTTL、削除作業情報保持 | 未定 | 詳細設計 |

実装時はバランス共通設定、サーバー大会設定、CDK環境パラメータ、認証の有効期限・制限値を型付きコード/設定に分ける。秘密値は台帳やGitに登録しない。旧ADR/CFGの番号・値の相違はv0.2を参照する。

## 11. リスク・未決定事項と今後の設計順序

| リスク/未決定事項 | 対処 | 工程 |
|---|---|---|
| Cognitoの初回ユーザー発行・3トリガーとローテーションの成立・世代セッション紐付け | 実機+dev環境PoC。新旧端末・偽JWT・競合をテスト | 13-06検証 / 13-08 / 13-11 |
| Apple連携/解除/機種変更/削除のネイティブ連携・トークン失効・秘密保管 | Apple環境で実機PoC、Apple公式要件を確認 | 13-06検証 / 13-13 |
| DynamoDBの順位・人数・正確な自順位、運用費用 | アクセスパターン、キー/GSI/集計、負荷と費用を試作 | 13-07 / 13-10 |
| データモデル・項目・一意制約、原子的処理、TTL | 論理/物理設計。Cognitoとの非原子的操作を含む | 13-07 |
| APIルート、入出力、認証、エラー、レート・冪等キー | OpenAPI等に落とす | 13-08 |
| ローカル保存・同期競合・無料資産/有料資産・操作順・アプリ削除耐性 | 世代管理、差分、同期周期、正式資産台帳、保存スキーマ | 13-09 |
| ランキング大会の締切・再エントリー・タイム改ざん・問題漏洩・報酬 | サーバー時刻、バージョン、結果検証、確定・再集計の冪等性 | 13-10 / 13-11 |
| 不正対策（自動解答・登録乱発・改ざん） | 最小コストでリスク評価、App Attest候補、ログ・検知・制限 | 13-11 |
| 広告/購入資産と購入復元 | SDK/StoreKit選定、サーバー検証、広告復帰検証 | 13-12 |
| WebView性能・最小iOS・端末サイズ・ネイティブAPI | Capacitor等の実機PoC、レイアウト、音響、広告復帰 | 13-13 |
| AWSコスト | 初期100/設計1000 MAUの実トラフィック、料金とアラート | 13-14 |
| 運用・個人情報・削除・バックアップ・RPO/RTO・CI/CD | dev/prod、ログ保持、保存期限、監視、障害復旧、法務確認 | 13-15 |

進捗チェックリスト：

- [x] PHASE 13-01 全体方針
- [x] PHASE 13-02 問題配置・配信方針
- [x] PHASE 13-03 責務分担
- [x] PHASE 13-04 非機能要件・想定負荷
- [x] PHASE 13-05 AWSサービス選定・IaC
- [x] PHASE 13-06 認証・アカウント基本設計（01〜10、実機/クラウドPoC未実施）
- [ ] PHASE 13-07 DB詳細設計・データモデル（次工程）
- [ ] PHASE 13-08 API詳細設計
- [ ] PHASE 13-09 端末保存・同期
- [ ] PHASE 13-10 大会・ランキング
- [ ] PHASE 13-11 セキュリティ・不正対策
- [ ] PHASE 13-12 広告・課金
- [ ] PHASE 13-13 iOS化・実機PoC
- [ ] PHASE 13-14 コスト試算
- [ ] PHASE 13-15 監視・バックアップ・CI/CD
- [ ] PHASE 13-16 最終レビュー

DB論理モデル候補（物理テーブル数は未決定）：PLAYER、AUTH_IDENTITY、DEVICE、AUTH_SESSION、APPLE_LINK、PLAYER_STATUS、INVENTORY、STAGE_PROGRESS、SYNC_OPERATION、PLAY_SESSION、TOURNAMENT、TOURNAMENT_PUZZLE、TOURNAMENT_ENTRY、RANKING_SCORE、REWARD_HISTORY、TRANSACTION、DELETION_OPERATION。DynamoDBは採用確定だが、Single Tableか複数テーブルかは先にアクセスパターンを整理して決める。

## 12. 参照資料・改訂管理

### 12.1 プロジェクト資料

- ONE_STROKE_ONLINE_architecture_v0.1.md（2026-12-15）
- architecture_decisions_phase13_03.md（2026-12-18）
- 仕様書_v1.txt（2026-11-01、ゲーム基本設計書 v0.3、旧ドラフト。後続の合意を優先）
- 2026-12-18までのPHASE 13-01〜06設計協議および従前のランキング・バランス設計協議。

### 12.2 公式技術資料（2026-12-18閲覧、継続更新文書）

以下は製品仕様の確認根拠。バージョン・対応プラン・料金の詳細はPoCと本番リリース前に再確認する。

- AWS Cognito Authentication flows: https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-authentication-flow-methods.html
- AWS Cognito Define/Create/Verify Auth challenge: https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-define-auth-challenge.html / https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-create-auth-challenge.html / https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-verify-auth-challenge-response.html
- AWS Cognito Refresh tokens（ローテーション時のAPI）: https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html
- AWS Cognito Token revocation（一般的なJWT検証では失効済みJWTを拒否しない注意）: https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html
- AWS Cognito Pre token generation（Access tokenカスタマイズはプラン・イベントバージョンの条件あり）: https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-pre-token-generation.html
- AWS Cognito User creation policies: https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-admin-create-user-policy.html
- AWS HTTP API JWT authorizer: https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html
- Apple Secure Enclave: https://developer.apple.com/documentation/security/protecting-keys-with-the-secure-enclave
- Apple Keychain device-only accessibility: https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly
- Apple Verifying a user: https://developer.apple.com/documentation/signinwithapple/verifying-a-user
- Apple Authenticating users with Sign in with Apple: https://developer.apple.com/documentation/signinwithapple/authenticating-users-with-sign-in-with-apple
- Apple Token validation: https://developer.apple.com/documentation/signinwithapplerestapi/generate-and-validate-tokens
- Apple TN3194: https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple

| 版 | 日付 | 変更 |
|---|---|---|
| 0.1 | 2026-12-15 | 初版、基本方針・候補・暫定設定 |
| 0.2 | 2026-12-18 | PHASE 13-01〜06を統合。非機能、サービス/IaC、アカウント・認証、全8認証シーケンス、有効端末認可ゲート、受入条件、設定値台帳を追加。PoC・未決定事項を明示 |

**次工程：PHASE 13-07 DB詳細設計・データモデル。** 確定した責務分担と認証シーケンスから必要なアクセスパターンを洗い出し、DynamoDBの物理構成を無駄なく決定する。
