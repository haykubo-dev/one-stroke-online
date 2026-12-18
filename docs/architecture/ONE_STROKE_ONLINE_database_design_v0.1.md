# ONE STROKE ONLINE — DB基本・論理設計書

| 管理項目 | 内容 |
|---|---|
| 版 | v0.1 |
| 作成日 | 2026-12-18 (JST) |
| 対象 | PHASE 13-07-01〜13-07-09 / iOS v1 |
| 上位設計 | ONE_STROKE_ONLINE_architecture_v0.2.md |
| 状態 | DB構成・論理設計・整合性方針は確定。保持期間等の今回追加の初期設定案は要確認、物理実装・PoCは未実施 |
| 推奨配置 | docs/architecture/ONE_STROKE_ONLINE_database_design_v0.1.md |

## 0. 本書の位置付け

上位設計のLocal First × Minimal Backendを維持する。初期100 MAU、設計目標1,000 MAU。CLASSIC/CHALLENGEのプレイとEXP・ランク・自然回復スタミナ・無料資産等の通常更新は端末で即時完結させる。クラウドは差分バックアップ・正式な認証・重要資産・大会検証/集計等に限定する。

- **確定**：協議で合意した基本設計。本書では13-07-01〜07および2テーブル・2 GSIの方針を継承する。
- **初期案**：13-07-08/09の確定依頼に伴い提案した保持期間・レコード詳細等。ユーザーの確認・実装時の検証により変更可能。勝手に運用上の保証値にしない。
- **要PoC**：技術的成立・コスト・性能を検証する事項。
- **後続**：API、同期・ランキング・セキュリティ・法令/運用要件等の後工程で決める事項。

上位設計v0.2のRECORD/PLAY/TRANSACTION等の論理モデルを、本書では2物理テーブルに統合する。物理名称については後の協議に従い、旧候補RECORD_TBLをRANKING_TBLに改名する。RECORD画面専用テーブルとARCHIVE_TBLは設けない。最新ソースとの全項目照合・CDK実装・AWS構築・実機テスト・GitHub登録は未実施。

## 1. 保存対象（13-07-01）【確定】

| 領域 | 端末 | USER_TBL | RANKING_TBL | S3 |
|---|---|---|---|---|
| 名前・アイコン・playerId | 表示・キャッシュ | 正式情報 | playerId参照のみを基本 | ― |
| 認証・Apple連携・端末世代 | ネイティブ秘密鍵、Keychainトークン | 公開鍵・識別子・認証/連携状態・セッション対応情報 | ― | ― |
| CLASSIC/CHALLENGE進捗、星、自己ベスト、累計記録 | 正式な端末進行・即時更新 | 最新状態の差分バックアップ | ― | ― |
| EXP・ランク・自然回復スタミナ・無料アイテム | 即時更新 | 差分バックアップ | ― | ― |
| GEM、購入資産、正式報酬 | 表示キャッシュ・付与結果 | 正式残高・台帳・重複防止 | 報酬対象/処理状態 | ― |
| 大会・参加・競技スコア・確定順位 | 問題キャッシュ・暫定スコア | ― | 正式大会・エントリー・検証/確定結果 | 非公開大会問題 |
| CLASSIC/CHALLENGE問題・音響・アイコン画像 | アプリ同梱 | ― | ― | 初期配信不要 |
| 言語・音量・表示設定 | 端末内 | 原則なし（復元対象への追加は13-09） | ― | ― |
| 生の通常プレイ操作/毎リトライ/毎クリア履歴 | 必要範囲のみ | 保存しない | 保存しない | ― |

通常プレイの最新達成状態はバックアップするが、全操作や全消費のイベントをサーバーに送らない。公式ランキングの結果証明に必要なログは別扱いとし、保存範囲・保持を制限する。秘密鍵、ユーザー入力パスワード、不要な氏名・メール・電話・住所等はゲームDBに保存しない。Apple失効用トークンを保管する必要がある場合は暗号化し、用途別権限でアクセス制限する（詳細は認証PoC / 13-11）。

### RECORD画面の責務

- CLASSIC/CHALLENGE成績・累計・自己ベストは端末のローカルデータを表示。同期済みバックアップは機種変更時に復元可能。
- DAILY/月次RANKINGの個人過去成績・確定順位・報酬はRANKING_TBLとUSER_TBLの報酬記録から取得。必要な分だけページング、端末キャッシュ可。
- RECORD画面専用のテーブルは作らない。通常プレイの履歴を表示するために毎回DBを読まない。

## 2. 論理モデル・データ関係（13-07-02）【確定】

| 論理データ | 物理配置 | 関係・備考 |
|---|---|---|
| PLAYER | USER_TBL | playerId 1件につき1プロフィール |
| AUTH_IDENTITY | USER_TBL | 認証主体をplayerIdに対応付け |
| DEVICE | USER_TBL | 1人1有効端末・端末世代 |
| AUTH_SESSION | USER_TBL | 本人証明済みセッションと世代対応（方式要PoC） |
| APPLE_LINK | USER_TBL | 1人につき0または1、Apple主体も最大1アカウント |
| PLAYER_STATUS | USER_TBL | 1人1ステータス（バックアップ） |
| STAGE_PROGRESS | USER_TBL | 1人対複数の進捗分割単位 |
| INVENTORY | USER_TBL | 無料資産と購入・公式資産の区別 |
| SYNC_STATE | USER_TBL | 同期バージョン、操作ID/確認済み情報 |
| WALLET | USER_TBL | 1人1 GEM残高 |
| TRANSACTION | USER_TBL | 1人対複数の正式資産取引 |
| REWARD_HISTORY | USER_TBL | 1人対複数の報酬付与記録 |
| TOURNAMENT | RANKING_TBL | DAILYは日付別、RANKINGは月別 |
| TOURNAMENT_COURSE | RANKING_TBL | 1大会につき4コース |
| TOURNAMENT_PUZZLE | RANKING_TBL / S3 | 1コース3/10問、問題本体はS3 |
| TOURNAMENT_ENTRY | RANKING_TBL | 1大会/1人につき有効エントリー1件 |
| PLAY_SESSION | RANKING_TBL | エントリーの競技試行・検証 |
| RANKING_SCORE | RANKING_TBL | 有効ベスト・確定順位をENTRYにまとめて保存 |

