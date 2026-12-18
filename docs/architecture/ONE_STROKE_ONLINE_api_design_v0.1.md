# ONE STROKE ONLINE — API基本・個別仕様設計書

| 管理項目 | 内容 |
|---|---|
| 版 | v0.1 |
| 作成日 | 2026-12-18 (JST) |
| 対象 | iOS v1 / PHASE 13-08-01〜08 |
| 上位設計 | ONE_STROKE_ONLINE_architecture_v0.2.md / ONE_STROKE_ONLINE_database_design_v0.1.md |
| 状態 | 独自API24本・共通仕様・個別API基本契約を確定するベースライン。追加した課金/通信制御設定案・PoC・後工程依存項目を明記 |
| 推奨配置 | docs/architecture/ONE_STROKE_ONLINE_api_design_v0.1.md |

## 0. 位置付け・目的

Local First × Minimal Backendを維持し、100 MAUでスモールスタート、1,000 MAUを設計目標とする。通常のCLASSIC/CHALLENGEの操作・問題取得・毎クリア・EXP/ランクアップ・スタミナ自然回復・無料アイテム消費などは端末のみで実行し、サーバーAPIは呼ばない。必要なタイミングのバックアップ、認証、オンライン競技、正式資産/報酬、課金・必要な広告検証をサーバー担当とする。

本書はPHASE 13-08の合意を統合したAPI設計ベースラインであり、現行アプリソースへの実装・CDK/AWS構築・実機/負荷テスト・GitHub登録は未実施。24本の独自APIを採用基準とする。Cognito標準の認証/更新、S3の問題取得、SDK、Apple等の外部API、Schedulerによる内部処理は24本に含まない。返金・Apple連携状態・広告の外部通知受け口は必要性/方式を13-11/12で確定し、アプリから使うAPI24本と別計上する。

- **確定**：ユーザーと合意したAPIの責務・経路・共通構造・基本動作。No.01〜22は個別協議済み。
- **今回設計追加**：No.23/24の購入/消費詳細、課金識別UUID、残高version、共通エラー/再試行/通信制御の初期案。確定依頼に基づき本書に統合したが、個別の技術成立/初期設定は実装前にレビューする。
- **要PoC/後続**：署名・セッション/トークン紐付け、同期パッチ・競技検証・SDK詳細・外部通知など。後続フェーズへの依存項目を実装確定済みと扱わない。

## 1. 独自API一覧（13-08-01/02）【24本を確定基準とする】

| No. | 区分 | Method | Path（共通prefix /v1） | 認証区分 | 用途 |
|---|---|---|---|---|---|
| 01 | 基本認証 | POST | /auth/guest/challenge | A | 初回登録チャレンジ |
| 02 | 基本認証 | POST | /auth/guest/register | A | ゲスト登録確定 |
| 03 | 基本認証 | POST | /auth/challenges | B | 用途別の認証済みチャレンジ発行 |
| 04 | 基本認証 | POST | /auth/sessions | B | 端末セッション確立 |
| 05 | Apple | PUT | /me/apple-link | C | Apple連携 |
| 06 | Apple | DELETE | /me/apple-link | C | Apple連携解除 |
| 07 | 機種変更 | POST | /transfers/start | D | 引き継ぎ開始 |
| 08 | 機種変更 | POST | /transfers/verify | D | Apple本人性・新鍵確認 |
| 09 | 機種変更 | POST | /transfers/complete | D | 引き継ぎ確定 |
| 10 | 退会 | POST | /me/deletion | C | アカウント削除要求 |
| 11 | 退会 | GET | /deletions/{id} | E | 削除完了確認 |
| 12 | ユーザー | GET | /me | C | サーバー正式情報・報酬通知取得 |
| 13 | ユーザー | PATCH | /me/profile | C | プロフィール変更 |
| 14 | ユーザー | POST | /me/sync | C | 差分バックアップ/報酬ACK |
| 15 | ユーザー | GET | /me/backup | C | 同期済みデータ復元 |
| 16 | 大会 | GET | /rankings/current | C | DAILY/RANKINGホーム概要 |
| 17 | 大会 | GET | /rankings/{id} | C | コース情報・報酬詳細 |
| 18 | 大会 | PUT | /rankings/{id}/entry | C | エントリー/再エントリー |
| 19 | 大会 | POST | /rankings/{id}/plays | C | 競技開始・問題取得認可 |
| 20 | 大会 | PUT | /rankings/{id}/plays/{playId}/result | C | 競技結果・途中終了 |
| 21 | 大会 | GET | /rankings/{id}/leaderboard | C | 順位一覧・自順位 |
| 22 | 大会 | GET | /me/ranking-history | C | 個人大会記録 |
| 23 | 購入 | POST | /me/purchases | C | Apple課金検証・正式資産付与 |
| 24 | 資産 | POST | /me/gem-redemptions | C | GEM消費・アイテム付与 |

内訳：認証・アカウント11、ユーザー4、ランキング7、課金・資産2。合計24。認証の公開入口・機種変更・退会確認を一般的な認証済みルートへ無理に統合しない。Apple連携チャレンジとセッション紐付けチャレンジはNo.03に共通化するが、目的・権限・状態のチェックを共有しない。No.04の省略可否は上位認証PoC次第であり、検証前に削減しない。

### 作らないAPI

CLASSIC/CHALLENGEの問題取得・通常ステージ開始/クリア・毎操作・EXP付与/ランクアップ・自然回復スタミナ更新・通常無料HINT/UNDO使用・通常プレイ履歴取得・BGM/SE/言語設定APIは不要。大会集計・報酬の付与はScheduler/Lambda内部処理。プレイヤーによる任意の報酬付与要求APIは用意しない。ゲストもオンライン競技・課金の利用条件は連携したユーザーと同様。

## 2. 共通リクエスト/レスポンス仕様（13-08-03）

### 2.1 基本設定

| 項目 | 値 |
|---|---|
| API基盤 | API Gateway HTTP API + Lambda/TypeScript |
| プロトコル | HTTPS |
| データ形式 | JSON / UTF-8 |
| URL | /v1/を共通prefix。互換性を壊さない追加を原則、必要時のみ次version |
| 時刻 | UTC ISO 8601（例 2026-12-18T08:30:00Z） |
| 競技経過 | ミリ秒整数（計測条件13-10） |
| ページング | 不透明なカーソル、必要な場合のみ |
| ヘッダー | 認証に `Authorization: Bearer <Cognito Access Token>`、JSONボディ時 `Content-Type: application/json`、副作用/再送制御が必要な操作で `Idempotency-Key` |

サーバーから安全な認証コンテキストを導出して本人playerIdと有効世代を特定する。一般の認証済み操作で他者playerIdを選ばせない。登録候補playerIdは例外。セッション参照が必要な場合はサーバー管理のセッションとの紐付けを検証する。ヘッダーの具体形式はPoCで確定し、単独のsessionIdや端末IDを本人証明に使わない。秘密のID/トークン/署名・URLはログへ出力しない。

### 2.2 共通レスポンステンプレート（確定）

正常/業務エラー/システムエラーでトップレベルJSONの形を変更しない。固定3枠を使用。

```json
{
  "result": {"status":"SUCCESS","code":"OK","requestId":"req-001"},
  "messages": [],
  "data": null
}
```

