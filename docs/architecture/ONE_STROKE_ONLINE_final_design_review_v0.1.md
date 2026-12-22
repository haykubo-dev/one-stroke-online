# ONE STROKE ONLINE — 最終設計レビュー報告書

- 工程：PHASE 13-16（最終整合レビュー）
- レビュー日：2026-12-22（JST）
- 版：v0.1
- 対象：今回添付の ONE_STROKE_ONLINE_security_design_v0.1.zip（全9設計書）
- 判定：**条件付きGO（DEV本実装）／NO-GO（PROD公開・審査提出）**
- 状態：レビュー完了。以下の採用候補・承認事項は未確定。元設計書9本は変更しない。

## 1. 結論・判定の範囲

9本を通読し、上位方針・詳細設計・横断的な認証、データ、資産、ランキング、運用、費用を突き合わせた。PoCの進捗は本チャットのユーザー報告を参照した。今回のZIPに最新developソースや全テストログは含まれないため、ソース実装済み・テスト済みという認定ではない。

- アーキテクチャ、ゲームルール、技術選定、サービス構成を見直す必要は認められない。
- 今ある設計を基に実装できる。新しい設計フェーズを増やす必要はない。
- ただし、最初の物理DB・正式API契約を固定する前に旧定義の優先関係を解消する。Apple連携・課金・退会・復旧等には、それぞれの実装開始前またはリリース前に閉じるレビュー指摘を残す。
- 署名なしビルド成功、AWSクラウドPoC成功は、実機動作やApple/Googleの商用動作を保証しない。
- 本書の提案が既存の合意を変更する場合は承認後に適用する。実装の都合でゲーム仕様・資産の価値・削除ポリシーを変更しない。
- DEV/PRODのAWSアカウント分離が実際に構築されたことは未確認。DEVのローカル実装は先行可能、正式なDEVクラウド構築はアカウント・権限分離ゲート通過後とする。

## 2. 文書別レビュー

以下の略称は、すべてZIP内の ONE_STROKE_ONLINE_ で始まるファイルを指す。

| 略称 | 対象文書（末尾） | 判定 | 確認結果 |
|---|---|---|---|
| ARC | architecture_v0.2.md | 条件付き合格 | オフライン先行・AWS構成・鍵認証・1有効端末の責務は整合。旧暫定係数等を後続詳細で上書き。 |
| DB | database_design_v0.1.md | 要統一 | 2表・2GSIを維持。順位キー物理定義、最新のLUX・広告方針、保持例外を反映する必要。 |
| API | api_design_v0.1.md | 要統一 | 24 APIの枠は維持。DTO、重要操作再確認、削除受付喪失時の契約を確定。 |
| SYNC | local_sync_design_v0.1.md | 条件付き合格 | SQLite、outbox、世代・version、正式報酬ACKは妥当。容量境界と復元時の版整合を検証。 |
| RANK | ranking_design_v0.1.md | 条件付き合格 | 競技仕様・採点・報酬に再設計不要。複合キー、締切の線形化、証跡保存・再開を実装ゲート化。 |
| SEC | security_design_v0.1.md | 条件付き合格 | 最小権限・信頼境界・認可は適切。個別KMS暗号化の費用、鍵証明の具体契約を解消。 |
| MON | monetization_design_v0.1.md | 条件付き合格 | 広告頻度・LUX・商品・返金方針を優先。StoreKit実機、別アカウントの復元・削除後再購入の整合が残る。 |
| COST | cost_design_v0.1.md | 要補正 | 仮定付き試算として有用。KMS・追加保管・無料枠・監視費を補正し実測。 |
| OPS | operations_design_v0.1.md | 条件付き合格 | DEV/PROD・CI・監視・復旧・審査工程は妥当。削除記録の承認・独立証跡・審査環境の具体化が必要。 |

上位設計の暫定項目が後続設計で解決済みなのは正常。全旧文書の一括書き直しではなく、承認済み差分台帳と実装契約により解消する。

## 3. 実装ベースライン（確定済み方針を再掲）