```mermaid
erDiagram
 PLAYER ||--|| PLAYER_STATUS : backup
 PLAYER ||--o{ STAGE_PROGRESS : backup
 PLAYER ||--o{ INVENTORY : owns
 PLAYER ||--|| WALLET : owns
 PLAYER ||--o{ TRANSACTION : ledger
 PLAYER ||--o{ REWARD_HISTORY : earns
 PLAYER ||--o| APPLE_LINK : links
 PLAYER ||--o{ AUTH_IDENTITY : authenticates
 PLAYER ||--o| DEVICE : active
 PLAYER ||--o{ AUTH_SESSION : session
 PLAYER ||--|| SYNC_STATE : sync
 TOURNAMENT ||--|{ TOURNAMENT_COURSE : courses
 TOURNAMENT_COURSE ||--|{ TOURNAMENT_PUZZLE : puzzles
 TOURNAMENT ||--o{ TOURNAMENT_ENTRY : entries
 TOURNAMENT_COURSE ||--o{ TOURNAMENT_ENTRY : current_course
 PLAYER ||--o{ TOURNAMENT_ENTRY : participates
 TOURNAMENT_ENTRY ||--o{ PLAY_SESSION : attempts
 TOURNAMENT_ENTRY ||--o| RANKING_SCORE : current_best
```

図は論理的関係。DynamoDBで外部キーやRDBのJOINを作る意味ではない。Cognito subとゲームplayerIdの対応はサーバーが確認する。物理的に1人1行へ全データを詰め込むこともしない。

## 3. アクセスパターン（13-07-03）【確定】

| ID | 処理 | 実行契機 | DBアクセス方法の基本 |
|---|---|---|---|
| AP01 | 初回ゲスト登録 | 初回のみ | USERのPROFILE/AUTH等と逆引き一意予約、条件付き更新 |
| AP02 | 認証・認可・端末世代確認 | オンライン処理時 | AUTH/SESSION/逆引きキーの直接参照、書き込み時状態条件 |
| AP03 | 名前・アイコン更新 | 変更時 | PROFILE直接更新 |
| AP04 | バックアップ | 起動後/HOME/手動等の変更時（詳細13-09） | 変更のあるSTATUS/PROGRESS/INVENTORYとSYNCを同期 |
| AP05 | Apple連携/解除 | 操作時 | 連携逆引き・AUTH・REWARD等の条件付き更新 |
| AP06 | 機種変更・復元 | 必要時 | AUTH世代の入替、プレイヤー配下の復元対象読込 |
| AP07 | GEM購入・消費 | 取引時 | WALLET、取引一意キー、TXの条件付き更新 |
| AP08 | 広告・連携・大会報酬 | 確定時 | REWARD一意キー、資産/正式付与記録、必要時ENTRY更新 |
| AP09 | 開催中大会情報 | RANKINGホーム | 大会PKのINFO/COURSEを取得 |
| AP10 | コース参加人数 | 難易度画面等 | COURSEの人数集計属性を取得 |
| AP11 | 自分の参加情報・スコア | ランキング画面 | 大会PK + ENTRY#playerId |
| AP12 | エントリー・難易度変更 | 操作時 | ENTRY+COURSE人数等を原子的に更新 |
| AP13 | 競技開始 | PLAY押下 | PLAYセッション発行、現行エントリー/大会状態確認 |
| AP14 | 競技結果送信 | 終了時 | PLAY検証、ENTRYの自己ベスト条件更新 |
| AP15 | 上位・自順位 | 順位表示/更新 | RankingIndex、限定ページング・件数算出 |
| AP16 | 個人の過去大会履歴 | RECORD画面 | PlayerHistoryIndex、必要時元ENTRY/報酬参照 |
| AP17 | 大会開催・締切・確定・報酬 | Scheduler | 対象大会/コースの元テーブルを参照、状態管理/再実行 |
| AP18 | アカウント削除 | 本人確認済み削除操作 | USER本人配下+逆引き、RANKING履歴と競技試行、外部認証削除 |

通常のステージ開始/クリア/操作/EXP・ランクアップ/スタミナ自然回復/無料アイテム通常利用/設定変更はDBアクセス0回（後続のバックアップ別）。プレイ中はオンライン通信を追加しない。変更なしの場合は進捗同期なし。ランキングは画面表示、競技終了、手動更新等の必要時のみ。全テーブルScanは通常のリクエスト経路では原則不可。運用上必要な整合性確認・復旧等では限定的に検討する。参加人数取得のたびに全参加者を数えない。詳細なAPI通信回数・レスポンスは13-08で確定。

## 4. 物理テーブル方針（13-07-04）【確定】

| 項目 | USER_TBL | RANKING_TBL |
|---|---|---|
| 用途 | 個人情報・認証・バックアップ・正式資産 | 大会・有効参加・スコア・過去大会 |
| dev命名 | oso-dev-users | oso-dev-rankings |
| prod命名 | oso-prod-users | oso-prod-rankings |
| PK/SK | String / String | String / String |
| GSI数 | 0 | 2（RankingIndex / PlayerHistoryIndex） |
| 容量モード | PAY_PER_REQUEST (On-demand) | 同左 |
| テーブルクラス | Standard | 同左 |
| リージョン | ap-northeast-1 | 同左 |
| TTL属性 | expiresAt (任意、Unix epoch seconds Number) | 同左 |
| バックアップ | prod PITR 7日を初期案、devは要件に応じる | 同左 |
| 暗号化・権限 | 保存時暗号化、Lambda/IAM最小権限、秘密属性アクセス制限 | 保存時暗号化、Lambda/IAM最小権限 |