| フィールド | 型 | 必須 | 用途 |
|---|---|---|---|
| result | Object | ○ | 結果枠 |
| result.status | String enum | ○ | SUCCESS / APPLICATION_ERROR / SYSTEM_ERROR |
| result.code | String | ○ | 機械判定用結果コード |
| result.requestId | String | ○ | サーバーの追跡用ID（通信断等アプリ正規化時のみ取得できなければnull可とする補足案） |
| messages | Array | ○ | 通知・エラー等のメッセージ。なしは[] |
| messages[].code | String | ○ | メッセージ識別子 |
| messages[].text | String/null | ○ | 任意の安全な補助文言 |
| messages[].params | Object | ○ | UIへの埋込み値、なしは{} |
| data | Object/null | ○ | API固有データ。なしはnull。リストはdata内の配列属性 |

エラーと通知はmessagesで伝える。ユーザーの言語設定に応じてアプリ側がcode/paramsを翻訳し、textは適切な補助文言に限定（内部例外・個人情報を含めない）。エラーdataは通常null、競合からの復旧に必要な安全な情報だけ個別仕様で返す。独自JSON APIでは204を原則使わず、データなし成功は200/null。202は処理受付であり完了ではない（result.code=ACCEPTED等、dataにPROCESSING等）。

```json
{
  "result":{"status":"APPLICATION_ERROR","code":"INSUFFICIENT_GEM","requestId":"req-002"},
  "messages":[{"code":"INSUFFICIENT_GEM","text":null,"params":{}}],
  "data":null
}
```

```json
{
  "result":{"status":"SYSTEM_ERROR","code":"INTERNAL_SERVER_ERROR","requestId":"req-003"},
  "messages":[{"code":"SYSTEM_ERROR","text":null,"params":{}}],
  "data":null
}
```

Lambda共通レスポンス生成モジュールとアプリ共通通信モジュールを用いる。HTTP API本来の認証拒否/スロットリング等の応答本文は必ずしも独自テンプレートにできない。HTTP APIの応答パラメータマッピングはヘッダーとステータスの変更が中心であるため、Gateway独自エラー、非JSON応答、回線断をアプリ側で正規化する。Cognito/Apple/S3/外部通知等の応答はこの独自テンプレートの対象外で、専用アダプタで必要に応じて正規化する。詳細は§5。

### 2.3 HTTP/結果の対応

| HTTP | result.status | 意味 |
|---|---|---|
| 200 | SUCCESS | 完了/取得/既確定の再送 |
| 201 | SUCCESS | 新規作成 |
| 202 | SUCCESS | 非同期処理受付（完了と表示しない） |
| 400 | APPLICATION_ERROR | 不正入力 |
| 401 | APPLICATION_ERROR | 認証なし/期限切れ |
| 403 | APPLICATION_ERROR | 認可不可/端末失効/業務権限なし |
| 404 | APPLICATION_ERROR | 対象なし（他者の存在を漏らさない） |
| 409 | APPLICATION_ERROR | 状態競合・不足・取引不一致 |
| 429 | APPLICATION_ERROR | リクエスト制限の想定内拒否 |
| 500/502/503/504 | SYSTEM_ERROR | 内部障害・依存障害・一時停止・タイムアウト |

同じHTTPコードでもresult.codeで原因を区別する。statusとHTTPコードを矛盾させない。システムエラーを200で返さない。ネットワーク断はHTTPステータスなしとしてアプリで扱う。

## 3. 認証・認可仕様（13-08-04）

| 区分 | 本数 | 必要条件 |
|---|---:|---|
| A 登録前 | 2 | 公開入口、短寿命チャレンジ・鍵所有証明、制限 |
| B セッション導入/共通チャレンジ | 2 | Cognito Access Token、用途に応じ本人性/現行世代確認 |
| C 通常保護API | 16 | Cognito Access Token＋検証済み有効端末セッション。重要操作は本人再確認等の追加条件 |
| D 引き継ぎ | 3 | Cognito既存認証なしでも開始可、Apple本人性・新端末鍵・用途限定の引き継ぎ状態 |
| E 削除確認 | 1 | 特定削除操作専用の短期完了確認証明、通常のゲーム権限なし |

API GatewayでJWTの署名・issuer・client/audience・期限等を検証。Lambda共通認可で`token_use=access`、信頼済みsub→playerId、ACTIVE状態、検証済みセッションと有効deviceGenerationを確認。No.03のSESSION_BINDはセッション確立前の認証済みチャレンジ、APPLE_LINKは現行端末セッションも必須。用途をクライアントが指定しても別用途へ転用できない。重要書込時はDBの条件でアカウント状態・世代・対象所有権を再確認し、認可と更新の間の競合を防ぐ。

```mermaid
flowchart TD
 A[APP Access token] --> G[HTTP API JWT authorizer]
 G --> L[Lambda共通認可: token use・sub]
 L --> D[USER: ACTIVE・有効世代・セッション対応]
 D --> B[個別業務・入力・所有権・冪等性の確認]
 B --> W[必要データのみ読込/条件付き書込]
 W --> R[固定レスポンス]
```

Cognitoのカスタム認証・ソフトウェア保管とSecure Enclave対応は上位設計に従う。Access/ID各60分、Refresh 30日（初回発行起点、rotation方針PoC）。Access/IDはメモリ優先、RefreshはKeychainの端末限定保護。JWT署名と時間のみでは既発行失効済みJWTを即時遮断できない場合があるため、No.04等で信頼済みセッションと世代を結び付ける。実装方式（token系統識別子、必要時署名による代替）はPoCで成立確認。クライアント申告のdeviceGeneration/sessionIdだけで認可しない。

チャレンジ期限5分を初期値、単回使用、P-256 ECDSA/SHA-256・署名形式はAppleネイティブとサーバー標準暗号APIで検証する。候補として公開鍵JWK (EC, P-256, x/y、秘密値d不可)・署名DERをbase64url、クライアントはサーバー指定の署名対象bytesを正確に使用。目的、登録/引き継ぎ/セッション主体、対象鍵、nonce、期限をサーバーで紐付け、チャレンジの単回消費・失敗上限/再発行の制御を行う（厳密なエンコード/制限値は13-11/認証PoC）。ネットワーク再送・処理再開は同一操作に限定、チャレンジの別操作転用を認めない。

## 4. 個別API仕様（13-08-05）

以下のレスポンス例はすべて固定共通テンプレートの`data`部分、記載がなければJSONボディなし。識別子・金額/数量は架空例。`Idempotency-Key`は実際に副作用/処理状態を更新する操作に適用し、同じ操作の再送で同じ値・同じ内容を保持。入力/出力の厳密な型・妥当性は各DTOで固定し、後続設計の可変データ構造を型に追記する。`publicKey`/`signedTransaction`等の例に秘密情報を含めない。

### No.01 POST /v1/auth/guest/challenge

- 区分A。初回登録の鍵所有証明準備。
- body（全て必須）: `playerId:String` (Nano ID 12文字候補), `playerName:String`, `iconId:String`, `installationId:String`, `publicKey:Object`。
- 未確認の公開鍵しか受け付けず、名前・アイコンを検証。署名対象と登録文脈を紐付けた短期一時状態を発行、正式PLAYER未作成。登録前の入力・チャレンジ期限・不正作成対策。
- 200 data:
```json
{"registrationId":"reg-001","signingPayload":"<bytes-base64url>","expiresAt":"2026-12-18T08:35:00Z"}
```

### No.02 POST /v1/auth/guest/register