| 項目 | 優先する基準 |
|---|---|
| アプリ | 既存TypeScript/Vite UI、Capacitor iOS、SQLite。UI/演出、既存問題エンジンを活用。 |
| モード | CLASSIC、CHALLENGE、RANKINGの3トップ。RANKING配下にDAILYと月次RANKING。 |
| データ | 通常進捗は端末先行。購入残高・正式報酬・競技結果・本人性はサーバー権威。 |
| AWS | 東京、DEV/PROD分離、HTTP API/Lambda/Cognito/DynamoDB 2表/S3/EventBridge、既定の秘密管理・監視。GSIはRANKING_TBLの2本のみ。初期常駐サーバー・RDS不要。 |
| 認証 | ゲスト鍵、Cognito custom auth、現端末世代・セッション拘束・失効。Apple連携は任意、初回のみスタミナ+5。 |
| 通信 | 24本のアプリAPI、IAP Apple外部通知は別枠。常時ポーリングなし。 |
| 通貨 | LUX。旧GEM/JEMは移行と歴史記述にのみ使用。 |
| 広告 | 強制広告：初回猶予600秒、間隔300秒。任意リワード広告：スタミナ+1、900秒クールダウン。購入者は強制広告なし、任意広告は利用可。詳細条件はMON §2–3優先。 |
| 課金 | remove_ads（日本目標1,000円）、100/210/440 LUX（500/1,000/2,000円）。表示価格はStoreKit値。旧480円等は採用しない。 |
| 大会 | JST DAILY 03:00〜翌00:00・3問、月次1日10:00〜翌月1日00:00・10問。NORMAL/HARD/EXPERT/MASTERの4コース。各コースTOP3のLUX報酬。 |
| 採点 | RANK §5：辺137点、時間 floor(30000×N×B/(B+t))、RETRY初期2987点、HINT1000、UNDO500の規定減点。ミリ秒整数。 |
| 報酬総量 | DAILY129 LUX、月次650 LUXが1大会全コースの理論最大。30日月は4,520 LUX（購入等を除く）。 |
| ユーザー削除 | 先に認可遮断、外部失効、全本人データの明示削除、完了後端末消去。限定保持は承認が必要。 |

採点・資産・広告の設計内に旧記述がある場合はRANK/MONを優先する。費用・運用で提案された値には「初期案」ラベルを維持する。

## 4. 指摘一覧・クローズ条件

P0＝該当機能の本実装前に解決。P1＝DEV実装と並行して解決可能だがPROD公開前に合格必須。P2＝実測・運営準備で確認。現時点の全指摘を未クローズとして扱う。

| ID | 優先度 | 内容 | 解消時点 |
|---|---|---|---|
| R01 | P0 | LUX・正式DTO・旧仕様優先関係 | API/DB契約固定前 |
| R02 | P0 | RankingIndexキーの不一致 | 物理DB作成前 |
| R03 | P0 | セッション及び重要操作の鍵証明 | 認証API固定前 |
| R04 | P0 | 退会要求の応答消失、非同期再開 | No.10/11実装前 |
| R05 | P0 | Apple失効トークン個別暗号化と料金 | Apple連携インフラ構築前 |
| R06 | P0 | 同期・競技証跡の保存上限 | 同期/ランキングの保存契約固定前 |
| R07 | P0 | 競技締切と集計の競合 | ランキング結果受付実装前 |
| R08 | P0 | 課金の別主体復元・削除後再利用防止 | 課金台帳・復元設計固定前 |
| R09 | P1 | Apple認証通知と外部連携の再試行 | Apple連携のE2E前 |
| R10 | P1 | PITR復旧、削除除外と正式資産証跡 | PROD構築/復旧試験前 |
| R11 | P1 | バックアップ復元のページ整合 | 機種変更E2E前 |
| R12 | P1 | TestFlight/審査時のSandbox分離 | 署名済み総合試験前 |
| R13 | P1 | AWS権限・運用・予算実測 | DEVクラウド構築/PROD移行時 |
| R14 | P1 | iOS・外部サービスの残PoC | リリース前 |
| R15 | P2 | 問題供給・名前規約・UI・リリース資料 | 機能ごとの受入前 |

### R01 — LUX・契約統一

根拠：MON §4.2/4.5/8、API No.24、DB §5/7、SYNC §6、RANK §5/6、SEC §5。旧GEM/JEM型・APIが残る。DB §7.1の広告報酬の正式付与案はMONの通常リワード広告ローカル付与方針と異なる。

対応：No.24を /v1/me/lux-redemptions に置換（24本を維持）、luxBalance、expectedLuxCost、consumedLux、INSUFFICIENT_LUX、LUX報酬enumを正式契約に統一する案。通常広告スタミナはMON §3のローカル資産扱いとし正式LUXに変換しない。旧ローカル試験データは重複なく数値を移行・保護するが、未検証の試験残高は本番正式資産を発行する根拠にしない。最新developを確認し、型・スキーマ・設定・日英表示・migration・契約テストを同時に改訂する。採点はRANK §5の共有ベクトルを実装する。

合格：旧/新の名称混在を契約テストで検出、旧端末保存の進捗/数値が失われず、正式残高が二重に加算されない。旧APIルート不要・24本チェック。

