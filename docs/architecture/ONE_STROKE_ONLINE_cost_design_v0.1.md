# ONE STROKE ONLINE — コスト・収益試算設計書

| 項目 | 内容 |
|---|---|
| 工程 | PHASE 13-14 |
| 版 | v0.1 |
| 作成日 | 2026-12-22 JST |
| 状態 | 設計案完成・承認待ち／本番実測前 |
| 配置先 | docs/architecture/ |
| 対象 | iOS v1、DEV・PROD、AWS東京リージョン |

## 0. 目的・既存設計との関係

本書は既存のアーキテクチャ、API、DB、ローカル同期、大会、セキュリティ、広告・収益化の7設計書（同ディレクトリ）およびPHASE 13-13-02〜05のPoCを前提にする。仕様・商品・広告頻度・競技ルールを変更する工程ではない。古いJEM/GEM表記はLUXへ統合する（13-12優先、13-16で横展開確認）。

「Local First × Minimal Backend」、固定問題同梱、通常プレイAPI 0回、変更分同期、オンデマンドDB、AWS常時サーバー0台を維持する。個人開発として、売上0円の期間も維持可能な支出を目指す。課金額や売上の保証ではない。

- **確定済み目標**：開発・テストAWS月100円以内、初期100 MAUのPROD月300円以内、設計規模1,000 MAUのPROD月1,000円以内（上位設計§4.1）。
- **試算の前提値**：MAUの30%がDAU、同時利用はDAUの10%、1日10プレイ、30日/月。変更可能な負荷モデルであり実績値ではない。
- **未検証**：本番のAPI回数、DynamoDB消費容量、データサイズ、広告収益、税、ユーザー継続率等。PoCは技術成立性の根拠であり費用実測の代替ではない。
- **通貨**：1 USD=150円、支払額見積用に10%の追加余裕（税・為替等に備える係数）を置くため、以下のAWS表は165円/USDで換算。10%は課税額確定を意味しない。実際の請求先・税・換算は明細に従う。120/150/180円等で感度確認する。
- 利用中の既存AWSサービス（Glue/KMS等）とゲームの費用を混同しない。既存環境は無断削除しない。

## 1. 費用構造（13-14-01）

| サービス | 採用 | 主な課金要素・抑制方針 |
|---|---|---|
| AWS Organizations / IAM Identity Center / IAM | 採用 | 機能自体の追加費用なし。各アカウントのサービス利用は課金 |
| Cognito User Pool Essentials | 採用 | MAU。直接認証/ソーシャル認証の通常枠を前提。Refresh token rotation必須のためLiteへ戻さない |
| API Gateway HTTP API | 採用 | 受信リクエスト・転送量。REST APIや単独の状態ポーリングなし |
| Lambda | 採用 | リクエスト、メモリ×実行時間。予約同時実行は上限制御用、Provisioned Concurrencyは初期不要 |
| DynamoDB Standard | 採用 | 読み書きユニット・保存・GSI・PITR。USER/RANKINGの2テーブル/環境、On-demand |
| S3 Standard | 採用 | 非公開大会pack、IaC成果物、復旧用最小記録。保存・GET/PUT/LIST・外向き転送 |
| EventBridge Scheduler | 採用 | 5種類の予定起動・再試行。ユーザーごとのスケジュールなし |
| CloudWatch / SNS / SQS | 採用 | ログ取込/保存、メトリクスとアラーム、メール通知、失敗イベント用の小規模DLQ |
| Secrets Manager / KMS | 採用 | Apple連携鍵、App Store Server API鍵、削除復旧照合鍵。用途別権限。原則AWS管理キーを使用し独自CMKは必要時のみ |
| CloudTrail | 採用 | 管理イベント履歴を基本、長期監査用trail/データイベント等を追加する際は費用確認 |
| AWS Budgets | 採用 | 通知予算は無償。メールレポート/有料アクションは初期非採用 |
| CDK / CloudFormation | 採用 | 通常のAWSリソース管理そのものに固定費を置かず、bootstrap S3/ECR等実リソースを計上 |
| GitHub / Pages | 採用 | ゲームprivate repo維持、公式サイトのみ独立public repo。Actions使用量・プランを別途監視 |
| Codemagic | 採用 | iOS署名・配信時のビルド分。PoCの追加unsigned buildは当面不要 |
| Apple Developer Program | リリース必須 | 年会費、App Storeデジタル商品の手数料 |
| Google AdMob | 採用 | 初期SDK/アカウントに有料契約を前提としない。売上は実配信の結果、未登録段階ではゼロとして管理 |