- 区分A。Idempotency-Key必須。body: `registrationId:String`, `signature:String`（必須）。
- 署名・一回性/期限・登録操作・公開鍵を確認。Nano IDを条件付き予約し、Cognito主体作成とUSER初期登録の非原子的処理を再開可能にする。名前/公開鍵を無条件再指定しない。衝突は未登録候補の再生成。再送は同じアカウント結果を返し、他人の情報は開示しない。既存playerIdに公開登録で鍵上書きしない。201、処理中は202の状態返却/同一操作再試行。
```json
{"playerId":"aB3kL9mN2xYz","authUsername":"guest-xxxxxxxx","deviceGeneration":1}
```
- 購入紐付け用UUID発行を初期案としてUSERに追加、取得はNo.12と必要に応じNo.02/15の正式初期化情報に含める（§4.7）。ゲームplayerIdは変更しない。EXP等の初期ゲーム値は端末側で初期化してバックアップ同期。Cognito CUSTOM_AUTHによる正式認証へ遷移。

### No.03 POST /v1/auth/challenges

- 区分B。body: `purpose:String` = SESSION_BIND / APPLE_LINK。用途ごとに検証済み主体・有効性・セッション条件を要求。目的を変えて利用不可。期限切れは再発行。
- 200（SESSION_BIND）:
```json
{"challengeId":"ch-001","purpose":"SESSION_BIND","signingPayload":"<bytes-base64url>","expiresAt":"2026-12-18T08:35:00Z"}
```
- APPLE_LINK用途ではsigningPayloadに代わり`appleNonce:String`を返す。Apple nonceの扱い/ハッシュ形式はネイティブPoCで一致確認。

### No.04 POST /v1/auth/sessions

- 区分B。body: `challengeId:String`,`signature:String` 必須。Cognito Access Token信頼済み主体、現有効鍵証明、世代紐付けを確認。PoCで成立するトークン/セッション紐付け方式を採用。
- 200:
```json
{"sessionId":"session-xxxxxxxx","deviceGeneration":1,"expiresAt":"2026-12-18T09:30:00Z"}
```
- セッション識別子だけで認証不可。トークン/鍵/世代結合、正当なrefresh後の再紐付けを検証。セッション有効期限/保存方式は認証PoC。No.04の省略は安全性を検証した場合のみ、ADR/API数を更新。

### No.05 PUT /v1/me/apple-link

- 区分C。Idempotency-Key必須。body: `challengeId:String`, `identityToken:String`, `authorizationCode:String` 必須。No.03 APPLE_LINK用途で発行したnonceに紐付け。サーバーによるAppleの署名/issuer/audience/exp/nonce等検証とcode交換。Apple主体一意制御・1 player初回報酬を原子的に記録して+5を発行。不要な氏名/メール取得・保存を行わない。同期前に未同期差分がある場合は既定の同意/案内。同一アカウントへの再連携は報酬なし。重複/他アカウントに紐付くAppleは自動統合しない。
- 200:
```json
{"appleLinked":true,"reward":{"rewardId":"reward-001","type":"STAMINA","amount":5}}
```
- 再連携 `reward:null`。再送時の同一報酬IDは端末で1回だけ反映。報酬IDをバックアップと共にACKする。通常スタミナ残高をサーバーが再計算/上書きしない。messagesにAPPLE_LINK_REWARD_GRANTEDを付与する場合はamount paramsを格納。

### No.06 DELETE /v1/me/apple-link

- 区分C＋直近の本人再確認。bodyなし。Idempotency-Keyを付与。同一操作の再送は同一結果。復元利用を先に停止しAppleトークンを失効、関連情報を除去。playerId、ゲスト鍵、進捗、資産、初回報酬記録を維持。本人再確認鮮度は§8.1/PoC。失効一時障害は202で安全に再開し、Apple経由復元は停止したまま。No.12で状態確認。
- 200: `{"appleLinked":false}`。202例 `{"appleLinked":false,"appleLinkStatus":"UNLINKING"}`。リンク解除と削除を混同しない。

### No.07 POST /v1/transfers/start

- 区分D。新端末で開始。body: `installationId:String`, `publicKey:Object` 必須。
- 未登録新鍵・用途を検証し、一回限りのApple nonceと鍵所有証明を発行。旧端末・既存アカウントは変更しない。
- 200:
```json
{"transferId":"transfer-001","appleNonce":"<nonce>","signingPayload":"<bytes-base64url>","expiresAt":"2026-12-18T08:35:00Z"}
```

### No.08 POST /v1/transfers/verify

- 区分D。body: `transferId:String`, `identityToken:String`, `authorizationCode:String`, `signature:String` 必須。
- Apple本人性/許可・新鍵所有証明を検証。対象の連携アカウント・現在世代・同期有無を確認した後、引き継ぎ対象の最小情報を返す。別アカウント/未同期データ等はUIで確認し、自動上書きしない。この段階で旧端末を無効化しない。交換済みコードの再試行/途中失敗は同一処理文脈で安全に再開。
- 200:
```json
{"transferId":"transfer-001","playerName":"Hayato","iconId":"fox","lastSyncedAt":"2026-12-18T07:30:00Z","confirmationPayload":"<bytes-base64url>","expiresAt":"2026-12-18T08:35:00Z"}
```
- confirmationPayloadは本人確認済み対象・新鍵・旧世代・目的・期限に結合し、使い回し禁止。

### No.09 POST /v1/transfers/complete

- 区分D。Idempotency-Key必須。body: `transferId:String`, `signature:String`（No.08の確認対象への署名）。UI確認後にのみ実行。
- 確認期限・対象・旧世代を条件に、同じplayerIdの有効鍵/世代を原子的切替、旧セッションを拒否。Cognito旧認証失効は新認証フロー開始前に安全に行う。進捗復元はNo.15。途中失敗は202/同操作再開し、無条件に旧端末へ戻さない。複数要求の競合防止。頻度の業務的クールダウンなし（セキュリティレート制御別）。
- 200:
```json
{"playerId":"aB3kL9mN2xYz","authUsername":"guest-xxxxxxxx","deviceGeneration":2,"transferStatus":"COMPLETED"}
```
- 202例 `{"transferStatus":"PROCESSING"}`／必要な識別情報のみ。サーバー確定後、Cognito→必要時No.03/04→No.15で復元。旧端末は元データを物理即時遠隔削除できないが、オンライン更新不可。

### No.10 POST /v1/me/deletion

- 区分C＋本人再確認。Idempotency-Key必須。body: `confirmed:Boolean` (true必須), `receiptBinding:String`（端末が生成し安全に保持する短期確認秘密情報のhash）。
- 確認後にDELETING移行・すべての通常オンライン権限停止。DB/Cognito/Apple削除を冪等な再開可能フローで実施。上位設計/DB保持設計の方針を継承。実装上、削除IDをoperationId等の確認済み要求に対応付け、通信断で受付結果が消失しても端末が把握できる方式とする案。秘密情報は生値を保存しない。返却後も完了まで端末データを勝手に消さない。
- 202:
```json
{"deletionId":"delete-001","deletionStatus":"PROCESSING"}
```

### No.11 GET /v1/deletions/{id}

- 区分E。削除操作に結び付く短寿命の確認用証明情報を別認証コンテキストで検証。GETボディなし。証明の正確なheader/encoding・有効期間はPoC。有効なCognitoセッションを要求し続けない。IDだけで状態開示しない。
- 200:
```json
{"deletionId":"delete-001","deletionStatus":"COMPLETED","completedAt":"2026-12-18T08:31:00Z"}
```
- PROCESSING/RETRYING/COMPLETEDのいずれか（completedAtは未完了時null/未設定）。通常ゲーム情報は返さない。受理/完了通知を区別、常時ポーリング禁止。完了確認後、ローカル進捗・鍵・トークンを消去し初回登録へ。削除作業情報の保持/復旧はDB設計・13-15参照。

