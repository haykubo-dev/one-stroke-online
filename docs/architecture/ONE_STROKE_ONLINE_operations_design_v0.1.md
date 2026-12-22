# ONE STROKE ONLINE — 運用・保守・リリース設計書

| 項目 | 内容 |
|---|---|
| 工程 | PHASE 13-15 |
| 版 | v0.1 |
| 作成日 | 2026-12-22 JST |
| 状態 | 設計案完成・承認待ち／本番運用未開始 |
| 配置先 | docs/architecture/ |
| 対象 | iOS v1、DEV/PROD、リリース・運用・復旧 |

## 0. 位置付け・前提

既存7設計書とPHASE 13-14コスト設計・PHASE 13-13のPoC結果を継承。ゲーム体験/競技・報酬・課金仕様の再設計はしない。新規の運用パラメータ・閾値・RPO/RTO等は初期提案値であり、実測・上様の承認と13-16統合レビュー後に確定とする。

報告済みの状況（2026-12-22会話時点、最新実リポジトリや管理画面を本書作成時に再確認していない）：
- Windows Git Bash、C:\work\game、GitHub develop。Node/npm、Capacitor 9.2.0、iOS 署名なしビルド成功、SQLite/ネイティブSecurityのコンパイル成立。最後のユーザー報告済みCodemagicビルドは26b925d、1分16秒。
- AWS実Cognito/認証ゲート10項目、同期/ランキングクラウド16項目、ローカル収益化fixture21項目のPASS報告。実機SQLite・Secure Enclave、署名済みApp/Sandbox・StoreKit通知・Apple連携・実広告SDKは未検証。
- Apple Developer Program/AdMob本番アカウントの未登録（報告時点）。Macは所有していない。Windows実装＋Codemagicの署名ビルド・TestFlightによるiPhone実機テストを基本に、必要なXcodeデバッグ時には借用Mac等を利用。
- 現AWSアカウントにIAMユーザーone-stroke-dev（MFA）、短期CLI profile oso-dev、課金通知$1設定、oso-auth-poc-accessスタックが残存。認証/同期ランキングの使い捨てスタックは削除済みとの報告。別用途Glue/KMS等には触れない。
- 本書の作成はアカウント作成、契約、デプロイ、権限変更、課金を実行するものではない。

## 1. 環境・アカウント設計（13-15-01）

### 1.1 環境と責任分界

セキュリティ設計§7.1の確定方針を継承し、AWS Organizationsの管理、DEV、PRODを別アカウントにする。最初はDEVを構築し、PRODは受入条件を満たしてから構築する。

| 区分 | 管理アカウント | DEVメンバー | PRODメンバー |
|---|---|---|---|
| 主用途 | 組織/請求/人間の認証/予算 | 開発・結合・負荷/実機/Sandbox | App Store本番 |
| 通常ゲーム基盤 | 置かない（既存他用途は別途整理） | テストデータのみ | 正式データのみ |
| AWS region | 東京を基本、グローバルIAM/Billing等は例外 | ap-northeast-1 | ap-northeast-1 |
| アカウント別CLI profile案 | oso-admin | oso-dev | oso-prod |
| Developer端末 | 管理用操作のみ | Windows/テストiPhone | 運用権限による限定操作 |
| GitHub | org/owner管理 | develop | main・リリースタグ |
| Apple | App Store Connect管理/契約 | Sandbox・別DEV Bundle ID | Production・正式Bundle ID |
| Ads | AdMob管理 | Googleテスト広告のみ | 正式App ID/広告Unit ID（公開前はtest制御） |
| DB | なし | oso-dev-users / oso-dev-rankings | oso-prod-users / oso-prod-rankings |
| バッチ | なし | 時刻テスト、通常スケジュールOFF | 正式の5スケジュール |

物理命名：stack oso-{env}-{component}、S3 oso-{env}-{purpose}-{accountId}-{region}（衝突防止、命名規則最終照合）、SNS topic oso-{env}-alerts、SQS oso-{env}-job-failures、secret oso/{env}/{purpose}、ログ /aws/lambda/oso-{env}-* とAPI専用。タグはProject/Environment/ManagedBy/Component。Bundle ID/Apple Team ID/AdMob IDは実登録と設計台帳で確定、推測のIDを本番に登録しない。アプリは環境識別（DEV表示）・各DB/認証分離・別アプリデータ領域。PRODでDEV issuer・audience・bundle/environment、DEVでPRODを受理しない。

### 1.2 AWS初期移行手順（今後の作業）

1. 現アカウントで請求・無料枠・組織所属・全リージョン利用・現存PoCスタック/権限を確認。既存サービス/アカウントを壊さず、既存アカウントを管理用途にできるか判断。Organizationが既にある場合は新設せず現行管理者と構成確認。
2. Root MFA・復旧手段・受信用メール確認、アクセスキーなしを確認。管理アカウントを確定し、別メール等でDEVメンバーを作成。本番メンバーは後工程。課金責任と無料枠が組織集計される点を確認。
3. IAM Identity Centerの有効化、MFA、上様本人の許可セットを設定。日常DEV、限定PROD、請求閲覧、事前承認の緊急管理を分離。
4. AWS CLI v2のSSOプロファイルを設定・確認。既存のoso-dev（aws loginでIAMユーザーの短期資格情報を使用）と衝突するときは旧設定を記録し、別profileで本人確認後に移行。旧profileの認証情報を新アカウントへ流用しない。
5. Git Bashで次を実行し、新アカウントIDを画面で照合する。値は取得するだけでGitへsecretとして保存しない。
   
   ```bash
   aws --version
   aws configure sso --profile oso-dev
   aws sso login --profile oso-dev
   aws sts get-caller-identity --profile oso-dev
   aws configure get region --profile oso-dev
   ```
6. DEV用コスト通知・タグ有効化、限定CDK bootstrapを管理者が承認実施。現在のPoCアクセスIAMロールを本番へ転用しない。bootstrapのCloudFormation実行ポリシー/PassRole範囲を制限。標準bootstrapを無条件でAdministratorAccess構成のまま運用しない。
7. DEV基盤をCDKで新設。機能スライスごとにdiff・test・deploy。Apple秘密未登録時は該当機能無効。PROD基盤は同一コード・別configで後日構築。
8. 新権限が確立し旧PoCが不要と上様が確認後、管理アカウントのoso-auth-poc-access等の専用権限を削除し、旧one-stroke-devの不要権限/CLIセッションを撤去。別用途に必要なIAM/Glue/KMSを削除しない。

Organization構築時のプラン・アカウント移行等は請求/管理に影響するため実行前に上様が確認する。AWSログイン/Apple/Googleパスワード・MFA番号のチャット貼付禁止。単独開発でもRootと通常管理の分離は維持。

### 1.3 IaCと分離ゲート

既存リポジトリ構成 src/public/studio/generator/backend/infra/docs を継承。infra/config/（提案）に非秘密環境定義、infra/admin/に初期役割のCF等を分離。CDK出力（cdk.out、ビルド済JS等）をGitに混入しない。PoCのディレクトリはテスト資産として隔離し、使い捨てスクリプトに本番アカウントの操作を許可しない。