物理名称`oso-*-rankings`は、RECORD_TBL→RANKING_TBL改名に合わせた今回の命名更新。CDK v2 TypeScriptで環境分離・設定コード化。初期2物理テーブル/環境に限定。大会別/難易度別/シーズン別にテーブルを作らない。将来、課金監査の権限/保持期間や大量トラフィック等で独立が必要になれば再評価。On-demandはスループット従量制であり、保存・GSI・バックアップ等の料金は別途評価する。テーブル数自体が料金のすべてを決めるわけではない。

## 5. PK/SKとアイテム設計（13-07-05）

基本：双方とも `pk` と `sk` の文字列複合キーを採用。区切り `#`。playerIdはNano ID 12文字（暗号学的安全乱数、上位設計参照）。`USER#<playerId>`の接頭辞は逆引きレコード等と区別する目的。例は架空値。以下の属性は最小設計案であり、API DTO/型定義は13-08、同期データ細目は13-09、競技条件は13-10で確定する。

### 5.1 USER_TBLの主要アイテム

| 種別 | pk | sk | 主な非キー属性（初期案） |
|---|---|---|---|
| PROFILE | USER#{playerId} | PROFILE | playerId, displayName, iconId, createdAt, updatedAt, schemaVersion |
| AUTH | USER#{playerId} | AUTH | cognitoSub, accountState, activeDeviceKeyId, publicKey, installationId(補助), deviceGeneration, linkedAppleRef, updatedAt |
| SESSION | USER#{playerId} | AUTH#SESSION#{sessionId} | verifiedSessionRef, deviceKeyId, deviceGeneration, validUntil, expiresAt, state（生トークンは保存しない） |
| STATUS | USER#{playerId} | STATUS | exp, rank, stamina, staminaRecoveredAt, updatedAt, version |
| INVENTORY | USER#{playerId} | INVENTORY#FREE または INVENTORY#PAID | items, updatedAt, version（正式購入分の上書き不可） |
| WALLET | USER#{playerId} | WALLET | gemBalance, version, updatedAt |
| PROGRESS | USER#{playerId} | PROGRESS#CLASSIC#{blockId} または PROGRESS#CHALLENGE#{blockId} | stage progress map, stars, bestRecords, schemaVersion, version |
| SYNC | USER#{playerId} | SYNC | syncVersion, lastSyncedAt, confirmed sequence/operation, deviceGeneration |
| SYNC_OPERATION | USER#{playerId} | SYNC#OP#{operationId} | fingerprint, acceptedVersion, result, expiresAt |
| TX | USER#{playerId} | TX#{transactionId} | kind, asset, amount, ref, timestamp, result, status（正式資産取引） |
| REWARD | USER#{playerId} | REWARD#{rewardId} | reason, benefit, grantAt, status, application/delta ref |
| APPLE_LINK | USER#{playerId} | APPLE_LINK | issuer/sub reference, linkedAt, state、失効用認証情報は別途暗号化・最小権限 |
| AUTH_LOOKUP | AUTH#{cognitoSub} | LINK | playerId, state |
| APPLE_LOOKUP | APPLE#{verifiedIssuerSubjectKey} | LINK | playerId, state |
| PURCHASE_OWNER | PURCHASE#{provider}#{transactionId} | OWNER | verified reference, owner, status, timestamp |
| REGISTER_OPERATION | REGISTER#{operationId} | STATE | 予約情報、状態、再開情報、完了後期限 |
| DELETE_OPERATION | DELETE#{operationId} | STATE | 本人確認済み削除作業の最小情報・処理状態、完了後期限 |

1アイテムにユーザーデータ全量を格納しない。クエリは`USER#{playerId}`で必要SKのみ選ぶ。進捗ブロックは安定したステージ範囲/グループIDを用い、後から追加される問題・新ステージに対応し、最大400KBを十分に下回るようサンプル・実データでサイズ検証する。ブロック粒度・保存形式・集約カウンタの定義は13-09。無料資産/公式報酬・購入資産を明確に区別し、クライアントのバックアップで正式GEM/購入残高を書き換えさせない。

AUTH/APPLE/PURCHASEの逆引きキーはサーバーが検証した値から構成する。条件付き書込と必要なトランザクションにより一意性を保証（GSI検索結果だけに依存しない）。登録・連携予約等の途中状態を冪等に回収する。購入IDの再利用防止は全ユーザーを対象とする。ユーザー削除時には、本人配下以外の逆引き・購入関連レコードも削除対象として追跡する。法令・購入復元/不正対策のため必要な取引記録については後述の保存条件を適用。AUTH_SESSIONの安全な結合は上位設計§7.2のPoCを優先し、クライアント申告値で認可しない。

### 5.2 RANKING_TBLの主要アイテム

| 種別 | pk | sk | 主な非キー属性（初期案） |
|---|---|---|---|
| INFO | DAILY#YYYY-MM-DD または RANKING#YYYY-MM | INFO | tournamentId, kind, startsAt, endsAt, state, configVersion, puzzleVersion, settledAt |
| COURSE | 同上 | COURSE#{difficulty} | difficulty, activeParticipantCount, rewardPolicyVersion, finalizationState |
| PUZZLES | 同上 | PUZZLES#{difficulty} | puzzleIds, version, contentHash, S3 objectKey（公開URLを永続的に公開しない） |
| ENTRY | 同上 | ENTRY#{playerId} | playerId, difficulty, entryGeneration, state, bestScore, bestPlayId, finalizedRank, rewardState, enteredAt, updatedAt, GSI属性 |
| PLAY | 同上 | PLAY#{playerId}#{playSessionId} | entryGeneration, course, puzzleVersion, serverStart/End, counters, timing, validation state/result, bounded evidence, expiresAt |
| SETTLEMENT | 同上 | SETTLEMENT#{difficulty} | state, cursor/checkpoint, version, startedAt, finishedAt |