### No.12 GET /v1/me

- 区分C、body/queryなし。必要時の軽量サーバー正式情報取得。本人プロフィール、Apple連携状態、正式GEM、正式購入資産、未反映報酬操作。通常ローカル攻略・EXP・ランク・スタミナ残高全量を返さない。appAccountTokenは購入準備に既存APIで返す（追加案）。wallet.versionは正式残高の世代。
- 200:
```json
{"playerId":"aB3kL9mN2xYz","playerName":"Hayato","iconId":"fox","appleLinkStatus":"LINKED","appAccountToken":"<uuid>","wallet":{"gemBalance":250,"version":7},"paidInventory":{},"pendingRewards":[]}
```
- Appleリンク状態: LINKED/UNLINKED/UNLINKING等。公開情報と機微な内部リンク情報を分離。ゲーム内表示更新はwallet.versionに従い、古い応答を反映しない。報酬IDで二重反映防止。

### No.13 PATCH /v1/me/profile

- 区分C。body：`playerName:String?`, `iconId:String?` の少なくとも1つ。許可した属性だけ更新。操作ID等で再送制御。名前文字数/重複/禁止文字/変更頻度はユーザー仕様後続。
- 200:
```json
{"playerName":"Hayato","iconId":"owl","updatedAt":"2026-12-18T08:30:00Z"}
```
- ランキング表示に反映する正式プロフィール。ゲーム進捗/アカウント属性/GEMをこのAPIで変更しない。

### No.14 POST /v1/me/sync

- 区分C、Idempotency-Key必須。body: `baseSyncVersion:Number`, `changes:Object`, `appliedRewardIds:Array<String>`（必須、空可）。changesの対象はSTATUS/無料INVENTORY/CLASSIC・CHALLENGE最新達成状態・ローカル記録等の変更のみ。対象がなく報酬ACKもない場合は呼ばない。
```json
{"baseSyncVersion":14,"changes":{"classicProgress":[{"stageId":"CL-0012","cleared":true,"stars":3,"bestTimeMs":12540}]},"appliedRewardIds":[]}
```
- 200:
```json
{"syncVersion":15,"lastSyncedAt":"2026-12-18T08:30:00Z","pendingRewards":[]}
```
- EXP/ランク/自然回復スタミナ等はローカル更新値をバックアップするだけ。WALLET/GEM・正式購入残高上書き、ランキング正式スコアの入力を認めない。ホワイトリスト検証。deviceGenerationは信頼済み認証から解決。syncVersion、操作ID、fingerprintによる安全な再送、古い状態の上書き防止。409 SYNC_CONFLICTでは現在version等の安全な情報を必要に応じdataで返すが、無条件全量上書き/未同期破棄なし。
- ローカル適用・永続化済みの正式報酬IDと対応するバックアップ/ACKを整合させ、適用後ACK失敗・機種変更時も二重加算/報酬消失しないルールを設計する。changesの正確なキー/進捗ブロック・差分形式・無料/購入アイテム利用のマージは13-09。

### No.15 GET /v1/me/backup

- 区分C。機種変更/データ復元時のみ。通常起動全量取得なし。GET bodyなし。必要時同一snapshotVersionに固定したページングを後続で設計。
- 200:
```json
{"syncVersion":15,"lastSyncedAt":"2026-12-18T08:30:00Z","backup":{"status":{},"freeInventory":{},"classicProgress":[],"challengeProgress":[],"playStatistics":{},"appliedRewardIds":[]},"serverAssets":{"gemBalance":250,"walletVersion":7,"paidInventory":{}},"pendingRewards":[]}
```
- backupは同期済みローカル進行。serverAssetsは現在正式なサーバー値。未同期進捗は復元保証なし。鍵やサーバー認証材料を復元データに含めない。検証・完全性確認後にローカル置換。pendingRewardsは未適用/未ACKの正規報酬処理として適用。設定/音量は原則端末優先（13-09）。

### No.16 GET /v1/rankings/current

- 区分C。bodyなし。DAILYと月次RANKINGの概要を一括取得。エントリー中の難易度・順位・参加人数・報酬圏内を必要に応じ返す。開催調整時間では現在の状態や次回開始情報（詳細13-10）を表示できるようにする。大会ID公開形式 `daily-YYYY-MM-DD` / `ranking-YYYY-MM` を例として採用し、DB内部キー（DAILY#...等）と変換。内部PKをそのままURL fragmentとして送らない。
- 200:
```json
{"tournaments":[{"tournamentId":"daily-2026-12-18","type":"DAILY","status":"OPEN","endsAt":"2026-12-18T15:00:00Z","entry":{"difficulty":"EXPERT","rank":2,"participantCount":38,"inRewardRange":true}},{"tournamentId":"ranking-2026-12","type":"RANKING","status":"OPEN","endsAt":"2026-12-31T15:00:00Z","entry":null}]}
```
- rank未確定はnull、開催中は暫定。報酬圏内は速報値であり付与保証ではない。常時ランキング全員のデータを返さない。

### No.17 GET /v1/rankings/{id}

- 区分C。大会ID path必須。bodyなし。具体的な情報、3/10問、コース4種、人数、報酬概要/説明、自己エントリー。問題本体は返さない。
- 200:
```json
{"tournamentId":"daily-2026-12-18","stageCount":3,"rewardRankLimit":3,"courses":[{"difficulty":"NORMAL","participantCount":42},{"difficulty":"HARD","participantCount":31},{"difficulty":"EXPERT","participantCount":38},{"difficulty":"MASTER","participantCount":12}]}
```
- coursesの実報酬: difficulty別EXP/アイテム/GEM/報酬順位等、13-10で量・型を確定する。TOP3から開始。未実装将来の報酬を捏造しない。必要なキャッシュを利用してNo.16と無駄に再取得しない。

### No.18 PUT /v1/rankings/{id}/entry

- 区分C、Idempotency-Key必須、body: `difficulty:String NORMAL/HARD/EXPERT/MASTER`, `expectedEntryGeneration:Number/null` (初回null、変更時現在世代)。エントリー中コースの変更はUIで記録破棄を確認。
- 200:
```json
{"difficulty":"EXPERT","entryGeneration":1,"participantCount":39,"bestScore":null,"rank":null}
```
- 大会OPEN時、本人、有効端末・現在エントリー世代チェック。1大会1有効エントリー。同一難易度の再送では記録を破棄しない。変更時に旧コース有効記録/順位を破棄、entryGeneration増加、コース人数と共に原子的更新。旧世代の結果送信拒否。必要条件不成立は409等。

### No.19 POST /v1/rankings/{id}/plays

- 区分C、Idempotency-Key必須、body: `entryGeneration:Number`, `cachedPuzzleVersion:String/null`（端末キャッシュの候補情報であり認可・真正性を保証しない）。有効エントリー・開催・端末世代を検証。競技は大会内3/10問の1セッション。問題バージョン・playId・有効な取得権限/短期署名URLを発行。必要時のみS3取得、既存キャッシュはサーバー指定version/contentHashで検証。次回/別コースの非認可問題を取得させない。短期署名URLはログに残さない。
- 200:
```json
{"playId":"play-001","entryGeneration":1,"stageCount":3,"puzzlePack":{"version":"v1","downloadUrl":"<short-lived-signed-url>","contentHash":"<sha256>","urlExpiresAt":"2026-12-18T09:05:00Z"}}
```
- 有効キャッシュの場合downloadUrl/nullや取得省略フラグを13-10で定義。期限切れや途中ダウンロード失敗は同一操作の安全な再開文脈で扱い、競技の時間を意図せずリセットしない。公平なタイマー開始条件（ネットワーク/ロード待ちの分離、問題予見/改ざん対策）、セッション発行/締切/競技中断/期限は13-10で確定。仮に署名URLだけの更新が必要になれば既存ルート内の安全な再試行を優先し、API追加はレビュー。