非採用：EC2/ECS/NAT Gateway/ALB/常設RDS/Redis、常時稼働監視サーバー、WAF、CloudFront、Route 53独自ドメイン、Step Functions、専用分析SaaS、有償広告SDK。将来必要時は差分見積りとユーザー承認を経る。CDKの依存から意図せず作られないことを検査。

## 2. 単価台帳（13-14-02）

2026-12-22に公開資料を参照。地域別料金表が動的表示の箇所は2025〜2026年公開の東京料金の照合資料も使用した。見積時点での単価入力であり、全SKUの現在の東京価格を直接Price List APIや実アカウントで取得した結果ではない。DEV/PROD構築前に公式AWS Pricing CalculatorまたはPrice Listで再照合する。すべてUSD、税別。

| ID | 課金項目 | 試算用単価 | 無料枠の取扱い | 出典 |
|---|---|---:|---|---|
| P01 | Cognito Essentials | 0.015/MAU | 直接/ソーシャル認証の月10,000 MAU枠を組織合計で考慮。SAML/OIDC企業フェデレーション、M2M、SMS等は別料金、未採用 | R01 |
| P02 | HTTP API | 1.29/100万課金リクエスト | 期間/加入条件付き無料やクレジットを算入しない | R02, R21 |
| P03 | Lambda request | 0.20/100万 | 月100万リクエスト | R03, R22 |
| P04 | Lambda x86 duration | 0.0000166667/GB秒 | 月400,000 GB秒 | R03, R22 |
| P05 | DynamoDB write | 0.715/100万WRU | On-demandの読み書きを無料とみなさない | R04, R23 |
| P06 | DynamoDB read | 0.1425/100万RRU | 同上 | R04, R23 |
| P07 | DynamoDB Standard storage | 0.285/GB月 | Standardの25 GB無料枠が残る条件の場合 | R04, R23 |
| P08 | DynamoDB PITR | 0.228/GB月 | 無料換算しない。7日でも35日でも期間で単価減にならない | R04, R05, R24 |
| P09 | S3 Standard | 0.025/GB月 | 一時的無料枠は算入しない | R06, R25 |
| P10 | S3 GET | 0.00037/1,000 | 同上 | R06, R25 |
| P11 | S3 PUT/COPY/POST/LIST | 0.0047/1,000 | 同上 | R06, R25 |
| P12 | 外向きインターネット転送 | 0.15/GB（予算上の保守的仮単価、東京SKU再確認） | AWS対象サービス合算100 GB/月の枠が利用可の場合0 | R06 |
| P13 | Scheduler | 1/100万（見積用） | 月1,400万回 | R07 |
| P14 | CloudWatch Logs取込 | 0.76/GB | 取込/保存/検索の対象無料枠5 GBを利用できる場合。ログクエリも無料と断定しない | R08, R26 |
| P15 | CloudWatch Logs保存 | 0.033/GB月 | 同上。課金計算は保存量に対して | R08, R26 |
| P16 | カスタムメトリクス | 0.30/個月 | 月10メトリクスの対象枠 | R08, R27 |
| P17 | 標準解像度アラーム | 0.10/アラームメトリクス月（見積単価要照合） | 直接メトリクス利用の対象10枠。式/複数メトリクス/高解像度の課金に注意 | R08 |
| P18 | Secrets Manager | 0.40/secret月 + 0.05/10,000 API call（予算単価） | 試用期間を算入しない。保有時間に応じた料金。環境ごとに計数 | R09 |
| P19 | KMS | AWS管理キーの保有料0、リクエスト費は別。CMK追加時1 USD/月/キーを基準に再見積り、回転等の追加費にも注意 | 対象リクエスト無料枠と実際の暗号利用方式の確認 | R10 |
| P20 | SNS/SQS/CloudTrail等 | 少量の監視・復旧費の予備枠0.10/月（公式単価ではない） | 対象のメッセージ/履歴無料条件。追加trail/S3検索等は別 | R11, R12 |