| 論理スタック案 | 主要リソース | 依存 |
|---|---|---|
| access/bootstrap（管理者用） | OIDC trust、deploy/CF execution role、必要なboundary | 手動承認、通常CIから変更不可または別権限 |
| data | 2 DDB、private S3、復旧専用prefix/必要なら独立bucket | PROD deletion protection/RETAIN、PITR |
| auth | Cognito Essentials、3カスタム認証Lambda等 | data、環境固有app client、必要な管理権限 |
| api | HTTP API、JWT/認可ゲート、各業務Lambda | auth/data、用途別権限 |
| jobs | Scheduler、集計/開始/復旧Lambda、DLQ | data/api設計 |
| monitoring | log groups、alarm、SNS、通知ルール | 上記。Bootstrapping時に先に通知先設定可 |

依存循環にならないようCDK構成を調整する。共有リソース名をコードで一意にし、タグ/種類/環境をsynthで検査。クロスアカウント参照は管理/請求系の明示用途以外初期不採用。CDKのデプロイ対象/regionがprofileの実アカウントと一致しない場合は中止。PRODのdestroyは禁止（意図した最終廃止時に別手順）。DEVのdestroyも使い捨て指定スタック・タグ・アカウントを確認して明示実行。

## 2. Git・CI/CD（13-15-02）

### 2.1 ブランチと変更管理