### R02 — ランキングの物理キー

根拠：DB §6（rankingScore Number / 降順）とRANK §5.5–5.6（rankingOrderKey String / 昇順）。数値単独では同点順・ページングに不足。GSIキー変更は物理移行コストが生じる。

推奨：初回作成からRANK §5.6の複合キー案を採用する。PKは rankingPk、SKは rankingOrderKey。rankingScoreは整数属性として残す。MAX_SCORE=999999999999、12桁固定幅（反転スコア・elapsedMs・RETRY・HINT・UNDO）、16桁epoch ms、playerId。採点/操作上限を確認してから固定。PoCで桁数の違う実装があれば正式契約を1つに揃える。GSIは追加しない、PlayerHistoryIndexは既存のまま。

合格：同点の優先順、境界値、同点ページング、再エントリー削除、GSI遅延を試験。正式集計は元テーブル確定記録を根拠にする。

### R03 — 端末鍵による認可・重要操作

根拠：ARC §6.4/7.2/7.6、API No.03–06/10、SEC §2。クラウドPoCのorigin_jti拘束は成立報告があるが、通常の有効Bearer tokenが盗まれた場合のすべての再利用を防ぐものではない。目的別鍵チャレンジの具体契約が必要。

推奨：Cognito検証（issuer/audience相当/client_id/token_use/署名/expiry）＋強整合AUTH/session取得＋deviceGeneration＋ACTIVEを全保護APIで共通化。origin_jtiはrefresh familyの現行鍵・主体・世代へ不変に拘束し、familyがアクセスを発行し得る期間（refresh初回30日＋発行済みaccessの有効期間・設定上必要な余裕）をカバー。古いfamilyを新鍵・新世代で再bindしない。TTLを認可根拠にしない。

No.03の用途をAPPLE_UNLINK/ACCOUNT_DELETE等まで拡張する案（新API不要）。No.05/06/10等の重要操作は直近の鍵所有証明を既存APIで明示的に要求し、用途・主体/世代・operationId・正規化したリクエストfingerprint・有効期限に結び付ける。DELETEのbodyなし仕様は署名headerで維持する候補。購入・交換等にもリスクに応じた同様の証明適用を検討し、契約で必須/任意を固定する。署名使用済みでも同一受理操作の結果確認を可能にするが、新しい副作用を許さない。No.04のsessionIdはBearer代替にしない。

合格：別用途署名、別body、旧鍵、旧世代、旧family再bind、期限越え、応答消失、並行refreshの試験。実機Secure Enclave鍵で後日同じ試験。

### R04 — 削除の完了確認とワーカー

根拠：API No.10/11、DB §8、SYNC §7.6、OPS §5–6。No.10受理後にCognito/通常認可が止まるため、202応答を失った端末が削除IDを再取得できない可能性。

推奨：端末で削除operationId（高エントロピー）と確認秘密を先に生成・安全に保存し、deletionIdを同じ操作IDに対応付ける。No.10を本人認可・署名・条件付き遷移で受理、No.11はID＋専用秘密証明のみ、通常個人情報は返さない。期限と再確認動線を明示。完了情報7日案は開始時刻ではなく完了時刻基準、未完了はTTLで破棄しない。期限後/404だけで削除成功とみなさない。受理・完了を区別する。

登録、Apple解除、退会等の途中作業は永続的な状態と必要時のwork pointerを同じDBトランザクションで作成し、外部APIは再開可能にする。非同期Lambdaの即時実行/再試行とJOB05の既知未完了作業回収を組み合わせる案（状態索引を既存2表のPK/SK内で、全表Scan不要）。アプリが戻らなくても再開する。失敗キュー・アラームの手動復旧を含める。

合格：受理レスポンス喪失、外部Apple障害、Cognito削除済み、端末再起動、ワーカー障害を注入し、処理が重複せず本人データ残留も検知できる。

### R05 — KMSと費用の不一致

根拠：SEC §6.2ではApple失効用tokenをKMSで個別暗号化、COST §2/4、OPS §3/6の初期案ではAWS管理/標準暗号化が基本。AWS管理キーは対応サービスの利用に紐付くため、個別フィールドをLambdaから任意に暗号化するキーとして流用する設計は採らない。

推奨：Apple revocation tokenのためだけに環境ごとに対称customer managed KMS keyを1本作成し、必要LambdaのみEncrypt/Decrypt、暗号context・鍵版・ローテーション管理。DB全体は既存の標準暗号化維持。DEVはApple実試験を開始する時点で作成し、それまでは機能無効・fixtureを使用する。平文保存で代用しない。