無料枠の要点：
1. AWSの新規顧客向け制度は2025-07-15に変更された。現在の利用プラン、開設日、組織単位の集計、共有無料枠の残量をBilling/Free Tierで確認する。クレジットは当てにしない。
2. Cognitoだけは本作で実際に使う認証方式とEssentialsの対象枠を確認した上で適用。DEV・PROD・既存アカウントの対象MAUを単純に二重割引しない。アプリMAU≠請求MAUである（認証/refresh等の実活動、複数Pool等を確認）。
3. HTTP APIの課金数はHTTPの送信サイズ単位（512 KB単位等）、拒否/再試行も含めサービス実績で測る。DynamoDBは1 KB書込、4 KB読込の丸め、トランザクションは対象操作の2倍、GSI更新・再書込も数える。API件数とDB単位は別。
4. 監視無料枠は合算の残量と課金対象を確認する。無料枠を使い切った場合のストレス試算を§4に別掲。

## 3. 月間利用量モデル（13-14-03）

### 3.1 基本式・API回数

M=ゲームMAU、D=MAU×0.30×30（アクティブな延べ人日）。DAUは100/1000/10000 MAUで30/300/3000人。同期設定は旧設計の15分条件、正式情報取得は30分条件を維持し、定期ポーリングではない。

| 1アクティブ人日あたり | API数（平均仮定） | 説明 |
|---|---:|---|
| CLASSIC/CHALLENGE操作・開始・クリア | 0 | 10プレイでもサーバー0 |
| No.14 差分同期 | 2 | dirty/outboxがある契機のみ |
| No.12 正式情報 | 2 | 起動/必要な画面復帰等 |
| No.16/17/21/22 大会情報/順位/履歴 | 2 | 明示的な画面操作、ページング |
| No.18/19/20 競技参加・開始・結果 | 1.5 | 1人日0.5大会セッション×3回。再挑戦は実測 |
| その他（初回登録、再認証、購入、交換、プロフィール等） | 0.5 | 平均化。Cognito直接通信はAPIとは別 |
| 計 | 8 | 統計的仮定であり機能上限ではない |

追加20%を再試行、手動、登録増、Apple外部通知、異常入力等の余裕とする（攻撃耐性を保証しない）。
- HTTP課金リクエスト H = D×8×1.2（平均1課金単位/呼出）。
- Lambda呼出 L = H×1.4+200。追加40%はCognitoトリガー等、200は92予定起動/月（30日×3+月次2）と分割/再試行込みの実行仮定。
- Lambda GB秒 G = L×0.5 GB×0.3秒+500 GB秒（重いバッチの追加枠）。課金時間は個々の関数で実測する。
- AWSの同期/非同期課金サイズ、Lambda実行時間は実際の課金単位に合わせて補正。

### 3.2 DB・容量・転送量

| 項目 | 式/初期仮定 |
|---|---|
| DynamoDB WRU | D×120×1.2。例：2同期×32、0.5競技×80、その他6、報酬・バッチ8＝118を120に丸める。ブロック再書込・トランザクション・GSI・レート制御込みの仮値 |
| DynamoDB RRU | D×80×1.2。検証・強整合読込・ページング・集計込みの概算 |
| DB保存容量 B | 0.25+0.002×M GB（状態/進捗・GSI・競技/購入履歴等込みの初期予算仮定）。累計登録者と過去大会履歴で増えるのでMAU比例を永続前提にしない |
| PITR対象 | Bを保守的に採用（実際はベーステーブル＋LSI。GSI分は別に除外測定） |
| S3保存 | 1 GB（pack/版・bootstrap・期限付き復旧証跡など合算） |
| S3 GET | D×0.5×1.2+1,000（配信＋サーバー検証）。PUT/LIST等300/月 |
| 外向き転送 GB | (H×0.01 MB + D×0.5×1.2×0.25 MB)/1000。平均レスポンス10 KB、pack平均250 KB。復元・大きな競技結果等は負荷測定で補正 |
| ログ取込 GB | L×0.002 MB/1000（平均2 KB/呼出、アクセスログ含む仮定）。保存は実際の圧縮率・14日保持で測定 |
| 秘密設定 | PROD 3 secret（Apple2種＋復旧除外照合キー1種）、取得回数1,000+0.01×H |
| 監視 | PROD 12課金アラームメトリクス枠、custom 6。ルート個別やプレイヤー単位dimensionは作らない |

復旧照合キーは運用設計の保持例外案が承認された場合のみ作成する。S3復旧用記録も同前。デフォルトで有料の永続機能を増やさない。実測誤差に備えて別途予備枠0.10 USD/月を計上するが、これが最大費用とは限らない。