大会IDは毎日または毎月の共通大会を一意に表す。開催時間・TZは上位設計に従いJSTは暫定、UTCのepoch/ISO時刻等を正式保存、端末ローカル時計を権威としない。大会の新規登録・既存IDの上書きは条件付き制御。

同じ大会に対しENTRY#playerIdは一つだけ。初回参加・コース変更時に有効参加情報と参加人数を更新。難易度変更時に旧ベスト/旧順位/GSI1属性を除去してentryGenerationを進める。以前の世代のPLAY結果はスコア・順位に反映させない。再挑戦は同一コースに限り自己ベスト保持。履歴を保存するPLAYと、正式有効スコアを持つENTRYは分離する。大会締切後は結果確定まで別状態、OPEN以外の通常書き込みを原則停止。ユーザー削除時にはENTRYと全PLAYを追跡し除去する。

大会問題本体は非公開S3。S3のオブジェクト参照・ハッシュは大会テーブルで管理。生の操作履歴が大きい場合は上限を設け、必要に限り暗号化・非公開のS3短期証跡として分離する提案（追加ストレージ運用は13-10/11で可否判断。無制限保存やログ出力は行わない）。

### 5.3 共通属性・型方針

- `pk`/`sk`: String。`playerId`: 12文字Nano ID。`version`/`deviceGeneration`/`entryGeneration`/`syncVersion`: 非負整数、サーバーでチェック/進行。
- 時刻: サーバー正式時刻はUTCで統一し、表示時にTZ変換。`expiresAt`: DynamoDB TTL要件に合わせUnix epoch秒のNumber。他の時刻の確定保存形式はAPI仕様で統一。
- スコア・GEM・アイテム数量: 整数。経過時間は0.1秒差を失わないようにミリ秒整数を候補とする（13-10確定）。負残高、無効イベント、旧世代を拒否。
- `schemaVersion`、`createdAt`、`updatedAt`を必要なアイテムに付与。アイテム単位のバリデーション、必要な参照と更新のみ。運営秘密/署名秘密鍵、生のAccess/Refresh tokenをキー・索引・ログに入れない。

## 6. GSI設計（13-07-06）【確定方針】

USER_TBLはGSI 0。認証逆引きは主キーで直接。RANKING_TBLのみGSI 2。通常の全表検索禁止。GSIは遅延反映が起こるため、正式な本人性判定・順位確定・削除確認等をGSIだけに依存しない。

| インデックス | PK属性・値 | SK属性・値 | 目的 | 対象 |
|---|---|---|---|---|
| RankingIndex | rankingPk = {tournamentId}#{difficulty} | rankingScore = スコア整数(Number) | 大会/コースの降順ランキング、暫定自順位 | 有効スコアありENTRYのみ |
| PlayerHistoryIndex | historyPk = USER#{playerId} | historySk = {開催日YYYY-MM-DD}#{tournamentId} | 個人大会履歴、新しい順 | ENTRYのみ |

- RankingIndexはスパースGSI。未エントリー/未記録/旧難易度無効結果に両キー属性を持たせない。再エントリー時にキー属性を消去または有効新コースに変更する。インデックスに必要最小限の値（baseキー、playerId、score、必要な時刻/状態等）を投影。公開用名前・アイコンはUSER_TBLのプロフィールを必要件数だけ取得する方式を基本とし、不必要に個人情報を複製しない。投影方式/属性の最終選択は実装時の負荷計測で決定する。
- PlayerHistoryIndexは個人のENTRYを大会順に照会、過去結果・参加状況は元ENTRYの公式値も確認。月次の開催日を月初日等に正規化し、同日でもtournamentIdにより区別。個別PLAYはENTRYの大会PK + `PLAY#{playerId}#` のprefixから追跡可能とする。削除完了の証明はGSIのみでは不足するため§8.3の独立根拠を利用する。
- 上位N件はRankingIndexを降順にQueryし、ページング。表示用の暫定順位は自己スコアを元ENTRYから取得し、同コースで上回る有効スコア件数+1を基本とする。数値SKだけでは同点順の決定を保証しない。同点処理/決勝報酬に応じて複合順位キー等の拡張を13-10で決める。厳密順位・確定報酬は元テーブルの凍結済みデータから算出。
- 参加人数はCOURSEに管理する。参加済みと記録済みの人数は区別し、途中未完走を含む表示の定義を13-10で決める。人数は再エントリー・退会・再試行で二重増減しない。
- Queryの件数取得自体も読み取り料金が発生し、容量やページングの影響がある。設計目標1,000 MAUで実測して、成長に応じて順位キャッシュ等を検討する。定期ポーリングや全参加者の毎回ダウンロードは行わない。

## 7. データ整合性・トランザクション（13-07-07）【確定方針】

### 7.1 原則

ローカル先行の通常プレイでは常に端末を更新・保存。サーバー正式値は認証・経済資産・競技・報酬に限定。トランザクションは複数アイテムにまたがる重要な更新にのみ利用し、同一AWSアカウント/リージョンの2テーブル間で原子的に実行できる。Cognito/Apple/SDK/S3との処理はDBトランザクションの外であり、途中状態・再試行・失敗時の補償手段を持つ。バッチ処理全体を1トランザクションに収める前提を置かない。