AWS公式料金は新規キー1本$1/月（時間按分）、最初と2回目の鍵ローテーションはそれぞれ$1/月の追加、API利用料金も条件に応じて発生。COSTの換算165円/USDを据え置いた単純補正では：

| PROD単体 | 元の概算 | キー1本追加後（初回、API費用等別） |
|---|---:|---:|
| 100 MAU | 約289円 | 約454円 |
| 1,000 MAU | 約530円 | 約695円 |
| 10,000 MAU | 約2,973円 | 約3,138円 |

無料枠消費、DEVキー、税・為替・追加証跡費は別途。100 MAU=300円以内の目標には収まらないため上様承認が必要。別方式を選ぶなら暗号化・復号権限とローテーションの別レビューが必要。

合格：暗号文以外を保存しない、復号不可Roleの拒否、別contextの拒否、キー削除防止、費用見積更新。参考 [AWS KMS料金](https://aws.amazon.com/kms/pricing/)・[キー管理](https://docs.aws.amazon.com/prescriptive-guidance/latest/aws-kms-best-practices/key-management.html)。

### R06 — DB容量とトランザクション

根拠：SYNC §4.3/6、SEC §3.4、RANK §4.8。既存設計自体に容量PoC残件が記載されている。No.14は256 KiB、No.20は512 KiBの入力初期案。DynamoDBは1アイテム400 KiB、TransactWriteItemsは最大100アクション/合計4 MB、同じアイテムへの複数アクション不可。入力JSONサイズと保存後サイズは別。

推奨：既存の100ステージ単位進捗ブロックを活用し、各アイテムの型・属性名込みサイズを計測する。PoC内の安全余裕値は最新コードで照合（AWS上限そのものではない）。全初期問題、長期未同期、報酬ACK、消費、購入由来lot、冪等記録、同時条件チェックを含めた最大実用ケースを用意。送信上限超過で合法なデータが永遠に同期できない状態を避ける。必要時、No.14内でステージング/確定マーカーまたは業務的に完結した原子単位へ分ける補完設計を行う。部分反映を成功としない。

No.20の大きな検証証跡は別DDBアイテムへ分割し、受理記録と必要分を同一トランザクションに収める方式を候補にする。S3に保存する方式では外部書込み・参照・削除・孤立オブジェクト処理が必要。合法的なMASTERの長い試行でも不当に容量失格とならないか実測する。

合格：最大合法ケース、400KiB/100アクション/4MB境界、報酬多数、再送、応答消失、原子的失敗、圧縮展開攻撃等を検証。参考 [TransactWriteItems](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html)。

### R07 — 締切と正式受理

根拠：RANK §4.6/4.8/7.4、OPS §5。締切前の受理記録を検証後に集計する設計。DB条件式で渡した現在時刻は実際のDBコミット時刻そのものではない。

推奨案：信頼できるAPI入口時刻 acceptedAt とLambda時刻の検証、endsAt未満、OPEN／現行世代・ENTRY試行世代、凍結条件、受理証跡と操作IDを単一の条件付き書込にまとめる。締切後の新規入口は必ず拒否、受理済み再送は例外。SETTLINGへの凍結と競合した取引はDB上の直列化で決着し、acceptedAtを後から変更しない。受理は耐久記録確定後にのみ表示、検証中は202。締切前入口・締切後コミット・凍結前の取引を有効とするか、より保守的に締切前の確定余裕を設けるかは既存厳密受理方針を変更し得るため承認が必要。曖昧なまま「DBコミット時刻を保証」と記述しない。

No.19再送は同一playId/問題版/期限を返す。URL有効期限切れ時は現行認可・PLAY状態・大会期限を再検証してURLだけ再発行する案。タイマーをリセットしない。署名URLをログに残さない。

合格：時刻境界±1ms/スケジュール遅延/受付と凍結の同時競合/受付後応答消失/再エントリー/URL期限/検証障害。SETTLINGで受理済み未処理を回収し、GSI遅延で報酬誤配布しない。

### R08 — 課金復元、退会後の取引再利用

根拠：MON §6.2/6.6–6.11、DB §8.1/8.3、SEC §5。Appleが署名した過去取引JWSの存在だけで、現在の送信者がその購入権利を持つとは証明できない。Sign in with Appleの主体とApp Store購入者も同一と仮定しない。

別ゲームアカウントの非消費型広告削除復元：実際のStoreKit currentEntitlements/verified transactionとApple側の最新状態を検証。旧JWS提出だけで新アカウントへ正式権利を移さない。ネイティブ有効権利による限定的広告抑止を候補とし、特に複数取引・返金・失効・他端末・再インストールをSandboxで検証して版を確定する。LUXや旧ゲーム進捗の移転は不可。チェック障害と真正の失効を区別する。

退会後にPURCHASE_OWNERを削除した場合の過去消費型JWS再付与を防ぐ。まずappAccountTokenと現アカウント・製品・環境・取引IDの厳密な照合を要求する。加えて必要なら最小の取引ID照合値(HMAC、環境分離)、処理済み状態を保持する案とする。旧playerId、名前、進捗、残高を残さない。保持の必要性、期間、法令/Apple要件は未承認・要確認であり、退会除外42日案と同じ期間で足りると仮定しない。必要根拠が得られなければ本番課金を開放しない。返金/取消/順序逆転は対象lotの実回収量とAppleの最新状態から管理し、正当な別取引の残高・非消費型権利を失効させない。

合格：同じ取引の別アカウント再送、退会直後/長期間後の再利用、真正な広告削除復元、通知先行/遅延・二重返金・REFUND_REVERSED、残高不足時の回収、未完了購入。購入finishは正式確定後。

### R09 — Apple連携の外部変更通知

根拠：ARC §6.5、MON §6.10、OPS §7。有効なApple連携をアプリ外で解除した場合の取扱いが未確定。IAP Server Notifications V2とは異なる認証通知である。

推奨：Sign in with Appleのサーバー間通知を独立の署名検証受信口（候補 /integrations/apple/signin-notifications）で扱うことを検討する。採用すると外部受信口がIAPと合わせ2本になるが、アプリ向けは24本維持。通知の署名/issuer/audience/イベント・環境・対象連携版を検証し、古い通知による再連携解除を防ぐ。復元権限を安全に停止し、Appleの同意撤回だけでゲスト進捗を無条件削除しない。Appleアカウント削除イベント等の処理は公式契約に照らして確定する。

外部通知失敗は永続受理・非同期即時処理・再試行。日次JOB05だけでは時間制限付き通知に対応できない。CONSUMPTION_REQUESTはAppleの最新応答期限と必要なユーザー同意を確認し、同意なしに消費情報を送付しない。

合格：外部解除後、Apple経由の復元ができないこと、古い通知/偽通知/再連携/失敗再開、運用通知。参考 [Appleの認証サーバー間通知設定](https://developer.apple.com/help/account/capabilities/enabling-server-to-server-notifications)。

### R10 — 復旧・削除と正式資産

根拠：DB §8.4、OPS §6.2–6.4。既存設計はPITRだけでは整合が保証できないことを認識している。実際に独立証拠がなければ最新の課金、消費、世代失効、報酬ACKは復旧できない。

推奨：OPS §6.3の退会除外HMAC記録を承認候補とする（原則完了後42日、関連するすべてのバックアップ存続期間に応じ調整、現行/旧S3版も期限管理）。退会開始時の認可遮断、独立記録の耐久化を明示し、未完了を完了にしない。HMAC値も匿名情報と断定しない。

正式取引は元DBトランザクションに照合用outboxを含め、保護された独立証跡へ検証済み転送する案を比較する。DB/S3の原子性を仮定せず、転送空白や復旧ポイント以降の欠損を検出可能にする。独立証拠が欠ける際は課金・同期・競技等の該当正式writeを停止し、安全に確認できる範囲だけ再開。RPO15分は目標、RPO=0保証ではない。過去の世代・旧トークン・削除主体・walletVersionを巻き戻して有効化しない。本番に不要な永続個人データを新設しない。

合格：スナップショット以降の機種変更、退会、購入、消費、返金、報酬ACKを故意に発生させ、復旧で旧認可/二重付与が起こらず、証拠不足で停止できる。独立記録の費用・保持・権限の承認を取得する。

### R11 — No.15のページ整合

根拠：SYNC §7.4。強整合読取りをページ単位で使っても複数ページ全体のスナップショットを保証しない。

推奨：開始と終了でdeviceGeneration、syncVersion、wallet/paidInventory/entitlement/reward関連versionを照合し、一貫性のない取得を再試行する案。ページカーソルは本人・版に拘束。再試行上限と画面案内、一時SQLiteまたは単一ローカルトランザクションでのみ反映。正式versionを巻き戻さない。

合格：ページ間で新報酬、消費、機種変更、同期を行い、古い/混合版を反映しない。

### R12 — TestFlightと審査のSandbox

根拠：MON §5.6/6.10/7、OPS §8。AppleはApp ReviewでSandboxのIAPを検証する。単純に本番用bundleからのSandbox取引をすべて拒否すると審査側の購入確認が失敗し得る。一方でSandbox取引を本番残高に付与することは不可。

推奨：DEV TestFlightには隔離されたDEV資産、通知・製品・Apple設定を対応させる。最終審査候補の同一アプリでも署名済みApple環境情報とテスト用主体の検証で安全なSandbox専用データ経路を使えるよう具体化する（本番とテストのwallet/leaderboard/OWNERを分ける）。クライアント任意フラグで環境切替/本番付与を許さない。審査メモと購入復元手順、Paid Apps Agreement、商品表示を用意。テスト用経路は正式リリース後も意図しない経路が稼働しないよう制御する。

合格：Sandbox取引でPROD正式LUXが増えない、署名済み審査候補で購入～復元～返金経路が動く。参考 [App ReviewでのSandbox IAP設定](https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases)。

### R13 — AWS本実装・運用費

根拠：SEC §7、COST §4/7–8、OPS §1–5。PoC用アクセススタックの成功と正式環境分離は別。現在のアカウントは他サービス使用履歴もあり、未使用・無料枠専有を前提にしない。

対応：最新GitのCognito Essentials（Refresh rotationを有効にする前提）、API Gatewayタグ権限修正などを保持。DEV/PRODアカウントID・利用権限、Identity Center/MFA、一時認証、東京リージョン、明示的な対象確認、最小権限Role、GitHub OIDC、CDK synth検査、予算通知を確認してから作成。PoC IAM roleを本番万能Roleへ広げない。残存 oso-auth-poc-access のリソースを実際に確認し、不要になれば用途に応じ正規権限へ移行後削除。既存のGlue/KMS等を勝手に消さない。

R05の追加費、復旧証跡、環境加算、CloudWatchアラームの無料枠適用条件（計算式等を含む場合は課金有無に注意）を再集計。課金アラートはハードな支出上限ではない。機能停止、スロットル、同時実行数、障害通知の試験を併用する。

合格：誤環境synth/deploy拒否、別環境データ読取り拒否、故意のDLQ/通知・停止・復旧、実際の使用量をCOSTモデルに照合。

### R14 — 外部サービス・iOS実機

根拠：ARC §7.12、SEC §4.6/6、MON §5–7、OPS §8.2。Macを所有していないことはiOS署名/実機確認が不要という意味ではない。

対応：既存のCapacitor 9.2.0/SQLite 9.0.0等を最新実装で照合。最小iOSバージョン・Xcode・SDK・Swift Package・Bundle ID・entitlements・配布署名条件は実プロジェクトとApple要件から固定する。以前のソースにある設定を現時点の正式値と断定しない。Apple Developer登録、証明書/プロビジョニング、Codemagic署名ワークフローまたは借用Mac、iPhone実機の動作確認を用意。App Attestは既存候補のまま、初期はインターフェースを用意し、対応可否/障害時の扱いを明示する案。虚偽assertionを受理したり、App Attestのみで人間のプレイを証明したと扱わない。

合格：実機チェック表（§5）を通過し、署名済み配布成果物、プライバシー/審査項目、製品登録を確認。

### R15 — 問題供給、製品受入

根拠：ARC §2/8、RANK §2、API §8.3、OPS §5.4。現行の全問題数、最終のステージ番号とcatalog、名前許容文字・長さ、経験値・スタミナの実ソースは要照合。

対応：CLASSIC 500/CHALLENGE 150という従前計画は最新設計・catalog・ソースで確認し、未制作を完成扱いしない。大会packはDAILY各4×3、月次各4×10の必要枠（RANK §2.1の初期準備目標は30日分360問＋月次2か月分80問＝440問枠）、同一問題のルール、版・難易度、開催時刻と公開予定を生成・個別検証。ユーザー名のトリム、JP/EN対応、制御文字等の禁止、表示制約、同名可否を既存UIに基づき確定。初回登録はオンライン必須のARC方針維持。初回登録後の通常オフラインゲームを守る。

合格：全固定問題のID/正解可能性/難易度/表示、問題pack hashと供給、日英UI、初回オンラインと以降オフライン、画面サイズ・音声・操作、アクセシビリティ、公式サイト・サポート導線。

## 5. PoCの実績と残り（実装前提）

| PHASE 13-13 | 会話上確認した事実 | 判定の限界 |
|---|---|---|
| 01 iOS基盤 | Codemagic署名なしビルド成功、成果物保存。最終報告commit 26b925d、1m16s。 | 署名・インストール・実機挙動未証明。 |
| 02 端末/SQLite | SQLiteを含むiOSビルド、ローカル側PoCを進行。 | 実機でSQLite永続性、migration、WAL/SHM/保護属性/バックアップ除外、Keychain/Secure Enclaveを確認していない。 |
| 03 認証 | AWSで CLOUD POC PASS (software-generated keys only)。10ケースの出力を報告。 | ネイティブ鍵、Apple連携コード交換/失効、実機機種変更・ロック等は別。 |
| 04 同期/順位 | CLOUD SYNC/RANKING POC PASS を報告。 | 本実装の全量・負荷・画面・境界・大会集計を証明しない。 |
| 05 収益化 | ローカルテストpass、SDK候補の互換性確認を報告。 | 実StoreKit購入/復元/返金とAdMob/UMP/ATT/音声復帰は未証明。 |

上記はユーザー報告を反映したもので、今回添付された設計書だけからテストを再現していない。PoCソフトウェア鍵・テスト環境・模擬Apple署名等を本番の成功根拠にしない。

実機工程で最低限確認すること：

- 署名済みアプリの起動、ロック、再起動、バックグラウンド復帰、SQLite障害復旧・migration・同期outbox・通信断復帰。
- Secure Enclave/Keychain属性、実機署名形式、Refresh tokenの端末非移行、旧端末アクセス拒否（新旧端末または検証専用世代切替）。
- Sign in with Appleの連携・初回+5・再連携重複なし・転送・解除・退会と外部失効。
- StoreKit2 Sandboxの購入取消・保留・未完了・復元・通知・返金、広告削除とLUX整合、購入復元の別アカウント試験。
- AdMobテスト広告/UMP/ATT、強制広告のタイミングと購入者抑止、rewarded一度のみ、BGM/SE、オフライン・広告ロード障害。実広告をクリックして試験しない。
- DAILY/月次競技の操作/復帰/締切/結果、公式スコア、正式報酬と再送・再エントリー、公平性、日英表示。
- 最低対応OSおよび現行OS、画面サイズ、性能目標、バッテリー・保存容量。利用できない端末構成は試験未実施として記録する。

## 6. 上様の承認事項と採用候補

以下はレビュー提案であり、すでに承認済みとは扱わない。着手に必要な順に確認する。

| ID | 推奨する決定 | 確認タイミング |
|---|---|---|
| D01 | R01のLUX名・正規DTO、R02の複合順位キーを採用、旧ローカル試験残高は正式LUXにしない | 契約/DB固定前 |
| D02 | R03の鍵による重要操作再確認、R04の事前生成削除ID/証明 | 認証・退会実装前 |
| D03 | Apple連携用CMK 1本/環境。100 MAUのPROD単体目標を約454円以上となり得ることを踏まえ再承認 | Apple連携構築前 |
| D04 | 退会者復活防止の限定HMAC記録（原則完了後42日、バックアップ連動）、用途/アクセス/期限限定。取引照合値保持は別途必要性・期間を確認して承認 | 退会・復旧・課金実装前（法的保存年限は別途確認） |
| D05 | 締切前入口・凍結前の永続受理を明示的な基準とするか、厳格な確定期限に向け保守的余裕を採るかを決定 | ランキング結果受付前 |
| D06 | 外部Apple認証通知を採用するか、正式資産の復旧証跡追加・App Attest初期方針 | 各領域実装前 |
| D07 | COST/OPSの初期パラメータ（予算、保持、監視、対応目標）を実測のうえ採用 | クラウド構築/リリース前 |
| D08 | 実機・審査での非消費型復元方式/テスト環境、最低対応iOS、問題供給・名前規約 | 各機能の受入前 |

D03/D04は費用・個人データ方針に関わるため勝手に確定しない。D05もゲームルールの境界に関わる。DEVのコード/契約テスト作成をすべての承認が揃うまで待つ必要はない。該当機能の前に決定し、保留機能は無効なままにする。

## 7. 次の工程とGo/No-Go

| 順番 | 実施範囲 | 完了条件 |
|---|---|---|
| 0 | 最新ソース同期 | developコミット、Git状態、実際のPoC差分、設計MD、秘密ファイルの有無、既存build/test確認 |
| 1 | 実装契約・DEV基盤 | R01/R02等の契約を固定、共有型・schema・domain constants・golden tests・CDK synth、DEV権限ゲート |
| 2 | 認証と正式データ | 認可ゲート/guest/SQLite、登録・再認証、プロフィール、同期・バックアップ・削除の基盤。対象指摘解消順に機能追加 |
| 3 | ランキング | pack/entry/play/result/leaderboard/history、採点/集計/報酬。境界・再試行・正式台帳試験 |
| 4 | 収益化 | LUX台帳・交換・返金、StoreKit/AdMob、Apple連携の実検証、正式復元方式確定 |
| 5 | 問題・総合試験 | 問題制作、負荷・費用・復旧・削除・セキュリティ・iOS実機。CIの署名なしbuildを必要に応じてまとめて利用 |
| 6 | 正式公開 | PROD分離/安全ゲート、署名候補・TestFlight・App Store Connect・審査・リリース承認 |

第1工程から着手可。正式DEVクラウド構築は権限・費用確認後。PROD構築・本番課金・公開は未承認ゲートを飛ばさない。Codemagicのビルド回数、費用上限、審査合格をこの段階で保証しない。

### 次の作業で受け取るもの

Git Bashで実行し、秘密ファイルが追跡されていないことを目視で確認する。出力に秘密の中身を貼らない。ZIPはコミット済みHEADのみを含み、未コミット分・未追跡差分は含まれない。

```bash
cd /c/work/game
git status --short --branch
git log -1 --oneline
git ls-files | grep -Ei '(^|/)(\.env($|\.)|\.aws/)|\.(p8|p12|pem|key|mobileprovision)$' || true
# 上記に秘密ファイルがなく、必要な変更がコミット済みであることを確認後
git archive --format=zip --output=../ONE_STROKE_ONLINE_latest.zip HEAD
```

.env.exampleなどのダミー例は内容確認のうえ許容。その他に秘密が直接記載された追跡ファイルがないことも確認する。履歴そのものやnode_modules、ビルド生成物は不要。添付された最新ZIPを基準に差分実装を開始し、古いPoCパッチで最新修正を上書きしない。

## 8. 出典・レビュー限界

主出典は本ZIPの9設計書（節番号を各指摘に明記）、PoCはチャットのユーザー報告。追加公式参照は2026-12-22に確認した継続更新資料：
- AWS KMS料金：https://aws.amazon.com/kms/pricing/
- AWS KMSキー管理：https://docs.aws.amazon.com/prescriptive-guidance/latest/aws-kms-best-practices/key-management.html
- DynamoDB TransactWriteItems：https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html
- Cognito Refresh token：https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html
- Appleアプリ内アカウント削除：https://developer.apple.com/support/offering-account-deletion-in-your-app/
- Apple認証サーバー間通知：https://developer.apple.com/help/account/capabilities/enabling-server-to-server-notifications
- Apple App Review Sandbox IAP：https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases

レビューは実装可否の静的評価であり、第三者によるセキュリティ監査・法的助言・料金保証・全機能テスト・審査承認ではない。最新ソースを入手した段階で実装契約の差分を追加確認する。所見の一部は元設計が意図的に残した実装詳細案であり、既存設計の重大欠陥すべてを意味しない。元9文書は保持したまま、承認後このレビューを差分台帳としてGit管理することを推奨する。

## 付録 A. 対象ファイルSHA-256（今回のZIP展開内容）

```text
34951ed5e89401dc009ca74a2efebef73e11ec6627905b177b513d60d661dec3  ONE_STROKE_ONLINE_api_design_v0.1.md
3cea050cfe532cd7e71087f1c1fadb440005fd682e4733e037a355ac4db82fb1  ONE_STROKE_ONLINE_architecture_v0.2.md
d4e9dfec0547f17a7f907daaf85b3687c3d699c4cf39cc64e8fd8e1689b6201f  ONE_STROKE_ONLINE_cost_design_v0.1.md
935218781a52fd7b6ec6997e6cd69b9d8d35ea7b5c01195fec99dd69df0bdb1d  ONE_STROKE_ONLINE_database_design_v0.1.md
bb0559b77c35b5915a9cb9bcbf4ca916a43c1ca497f40191aa8924502f8619cc  ONE_STROKE_ONLINE_local_sync_design_v0.1.md
76c7cdd1336653e004aa3d21d6cc44753c1112b56acacd24b8602ae96790c3d6  ONE_STROKE_ONLINE_monetization_design_v0.1.md
622d5c39f65874d12d149521901e9d7f2a871305df9dace542d3f45e535d8550  ONE_STROKE_ONLINE_operations_design_v0.1.md
c8353729b1b7df6bbcb4d8f1dd0c4e8ee35144fda8da8cbcac1bf1f0138e090e  ONE_STROKE_ONLINE_ranking_design_v0.1.md
ae676c0d7311f6f36559bfd9602b85d08d1a42115238105ff33d5ecb122f8099  ONE_STROKE_ONLINE_security_design_v0.1.md
```