### No.20 PUT /v1/rankings/{id}/plays/{playId}/result

- 区分C、Idempotency-Key必須。body: `outcome:String COMPLETED/ABANDONED`, `entryGeneration:Number`, `elapsedMs:Number` (完走時), `stages:Array<Object>` (完走時全問題)、必要な検証用証跡。各stageはpuzzleId/elapsedMs/hintCount/undoCount/retryCount/検証材料等。秒単位で丸めずms保持。内容上限・署名形式・証跡粒度は13-10/11。
```json
{"outcome":"COMPLETED","entryGeneration":1,"elapsedMs":68420,"stages":[{"puzzleId":"puzzle-001","elapsedMs":21240,"hintCount":0,"undoCount":1,"retryCount":0}]}
```
- 上記は項目例であり、実際は全問題・整合する計測値を要求。クライアントのscore合計を信用しない。サーバーで問題/世代/操作/経過/締切条件を検証し正式算出（公式スコア係数・同点・不正検知は13-10/11）。結果送信は原則最後に一括。RETRYは試行中ローカル処理、時間/累計使用回数はリセットしない。同一辺の加点再取得禁止。ABANDONEDは既存ベストを維持。save result pending on network loss, 確定/締切後受理は13-10。旧世代・重複異内容を拒否。
- 200:
```json
{"score":91846,"bestScore":91846,"isNewRecord":true,"rank":2,"participantCount":39,"rankStatus":"PROVISIONAL"}
```
- `isNewRecord`は記録更新SE/演出。再送時のSE再生もクライアントで冪等化。順位は暫定、同コースベスト条件でENTRY更新。途中終了はscore等null/既存ベスト返却を後続で固定。処理が一時中断時の結果再確認は同一操作再送/既存取得APIを優先。

### No.21 GET /v1/rankings/{id}/leaderboard

- 区分C。query `difficulty:String` 必須、`limit:Number?`, `cursor:String?`。初期limit20 / max50を案とする。cursorは不透明・クエリ条件に拘束・改ざん/他大会流用を防止。ランキングGSIで限定取得、順位の正式確定は元テーブルから。自分の順位/参加人数を同じレスポンスで返す。対象コースの上位表示に必要なプロフィールのみ、退会/無効ユーザーは除外。公開値に認証/Apple等の情報を含めない。
- 200:
```json
{"difficulty":"EXPERT","participantCount":39,"rankStatus":"PROVISIONAL","leaderboard":[{"rank":1,"playerName":"LUNA","iconId":"fox","score":98721},{"rank":2,"playerName":"Hayato","iconId":"owl","score":91846}],"myEntry":{"rank":2,"score":91846},"nextCursor":null}
```
- 大会確定済みの正式順位は例`FINAL`（状態名称13-10最終化）。自分が未エントリー/未記録の値はnull。参加者数と記録あり人数の区別、同点処理、確定済み大会の取得規則は13-10。

### No.22 GET /v1/me/ranking-history

- 区分C。query `type:String?（DAILY/RANKING）`, `limit:Number?`, `cursor:String?`。limit20/max50初期案。PlayerHistoryIndexから必要なページ、本人過去大会の正式成績/報酬のみ。暫定/確定の対象範囲は13-10。通常CLASSIC/CHALLENGEの記録まで取得しない。
- 200:
```json
{"records":[{"tournamentId":"daily-2026-12-17","type":"DAILY","difficulty":"HARD","rank":2,"participantCount":31,"score":82516,"rewardGranted":true}],"nextCursor":null}
```

### 4.7 購入・GEM消費（今回最終2本、詳細13-12）

GEM（利用者表記JEM）は正式サーバー残高、端末キャッシュは表示のためだけ。`/me/sync`で上書きしない。注文/報酬確定後に最新公式残高を返し、即時表示。応答順逆転時に古い残高で上書きしないよう`wallet.version`を付与し、端末で比較する案（DB WALLET versionと整合）。ウォレットのversionは同一playerIdの正式残高更新に対し単調増加。正式GEM報酬はUSERで確定しているため、端末で残高に追加加算せず正式残高に反映する。スタミナ等のローカル先行資産の報酬操作とは区別する。

重要な補完（今回提案）：StoreKitの`appAccountToken`はUUID型であり、Nano ID 12文字をそのまま渡せない。game playerIdは維持し、サーバーが暗号学的乱数から生成した課金用UUID（環境別のプレイヤー対応付け）をUSER内に安全に保存、No.12等既存レスポンスで配布する。StoreKit購入時に渡し、Apple署名済み取引情報の同値をサーバーで検証する。取引ID一意性に加え、署名付き取引に含まれるアプリ/環境/商品/アカウント対応・取消/失効状態等を公式SDK/サーバー検証で確認。必要なUUID逆引きはUSER_TBL内の補助レコード案とし、新規テーブル/API不要。既存/復元取引でUUIDがない場合や別アカウントへの移管/削除済み取引の扱いを無条件で付与/統合せず、13-12および法令/削除要件で確定。購入手続きはApple連携済みかどうかで制限しない。

### No.23 POST /v1/me/purchases

- 区分C、Idempotency-Key必須。body `transactionId:String`, `signedTransaction:String` 必須。Apple StoreKit取引後に検証。クライアント指定の量/価格・productIdを付与根拠としない。JWS署名検証・正式取引情報照合・環境/bundle/product/appAccountToken等を確認し、取引が購入可能と確定してからサーバー商品定義に基づき付与。
- `PURCHASE_OWNER`等の業務一意キーにより全ユーザーで同一Apple取引の再使用を防止し、WALLET/購入資産/TXを原子的更新。完了済み同一取引は重複付与せず現在正式残高・同一確定結果を返す。別プレイヤーによる同一取引や不正署名、無効/返金済取引は拒否。Apple側取引をfinishする時点はサーバー付与確定後を基本とし、通信失敗でも復元可能な処理とする（詳細13-12）。生の署名済み購入情報はログに出さない。商品数量/価格は未定。
- 200 data:
```json
{"transactionId":"10000001234567","productId":"gem_pack_01","grantedAssets":[{"type":"GEM","amount":500}],"wallet":{"gemBalance":750,"version":8}}
```
- 商品により購入アイテム/広告削除等の正式権利情報も返す形式を13-12で固定。grantedAssetsは処理結果の説明。GEM表示はwalletの値を採用し、grantedAssetsから再加算しない。購入検証依存の一時障害は未確定/再試行。取引の所有者不一致は拒否。Appleの返金通知による残高・権利調整/通知署名・重複除去・不足時方針は13-12/11で確定する（外部通知APIは独自24本とは別枠）。

### No.24 POST /v1/me/gem-redemptions