### 3.3 モデル算出値

| 項目 | 100 MAU | 1,000 MAU | 10,000 MAU（参考） |
|---|---:|---:|---:|
| DAU | 30 | 300 | 3,000 |
| 延べ人日 | 900 | 9,000 | 90,000 |
| 通常プレイ | 9,000 | 90,000 | 900,000 |
| HTTP API | 8,640 | 86,400 | 864,000 |
| Lambda呼出 | 12,296 | 121,160 | 1,209,800 |
| Lambda GB秒 | 2,344.4 | 18,674 | 181,970 |
| WRU | 129,600 | 1,296,000 | 12,960,000 |
| RRU | 86,400 | 864,000 | 8,640,000 |
| DB容量GB | 0.45 | 2.25 | 20.25 |
| S3 GET | 1,540 | 6,400 | 55,000 |
| 転送GB | 0.2214 | 2.214 | 22.14 |
| ログ取込GB | 0.024592 | 0.24232 | 2.4196 |

10,000 MAUは現在の設計負荷目標を超える参考であり、スループット保証ではない。

## 4. 月額試算（13-14-04）

### 4.1 PROD単体：対象無料枠が残るケース

HTTP APIの期間付き無料・クレジットなし。CognitoはDEV 10 MAUの利用を仮定し、PROD請求の見積りに先に残枠を割り当てる。CloudWatch等の他環境による枠消費は§4.3で調整。USD表示は丸め、合計は丸め前。

| 項目 | 100 MAU | 1,000 MAU | 10,000 MAU |
|---|---:|---:|---:|
| HTTP API | 0.0111 | 0.1115 | 1.1146 |
| DynamoDB読み書き | 0.1050 | 1.0498 | 10.4976 |
| DynamoDB保存（枠内） | 0 | 0 | 0 |
| PITR | 0.1026 | 0.5130 | 4.6170 |
| S3保存/GET/PUT | 0.0270 | 0.0288 | 0.0468 |
| Secrets Manager（3個+取得） | 1.2054 | 1.2093 | 1.2482 |
| Cognito | 0 | 0 | 0.1500 |
| Lambda | 0 | 0 | 0.0420 |
| CloudWatch（12-10=2課金分） | 0.2000 | 0.2000 | 0.2000 |
| 転送・Scheduler | 0 | 0 | 0 |
| その他予備枠 | 0.1000 | 0.1000 | 0.1000 |
| 合計 USD | 1.7511 | 3.2123 | 18.0161 |
| 月額円（165円換算） | 約289円 | 約530円 | 約2,973円 |
| 既存目標との比較 | 300円以内・余裕小 | 1,000円以内 | 拡張時再見積 |

PITRの7日化は費用削減ではない。100 MAU時は秘密3個と監視費が主因。保護機構を削って無理に目標内へ収めず、実額が超過しそうなら設計目標を再承認する。

### 4.2 無料枠を他用途で消費している感度ケース

同じ負荷で、Cognitoの対象無料枠も残らず、Lambda・DynamoDB保存・CloudWatch・転送等をすべて有償とする仮定（アカウントの現在状態を断定しない）。CloudWatchは12×0.10＋6×0.30＋ログ取込＋取込量の半分を月平均保存量として課金。小額Scheduler・KMS・通知等は予備枠に含める。

| M | 概算USD | 月額円（165円/USD） |
|---|---:|---:|
| 100 | 6.2732 | 約1,035 |
| 1,000 | 22.5093 | 約3,714 |
| 10,000 | 184.8700 | 約30,504 |

Cognitoは10,000 MAUを超えると1,000追加認証MAUで15 USD/月増える。50,000/100,000 MAU時は設計見直しを要する。想定よりWRUが4倍の場合、1000 MAUの基準WRU費0.92664 USDに追加2.77992 USD（約459円）が発生。予算前提を超える前にブロックサイズと呼出回数を検証する。

### 4.3 DEV・PoC・組織合算

DEVは10テストMAU、2,000 HTTPリクエスト、5,000 Lambda呼出/750 GB秒、50,000 WRU/50,000 RRU、DB 0.1 GB、S3 0.2 GB+GET/PUT少量、PITRなし・本番前復旧試験時のみ有効化、アラーム4課金メトリクス・custom 2の仮定。

