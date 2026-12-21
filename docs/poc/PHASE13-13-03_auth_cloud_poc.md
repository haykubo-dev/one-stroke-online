# PHASE 13-13-03: Cognito / AWS 認証技術PoC（03A）
ステータス: ローカル検証 / AWS未デプロイ。正式設計は変更しない。

## 対象と前提
- 架構 v0.2 §7、セキュリティ設計 v0.1 §2、§7.4を参照。
- AWSリージョン: ap-northeast-1。CLIプロファイル: oso-dev、ユーザー one-stroke-dev。ルート認証情報・長期アクセスキーは使用しない。
- infra はゲームの package.json と別管理。CDK CLI 2.1151.0 / Library 2.279.0 / constructs 10.8.1、SDK 3.1194.0、TypeScript 5.9.3。Lambdaランタイム Node.js 22。ローカル依存はlockfileで固定。
- AWSへの実行はまだ許可しない。AWS側の課金アラートは利用者設定済み。アラートはハード上限ではない。

## ローカル確認（この段階ではAWSに接続・作成しない）
Git Bashで game のルートから:
```bash
cd infra
npm ci
npm test
npm run synth -- --quiet
npm run check:template
npm audit
cd ..
git status --short
```
cdk.out/OsoAuthPoc.template.json が出力される。build/、cdk.out/、node_modules はGit対象外。既存のゲームのnpm依存やiOS設定は変更しない。CDKから直接リソースを作成する操作は次の工程で権限と料金を確認してから行う。

## 一時スタック（本番構成ではない）
名前: oso-auth-poc
- Cognito User Pool Lite、自己登録禁止、専用 public app client、CUSTOM_AUTHのみ、内部のランダムパスワードはテストスクリプトのみがメモリ上で生成し、管理APIでconfirmedにする。プレイヤー用パスワード実装ではない。
- Define / Create / Verify の3トリガーはPoC用1 Lambdaに集約。P-256 ECDSA-SHA256、DER署名/base64url、サーバー生成メッセージのバイト列を検証。署名用途/主体/現在の端末世代・300秒期限・消費状態を照合。DynamoDBトランザクション条件による成功時の単回消費。
- HTTP API: /poc/session/challenge, /poc/session/bind, /poc/protected のみ。全ルートJWT authorizer必須（issuer, client audience）。Lambdaで token_use=access, client_id, sub, origin_jti, jti, exp 等を確認。信頼済みJWT系統と現在鍵の署名を紐付ける。
- 検証済セッションの世代変更は禁止。旧世代/期限切れ/未束縛を拒否。署名チャレンジはTTL削除前でも期限切れを拒否。セッションはexpiresを論理判定するが、PoC期間中はTTLで物理消去せず再紐付けを禁止する（ttlはチャレンジのみ）。
- Refresh rotation有効。Access/ID 60分、Refresh 30日。GetTokensFromRefreshTokenを使用。猶予0秒は試験で即時拒否を確認するためのPoC値。実運用の応答ロス対策・猶予値は別途評価する。
- DynamoDBオンデマンド一時テーブル、Lambda各予約同時実行2、メモリ128MB、5秒、CloudWatchログ7日、HTTP API rate 2/burst 5。それぞれ本番値ではなくPoC用。運用中の費用上限の保証ではない。
- Lambda実行Roleは明示したテーブルとログへの最小限の許可のみ。2つのRoleのデプロイやテストを行う開発者のIAM権限は別途必要。デフォルトのCDK管理者bootstrap Roleは作らない。小さなLambdaはCloudFormation inline code（実行時SDKはAWS提供）であり、BootstraplessSynthesizerでアセットS3/ECRを不要にする。正式配布ではSDKバージョン固定のパッケージングが必要。
- 全リソースは使い捨てで、本番なし。既存Glue/KMS/その他リソースとは独立。
- LambdaがJWT authorizerを信頼するため、一般ユーザーに直接lambda:InvokeFunctionを許可しない。PoCのテスト端末登録と世代変更はIAM権限付きテストスクリプトのfixture。公開管理APIではない。