- 区分C、Idempotency-Key必須。body `offerId:String`, `quantity:Number` 正整数、`expectedGemCost:Number` ユーザーが確認した合計消費予定GEM。サーバー公式商品定義・有効性・購入制限・数量から正式コスト/付与対象を算出。表示価格が変わっていれば確認済み価格でない購入を実行せず `OFFER_PRICE_CHANGED` を返す。期限切れ/無効商品は拒否。価格/品種の具体値は13-12。
- 同一トランザクションでWALLETの残高十分/認可世代/商品条件/一意キーを確認、GEM減算、正式資産付与、TX/必要な操作情報を記録。残高不足や異常時は変更なし。同一操作の再送は一回だけ実行し結果/最新正式残高を返す。
- 200:
```json
{"transactionId":"tx-001","consumedGem":50,"grantedAssets":[{"type":"ITEM","itemId":"HINT","quantity":3}],"wallet":{"gemBalance":700,"version":9}}
```
- 端末は正式残高/versionを採用。購入済みアイテムの通常プレイ中の使用は都度API通信を行わないことを基本としながら、無料/有料資産の区別、配布/消費の操作整合性・不正許容範囲を13-09/12で詳細設計する。GEMの通常同期上書きなし。返金調整、不足・補償ポリシーは後続。

## 5. エラー・リトライ共通仕様（13-08-06）

既定の上位設計を維持し、以下を今回の共通仕様として統合する。各ルートごとの全エラーコード・HTTP/serializationは実装時に型/テストへ追加し、互換性を維持する。公開入口ではアカウント存在や認証秘密を漏らす表現を避ける。

| HTTP | result.codeの例 | status | アプリの処理 |
|---|---|---|---|
| 200/201 | OK | SUCCESS | 正常確定結果を反映、同一操作再送の二重反映なし |
| 202 | ACCEPTED | SUCCESS | 処理受付として扱い、完了時のみ正式反映、必要時同一操作再開/状況確認 |
| 400 | INVALID_REQUEST / INVALID_SIGNATURE / INVALID_RESULT | APPLICATION_ERROR | 入力修正/証明再取得。恒久エラーの自動再送なし |
| 401 | UNAUTHENTICATED / TOKEN_EXPIRED | APPLICATION_ERROR | オンライン時にsingle-flightで更新/必要なら鍵再認証。繰り返し無限再送しない |
| 403 | FORBIDDEN / DEVICE_REVOKED / ACCOUNT_INACTIVE | APPLICATION_ERROR | 明示的な失効と通常通信エラーを区別、旧アカウントとしてのオンライン操作停止 |
| 404 | NOT_FOUND | APPLICATION_ERROR | 対象を確認。他者存在の情報を返さない |
| 409 | ID_COLLISION | APPLICATION_ERROR | 未登録のNano ID再生成のみ |
| 409 | CHALLENGE_EXPIRED / CHALLENGE_USED | APPLICATION_ERROR | 新規チャレンジ（既成功の同一冪等操作は結果返却）。無限再発行なし |
| 409 | APPLE_ALREADY_LINKED / APPLE_LINK_CONFLICT | APPLICATION_ERROR | 自動統合/他者上書き禁止、ユーザー案内 |
| 409 | SYNC_CONFLICT / STALE_GENERATION / ENTRY_CONFLICT | APPLICATION_ERROR | 安全な状態確認、旧差分/旧スコア上書き禁止、必要な再確認 |
| 409 | TOURNAMENT_NOT_OPEN / RESULT_NOT_ACCEPTED | APPLICATION_ERROR | 開催/受付条件を表示、締切前後規則は13-10 |
| 409 | INSUFFICIENT_GEM / OFFER_PRICE_CHANGED / PURCHASE_CONFLICT | APPLICATION_ERROR | 正式残高/オファー確認、本人確認なしの価格再購入不可 |
| 409 | IDEMPOTENCY_CONFLICT | APPLICATION_ERROR | 同一キーの異内容拒否、元処理の結果確認 |
| 429 | RATE_LIMITED | APPLICATION_ERROR | Retry-After尊重、バックオフ、処理中の重複制御 |
| 500 | INTERNAL_SERVER_ERROR | SYSTEM_ERROR | 安全な共通文言、requestIdで調査、再送可能性を判断 |
| 502/503/504 | DEPENDENCY_FAILURE / SERVICE_UNAVAILABLE / TIMEOUT | SYSTEM_ERROR | 一時障害のみ再試行、未同期データ・取引確認情報保持 |

### 5.1 リトライ・冪等性

- 既定の通常タイムアウト：5秒（個別外部処理・復元・競技パック取得は計測後調整）、自動リトライ最大3回（初回＋3回）、1/2/4秒＋jitter、Retry-Afterの尊重。回線断・429・再試行可能な5xx等の一時障害に限定。すべてのエラーを無条件再試行しない。
- 副作用のある操作は、クライアントが生成した一意の`Idempotency-Key`（暗号学的安全乱数、UUID等を候補、型/上限は実装前固定）を保存して同一目的/主体/内容で再送。サーバーは操作fingerprint・処理結果と業務一意キーを照合。重要取引/報酬の永続記録をDynamoDBの短期リクエストトークンだけで代用しない。GET再送は必要に応じて、変更済み操作の再送結果は同一副作用を再実行しない。正式残高の返却は最新wallet.versionで順序制御。
- 409 SYNC_CONFLICTは毎回同じ差分を繰り返さず、変更点保持・現在version確認/マージ（13-09）。429/5xxで購入成否不明時も同じ取引ID/操作IDで結果を確認。新しい購入や再付与を開始しない。Apple側取引未確定等を成功扱いしない。
- `401`ではAccess Tokenの通常期限切れ等を必要時にrefresh (single-flight)。有効端末で再認証が必要なら鍵証明。`403 DEVICE_REVOKED/ACCOUNT_INACTIVE`を明示検出した場合に自動で新規アカウントを作成したり旧端末を再有効化しない。
- プレイ中に通常同期・ポーリング・認証更新/再送を起動しない。OSバックグラウンド実行制約あり、完了保証なし。未同期キュー・未確定結果・購入取引は保持し、次のプレイ外のオンライン処理で再開する。

### 5.2 Gateway/回線の非テンプレート応答の正規化

共通通信モジュールはまずHTTP status/JSON型を確認。固定テンプレートであればresult/messages/dataを使用。Gateway等が独自のJSONまたは空/非JSONを返した場合は、信頼できるstatusからAPPLICATION_ERROR/SYSTEM_ERRORと既知の汎用codeへ安全に正規化する。401は原則UNAUTHENTICATED（期限切れと断定しない）、403はFORBIDDEN等（DEVICE_REVOKEDと断定しない）、429はRATE_LIMITED、5xxはSERVICE_UNAVAILABLE等。クライアントでネットワーク断を検知した場合はSYSTEM_ERROR/NETWORK_ERROR、HTTPなし、サーバーrequestId取得不可の場合null。これらを削除済み・端末失効と混同しない。詳細な正規化テスト・SDKの戻りは実装時検証。例外やサーバー内部トレースをUIに直接表示しない。

## 6. 通信制御・セキュリティ（13-08-07）

### 6.1 通信最小化