- 無料枠が残り、Appleの鍵・削除復旧鍵を未作成：HTTP $0.00258＋DDB $0.042875＋S3/通知等の少量・予備$0.11 ≒ $0.1555（約26円）。
- PRODと同時稼働しDEVの4アラームすべてが超過課金となる場合、さらに$0.40（約66円）。計約92円。
- 3 secretをDEVにも1か月常設するとさらに$1.20（約198円、取得別）。DEV100円目標は超過する。実機/Apple検証時のみ作成、不要時は安全に整理（必要な鍵の失効・復元計画と合わせる）。必要なDEV検証費は事前に例外承認。PRODや使用中の秘密は削除しない。
- 通常月のPROD+DEV合計（上記の共有監視枠条件）：100 MAU時約381円、1,000 MAU時約622円。年会費・その他用途は別。実際はアカウント単位の無料枠配分に依存。
- 既存のPoCスタック oso-auth-poc-access はIAM/CFのアクセス付与用として残存をユーザー確認済み（過去会話時点）。ゲーム本番構築前に使用有無を確認し、不要なら専用権限のみ撤去。課金対象リソース/別用途はBillingとリソースの現況を確認する。

### 4.4 未計上/追加費用の発生要因

復旧用テーブル、手動バックアップ/復元、一時データ、将来のプライベートGitHub有償保護機能、データ長期蓄積、複数環境/リージョン、CMK、CloudTrail追加trail、S3過去版、ログ調査、第三者サービス有料変更・為替等。復旧試験には別途予算を立て、発生した実額を台帳へ追記する。

## 5. 開発・公開の外部費用（13-14-05）

| 対象 | 価格/計画 | 購入判断 |
|---|---|---|
| Apple Developer Program | 年99 USDまたは現地通貨相当（公式）。換算例14,850円/年、月換算1,237.5円。日本の実際の登録画面の円価格/税を確認。予算例15,000円/年 | 署名・TestFlight・配信が必要になる直前に加入。今すぐ加入しない |
| Apple手数料 | 国・契約に依存。一般30%、Small Business適用15%。日本はApple IAPの場合21%+決済5%=26%、対象Small Businessは10%+5%=15%（公式日本向け条件） | Small Business Programの対象・申請・承認と最新契約を確認 |
| Codemagic個人プラン | macOS M2月250分の無償枠（公式現行）。有償有効化後M2超過$0.095/分、M4 $0.114/分、Linux/Windows $0.045/分 | 100分以内を自主管理目標とし、M2以外/Team/有償設定を避ける。署名済みリリース候補用に温存 |
| GitHub Free | private repo可。現行公開プランではActions月$12相当の対象計算量（旧2,000分の表示を固定前提にしない）、public Pages可 | アカウント実際のBilling/limits確認。無償範囲内でCI、paid budgetは0/停止を選べる場合設定 |
| 公式Web | 独立publicユーザーサイト（GitHub Pages、標準HTTPSホスト）、ドメイン購入なし | ゲームrepo/解答/秘密は公開しない |
| AdMob | テスト広告・本番広告。売上0円前提、独自有料SDK契約なし | アカウント作成、アプリ確認、広告審査、app-ads.txt確認は公開工程 |

Appleの登録料とAWSは別。Appleの個人アカウントの公開表示名・契約・税務・銀行情報は登録前に確認。毎年の更新を費用計画へ入れる。有償プラン、購入、課金設定の有効化はユーザー判断とし、本書作成だけで実施しない。

## 6. 収益・損益分岐（13-14-06）

収益目標は実測で管理。広告回数を artificially 増やす目的でテスト・知人を動員しない。Googleのポリシー上、自己広告クリックや人為的な表示増加は無効トラフィックに該当し得る。テスト広告/テスト端末のみ。

### 6.1 広告売上の感度分析

eCPM = 推定広告収益 / 実表示回数 × 1,000（Googleの定義）。想定表示数はSDK配信成功・同意・広告削除・ターゲット地域等を含めた **全DAU平均の実表示数** とする。eCPMは相場主張ではなく以下のシナリオ入力値。広告間隔仕様（初回10分、共通5分、任意15分、競技中無し）を変更しない。