| ブランチ/タグ | 役割 | 操作 |
|---|---|---|
| develop | 開発統合 | 現在の直接push運用を維持、テスト失敗時修正、機能変更が大きいときfeatureから |
| feature/* | 任意の機能分岐 | 必要時に利用。個人開発で形式を増やしすぎない |
| main | リリース対象 | developからテスト済みコミットを反映、意図的な手動昇格 |
| vX.Y.Z（例v1.0.0） | 正式リリース | 審査提出対象SHAと対応、タグを安易に付け替えない |

private repo維持。GitHubプランの保護ルール/Environment制限可否を実画面で確認し、使えるならmainの必須テスト・保護、レビュー要件等を設定。個人開発でプランが利用できない場合は、mainへの反映を運用手順で制御し、OIDCの認可をmain限定にする。レビューを他者が必ず行うことは前提にしないが、破壊的変更/有料化/公開は上様の明示承認。

### 2.2 CIワークフロー提案

各workflow名は実装時の候補。DEVデプロイは手動を初期標準とし（費用を抑制）、自動deploy許可はDEVに限り実測後。ローカルも同一コマンドを中心に実行する。

| workflow | 発火 | 内容 | AWS credential |
|---|---|---|---|
| ci.yml | develop/main push・PR、必要時手動 | npm ci、TypeScript build、ゲーム/同期/ランキング/課金local test、 generator test、infra synth/check、audit/秘密検査 | なし |
| deploy-dev.yml | developの信頼済みSHAから手動 | CI通過確認、OIDC、caller/region確認、diff、DEV明示範囲のdeploy、smoke | dev専用 |
| deploy-prod.yml | mainの信頼済みSHAから手動 | CI/受入・承認、caller/region確認、diff、後方互換/保護確認、deploy、smoke・監視 | prod専用 |
| iOS build (codemagic.yaml) | 手動、選択されたコミット | npm ci、build、cap sync、SPM、Xcode署名・archive・TestFlight | AWS権限なし。Apple配信用の必要最低限 |

CIジョブの推奨順：
1. checkout（固定SHAの証跡）→Node 24系の検証済み版/lockfile固定→`npm ci`。最新版へ随時上げない。ルートとinfraのnpm環境を分ける。
2. Vite/TypeScript build、既存ゲーム回帰、Unit/SQLite/署名/ランキング/課金fixture等のローカル試験。generatorの依存も固定し、catalogの重複・解答可能性・難易度・配布形式をチェック。
3. infra build/synth → check:template相当を本番用に拡張。不要な有料リソース、環境混在、広権限、DB/S3置換、PITR/削除保護、Essentials（rotation必要）、ログ保持/暗号・非公開を検査。
4. npm audit等の脆弱性・秘密/トークン/署名ファイル検査。Critical/Highは根拠と対策なしに通さない。危険な自動major更新はしない。
5. JSON/Markdown形式、LUX/商品ID/API/DB契約、DTO/マイグレーション互換性確認。
6. 成功時のみ結果保管。失敗でデプロイ停止。テスト結果と対象SHAをリリース台帳に残す。

PoCで成功したテストは再利用するが、クラウド使い捨てPoCはデフォルトCIにしない。本番の本物ユーザー・実決済・実広告をCIテスト対象にしない。Actions時間と成果物容量を抑制（ジョブtimeout初期10分、必要な負荷試験は別、artifact保持7日案。失敗原因が解決しないまま無限再実行しない）。

### 2.3 OIDC・権限制御

GitHub→AWSは短期OIDC。通常CIはcontents:read、deploy jobのみid-token:write。OIDC trustのaud=sts.amazonaws.com、subはrepo/branchを完全一致。GitHub実際のsubject書式（ID付き形式等を含む）を試験し設定する。Environmentを使うとsubがbranchではなくenvironmentになるため、Environment保護が有効にできるときのみ利用し、枝制約を併用。任意repo、PR、ワイルドカードでのPROD許可禁止。Actionsは信頼できるcommit SHAで固定し、外部PR/未信頼コードに秘密/デプロイ権限を渡さない。ジョブのconcurrency groupを環境別にし同時デプロイを防ぐ（実行中の本番deployを自動キャンセルしない）。

アカウントのidentity/region/stack名をCIで照合。CFN execution roleは対象サービス・パス・名前空間・PassRoleを制限（必要時permission boundary）。Cognito・API・DB・S3の各Lambdaは既存セキュリティ設計§7.3の用途別実行Roleに分ける。CIにAWSアクセスキー、Appleのpem/p8/p12、機密値のJSON/環境変数を平文登録しない。Apple配信用APIキー等はCodemagicの保護された認証管理に必要なものだけ登録、ゲームAPI用Apple鍵と別にする。

### 2.4 AWSデプロイとロールバック

| 順番 | 操作 |
|---|---|
| 1 | git status/log、CI結果、環境・アカウント/region、デプロイ許可を確認 |
| 2 | CDK synth/check、diff。delete/replace/IAM escalation/新しい固定費を抽出。PRODのDDB/S3/Cognito置換、削除保護解除、鍵変更などは特別手順 |
| 3 | PRODではバックアップ/既存バージョンの復旧性、旧アプリ互換性を確認。大会開催/締切や購入処理中の影響を避ける（保守窓は§5） |
| 4 | 明示されたstackのみdeploy。CF eventsを監視。失敗時は個々の原因を確認しIAMを安易に広げない |
| 5 | smoke：旧端末拒否/認証、read、テスト専用データで条件更新、batchの非破壊検証、アラーム、アプリが旧版でも成功 |
| 6 | 対象SHA/config/DB schema/CDK outputs（非機密）/時刻/担当/結果を記録 |

ロールバックはコード・設定を直前の安全な版へ戻すことを基本とし、**DBデータの巻戻しではない**。Lambda版/aliasまたは前回確認済みcommitを再デプロイ。DynamoDB追加属性は互換性を維持し、旧アプリが読める期間は消さない。SQLiteは加算的スキーマ移行、トランザクション/バージョンで保護。ロールバックで端末DBや正式残高の初期化は不可。App Storeで配布された既存iOSアプリを任意に旧版へ戻せない。サーバーの後方互換、機能フラグ、修正版App Store提出を使用。

## 3. 設定・機密・運用権限（13-15-03）

### 3.1 設定の分類

| 区分 | 保管 | 更新 |
|---|---|---|
| 非機密・静的 | Git/CDK設定（API base URL、Cognito公開ID、region、表示/同期間隔、schema等） | テスト/版管理/CDK |
| 業務設定 | 型付き設定、必要なものは既存No.12レスポンスへ（広告設定等） | 版管理/後方互換。設定専用polling APIなし |
| 競技設定 | INFO/COURSE/PUZZLESの開催版、採点・報酬設定 | 公開前に固定。開催後の内容改変/既配布報酬再発行禁止 |
| 正式商品 | サーバーの商品ID→LUX付与/交換定義、StoreKit価格 | 既存IAP ID/付与量の意味を壊さない |
| Apple Sign in key / server API key | Secrets Manager環境別・用途別 | 最小権限の取得、5分以内キャッシュを候補、失効時刷新 |
| 復旧照合HMAC key | PROD Secrets Manager（別用途・保持例外承認後） | 復元可能な既存版を失わない、期限定権限 |
| iOS署名/APNs等の配信用鍵 | Apple/Codemagicの安全な管理機能 | 人間管理者、expiry/権限を監査 |
| 端末秘密鍵/トークン | Secure Enclave/Keychain、端末バックアップに混入させない | アカウント/端末世代規約を維持 |

秘密値をGit/CF output/通常Lambda環境変数/データログ/チャットへ置かない。環境変数は参照ARN等のみ。AWS管理キーの暗号化を基本とし、用途上必須の独自CMK・追加鍵は費用/安全性を確認して承認。現在のアカウントの他用途KMSを再利用しない。Apple Sign in/Server API keyの識別子・ローテーションを運用台帳（機密値なし）に記録。

### 3.2 鍵漏洩/更新

通常更新は新鍵作成→DEV/Sandbox検証→対象secret新version→少量確認→旧鍵失効の順（発行上限やApple実仕様に従う）。漏洩時は即時失効と影響ある認証/購入受付停止・台帳調査を優先し、新鍵を発行。古い秘密をログ/バックアップへコピーしない。キャッシュは失効と整合するよう強制更新/関数版切替等で刷新。Apple通知や既決済の救済を放置せず、失効前後の未完了取引を照合する。復旧用途のHMAC鍵ローテーションでは、最大復元期間と旧除外記録の期限を満たすまで版別照合を維持。秘密削除/復旧時は上様の承認と記録。

### 3.3 通常運用権限

人間はIdentity Center MFA、一時認証。ロールはDEV deploy、PROD deploy、ReadOnly/Billing、Puzzle publish、Incident recoveryを分離。PROD運用roleは直接LUX残高変更、ユーザー全検索、secret全読取、任意role PassRoleを許可しない。開発者も管理UIから直接DBを編集せず、検証済み冪等回復処理を使用。単独運用では時間限定の緊急権限（理由・開始終了時刻）を記録し、緊急例外を終了後に必ず撤去。

## 4. 監視・通知・予算（13-15-04）

### 4.1 最小監視

CloudWatch標準メトリクス、必要な固定dimensionのカスタムメトリクス、構造化ログ、CloudTrail管理イベント、SNSメール通知、Budgetsを採用。定期全表Scanや全プレイ操作の送信、ユーザーごとのカスタムdimension、X-Ray全面、CloudWatch Synthetics常設、外部常設監視は初期不要。既存上位設計の通常API p95 300ms/ランキング500ms、オンライン99.9%は目標であり、以下の通知閾値と区別。

### 4.2 アラーム台帳（PROD初期案）

SEC-ALM-01〜07を維持。追加分は初期提案。個別件数と全体の同時アクセスを評価。CloudWatchの標準解像度と固定dimensionを利用し、料金モデルの12課金アラームメトリクス枠・6 customを初期上限目安（実テンプレートで単位検査、必要数を超える場合費用再計算）。

| 監視 | 判定/集約 | 優先度 | アラームメトリクス概算 |
|---|---|---|---:|
| SEC-ALM-01 API障害 | 5分で5xx>=5、かつ>=5%（5xxとCountのmetric math）。0件時は率=0 | HIGH | 2 |
| SEC-ALM-02 急増 | 5分Count>=500 | WARNING | 1 |
| SEC-ALM-03 遅延 | p95>2秒、5分 | WARNING | 1 |
| SEC-ALM-04 競技異常 | 5分の確定不正>=10（正当な高速操作除外） | WARNING | 1 |
| SEC-ALM-05 資産整合性 | 不整合>=1（拒否済みの単なる購入再送とは区別） | CRITICAL | 1 |
| SEC-ALM-06 バッチ未完/失敗 | 確定失敗/予定開始遅延/未完滞留>=1 | HIGH | 1 |
| OPS-ALM-08 DLQ | 未回収メッセージ>=1（ApproximateNumberOfMessagesVisible等） | HIGH | 1 |
| OPS-ALM-09 認証 | 5分に失敗率の異常または50件以上（初期は件数指標、誤判定は停止せず調査） | WARNING | 1 |
| OPS-ALM-10 実行障害 | 5分にLambda timeout/error、DB throttle等の集約異常>=5（アプリ検知に加え標準指標を手動確認） | HIGH | 1 |
| OPS-ALM-11 供給不足 | DAILY準備<=7日、又は次MONTHLY 14日前未準備。不整合/欠損は即時通知 | WARNING/HIGH | 1 |
| OPS-ALM-12 実行基盤 | 重要バッチLambda Errors/Throttlesの標準指標のうち初期1系列（残り標準指標はダッシュボード手動確認、必要時増設） | HIGH | 1 |
| SEC-ALM-07 Root login | CloudTrail/イベントルール→通知。アラーム課金枠とは別 | HIGH | 0 |
| 計 | メトリクスベース費用の目安 |  | 12 |

custom候補は固定6系列（confirmedInvalidRanking / assetIntegrityFailure / batchFailure / authFailure / runtimeHealth / supplyShortage）。アプリログ由来のみでは実行前のthrottle/失敗を捕捉できないため、Scheduler側失敗、DLQ、Lambda標準メトリクス、ジョブ未完確認、CloudTrailを併用。欠測を異常なしと一律解釈せず、イベント発生型はnotBreaching候補、ジョブは明示予定/状態を確認。成功が必要なジョブでログ/指標欠落も試験。アラーム実料金は式、複数指標、分解単位等を公式料金表で確認する。

DEVは統合テスト用に4課金メトリクス/2 custom程度を使い、PROD全監視はリリース前の期間に組み立て/試験。本番異常はメールにリソース・環境・エラー分類・request IDを含め、ユーザー名/署名/秘密は含めない。受信先の実アドレスは安全なコンソール設定のみ。SNS subscription Confirmed確認、模擬alarmと復旧通知の動作を確認する。

CloudTrailの管理イベント履歴を利用、追加trailやS3データイベント/長期保存の必要性は事故要件と費用に応じ承認。Root/権限・公開ポリシー変更の通知は東京だけでなく、IAM等のグローバル操作やCloudTrailイベントが発行されるリージョン（必要なus-east-1等）を実際に試験する。単一リージョンのイベントだけで全操作捕捉と断定しない。

### 4.3 ログ

保持は14日（既存案を初期採用）。すべてのgame操作をログ送信しない。構造化JSONの必要項目：timestamp UTC、environment、requestId、route/operation、outcome/errorCode、durationMs、jobId/tournamentId、release/schema version、集約件数。必要なら期限付きの内部照合IDは最小限にする。禁止：raw JWT/refresh、Apple JWS本文、署名、秘密鍵、生のIP/Apple連携ID、ユーザー名、全リクエスト/レスポンス、署名付きURL、解答経路、個別取引の個人識別付きダンプ。Lambda標準REPORT、Gatewayアクセスログは安全な項目だけ。ログのRedactionテスト、CloudWatch Consoleの閲覧Roleを制限。識別可能な漏洩があれば同ログのアクセス停止→必要な証拠保全/調査→適切な消去と通知。ログ保持短縮による消去は個別ログイベントの即時削除保証ではない。

### 4.4 予算通知・対応

PHASE 13-14に従いDEV$0.60、初期PROD$1.80、合算$2.40の通知予算を設定提案。拡張時PROD$6.00に承認変更。50/80/100%（実績、80/100は予測も）。既存の$1通知を維持し別用途と区別する。低額では予測不可もあり、Billingを初週毎日・以後週次。Budgetは厳格な料金制限ではない。詳細APIメトリクスの全面有効化や高頻度クエリを防止。

## 5. 定常運用・大会ジョブ（13-15-05）

### 5.1 時刻・スケジュール

JST (Asia/Tokyo) とする。データ保存・TTLはUTC/Unix、日時判定はサーバー正式時刻。予定時刻（Scheduler scheduled-time）から対象大会IDを決定し、遅延した現在日付から別大会を選ばない。既存cronを変更しない。FlexibleTimeWindow=OFF。

| ジョブ | JST | cron |
|---|---|---|
| JOB-01 DAILY締切・集計・報酬 | 毎日00:00 | cron(0 0 * * ? *) |
| JOB-02 DAILY開始 | 毎日03:00 | cron(0 3 * * ? *) |
| JOB-03 月次RANKING締切・集計・報酬 | 毎月1日00:00 | cron(0 0 1 * ? *) |
| JOB-04 月次RANKING開始 | 毎月1日10:00 | cron(0 10 1 * ? *) |
| JOB-05 未完了確認/再開・供給確認・運用検査 | 毎日00:30 | cron(30 0 * * ? *) |

競技の締切時刻をバッチ実行の遅延で延長しない。API側のendsAt条件で未受理新規記録を止める。受理済み操作の状態確認と再取得は別。月初の2締切並行を試験。DEVは手動起動/fixture時刻・専用pack、正式用cronは通常無効。PRODは初回登録済みpack・バッチ試験完了後に有効化。

### 5.2 再試行・失敗キュー

| 層 | 初期値（補完案） | 備考 |
|---|---|---|
| Scheduler delivery | maxEventAge=900秒、maxRetryAttempts=3 | ターゲット配信失敗を制御。失敗はSQS standard DLQ |
| Lambda async | maxEventAge=900秒、maxRetryAttempts=2 | 関数エラーの再試行。throttle等はサービスの挙動に従う。OnFailureで失敗キューへ |
| ジョブwatch | 00:30 + 管理手動再開 | 対象大会/ジョブIDを明示。古い未完は状態索引/既知対象リストから照会 |
| バッチ実行時間 | 180秒の初期timeout、150秒前にチェックポイント/安全な継続 | 競技人数/実測で調整。同じ実行が残る状態で無制限起動しない |
| DLQ | 1 standard queue/環境、保持14日、SSE-SQS、アクセス制限 | Scheduler配送失敗/Lambda実行失敗をイベント形式とメタデータで区別。常駐consumerなし |

DLQは新しい業務キュー基盤ではなく失敗イベントの保全に限る（ランキング設計の恒常SQS非採用を維持した補完案）。イベントbodyはjobId/対象大会など非機密の参照のみ。失敗レコード詳細をユーザー向けに公開しない。配信/実行失敗の両経路を故意にDEVで発生させ、通知・メッセージ保存・再実行・二重配布防止を試験。スケジュールOFFだけでは既配信イベントは止まらない。機能停止フラグ・状態ガードも併用。

### 5.3 集計・報酬障害時

1. OPEN→SETTLINGを条件更新。受理済みPLAYの検証完了後、元テーブルENTRYの確定スナップショットで全順位を計算。GSIは候補/表示、正式集計の唯一の根拠にしない。
2. 大会版/コース/確定順位・報酬を固定し、リース・チェックポイントを保持。冪等REWARDキーと取引トランザクションでLUX/EXP/HINTを発行。端末ACKを待たずサーバー発行を確定。
3. 途中終了時は再実行IDでリースを取得。既処理一意キーの状態/正式内容を照合し、未処理のみ再開。古いリースの書込みを拒否。
4. 全処理完了時CLOSED。失敗時は順位/報酬の確定を偽らずSETTLING、運営通知。前大会の異常を理由に準備済み新大会を無条件停止しない。
5. DLQは元のジョブ形式を解析して安全な再実行を行い、確認後のみ対象メッセージを削除。無条件redrive/直接WALLET編集禁止。部分的成功、二重通知、期限切れ/退会を検証。

### 5.4 問題供給・運営

| 時間 | 内容 |
|---|---|
| 初回リリース前 | 同梱CLASSIC/CHALLENGEの正式数・品質を確定。DAILY30日分360問、月次2か月分80問（4難易度）を登録 |
| 週次 | Generator/Puzzle Studioで次の大会を生成・解答可能性・難易度・重複・表示を審査。非公開S3への新規版登録 |
| 日次00:30 | 供給残数・次開催版/hash・未完了を確認、自動通知。DAILY<=7日、月次14日前未準備で警告 |
| 開始直前 | 正式の4コース全pack、数量、版、hash、取得可否をサーバー確認 |
| 供給不足 | 開催保留、運営通知。未審査問題の即席自動生成・同じ問題の勝手な置換・開催中上書きは禁止 |

問題管理は専用Role、ローカル審査データと配信packを分離。PRIVATE S3、公開拒否、署名URL最長5分（または締切までの早い時刻）。S3キーを版別固定、条件付き作成/役割制限し、開催済み内容を置換しない。過去大会の正式問題packは当面保持。配布キャッシュには答え/運用分析を含めない。問題JSONの更新を通常アプリ起動時に大量通信させない。

保守時間は通常DAILYの00:30〜03:00内で対象バッチ完了後を候補とするが、月次大会は期間中であり全ユーザー停止は前提にしない。締切前後/開始直前の破壊的変更は避ける。無停止/後方互換の変更が基本、影響がある場合は予告し対象機能だけ停止。発生中の競技・購入の救済可否を確認してから実施。

## 6. バックアップ・RPO/RTO・削除（13-15-06）

### 6.1 データごとの保護

| データ | DEV | PROD |
|---|---|---|
| DDB 2テーブル | テストデータ、通常PITRなし。復旧試験期間のみ有効化 | PITR 7日、削除保護、CDK RETAIN（初期案） |
| DBの2GSI・TTL等 | CDKで再現、復旧試験 | restore先で設定/Role/TTL/alarms/PITR等を再適用・検証 |
| S3正式pack | テスト版 | S3 Versioning、版別 immutable key、削除保護、CDK RETAIN。未完multipart 7日でabort、非正式旧版30日候補。正式履歴packは期限切れ対象にしない |
| Git/設計/生成 | Git＋ローカル必要分 | Git履歴/タグ、審査済みcatalog hashを保存。秘密/復号キーはGitに置かない |
| Cognito | テストPool分離 | Pool/client定義はCDK、利用者の実データとtokenはDDB PITRで復旧されないため別扱い |
| Secret | 検証用のみ必要期間 | 環境別、権限/鍵版台帳、削除防止。Apple鍵再発行/必要時復旧手順 |
| 端末SQLite | DEV構成でmigration試験 | 同期済みバックアップからの復元、未同期差分は端末outboxが唯一の根拠 |
| CloudWatch | 14日 | 14日。バックアップ目的で個人操作ログを延命しない |

S3のnoncurrent versionなどのライフサイクルはprefix/tagを限定する。正式問題参照がある版を一律期限に掛けない。PITRの短期間は保存期間制限が目的。AWSのPITRは新規テーブルに復元され、最新復元可能時点は通常約5分前、削除済みPITRテーブルは35日保管されるシステムバックアップが作られ得る（公式）。7日にすることで単価が下がるわけではない。手動スナップショットを無期限で増やさない。

### 6.2 RPO/RTO（初期目標）

RPO=どの時点まで復旧できるか、RTO=復旧に要する時間。サービス側の保証ではない。個人運用のため24時間オンコールや即時対応を約束しない。

| 対象 | RPO（目標） | RTO（目標） | 制約 |
|---|---|---|---|
| 通常端末プレイ | 正常に完了したローカル保存まで | 起動可能な状態なら継続 | 端末故障/紛失/削除後は未同期を保証しない |
| 同期済みDB・進捗 | 15分以内の復元ポイント目標 | 4時間以内（対応開始から） | 自動同期は15分周期ではない。PITRの物理時点と未同期期間を区別 |
| 大会・正式資産・課金 | 正式済みの取引・報酬を失わず重複させないことを目標 | 4時間で安全な機能限定復旧、完全照合は24時間目標 | 2表・Apple/Cognitoの整合確認不能時は正式機能の停止継続。RPO=0をDB PITRのみで保証できない |
| 公開pack/設定 | 承認済みversion | 4時間 | hash/設定版、Git/S3履歴 |
| AWSリージョン全体 | 初期は多地域DRなし、復旧可能範囲を実況で判断 | AWS回復＋復旧時間、固定保証なし | ローカル通常プレイ継続、正式資産や競技は止める |

退会者復活/二重付与を避けることが復旧時刻の短縮より優先。認証・データ・外部取引を一括してポイント復元できるとみなさない。安全性未確認のまま別環境へPRODデータをコピーすることは禁止。

### 6.3 退会除外記録（上様の確認が必要な保持例外案）

既存DB設計§8.4の期限付きHMAC照合案を採用候補に具体化。目的はDISASTER RECOVERYで、過去バックアップから退会済みユーザーを復活させないことだけ。通常ゲーム・広告・分析・再識別には利用しない。以下はユーザー削除方針に関わるため、承認/プライバシー通知反映前に本番でこの記録を作成しない。

- PRODデータテーブルのPITRとは独立したS3専用保護bucket/prefixに、HMAC-SHA256(環境別鍵, playerId)、削除操作の一意ID、開始/完了状態、時刻、鍵版を保存する。生playerId、名前、AppleID、取引詳細を記録しない。ハッシュ・HMACを匿名情報と断定しない。
- 認可停止DELETINGを最初に確定した後、本人削除の前に独立保管域へ耐久的な除外writeを行う。DELETINGのまま中断しても再開可能にし、外部記録が未確定の削除を完了と扱わない。S3とDDBの跨サービス原子性がないため段階状態を管理。独立記録の作成/完了状態更新は冪等、失敗で本人を再ACTIVEに戻さない。
- 復旧候補テーブルからplayerIdの照合値を計算し、独立記録の対象はすべて復旧対象外とする（開始済みも禁止）。同じ退会前バックアップから削除中だった認証/逆引き/ENTRY/PLAY/報酬等を取り除き、正式Cognito・Apple状態を照合。
- TTL対象は原則完了後42日。PITR削除時のシステムバックアップ35日等を超えるよう設計し、未完了や例外バックアップが残る場合は復旧可能期間と整合させる。S3のcurrent/noncurrent versionsも期限管理し、バックアップを追加で保持している間は期限と安全確認を別途管理。
- 書込み/復旧照合専用権限と読み取りを厳密制限し、ログに照合値を出さない。通常APIには読み権限不要。保管期限・対象・削除実績を集約で監査する。
- 退会済み記録の完全性が確認できない場合、または上様が例外保持を承認しない場合、過去DBバックアップの無条件PROD昇格は禁止。最新状態の根拠が確認できる項目のみ個別復旧し、安全に再開できない場合は復旧制限を設計レビューへ戻す。

法令上の取引記録保持・Apple購入復元の例外は現行契約/適用法令と整合して確定する。本書は一律保存年限や法的判断をしない。独立除外記録の提案費は13-14の3番目のsecretとS3容量・少量リクエストに計上済み。

### 6.4 復旧Runbook（DB破損/誤操作）

1. 障害の開始点、影響テーブル/取引/大会/端末を記録。対象機能を停止し、新しい正式writeが入らない境界を確定。通常プレイ継続・outbox保持。
2. CloudTrail、正式ジョブ状態、監査可能な取引情報、Cognito/Apple等の最新外部状態から復旧ポイントを選択。必要なら破損中DBも隔離して調査用に保存（必要期間・費用承認）。
3. 2テーブルを同一目標時刻の新規隔離PRODアカウント内テーブルへ復元。公開API接続しない、本番正規名に置換しない。実際の各最新復元可能時刻/対象時刻を確認。
4. CDKのキー/GSI/TTL/暗号/Role/PITR、件数・version・チェックサム、参照整合性を検証。独立削除記録で退会者・削除中・旧deviceGeneration等の失効状態を再適用/照合。
5. AUTHとCognitoのuserSub/session/更新世代、Apple連携有効性、購入TransactionID/所有者/revocation/正式商品/LUX lot、REWARD/ENTRY/SETTLEMENT/ACK、高水位/同期versionを最新信頼できる根拠と照合。PITR後に発生した取引や退会を再適用する。GSIだけで完了判定しない。
6. 正式な新旧証拠が欠ける場合は購入・交換・報酬等を停止したまま個別調査。Appleからの通知/取引履歴と残存DB/端末の許可された再送を検証し、残高をクライアント申告値に戻さない。欠損する消費履歴を推測で再付与しない。
7. 承認済み修復計画の下で接続先を切替え、読み取り→認証→同期→資産→ランキング順に段階再開。正常パス/旧token/重複/退会/競技締切状態を確認。元破損テーブルや復旧候補は目的終了後の期限・請求を管理し、不要な個人データを保持し続けない。
8. 実測RPO/RTO・例外・残件を記録。退会除外、正式資産の再適用・二重付与なしの再現テストを追加。

初期のPITR復旧範囲で2表やCognito/Appleを原子的に戻す手段はない。最新の正式取引証跡が失われた場合に安全な再開を保証できる独立証跡/照合方式の十分性は13-16のリリースゲートとし、必要なら限定ジャーナル設計・費用・削除方針を追加承認する。公式通知ログやCloudWatchを完全な台帳の代用とみなさない。

## 7. 障害・セキュリティ・緊急停止（13-15-07）

### 7.1 重要度・連絡

| 重要度 | 例 | 初動目標（検知/確認後、個人運用の努力目標） |
|---|---|---|
| CRITICAL | 鍵漏洩、正式資産破損、退会復活、PROD侵害 | 即時通知、確認次第機能停止/権限失効 |
| HIGH | API継続障害、集計失敗、未配布、DLQ滞留 | 通知確認後1時間以内の調査開始目標 |
| WARNING | API急増、供給不足、予算80%、性能劣化 | 当日確認 |
| INFO | 単発正常エラー、拒否済み再送 | ログ、定例確認 |

SNSメール+Billingメールを基本。連絡先/代替手段は上様が決定し、深夜帯や不在時に24時間有人対応を保証しない。担当不在でも自動で不正な正式処理を続けない状態制御を優先。

### 7.2 緊急停止の最小実装

追加のポーリングAPI/有料設定サービスを作らず、型付きサーバー設定（CDK/Lambda設定、安全な運営手順）と既存応答への機能状態を利用。変更で機密値は更新しない。フラグの候補：
- registrationEnabled, authNewSessionEnabled（必要な救済経路は別）
- syncWriteEnabled, restoreEnabled
- rankingEntryEnabled, rankingPlayStartEnabled, rankingNewResultEnabled, rankingSettlementEnabled
- purchaseStartEnabled, purchaseGrantEnabled, luxRedemptionEnabled
- adConfig（既存GET /meから取得、キャッシュ遅延がある）
- deletionEnabledは原則維持、必要に応じ安全な削除処理だけ隔離

通常の認可/条件式の後、影響機能の新規正式操作を拒否する。停止中でも既確定結果の照会、購入済み取引の検証/救済（侵害のある付与は保留）、未同期差分の保持、退会、認証失効等を安全に区別。端末フラグは即時反映を保証しないため、サーバー側正式操作のガードが必須。AWS Gateway route抑止/限定同時実行の引下げは急増時の補助手段。既に実行中のLambda/既配信ジョブは止まらない可能性があり、確定write境界の状態条件と二段階再開を使う。緊急時の手動操作は事後IaCへ反映。

| ケース | 初動 | 再開条件 |
|---|---|---|
| APIコスト急増 | 実績・路由・認証失敗・特定操作確認。対象rate/concurrency/throttle、必要なら新規受付停止 | 誤制限を確認、正常負荷・費用監視正常 |
| Ranking障害 | 該当大会/機能を安全停止、未確定表示、受理済み結果保全 | frozen rank・件数・報酬台帳の照合 |
| IAP/通知障害 | 新規購入を抑止、既決済のunfinishedと通知を安全に保持/再取得 | 公式JWS/取引状態・付与一意性/返金/復元を検証 |
| Sync障害 | 書込/復元を必要範囲保留、outbox永続化 | ACK/旧世代/高水位、重複成功を検証 |
| credential漏洩 | role/session/key失効、漏洩経路遮断、CloudTrail確認 | 新鍵・権限修正、実行/資産/削除検証 |
| AWS広域障害 | オンライン機能は停止/案内。通常ゲーム維持 | AWS復旧、データ整合確認後段階再開 |

ユーザー影響・調査根拠・判断・時刻・ロール変更・未確定項目をインシデント台帳へ記録。CRITICALでは適用法令/契約の通知要件を確認し対応（法的判断は別途）。アラームだけで自動BAN/全消去はしない。

### 7.3 購入/Apple通知・広告の定常運用

Apple Notifications V2を既存24本とは別のApple専用受信口として扱う。環境別URL、正規Apple署名/JWS証明書検証、bundleId/environment/appAppleId等の整合、notificationUUID/transactionIdで冪等化。署名検証前から外部入力を信頼しない。正常受理・永続処理前に成功として消さない。Appleの再送/Notification History等の取得を利用して欠損復旧、実装時に最新Apple仕様で検証。
- App Store Connectの取引、正式台帳、返金通知、未完了課金を定例で照合。誤回収/二重付与、退会復活を禁止。購入lot/消費履歴、購入元ごとの残存、REFUND_REVERSEDの実回収分の規約を維持。
- Appleの正当な返金判断を反映。ユーザーからの問い合わせは公式申請案内と復旧手順へ、運営が無根拠にLUXを増減しない。
- AdMob配信停止/同意不足/在庫なしは通常ゲーム継続。テストはGoogle提供demo広告/登録済みtest device、実広告を自分や知人で意図的に回さない。
- SDKアップデート時にUMP/ATT、プライバシー開示、年齢、音響、広告復帰、版管理を再試験。アプリ秘密/Apple決済鍵をAdMobへ送らない。

## 8. iOSリリース・審査（13-15-08）

### 8.1 順序と予算

1. Windowsで本実装/ローカル自動テスト、AWS DEVの実API結合、生成/問題品質検証。開発中はCodemagicを毎変更で回さない。
2. ネイティブブリッジ（SQLite、鍵・Apple sign in、App Attest候補、StoreKit 2、AdMob、同意/音声/OS復帰）の採用版/API/xcodeproj/SPMを確認。Capacitor既存9.2.0、SQLite9.0.0から根拠なく更新しない。AdMob9.1.1及びApple公式Node library 4.0.0は候補メタデータのみであり実装・採用確定ではない。
3. Apple Developer Program加入（費用/本人情報の表示等を上様が確認後）、App Store Connect App/Bundle ID/Capabilities/署名/契約・税務・銀行・Sandbox/4商品管理。個人名公開についても確認する。
4. Codemagic個人macOS M2無償枠の残量・billing確認。手動署名ビルド、DEVのBundle IDとApp Store Connect/Sandbox設定を確認。TestFlightへアップロードできる署名構成の実現性を確認。実機でDebugが必要なら借用Macで切分け。
5. 自身のiPhone（iOSバージョン・OS対応範囲は現物を再確認）＋可能なら小型/標準/大型のシミュレータまたは他端末でテスト。Simulatorやunsigned成功を実機合格と扱わない。
6. DEVの実端末/Sandboxテスト完了後、同一ソースSHAと版管理済みPROD設定でプロダクション用リソース/Apple設定を構築・smoke。最終署名ビルド、TestFlight上で本番配布候補の動作・環境・識別を確認。Sandbox購入を本番資産に混入させない。
7. App Store Connectへ提出、審査結果/修正を管理、上様がリリースを承認。初回リリースは手動リリース選択を候補（公開前smoke/サポート体制確認）。

初期のTestFlight DEVとPRODは別Bundle ID・別アプリ構成が必要。App Store配布の同一バイナリ内でAWS DEV/PRODをユーザー操作で切り替える隠し設定を置かない。正式配布候補でのTestFlight Sandbox挙動はApple仕様で確認し、検証用取引が本番ウォレットへ混ざらないよう設計（環境別の台帳/API判定、必要なテスト専用アカウント/サーバー経路、公開版で無効化）する。実際のAppleアプリ登録/購入環境の構成は13-16で最終確認。

### 8.2 端末・総合試験ゲート

| 分類 | リリース必須確認 |
|---|---|
| 描画・UX | HOME/PLAY/CLEARスクロールなし、Safe Area、大型/小型、タッチ/描画、60fps目標、音/広告/バックグラウンド復帰、日英 |
| ローカルDB | iOS native SQLiteでwrite→force close→reopen、原子migration、旧JEM/GEM→LUXの設計に沿う安全な移行、未同期outbox/ACK |
| 認証 | Secure Enclave/Keychain実鍵・P-256形式・署名、端末ロック、再インストール、バックアップ、旧世代/旧token拒否、実Cognito rotation |
| アカウント | Apple任意連携/解除/移行・本人確認・バックアップ・退会（ゲスト/連携済み）、App Attest採用判断 |
| 同期 | 通常通信0、dirty/条件同期、オフライン→復旧、通信切断→再送、複数報酬ACK・購入済み消費・移行世代の一体性 |
| 競技 | 3/10問×4コース、時刻・開始/締切、hash、競技中広告0、操作記録/正式時間、結果再送、GSI/元表順位、再エントリー、報酬、配布中退会、月初並行 |
| 課金 | 実StoreKit Sandbox4商品、pending/cancel/finish/unfinished、正当な復元（別ゲームID含む）、署名/Apple CA/通知V2、重複/返金/再付与拒否、正式LUX残高 |
| 広告 | SDKの実Xcode/SPMビルド、test ads/UMP/必要時ATT、600/300/900秒、広告削除、任意報酬、音/画面/タイマー・失敗復帰 |
| セキュリティ | セキュリティ設計の受入試験、最小権限、秘密検査、脆弱性、環境分離、異常入力、リプレイ |
| 運用 | 予算通知、アラーム、Scheduler配信/実行失敗、復旧演習、安全退会再適用、DEV負荷・費用換算 |
| ストア | 実際のSDK設定/Manifest/Privacy Label、審査手順、公式Web、年齢区分、契約/商品、サポート、app-ads.txt |

実機で未検証の項目はすべて未完として残す。実機がない段階で一括合格扱いしない。確認結果はテストCase ID、commit、build、iOS/device、環境、期待/実際、担当、実施日を記録（機密・実個人情報はマスク）。

### 8.3 公式サイト・AdMob・審査持ち物

ゲームprivate repoとは別のpublic repoのGitHub Pagesユーザーサイトを第一候補（無償・標準HTTPSホスト）。公開ファイルは index.html、privacy.html、terms.html、support.html、app-ads.txt のみを基本とする。開発者情報/ゲーム紹介/日英プライバシー・規約/問い合わせ/返金案内/不適切広告報告。実際の販売者行を指定されたホストルートで取得できるようにし、ストア掲載URLでAdMobのクローラ確認。ゲームソース、問題解答、AWS機密、個人データを公開しない。公開前の文言/年齢/法令・SDK契約/Apple・Google最新版の審査要件は別途確認する。

- App Store：アプリ名、説明、subtitle/keyword、アイコン、各対象スクリーンショット、サポート/プライバシーURL、年齢質問、配布地域、価格、バージョン/build番号、審査連絡先、ゲスト利用/ランキング/課金/削除のレビュー手順、テスト方法、IAP審査素材。
- Apple：アプリ内削除/購入復元、正しいlocalized価格、Privacy Nutrition Labels、PrivacyInfo.xcprivacy/required reason API/SDK署名（実報告を根拠）、連携解除、IAP商品、Paid Apps契約、Small Business申請の可否。
- AdMob：アプリ・広告ユニット、テスト端末、プライバシーと同意設定、広告年齢/カテゴリ、app-ads.txt、app readiness review。
- 仕様上の広告削除・LUX消費/返金/競技公平性の説明。実在しないURL・収益・機能、未検証の「個人情報一切なし」を公開しない。
- Apple手数料・登録料・Codemagic・GitHubは13-14で定めた確認工程を経る。Apple/Googleの加入や有料機能は書面の作成によって開始しない。

### 8.4 リリース台帳・切戻し

記録：app version/buildNumber、Git SHA/tag、infra SHA/environment、DB/SQLite migration version、商品/広告設定版、問題catalog hash、Xcode/Node/SDK版、CI/受入結果、審査ID/公開日時、対応可能最低アプリ版、担当、障害連絡先。

初回は監視/予算/メール/緊急停止/サポート導線を確認後に公開。リリース後の異常時は新規受付停止・安全なローカルプレイ維持、サーバー互換維持、必要なら配信停止/修正版提出。アプリアップデートだけで既存iPhone端末を一斉更新できない。重大な互換性/セキュリティ理由がある場合のみ旧版のオンライン機能制限を設計し、未同期消失や強制退会を避ける。

## 9. 日次・週次・月次保守（13-15-09）

| 頻度 | 確認事項 | 手段 |
|---|---|---|
| 初週日次、その後週次 | AWS請求/予測、予算%、API/Scheduler/DDB/Secrets等の異常 | Billing/Cost Explorer UI、CloudWatch |
| 毎日自動 | 大会終了/開始・00:30復旧・問題供給、DLQ/障害通知 | Scheduler、状態台帳、SNS |
| 毎週 | 供給残数・問題審査/登録、未確定購入・返金/問い合わせ、エラー、プロダクトの依存脆弱性 | Studio/Generator、運営台帳、AdMob/ASC |
| 毎月 | AWS/広告/課金実績、MAU/DAU、実計算単位・ストレージ推移、予算再計算、署名/鍵有効期間 | 13-14台帳、管理画面 |
| 四半期又は重要変更時 | 復旧演習・権限確認・退会除外・契約/SDK/セキュリティレビュー | 合成データのDEV演習。費用許可後に本番相当隔離環境 |
| 年次 | Apple更新、契約/銀行/税務情報、外部サービス条件、サポート・プライバシー更新 | アカウント管理、ユーザー承認 |

運用台帳の例：docs/operations/（非機密の手順・テンプレート・集約結果のみ）、機密/個人データを含むインシデント資料は権限管理された保管域、公開PagesやGitに無条件で置かない。個人情報を不要に残す分析基盤は初期非採用。

## 10. 受入条件・実装への引継ぎ

| ID | 条件 | 状態 |
|---|---|---|
| OPS-01 | DEV/PRODアカウント・issuer/client・Bundle ID・DB/S3/Secret混用拒否 | 未構築・試験前 |
| OPS-02 | CDK/CI OIDC/権限/保護・dev/prod分離、信頼済みSHAのみ | 未実装 |
| OPS-03 | 費用・Free Tier・有料リソース・通知確認、PoC権限整理 | PoC通知のみ報告済み、本番未確認 |
| OPS-04 | 実警告メール/復旧通知・ログRedaction・CloudTrailの必要地域 | 未実装 |
| OPS-05 | Scheduler配信失敗/Lambda実行失敗、DLQ、チェックポイント、月初並行 | 冪等性PoCの一部合格、全体未実装 |
| OPS-06 | PITR復元/両DB＋Cognito/Apple照合、削除除外と正式資産の安全復旧 | 未実装、保持例外/証跡方式レビュー |
| OPS-07 | ビルド/署名/StoreKit/AdMob/実機テスト、Apple通知 | unsignedのみ成功、残項目未完 |
| OPS-08 | 公式サイト/審査/プライバシー/4商品/広告設定 | 未実施 |
| OPS-09 | 需要モデル・負荷/費用測定・機能停止Runbook演習 | 未実施 |

### 10.1 実装順序（13-16で確定）

1. 最新developのコミット・設計MD・PoCパッチ適用状態をGitで確認。古いZIPのLite→Essentials/IAM修正を上書きしない。PoC差分結果・残件の棚卸し。
2. 最終整合レビュー（13-16）：LUX移行、24 API＋外部Apple通知、正式DTO/schema、PoC受入、DEV/PROD分離、RPO/RTO/削除例外/課金証跡、秘密保管と価格、最低対応iOS、問題数と供給。
3. DEVアカウント/CI/infra/auth backend（最小機能）→実API→client/SQLite認証・同期/復元・削除。
4. ランキングAPI/pack/バッチ、期限・スコア・正式報酬・復旧。
5. 課金台帳・StoreKit/Apple実検証・AdMob/広告設定、iOSネイティブ総合、監視。
6. 問題制作/審査/公式サイト準備を進行、DEV総合/負荷・費用・復旧試験、署名実機、Apple/Google設定。
7. PROD構築・安全確認・署名候補・TestFlight、App Store審査、リリース承認。

### 10.2 設計決定台帳

| ID | 内容 | 状態 |
|---|---|---|
| OPS-ADR-01 | Organizations管理/DEV/PROD・東京単一リージョン | 既存確定 |
| OPS-ADR-02 | Identity Center MFA / temporary CLI / GitHub OIDC | 既存確定、移行未実施 |
| OPS-ADR-03 | develop直接push＋CI、main手動本番、Codemagic手動署名 | 既存方針＋具体案 |
| OPS-ADR-04 | ログ14日、PROD PITR7日、DB/S3保持/保護 | 既存初期案を採用候補 |
| OPS-ADR-05 | 12 PRODアラームメトリクス/6 custom、4 DEV/2 custom、SNS | 提案、synthと費用検査 |
| OPS-ADR-06 | Scheduler 3回/900秒、Lambda 2回/900秒、失敗SQS14日 | 具体提案、障害PoC |
| OPS-ADR-07 | RPO/RTO・独立削除除外42日・復旧照合 | 提案、ユーザー承認/復旧試験が必要 |
| OPS-ADR-08 | 正式取引/競技履歴の復旧完全性担保の追加証跡 | 最終レビューゲート。確保できない場合は不安全な復旧禁止 |
| OPS-ADR-09 | 無償Pages公式サイト、Codemagic個人M2、Apple加入・TestFlight | 具体提案、外部契約/実機前 |
| OPS-ADR-10 | 個人運用の優先度・対応目標、24h有人保証なし | 提案 |

PHASE 13-15の設計書は完成。設計上の追加パラメータと削除例外を承認後、13-16で他設計との差分・残り技術PoC/受入条件を統合する。未実施の運用構築・実機試験・審査承認を合格扱いしない。

## 11. 参照資料・改訂履歴

プロジェクト：architecture_v0.2 §4/5/7、API設計、DB設計§4/8、local_sync設計、ranking設計§2/7、security設計§6/7/8、monetization設計§6/7/8、同日作成のcost_design_v0.1、PoC資料 PHASE13-13-02〜05。既存ローカル資料とユーザー報告を参照（最新HEADの再取得は実装前）。

公式技術資料（2026-12-22 JST参照、継続更新文書）：
- Organizations/請求: https://docs.aws.amazon.com/organizations/latest/userguide/pricing.html
- IAM Identity Center: https://aws.amazon.com/jp/iam/identity-center/faqs/
- GitHub OIDC AWS: https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws
- GitHub plans: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- DynamoDB PITR: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/PointInTimeRecovery_Howitworks.html
- DynamoDB UpdateContinuousBackups: https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_UpdateContinuousBackups.html
- DynamoDB max throughput: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode-max-throughput.html
- Scheduler RetryPolicy: https://docs.aws.amazon.com/scheduler/latest/APIReference/API_RetryPolicy.html
- Lambda async error handling: https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-configuring.html
- Lambda async destinations: https://docs.aws.amazon.com/lambda/latest/api/API_PutFunctionEventInvokeConfig.html
- CloudWatch pricing: https://aws.amazon.com/cloudwatch/pricing/
- AWS Budgets: https://aws.amazon.com/jp/aws-cost-management/aws-budgets/pricing/
- Codemagic pricing: https://docs.codemagic.io/billing/pricing/
- Apple Developer membership: https://developer.apple.com/jp/programs/whats-included/
- AdMob test ads: https://support.google.com/admob/answer/9388275
- AdMob invalid traffic: https://support.google.com/admob/answer/6197403

Apple通知の最新仕様、ストアプライバシー/審査/広告要件、CDK bootstrap policy、S3 lifecycle・CloudTrail具体構成等は本番実装時に公式ドキュメントへ再照合（方向性は既存設計を継承、現行APIの具体仕様をここで検証済みとはしない）。

| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-12-22 | 初版。環境、CI、監視、ジョブ、復旧、運用、実機・公開フロー |