| 処理 | 一意性・前提 | 更新内容 |
|---|---|---|
| ゲスト登録 | operationId・Nano ID未登録・鍵所有証明 | 個人レコード予約、Cognito主体作成と対応付け（再開可能） |
| GEM購入 | サーバー検証済みApple取引IDの全ユーザー一意性 | OWNER予約/確定、WALLET増額、TX作成を一括 |
| GEM消費 | operationId一意・十分な残高・有効端末 | WALLET減額、正式購入資産更新、TX作成を一括 |
| 広告報酬 | 必要なサーバー検証・提供者の一意識別子 | REWARD一意作成、正式付与操作/資産更新 |
| Apple初回連携報酬 | Apple主体一意、1 player初回のみ | APPLE_LOOKUP/連携状態、固定REWARD#APPLE_LINK_REWARD、スタミナ+5の正式付与操作（一度だけ） |
| Apple解除 | 現行鍵/本人、連携本人 | Apple経由復元停止・Apple関連削除。初回報酬記録はアカウント存続中保持 |
| 大会報酬 | 大会確定、報酬対象・playerId・報酬種別の一意性 | USER残高/取引/報酬台帳、RANKING ENTRY報酬状態を一括更新 |
| 機種変更 | 新鮮なApple本人性、新鍵、現行deviceGeneration | AUTHを原子的に入替・世代進行、処理ID記録。外部認証失効は再開可能 |
| 初回エントリー | OPEN、現行端末、ENTRY未登録 | ENTRY作成、対象COURSE人数+1、重複再送不可 |
| 再エントリー | OPEN、現行ENTRY世代、一意operationId | ENTRYコース切替/スコアリセット/世代進行、旧人数-1/新人数+1を一括 |
| 結果送信 | playSessionId、OPEN/締切方針、現行世代、結果検証 | PLAY確定、必要なら自己ベスト更新。過去世代・重複送信は拒否/同結果返却 |
| 通常進捗バックアップ | syncVersion、操作ID、現行deviceGeneration | 変更分更新・承認済み状態を記録。非対応の全上書きは禁止 |
| アカウント削除 | 本人再確認、operationId | DELETINGへ移行・一時認可停止。非同期の再開可能な削除処理（§8） |

### 7.2 冪等性

副作用のある処理には一意な操作IDを付与し、主体・種類・内容のfingerprintと結果を記録する。再送した同じ内容では再付与せず、異なる内容/他者への使い回しを拒否。DynamoDBのClientRequestTokenは有効期間が限定（10分）なので重要取引には永続的な業務キーを用いる。端末側も正式報酬操作IDで適用済みを記録する。特にApple連携+5と大会報酬等をローカルの無料資産更新と二重加算しない。

### 7.3 同時更新と認可

- `deviceGeneration`：サーバーが確定した有効端末の世代。信頼済み認証コンテキストから参照し、書き込み時に同一世代/ACTIVEを条件付けする。旧端末のJWTが期限内でも拒否。機種変更・退会中の旧同期を許さない。
- `syncVersion`：バックアップの競合検知。旧版の差分を無条件で上書きしない。競合の場合は再読込・解決、未同期キューを保持。操作済み高水位/確定バージョンにより同期操作のTTL後も古い差分の再受理を防止する。マージ・ACK・再試行方針の詳細は13-09。
- `entryGeneration`：再エントリー時の世代。有効ENTRYとPLAYの世代を確認し、旧コース結果を拒否する。
- `version`：必要アイテムの楽観的競合検知。重要資産・人数カウンタの更新には条件式を利用。トランザクション競合・一時障害は上限・バックオフ・冪等キーを考慮して再試行する。
- 無料資産の不正許容範囲、ランキングでの無料アイテム消費と公平性の関係、合計/増減の同期方法は13-09〜11で詳細化。

### 7.4 大会状態

```mermaid
stateDiagram-v2
 [*] --> SCHEDULED
 SCHEDULED --> OPEN: 開催
 OPEN --> SETTLING: 締切・結果受付終了
 SETTLING --> CLOSED: 正式順位・報酬確定
 SETTLING --> SETTLING: 障害後の冪等再開
```

SCHEDULED中は非公開問題取得/参加不可。OPENは新規参加・競技・条件内の結果受付。締切の受付規則確定後、結果受付を凍結してSETTLINGへ。正式集計は元ENTRYの凍結済み記録を使用し、GSI伝播遅延に影響されない。競技中の切断・締切直前開始・同点順位・未完走等は13-10。コース単位等の処理チェックポイントを記録し、報酬処理はユーザー単位に一意キーで再開可能。報酬完了後CLOSED、過去結果を閲覧可能。退会処理が競合した場合は削除の認可停止を優先、配布対象の最終状態を確認する。

## 8. データ保持・削除設計（13-07-08）

### 8.1 保持期間台帳

上様と合意している原則は、本人削除によりユーザーデータを運営側に残さないこと、日次/月次の過去大会を閲覧可能とすること、初期ARCHIVE_TBLを不要とすること。以下の具体的な期間は今回の設計上の初期案であり、採用確認・法令/運用要件・復旧PoCを経て調整する。期間の追加/変更は設計・プライバシー通知に記録する。