| シナリオ | 実表示/人日 | eCPM 円 | 100 MAU（900人日） | 1,000 MAU（9,000人日） | 10,000 MAU（90,000人日） |
|---|---:|---:|---:|---:|---:|
| 配信不可/未承認 | 0 | — | 0 | 0 | 0 |
| 控えめ | 1 | 100 | 90円 | 900円 | 9,000円 |
| 中間 | 3 | 300 | 810円 | 8,100円 | 81,000円 |
| 高め（参考） | 5 | 500 | 2,250円 | 22,500円 | 225,000円 |

計算：D×表示回数×eCPM÷1,000。インタースティシャル/任意リワードは個別に実測して合算。AdMob推定収益は確定入金ではなく無効トラフィック調整等がある。将来の計画で日次5回を強制することはない。

### 6.2 IAP売上

設計済み目標価格：remove_ads 1,000円、lux_pack_100 500円、lux_pack_210 1,000円、lux_pack_440 2,000円。正式ストア価格未登録。LUX交換に追加の現金売上はない。

| 商品 | 価格目標 | 手数料15%差引の単純参考額 | 手数料30%差引の単純参考額 |
|---|---:|---:|---:|
| remove_ads | 1,000円 | 850円 | 700円 |
| lux_pack_100 | 500円 | 425円 | 350円 |
| lux_pack_210 | 1,000円 | 850円 | 700円 |
| lux_pack_440 | 2,000円 | 1,700円 | 1,400円 |

表は手数料のみ引いた比較で、税・地域・返金・決済換算・実契約を反映した受取額ではない。日本向け通常26%の場合は税等除外で0.74を掛ける。Apple管理画面のProceeds/Financial Reportsへ置き換える。例として月1,000 MAUのうち1%が平均1,000円購入→総売上10,000円、15%単純控除で8,500円。購入率は仮定、広告削除購入者の広告売上減を二重計上しない。

### 6.3 損益分岐

運営費=実AWS請求（DEV込み）+ Apple年会費/12 + CI/サイト等。上の換算予算15,000円/年=1,250円/月と§4.3通常合計を使用。開発者の人件費、所得税等、端末費、予備費や獲得広告費は含まない **最小現金維持費**。

| ケース | 月額維持費参考 | eCPM=300円で必要な実広告表示/月（IAPゼロ） | 平均1,000円IAP・15%控除のみの場合（広告ゼロ） |
|---|---:|---:|---:|
| 100 MAU | 1,631円 | 5,437回（約6.04/人日） | 2件 |
| 1,000 MAU | 1,872円 | 6,240回（約0.69/人日） | 3件 |

100 MAUの中間広告例810円だけでは維持費に届かない。1,000 MAUの中間広告例8,100円なら条件上は維持費を超える。収益や継続率は未実測なので赤字・黒字を断定しない。利益を得るために広告規約/正常なUXを犠牲にしない。

## 7. 予算・コスト事故対策（13-14-07）

### 7.1 予算台帳（提案値・実設定は未実施）

USD予算は165円換算の目標を下回るよう丸める。Billingのコスト種別（税/クレジット等）を確認し、同じ基準で実績を比較。

| 対象 | 月額目標 | AWS Budgets設定初期案 |
|---|---:|---:|
| DEV | 100円 | $0.60 |
| PROD 初期 | 300円 | $1.80 |
| PROD 拡張承認後 | 1,000円 | $6.00 |
| OSO合算（DEV+初期PROD） | 400円 | $2.40 |
| 現アカウント | 既存の$1通知 | 残存を確認、他用途を含むので勝手に変更しない |

50%実績で確認、80%実績/予測で警戒、100%実績/予測で対応。低額の予測は十分な履歴がなく利用不可の場合がある。組織管理アカウントでlinked account/有効化済みcost allocation tagを用いた通知予算を作成。タグだけでは紐づかない税/サービスも別に照合。通知先のメール受領試験、手動確認を実施。**Budgetsは支出をハードに止めない**。日次/遅延のある請求データ、攻撃や再試行で発生する請求は予算を超え得る。

### 7.2 実行量抑制（13-11と整合する初期案）

| 制御 | DEV | PROD |
|---|---:|---:|
| HTTP API stage 全体 rate/burst | 5/10 | 20/40（ルート別はセキュリティ設計§3.2を維持） |
| Lambda予約同時実行（AUTH/ACCOUNT系、SYNC/PROFILE系、RANKING系、PURCHASE/ASSET系への合算配分） | 3/2/2/1 | 5/4/6/3 |
| バッチ系予約同時実行 合算 | 2 | 3 |
| USERテーブル 最大On-demand読/書 throughput候補 | 100/100 | 500/300 |
| RANKINGテーブル read/write、GSIごとの上限候補 | 100/100 | 500/300（各GSIも別途制限） |
| ログ保持 | 14日 | 14日 |