| 画面/操作 | 通信方針 |
|---|---|
| 既存アプリ起動 | ローカルHOME先行。正式情報/未同期/認証の必要性に応じプレイ外実行 |
| CLASSIC/CHALLENGEの開始・操作・クリア・ランクアップ | 独自API 0回、ローカル保存即時 |
| 既存同期が変更なし/報酬ACKなし | データ同期なし |
| HOME復帰・手動同期・必要なバックグラウンド | 未同期差分一括。毎クリアAPIなし。同期キューの詳細は13-09 |
| ランキングホーム | No.16で2大会概要。詳細/順位は必要時取得、画面間の短期キャッシュ可 |
| 競技開始 | No.19、未キャッシュ問題のみS3取得。他のモードの問題取得APIなし |
| 競技中の各問題・RETRY等 | 独自API 0回。時計/SE/入力/描画/進捗は端末 |
| 競技終了・中断 | No.20に一括送信、順位一覧は必要時No.21 |
| RECORD | 通常成績はローカル。大会履歴のみNo.22でページング |
| GEM購入・消費/正式報酬 | 正式残高確定後即時表示。リアルタイム更新は取引の確定時に行う意味であり、常時ポーリング/通信とはしない |
| オフライン | 新大会参加・正式取引・連携/機種変更/退会不可。既存ローカルゲーム継続。有効端末復帰後に差分処理 |

### 6.2 最小権限・安全性

- HTTPS、HTTP API JWT authorizer＋Lambda共通認可。保護ルートを未認証にせず、Gateway管理のJWTエラーを独自形式に揃えるために認証を外さない。Access tokenとID tokenを区別。ルート/用途別の認可・本人再確認・所有権と状態チェック。
- レート制御：API Gatewayのステージ/ルート単位スロットリングを基本、公開登録・チャレンジ/引き継ぎ・認証失敗・購入/結果送信等には必要な個別制限をLambda側で追加。具体的な件数・時間窓は100/1,000 MAU想定/負荷/悪用リスクを13-11/14で検証し決定。機種変更を日数/回数で通常制限しない方針を維持。
- 入力schema・長さ/数量/ペイロード上限・許可値・型/範囲を検証。クライアントからのplayerId/端末世代/スコア/商品価格/GEM量/報酬などの申告を正式な根拠にしない。強権限の任意更新APIや管理バッチをアプリに公開しない。
- DynamoDB条件付き更新/必要トランザクション・業務キー・バージョン/世代。復旧手段・退会・大会締切・連携等の競合を明示。通常のゲームプレイは通信から切り離す。
- secrets管理：Apple署名キー/失効トークン等を適切に暗号化し最小権限。端末秘密鍵はJS/サーバーへ出さない。アプリに固定APIシークレットを同梱しない。認証材料、署名付き取引、Apple認証コード、S3署名URL、個人情報を通常ログに含めない。
- CloudWatchはエラー分類、requestId、ルートID、時間/結果、必要最小限の運用指標。ログ14日案（DB設計記載の初期案）、請求・異常処理・セキュリティ警報、Budget通知。正式資産や認証の監査必要範囲は保持・退出要件と両立させる。WAF/固定キャッシュ/常時通信は初期不採用、App Attest等は13-11検討。
- 性能：通常API p95 300ms、ランキング p95 500ms（目標値、保証でない）。ローカルプレイ60fps、対応端末120fps努力、入力表示50ms目標を維持。Token検証・不正対策のためのDB読込等は必要最小限かつ安全に実施。コールド/ウォーム・実iPhoneサイズ・低速回線・締切集中・冪等再送を負荷試験で測定。予算と必要防御を合わせて見直す。

## 7. 主なシーケンス（API横断）

### 7.1 初回登録・起動・差分同期

```mermaid
sequenceDiagram
  participant A as APP
  participant K as Native Key
  participant API as API
  participant C as Cognito
  A->>K: P-256鍵生成・Nano ID候補
  A->>API: 01 guest/challenge
  API-->>A: registrationId / signingPayload
  A->>K: 署名
  A->>API: 02 guest/register
  API-->>A: playerId / Cognito認証情報
  A->>C: CUSTOM_AUTH
  C-->>A: tokens
  A->>API: 03 auth/challenges (SESSION_BIND)
  A->>K: 署名
  A->>API: 04 auth/sessions
  API-->>A: verified session
  A->>A: ローカルプレイ（API 0）
  opt プレイ外・変更あり
    A->>API: 14 me/sync
    API-->>A: ACK / syncVersion
  end
```

既存ユーザー起動ではHOME/ローカルプレイを認証成功でブロックしない。オンライン情報取得は必要時。上位設計のSQ01〜08を維持する。

### 7.2 ランキング

```mermaid
sequenceDiagram
  participant A as APP
  participant S as API
  participant P as S3
  A->>S: 16 current
  A->>S: 17 大会詳細（必要時）
  A->>S: 18 エントリー/変更
  A->>S: 19 競技開始
  opt キャッシュなし/バージョン不一致
    A->>P: 認可済み問題セット取得
  end
  A->>A: 3問/10問をプレイ・RETRY可
  A->>S: 20 結果一括送信/途中終了
  S-->>A: 正式スコア・暫定順位・記録更新フラグ
  opt 一覧表示時
    A->>S: 21 leaderboard
  end
```

大会報酬はScheduler/Lambdaで正式集計後に処理。No.12/No.14の必要な同期・正式情報取得等で報酬通知を受領し、端末で二重反映しない。ランキングカウント・締切・同点・スコア係数・時間検証は13-10で別途確定。

### 7.3 GEM購入/消費

```mermaid
sequenceDiagram
 participant A as APP
 participant P as Apple StoreKit
 participant S as API/Lambda
 participant D as USER_TBL
 A->>P: 購入（課金紐付けUUID）
 P-->>A: signedTransaction
 A->>S: 23 purchases（冪等）
 S->>P: 必要な公式検証
 S->>D: 一意取引・正式付与・WALLET version更新
 D-->>S: 確定正式残高
 S-->>A: wallet balance/version
 A->>A: 正式残高を表示（加算しない）
 A->>S: 24 gem-redemptions（商品・確認価格）
 S->>D: 残高条件・減算・資産付与・TX一括
 S-->>A: 更新後正式値
 A->>A: 新しいversionを即時表示
```

Apple返金等のサーバー通知が必要な場合は公式署名検証付の受け口を13-12で追加。クレジットカードや支払い処理はApple側に委ねる。GEM残高はNo.14の通常同期では決して上書きしない。通信失敗時は同一取引の処理確認から再開。

## 8. 設定台帳・受入条件・未決定（13-08-08）

### 8.1 設定値台帳

| ID | 設定 | 値 | 状態 |
|---|---|---|---|
| APICFG-001 | 独自API数 | 24（11+4+7+2） | 確定基準 |
| APICFG-002 | API prefix | /v1 | 確定 |
| APICFG-003 | HTTPS/JSON/UTF-8 | 採用 | 確定 |
| APICFG-004 | 応答固定枠 | result / messages / data | 確定 |
| APICFG-005 | result.status | SUCCESS / APPLICATION_ERROR / SYSTEM_ERROR | 確定 |
| APICFG-006 | 成功データなし | 200 + data:null、独自JSON APIは204なし | 確定 |
| APICFG-007 | Access/ID/Refresh | 60分/60分/30日 | 確定 |
| APICFG-008 | 有効端末 | 1台、deviceGeneration管理 | 確定 |
| APICFG-009 | チャレンジ | 5分・一回 | 初期案（合意済み基本、PoC） |
| APICFG-010 | 署名 | P-256 ECDSA SHA-256 | 採用基本、精密形式PoC |
| APICFG-011 | 通常timeout | 5秒 | 上位設計値 |
| APICFG-012 | retry | 最大3回、1/2/4秒+jitter | 上位設計値 |
| APICFG-013 | 順位/履歴page | default20/max50 | 初期案 |
| APICFG-014 | 通常プレイ通信 | 0 | 確定 |
| APICFG-015 | 同期 | 変更分のみ（正式報酬ACK等含む） | 確定 |
| APICFG-016 | Apple初回連携報酬 | スタミナ+5、1回 | 確定 |
| APICFG-017 | GEM管理 | サーバー正式残高、通常同期上書き不可 | 確定 |
| APICFG-018 | wallet.version | 正式残高更新時の世代・古い応答を拒否 | 今回設計補完 |
| APICFG-019 | 課金紐付け | Apple appAccountToken UUID、playerId別 | 今回設計補完、13-12で詳細 |
| APICFG-020 | 直近本人確認鮮度、確認用証明期限、署名URL期限、ペイロード最大、レート値 | 未決定 | PoC/13-09〜11 |
| APICFG-021 | 正式商品/返金/購入復元/広告検証通知 | 未決定 | 13-12 |
| APICFG-022 | API性能 | 通常p95 300ms、順位p95 500ms | 目標 |
| APICFG-023 | Gateway非標準応答 | APP共通通信で正規化 | 確定方針 |