| データ | 通常時の保持（初期案） | 退会・失効時の扱い |
|---|---|---|
| PROFILE、STATUS、PROGRESS、無料/有料INVENTORY、WALLET | アカウント存続まで | 本人関連アイテム削除 |
| AUTH、DEVICE、APPLE_LINKと逆引き | アカウント/連携の有効期間 | 即時認可停止後削除。Apple解除時は連携情報のみ削除しゲスト・初回報酬記録維持 |
| AUTH_SESSION、認証チャレンジ | 有効期間まで。Refresh token初回発行から30日。正確なTTL・nonce期間は認証PoC/13-08/11 | 世代不一致/解除/削除は即時拒否。不要な失効用情報は削除。TTLだけに依存しない |
| SYNCの操作済み一時記録 | 成功・ACKから30日（初期案） | 本人関連削除。旧状態の再受理防止はSYNC本体の高水位/世代・処理規約で維持 |
| TX（GEM等の資産取引）、REWARD（公式報酬制御） | アカウント存続中。処理一意性の必要期間を満たす | 本人関連削除が原則。法令により必要な最小限の取引記録・保存期間は別途確認/制限 |
| PURCHASE_OWNER、購入検証記録 | 必要期間：購入復元・取引整合性に関連、詳細13-12/法令確認 | 本人情報の継続保存を前提にしない。法令上必要な記録は用途制限し、通常ゲームに再利用しない。復元/不正対策と削除要件を別途設計 |
| INFO/COURSE/PUZZLES（大会基本情報・人数等） | 閲覧機能として継続保持、初期閲覧期限なし | 個人非関連の大会情報のみ維持。本人の情報を含めない |
| ENTRY（過去大会の本人成績、確定順位・報酬） | アカウント存続中、初期閲覧期限なし | 本人関連削除。過去大会の他者確定順位/配布済み報酬は改変しない |
| PLAY（競技中の検証/詳細操作証跡） | 大会期間中＋大会終了/集計完了の遅い方から30日を初期案 | 本人関連削除。未確定や異議/調査中は必要期間を個別管理、終結後削除 |
| 大会集計チェックポイント/一時操作記録 | 確定後30日を初期案（再配布防止の正式状態はENTRY/REWARDで保持） | 個人情報を含む場合は削除対象 |
| S3大会問題本体 | 大会履歴の検証/運用に必要な範囲で継続保持を基本 | 個人情報を保存しない。具体的なライフサイクルは13-10/15 |
| システムログ（CloudWatch） | 14日を初期案 | 個人情報・生トークン・秘密鍵を出力しない。識別可能なログが生じた場合の対応は13-15 |
| DB障害復旧用バックアップ | prod PITR 7日を初期案、devは必要に応じる | 復元時の削除再適用・アクセス制限。AWSサービス固有の削除済みテーブルバックアップ等も管理対象 |
| REGISTER/DELETE操作の一時作業情報 | 処理完了/失敗回収まで。完了確認の情報は最大7日を初期案 | 必要な識別情報のみ。完了後は本人情報を極力除き期限消去。未完了の削除作業をTTLで失わない |

法令・税務・購入に関する保存年限は、国/事業形態/決済記録の実際の要件に応じて確認する。ここで一律の法定年数を創作しない。アカウント削除は本人データを消去することが基本であり、ゲームの分析・将来利用・競技履歴維持を理由に不要な本人データを保管しない。例外保管は必要性、期間、アクセス権、目的を明記しユーザー向けポリシーにも反映する。Appleのアプリ内アカウント削除とSign in with Apple失効要件はリリース前に再確認する。

### 8.2 TTL方針

`expiresAt`: Unix epoch秒のNumber。DynamoDB TTLは期限後の物理消去までタイムラグがあり、期限切れアイテムが一時的に読める可能性がある。APIで期限を評価し認証や競技結果を即時拒否する。期限切れのキー・レコードを再利用/更新する場合も安全性の条件付き処理が必要。期限を持たないPROFILE・WALLET・有効ENTRY・長期台帳などに不用意なTTLを設定しない。ユーザーからの削除要求はTTL任せにせず明示的な削除を実行する。

一時操作記録のTTLと正式な操作履歴の保持を区別する。例：同じSYNCの再送はversion/high-water mark等で防ぎ、重要報酬は台帳の一意キーで防ぐため、一般の30日TTLを適用しない。PLAYの期限が大会延長・再集計中と競合しないよう期限設定/延長ルールを設計する。GSIにTTL対象を投影する場合も有効性の判定を行う。

### 8.3 アカウント退会時の削除

削除時は本人確認（上位設計SQ-08）後に `DELETING` を条件付き更新し、旧トークンによるアクセス・同期・競技結果・報酬関連の変更を止める。DELETE操作は冪等。Cognito、Apple、DBの削除は共通トランザクションでないため、中間状態・外部失効結果と再試行を管理する。

```mermaid
flowchart TD
  A[SETTINGS: 削除要求・本人確認] --> B[DELETINGへ移行・オンライン利用停止]
  B --> C[生きたトークン・Apple連携の失効]
  C --> D[USER本人配下・逆引きと関連レコードを特定]
  D --> E[RANKING本人ENTRY・PLAY・関連データを特定]
  E --> F[元テーブルから削除・整合性確認]
  F --> G[Cognito主体削除・不要作業情報削除]
  G --> H[本人確認済み削除要求へ完了を通知]
  H --> I[端末データ・鍵・トークン削除]
  I --> J[初回登録画面へ]
```

実際の外部API失効順はPoCで検証。認可は最初に遮断する。外部失効一時障害は再試行・運用アラートし、ゲームデータを不必要に保持し続けない。未完了の処理を成功と表示しない。サーバー削除確認前に端末を新規登録に戻さない。旧端末がオフラインなら遠隔で即時消去は保証できず、次回接続時に拒否/削除済み案内。

削除対象確認手順：