予約数は論理グループへの総割当の提案であり、実関数の個数/割当・アカウントの同時実行上限/100の未予約枠制約等を確認し、少ない初期クォータに収まらない場合は構成を調整する。バッチは通常API分を食い尽くさない。月初並行締切、同期サイズ、Cognitoトリガー遅延、競技開始集中、GSI throttlingをDEVで試験。DynamoDBの最大throughput等も厳密な費用上限ではなく、全リソース分・拒否リクエスト・外部認証費等は別。これらの数字を性能達成値とみなさない。

403/429/サイズ超過の早期拒否、安価な入力検証、1/2/4秒+jitter再試行、認証レート制御、同一処理の冪等化を維持。費用急増時は§13-15の機能単位停止・分析を使用し、正常ローカルプレイや購入救済・削除を一律停止しない。低い全体スロットルで試験に失敗したら測定・再試算して変更。

### 7.3 運営の費用記録

- リソースタグ Project=ONE_STROKE_ONLINE, Environment=dev/prod, ManagedBy=CDK, Component=<論理機能>。個人情報/秘密値をタグにしない。
- デプロイ前の差分から請求要素、PITR、Secret数、S3保存、アラーム数をチェックし、可能なら計算機見積を添付する。
- 初週は毎日BillingとAPI件数、稼働後は週次・月次。Cost Explorerの手動UIを基本（有料API大量呼出をしない）。
- 月次記録：MAU/DAUとCognito請求MAU、API課金件数、Lambda billed duration/実行数、ConsumedRead/WriteCapacity、DDB/GSI/バックアップサイズ、Logs IncomingBytes、S3容量/転送、Secrets数、予算と請求、広告確定額/IAP proceeds/返金、前年差ではなく計画/実績/差分要因。
- 目標の80%が継続/予測、負荷が設計MAUに接近、データ長期保持で固定費増、無料枠変更、料金改定時は再見積。正当な成長を事故扱いしない。

## 8. 受入条件・実測計画（13-14-08）

| ID | 条件 | 確認方法 |
|---|---|---|
| COST-01 | 通常10連続ステージの独自API 0 | ネットワークログ・APIメトリクス |
| COST-02 | 変更なしの同期0、dirtyのみ差分・15分/30分条件 | SQLite/実機/通信計測 |
| COST-03 | 認証・同期・競技・購入の実行量把握 | ReturnConsumedCapacity=INDEXES等をテスト計測、Lambda REPORT/CloudWatch、S3実容量。秘密・個別IDをログに残さない |
| COST-04 | AWS/外部サービスの単価・無料枠再照合 | 対象アカウント/リージョン、契約・管理画面確認 |
| COST-05 | 100/1000 MAUと締切集中の費用換算、過負荷時安全停止 | DEV制御負荷（外部実広告・実購入なし）、測定値へモデル更新 |
| COST-06 | 50/80/100%予算通知が受信できる設計 | 通知確認と模擬演習。意図的な予算超過は作らない |
| COST-07 | 未許可固定費リソースなし、秘密保護・PITR維持 | CDK synth/diff、自動検査、コンソール実リソース |
| COST-08 | 収入と支出を分離して実績記録 | AdMob/Apple/Billingレポート |
| COST-09 | DEVの残存PoC/一時資源の棚卸し | CF/IAM/S3/DDB/Logs/Secrets/PITR等、別用途は対象外 |

PoCで得た「実AWS認証/同期・ランキング成立」「ローカル課金fixture成立」「iOS署名なしビルド成立」を引き継ぐ。実端末/署名済StoreKit/実広告SDK、正式API結合、負荷・料金の試験は未完了。100円/300円/1,000円は確認する目標で、受入で超過見込みがあれば機能の安全性を犠牲にせず上様の予算判断へ戻す。

## 9. 設計完了チェック・決定台帳