### 8.2 受入テスト

| ID | 試験 | 合格基準 |
|---|---|---|
| API-T01 | 24ルートと環境分離 | 仕様に合う認可・Method・Path、dev/prod混同なし |
| API-T02 | 全独自APIの正常/業務/システム例外 | result/messages/dataの固定構造、HTTPとstatus整合 |
| API-T03 | Gateway401/403/429/5xx・非JSON・通信断 | クライアント正規化、端末失効と通信断を混同しない |
| API-T04 | 初回登録重複・Nano ID衝突 | 1アカウント、他人ID/鍵上書きなし |
| API-T05 | 署名偽造・期限切れ・目的転用 | 認証/連携/移行を許可せず、古い署名再使用禁止 |
| API-T06 | ID Token/他ユーザー/他端末・旧世代JWT | 拒否、元テーブル正式情報に書込なし |
| API-T07 | 複数refresh・通信失敗 | single-flight・安全再認証、無限再試行なし |
| API-T08 | Apple連携/解除/再連携 | 同じplayerId・ゲームデータ維持、+5一回 |
| API-T09 | 引き継ぎ確認前/確定後/中断 | 前は旧端末有効、後は旧端末拒否、新鍵で復元・安全再開 |
| API-T10 | 退会処理受付/通信断/再送 | 即時認可停止、本人限定完了確認、削除後不要データなし |
| API-T11 | 既存端末回線なし・通常プレイ | HOME/通常ゲーム・EXP等継続、通常プレイAPI 0 |
| API-T12 | 差分なし/ACK紛失/競合 | 無駄な全同期なし、二重付与/古い上書き防止 |
| API-T13 | No.14にGEM・購入資産・正式スコアを送る攻撃 | その変更を拒否、正式状態を守る |
| API-T14 | 復元と未反映報酬 | 同期済み進捗/正規の正式資産、報酬二重反映/消失防止 |
| API-T15 | 再エントリーと競技結果競合 | 有効ENTRY1件、旧結果無効、参加人数整合 |
| API-T16 | 大会問題取得前後・キャッシュ・署名URL期限 | 開催/認可/版検証、不要な再取得なし、非認可問題漏洩防止 |
| API-T17 | 完走/途中終了/通信断/締切 | 一括結果、ベスト保持、旧世代/不正結果拒否、期限規則（13-10確定後） |
| API-T18 | leaderboard/historyページング | 必要範囲のみ、安全cursor、退会者データを表示しない |
| API-T19 | GEM購入重複・本人違い・偽造JWS | Apple検証、全プレイヤー共通一意取引、二重付与0 |
| API-T20 | GEM消費・残高不足・価格変更・同時実行 | トランザクション成功時のみ付与、負残高なし/価格不一致拒否 |
| API-T21 | wallet応答順序逆転 | 古いversionの応答を無視、確定値の即時表示、上書き/二重加算なし |
| API-T22 | 性能・コスト・アクセス制御 | 初期100/設計1,000 MAU、p95目標計測、ローカルフレーム維持、通常プレイAPI 0 |
| API-T23 | 返金・購入復元・通知 | 13-12で確定した条件を満たすまで購入本番公開しない |

### 8.3 未決定/次工程

| 項目 | 工程 |
|---|---|
| 認証：登録作成方法、CUSTOM_AUTH/rotation、端末・トークン世代/PoP、challenge serialization・期限、本人確認鮮度、引き継ぎ/削除確認の正当性 | 13-06 PoC / 13-11 / 13-13 |
| ローカル保存・差分フィールド・同期versionとACK・無料/購入アイテムの区分と消費・正式報酬適用を一度だけ保証するアルゴリズム | 13-09（次工程） |
| 大会TZ・プレイ計測開始/締切受付・成績項目の型/量・同点/報酬式・賞品数量・パック取得/証跡 | 13-10 |
| throttle値・サイズ/検証証跡・不正対策・App Attest/秘密管理 | 13-11 |
| StoreKit2・購入用UUIDデータモデル補完・商品/価格・課金復元/返金/Apple通知・広告SDK検証と外部通知本数 | 13-12 |
| iOS/ネイティブ・Keychain実機PoC・一般操作/広告復帰 | 13-13 |
| トラフィック/料金・最適化 | 13-14 |
| ログ/監視・バックアップ・法令確認・退会/復旧・運用 | 13-15 |

### 工程チェック

- [x] 13-08-01 API洗い出し（24本）
- [x] 13-08-02 URL/Method
- [x] 13-08-03 共通レスポンス・リクエスト
- [x] 13-08-04 認証・認可
- [x] 13-08-05 個別API仕様（No.01〜24、No.23/24と課金補完は今回の設計値）
- [x] 13-08-06 エラー・再試行方針（上位設計継承・共通コード案）
- [x] 13-08-07 通信制御・セキュリティ方針（具体制限値後続）
- [x] 13-08-08 API設計書作成（本書、実装・GitHub登録は未実施）

**次工程：PHASE 13-09 端末保存・データ同期設計。** 特にNo.14/15のデータ構造・ローカル永続化・競合解決・ACK・正式報酬/購入資産・GEM残高の読み取り/表示を詳細化する。

## 9. 参照資料と改訂履歴

プロジェクト一次資料：ONE_STROKE_ONLINE_architecture_v0.2.md、ONE_STROKE_ONLINE_database_design_v0.1.md、2026-12-18までのPHASE 13-08の設計協議。API区分・データ型・例はゲーム固有の設計であり外部サービスの仕様そのものではない。

公式技術資料（2026-12-18閲覧・継続更新、実装時再確認）：

- HTTP API JWT authorizer: https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html
- HTTP API parameter mapping: https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-parameter-mapping.html
- Cognito JWT verification: https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-tokens-verifying-a-jwt.html
- Cognito token revocation: https://docs.aws.amazon.com/cognito/latest/developerguide/token-revocation.html
- Apple Secure Enclave P256 signing: https://developer.apple.com/documentation/cryptokit/secureenclave/p256/signing
- Apple verifying a user: https://developer.apple.com/documentation/signinwithapple/verifying-a-user
- Apple TN3194: https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple
- StoreKit `appAccountToken`: https://developer.apple.com/documentation/storekit/transaction/appaccounttoken
- App Store Server API Get Transaction Info: https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info
- App Store handling refund notifications: https://developer.apple.com/documentation/storekit/handling-refund-notifications

| 版 | 日付 | 変更 |
|---|---|---|
| 0.1 | 2026-12-18 | 24本の独自API設計を統合。固定レスポンス・認証区分・個別仕様・購入/消費・エラー/リトライ/セキュリティ・受入試験・後工程依存を記載 |