1. `USER#{playerId}`配下のPROFILE/AUTH等、進捗、同期、GEM/アイテム、取引/報酬、認証セッションを特定。
2. 主キーが本人IDと異なる認証/Apple逆引き・購入関連/登録/削除操作も追跡。認証/連携の逆引きは確実に除去し、法的保持義務がある記録のみ特別扱いを検討。
3. PlayerHistoryIndexは大会候補の発見に使用し、本人のENTRYを元テーブルで処理する。各大会PKの`PLAY#{playerId}#`を取得して詳細履歴も消去。GSIは非同期更新であり、直近参加の反映漏れがあり得るため、削除完了判定にGSIのみを使用しない。今回の対策案：エントリー初回作成と同時にUSER本人配下に `RANK_REF#{tournamentId}` の索引補助レコードを同じトランザクションで記録（開催期間にかかわらず有効な大会参照を持つ。GSI2で通常履歴を取得するための複製ではなく、厳密削除用）。退会前に、参照レコードの漏れがないことをPoCで確認する。参照項目の追加が負担になる場合、正式な大会一覧に基づく本人ENTRY/PLAYの強整合キー照合等、安全に完全性を検証できる代替を選定。旧端末・再エントリー・結果・集計の競合は状態チェックで阻止。本人参照は完了時に除去。
4. OPEN中のENTRY削除に伴い人数を一度だけ調整し、旧スコアの公開を防ぐ。既に凍結済みの大会では、他者の確定順位を再計算したり報酬を追加付与したりしない。過去の集計人数・非個人集約のみ残し得る。個人を識別/再関連付けできる情報は残さない。
5. 索引反映まで公開一覧用のプロフィール取得時にも削除済み/停止状態を除外し、個人データを表示しない。処理後に元アイテム/関連情報の削除を検証、本人への完了通知手段を期限付きで返す。

この補助参照レコードはUSER_TBL内のアイテムであり、新規物理テーブル/GSIを追加しない。追加は個人データを漏れなく削除できることを意図した今回の設計補完案。具体的な運用・試験は13-11/15で確定する。

### 8.4 バックアップと削除漏れ防止（初期案）

prodはPITR 7日を初期提案。短い期間は復元可能範囲と不要データ保持期間を制限する目的であり、PITRは期間を短くしても料金が減るわけではない。RPO/RTO、認証・2テーブル間の復旧整合性、予算を13-15/14で最終決定する。AWSのPITRは新しいテーブルへ復元し、削除済みテーブルには35日間保持されるシステムバックアップが生じる場合がある。PITR削除や個別履歴の即時消去を保証しない。

復旧先テーブルは本番に直接接続しない。削除済みアカウントや失効済み認証が復元されないこと、正式な取引/報酬・AUTHの状態が最新の正当な情報と整合することを検証し、本番へ昇格する。削除再適用を担保するため、最小限の期限付き削除記録（例：playerIdをHMAC等で非公開の照合値に変換した記録、復旧用の別保管域）を復旧対象のDBスナップショットとは独立して管理する案を検討。これは匿名情報と断定せず、目的を災害復旧時の除外に限定、アクセス制限、期限（通常の復元可能期間を超え、システムバックアップ等の最長復元可能期間終了後に失効。初期候補42日、運用ポリシー次第）を設ける。永久の退会者名簿や再リンク用情報は残さない。保持例外が上様のデータ削除方針に反しないか、実装前に確認する。独立した削除除外情報が欠落し、安全に復元できない場合は過去バックアップをそのまま本番復元しない。この案の具体的な保管方式/期限/費用・代替方式は13-15で決定する。ARCHIVE_TBL新設は予定しない。

## 9. 設定・決定事項・受入条件（13-07-09）

### 9.1 設定値台帳

| ID | 設定 | 値 | 状態 |
|---|---|---|---|
| DBCFG-001 | 物理テーブル数 | 2/環境 | 確定 |
| DBCFG-002 | USER dev/prod | oso-dev-users / oso-prod-users | 確定方針 |
| DBCFG-003 | RANKING dev/prod | oso-dev-rankings / oso-prod-rankings | 改名に合わせ今回命名 |
| DBCFG-004 | DB/リージョン | DynamoDB / ap-northeast-1 | 確定 |
| DBCFG-005 | 容量モード | PAY_PER_REQUEST | 確定 |
| DBCFG-006 | テーブルクラス | Standard | 確定 |
| DBCFG-007 | キー | pk String / sk String | 確定 |
| DBCFG-008 | USER基本キー | USER#{Nano ID 12文字} | 確定 |
| DBCFG-009 | 大会基本キー | DAILY#YYYY-MM-DD / RANKING#YYYY-MM | 確定 |
| DBCFG-010 | GSI | USER:0 / RANKING:2 | 確定 |
| DBCFG-011 | RankingIndex | rankingPk / rankingScore (Number) | 基本確定、同点拡張後続 |
| DBCFG-012 | PlayerHistoryIndex | historyPk / historySk | 基本確定 |
| DBCFG-013 | 同一大会有効ENTRY | 1件/ユーザー、世代管理 | 確定 |
| DBCFG-014 | 通常プレイDBアクセス | 0、後続バックアップ別 | 確定 |
| DBCFG-015 | ステージ進捗は最新状態 | 変更ブロックの差分同期 | 確定方針、粒度後続 |
| DBCFG-016 | 端末有効世代 | 1台、deviceGeneration | 確定 |
| DBCFG-017 | バックアップ競合 | syncVersion | 確定方針、アルゴリズム後続 |
| DBCFG-018 | 冪等処理 | 一意な業務キー+条件付き更新 | 確定 |
| DBCFG-019 | TTL属性名 | expiresAt (epoch seconds Number) | 初期案 |
| DBCFG-020 | 詳細競技証跡保持 | 大会終了/確定後30日 | 初期案 |
| DBCFG-021 | 同期操作記録 | 30日 | 初期案 |
| DBCFG-022 | ログ保持 | 14日 | 初期案 |
| DBCFG-023 | prod PITR | 7日 | 初期案、13-15で最終確認 |
| DBCFG-024 | 完了確認作業記録 | 最大7日 | 初期案、退会情報は最小限 |
| DBCFG-025 | 過去大会閲覧期限 | 初期は設定しない | 設計方針 |
| DBCFG-026 | ARCHIVE_TBL / RECORD画面TBL | なし | 確定 |
| DBCFG-027 | 削除漏れ防止補助参照 | USER#{playerId} / RANK_REF#{tournamentId} | 今回追加のPoC候補 |
| DBCFG-028 | 災害復旧の削除照合データ期限 | 復元範囲と整合、42日候補 | 未確定、13-15で承認 |
| DBCFG-029 | 通常利用の取引/報酬履歴 | アカウント存続期間、法令保存例外は確認後 | 方針、法定期間未確定 |