## 試験（ローカル合格はクラウド動作の合格ではない）
|項目|ローカル|AWS予定|
|---|---|---|
|P-256の正しい署名、改変、別鍵、非正規表現、秘密JWK不受理|自動|正・負ケース|
|期限、消費済み、目的・主体・世代|自動（純粋関数）|期限をfixtureで過去に、署名再送、世代切替|
|Define trigger一回成功のみ、偽ユーザー発行拒否|自動（純粋関数）|実フロー|
|Cognito発行トークンとAPI Gateway認証|synth検査|実トークン|
|ID token/未関連付けtoken拒否|自動（純粋関数）|実HTTP|
|Refresh rotation、origin_jti維持、jti変更|未実施|実APIで比較|
|旧世代JWT/refresh/旧鍵拒否、新鍵有効|ローカル世代検査|fixtureで切替|
|CDK templateのルートJWT必須、self-signup禁止、権限ワイルドカードなし等|synth後自動検査|デプロイ後確認|

## AWS試験（まだ実行しない）
権限設計・デプロイ・スタック作成が終了した段階で、担当者は明示的に下記を実行する。
```bash
cd infra
AWS_PROFILE=oso-dev npm run poc:cloud -- --run-disposable-poc
```
このスクリプトは本人のIAM ARN、東京リージョン、スタック名・タグを確認後、そのPoC内だけに一時ユーザーと端末公開鍵を作る。アクセストークン・秘密鍵・パスワードはログやGitに出力しない。終了時にテストアカウントと端末行の削除を試行。残りの一時セッション/チャレンジとすべてのクラウド資源はスタック削除で撤去する。
クラウド試験が失敗したらFAILのテスト名・例外名を共有し、現物を出力しない。origin_jti がrefresh後に変化する場合は方式不成立として遮断し、設計の代案をレビュー。AWS PoCとiOS実機試験が通るまで技術成立を宣言しない。

## 残作業・非本番制約
- この段階でAUTH-03/05/06/12/20の一部を検証する。正式登録・Nano ID・Apple連携・機種変更・退会・並行/応答ロス復旧・他アプリclient token・重要要求の副作用条件・負荷・存在秘匿の完全性等は未実装/未合格。
- JWT受理後のGET試験は世代一致のみの読み取り。正式な書き込みはDynamoDB更新と一緒に世代を原子的に再チェックする必要がある。
- PoCの内部パスワードや端末行のIAM直接操作は本番に持ち込まない。端末鍵はPCソフトウェア生成であり、iPhoneのSecure Enclave署名/Keychain、Apple native code交換は別の実機PoC。
- 公開Cognito clientへの不正リクエストは完全には消えない。PoCは短時間だけ立ち上げ、試験後スタック削除する。API throttle/予約同時実行/予算通知は厳密な月額上限にならない。
- CloudFormation templateの削除・置換される資源を必ず確認。管理者権限、既存資源を操作する権限、本番データを与えない。CDK bootstrap/deployは次工程の限定権限レビュー後。
- Apple Developer Program、署名済み実機ビルド、Apple認証関連のPoCは未完了。

参照（AWS公式）:
- https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-lambda-challenge.html
- https://docs.aws.amazon.com/cognito/latest/developerguide/amazon-cognito-user-pools-using-the-refresh-token.html
- https://docs.aws.amazon.com/sdkref/latest/guide/feature-login-credentials.html
- https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-lambda-function-code.html

## 2026-12-21 ローカル検証記録
- 実行環境: Node v24.24.0 / npm 11.21.3 (Linux)
- npm ci: 成功
- npm test: 4テスト合格
- npm run synth -- --quiet: 成功（TypeScript変換とCloudFormation生成）
- npm run check:template: 合格、テンプレート30353 bytes、Lambdaインラインhandler export検証済み
- node --check scripts/auth-cloud-poc.cjs: 成功（構文のみ）
- npm audit: 0 vulnerabilities（検証時点）
- AWSデプロイ: 未実施、AWS実動作/Windows上での実行/iOS実機: 未検証

## クラウド実機検証結果

- CloudFormation: CREATE_COMPLETE
- CLOUD POC: 10/10 PASS
- Cognito: LITEからESSENTIALSへ変更
- リフレッシュトークンローテーション: 有効
- origin_jtiの安定性: 確認済み
- IAM: API Gatewayタグ付与権限を修正
- ソフトウェア生成鍵による認証検証: 合格
- iOS Secure Enclaveとの連携検証: 未実施

従前のLITE採用方針はESSENTIALSに訂正する。
本番環境の料金評価は別途実施する。