| ID | 決定/課題 | 状態 |
|---|---|---|
| COST-ADR-01 | Local First、オンデマンド、ゼロ常設サーバー | 既存確定 |
| COST-ADR-02 | Cognito Essentials、Refresh rotation維持 | PoCでLite不成立/Essentials PASS、13-16で設定統合 |
| COST-ADR-03 | 月額目標と、枠残存/全有償の2ケース | 既存目標・試算案 |
| COST-ADR-04 | 3 secret、短期DEV利用、PITR7日、最小監視 | 運用設計と連動する案。例外保管の承認前に復旧鍵は作成しない |
| COST-ADR-05 | 予算・throughput/concurrency初期数値 | 提案・実測調整 |
| COST-ADR-06 | Apple年会費・手数料、広告収益シナリオ | 公式条件参照、登録/売上は未実施 |
| COST-ADR-07 | 料金取得・負荷試験・残存資源確認 | 実装前後ゲート |

13-14の設計書は完成。前提・追加予算・運用例外の承認と13-16整合性レビューの後に実装へ進む。

## 10. 参照資料

公開技術・料金資料は2026-12-22 JST参照。料金表の条件・URLは更新され得る。地域単価の照合に用いた2023年以降の公開補足資料も明示した（引用はせず要約）。

- R01 AWS Cognito pricing: https://aws.amazon.com/jp/cognito/pricing/
- R02 API Gateway pricing: https://aws.amazon.com/api-gateway/pricing/
- R03 Lambda pricing: https://aws.amazon.com/lambda/pricing/
- R04 DynamoDB pricing: https://aws.amazon.com/jp/dynamodb/pricing/
- R05 DynamoDB PITR: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/PointInTimeRecovery_Howitworks.html
- R06 S3 pricing: https://aws.amazon.com/s3/pricing/
- R07 EventBridge pricing: https://aws.amazon.com/eventbridge/pricing/
- R08 CloudWatch pricing: https://aws.amazon.com/cloudwatch/pricing/
- R09 Secrets Manager pricing: https://aws.amazon.com/secrets-manager/pricing/
- R10 KMS pricing: https://aws.amazon.com/kms/pricing/
- R11 Budgets pricing: https://aws.amazon.com/jp/aws-cost-management/aws-budgets/pricing/
- R12 Organizations billing: https://docs.aws.amazon.com/organizations/latest/userguide/pricing.html
- R13 Apple membership: https://developer.apple.com/jp/programs/whats-included/
- R14 Small Business Program: https://developer.apple.com/jp/app-store/small-business-program/
- R15 Japan payment options: https://developer.apple.com/jp/support/payment-options-on-the-app-store-in-japan/
- R16 Codemagic pricing: https://docs.codemagic.io/billing/pricing/
- R17 GitHub plans: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- R18 Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- R19 AdMob eCPM: https://support.google.com/admob/answer/15337570
- R20 AdMob invalid activity: https://support.google.com/admob/answer/6197403
- R21 東京HTTP API単価の照合（iret、2025-10-19時点）: https://iret.media/172780
- R22 東京Lambda単価の照合（一創、2026-12-11更新）: https://www.issoh.co.jp/tech/details/17740/
- R23 東京DynamoDB単価の照合（ALH、2026年7月時点）: https://cantabile.alhinc.jp/technology/12352/
- R24 東京PITR単価の照合（一創、2026年12月版）: https://www.issoh.co.jp/tech/details/17798/
- R25 2026-11-13 Price List照合記事 https://itpicks.dev/cloud/3004
- R26 AWS Builders Online Series 2024 Q3、東京CloudWatch単価例38頁: https://pages.awscloud.com/rs/112-TZM-766/images/BOS-10_AWS-Builders-Online-Series_2024-Q3_Presentation-Deck_modern-app-3.pdf
- R27 AWS Architectural Resilience Day 2025-03-25、東京custom metrics例19頁: https://d2908q01vomqb2.cloudfront.net/b3f0c7f6bb763af1be91d9e74eabfeb199dc1f1f/2025/03/25/05_ARD_Operating_jp.pdf
- R28 DynamoDB最大On-demand throughput: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode-max-throughput.html

プロジェクト出典：architecture_v0.2 §1〜5、api_design_v0.1、database_design_v0.1 §4/8、local_sync_design_v0.1 §3/4、ranking_design_v0.1 §2/7、security_design_v0.1 §3/7/8、monetization_design_v0.1 §2/4/7/8、docs/poc/PHASE13-13-02〜05。

## 11. 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-12-22 | 初版。PoC/既存アーキテクチャ前提、AWS月額・外部費用・予算・収益感度 |