### 9.2 DBベースラインの受入テスト

| ID | 試験 | 合格条件 |
|---|---|---|
| DB-T01 | 認証ID/Nano ID/Apple主体の衝突 | 他者と同一IDの上書きなし、逆引き一意 |
| DB-T02 | 通常プレイ・オフライン | 各操作/クリアでAPI/DBアクセス0、即時反映 |
| DB-T03 | 変更なし同期・差分同期の再送 | 無駄な全送信なし、ACK/再送で二重適用なし |
| DB-T04 | syncVersion競合・機種変更後の古いJWT/差分 | 新状態を上書きさせず、未同期データ保護・適切な拒否 |
| DB-T05 | GEM購入・消費の重複・同時実行 | 正式残高・履歴の一致、負残高なし、他人の購入ID再利用なし |
| DB-T06 | Apple連携/解除/再連携 | +5は1回、同一playerId・ゲームデータ維持 |
| DB-T07 | 再エントリー/旧PLAY/参加人数 | 1有効ENTRY、旧スコア無効、二重人数増減なし |
| DB-T08 | 同一コース再挑戦・重複結果 | 良い有効スコアのみ保持、冪等性 |
| DB-T09 | GSI降順・ページング・履歴 | 正しい検索範囲、同点条件を確定・検証 |
| DB-T10 | GSI遅延・大会締切・途中集計失敗 | 凍結済み元データから正式確定、追加結果拒否、報酬重複なし |
| DB-T11 | 退会とオンライン更新/報酬/結果の競合 | 停止後の変更不可、本人情報を除去 |
| DB-T12 | 失効情報・過去大会の退会削除 | USER逆引きもRANKING全本人データも削除、他者確定順位は不変 |
| DB-T13 | GSI削除遅延・欠損を模擬 | GSIだけで削除完了とせず、停止した本人情報を公開しない |
| DB-T14 | TTL期限後、物理削除前のアクセス | 期限切れを論理的に拒否、保持対象を誤って期限切れにしない |
| DB-T15 | 復旧により退会済みデータ・古いセッションが蘇るケース | 削除再適用と最新認証/取引状態を検証、未検証状態を公開しない |
| DB-T16 | 初期100/設計1,000 MAUと締切集中 | 通常API p95 300ms、ランキングp95 500ms目標の計測、料金試算、キー負荷・GSI遅延測定 |
| DB-T17 | 大型進捗・大量履歴 | 400KBアイテム/1MBページ等の上限に対応、必要なページのみ取得 |

### 9.3 工程・未決定事項

- [x] 13-07-01 保存対象
- [x] 13-07-02 論理データ関係
- [x] 13-07-03 アクセスパターン
- [x] 13-07-04 物理テーブル2つ
- [x] 13-07-05 PK/SK基本方針
- [x] 13-07-06 GSI 2つ
- [x] 13-07-07 整合性・トランザクション方針
- [x] 13-07-08 データ保持・削除基本方針を文書化（具体期間は今回の初期案）
- [x] 13-07-09 統合DB設計書作成（本書。GitHub登録・実装は未実施）

| 未決定・要確認 | 後続工程 |
|---|---|
| API入出力・エラーコード・認証/世代・操作IDの伝達と本人性、正確なチャレンジ/セッションTTL | PHASE 13-08 / 認証PoC |
| ステージ進捗ブロック粒度、ローカル永続化、無料資産と正式付与の同期・衝突解決、同期周期/ACK | PHASE 13-09 |
| 同点順位・報酬額、スコア/参加人数定義、受付締切・検証、イベント・問題供給・過去大会の詳細 | PHASE 13-10 |
| 不正検知・App Attest・暗号化・アクセス制限・本人削除漏れ検証 | PHASE 13-11 |
| Apple購入/広告検証、購入復元・会計/法令保存例外 | PHASE 13-12 / 13-15 |
| 実機/ネイティブ実装 | PHASE 13-13 |
| GSI投影、負荷、バックアップ・ログ・認証を含む費用試算 | PHASE 13-14 |
| PITR/復元時削除再適用・保持期間・法令/プライバシー通知、運用・CI/CD | PHASE 13-15 |

次工程：PHASE 13-08 API詳細設計。AP01〜AP18を必要最小限のHTTP APIルート/認証・入出力・エラー/冪等性の仕様に落とす。通常ステージ開始/クリア/EXP取得用APIは作らない。

## 10. 参考資料

プロジェクト一次資料：ONE_STROKE_ONLINE_architecture_v0.2.md、PHASE 13-07-01〜08の設計協議（2026-12-18、採用方針、命名、設定案の根拠）。

AWS / Apple公式資料（2026-12-18時点参照、継続更新）:

- DynamoDB data modeling foundations: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/data-modeling-foundations.html
- Item collections: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithItemCollections.html
- Large items: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-use-s3-too.html
- Conditional writes: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html
- On-demand mode: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html
- GSI: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html
- Query: https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html
- Read/write consumption: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/read-write-operations.html
- Transactions: https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html
- Optimistic locking: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/BestPractices_OptimisticLocking.html
- TTL: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html
- Expired items: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ttl-expired-items.html
- PITR: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/PointInTimeRecovery_Howitworks.html
- Apple account deletion: https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/
- Apple Sign in with Apple revocation: https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple

| 版 | 日付 | 変更 |
|---|---|---|
| 0.1 | 2026-12-18 | PHASE 13-07を統合。物理2テーブル・2GSI、18論理データ、アクセスパターン、PK/SK、整合性、保持/削除初期案、受入条件、未決定台帳を記載 |
