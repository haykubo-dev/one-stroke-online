# PHASE 13-13-03B: 一時権限・クラウド認証PoC展開
2026-12-21。03Aのローカル検証合格後の追加差分。AWSは未検証。

## 権限構成
既存IAMユーザー one-stroke-dev の SignInLocalDevelopmentAccess とMFAには触れない。
IAM専用CloudFormationスタック oso-auth-poc-access を管理者がコンソールから作る。
infra/admin/oso-auth-poc-access.json にIAM Role 3つ、ManagedPolicy 2つのみを定義する。Rootの日常利用や長期アクセスキーは不可。今回は管理者が他にいないため、初期権限設定の一回だけRootコンソールで実施。テンプレートは既存リソースのインポートをしない。

- oso-auth-poc-cognito-role / oso-auth-poc-gate-role: Lambda信頼、当該テーブル・自身のログ書き込みのみ。
- oso-auth-poc-cfn-role: CloudFormation信頼。当該テーブル、2個のLambdaとログ、タグ付きPoC Cognito/HTTP API管理、必要なリージョン内の一覧読み取り、上記2 RoleのPassRole。IAM Role作成・変更・任意Lambda呼び出し・Glue/KMSの許可なし。
- oso-auth-poc-deploy: 開発者に指定名スタックのみCreate/Describe/Delete、Create時のRoleArnおよび許可リソース型を限定。CloudFormation RoleのPassRoleのみ。
- oso-auth-poc-test: タグ付きPoC Cognitoユーザー作成/削除、当該テーブルの試験用キー、当該ログ参照。

管理者がRole/Policyを作り、CDK側は既存RoleのARNを参照（immutable）。本番では環境ごとの正式IAM/CI/CD設計に置換する。
IDがクラウドで生成されるCognito/API GatewayではARNの一部にワイルドカードを使用し、リージョン・名前（API作成時）・PoCタグ条件で制限する。Cognitoの作成権限はResource * がサービス仕様上必要。ロググループ一覧やLambdaアカウント設定等はリージョン限定読み取り。API Gateway V2子リソースへのタグ条件の適用など、実際の許可はAWS未検証。拒否時は対象アクションと対象リソースを調査し、無条件のAdmin権限に変えない。
コンソールからテンプレートアップロードするとCloudFormation用S3バケット/オブジェクトが生成される場合がある。S3の使用料が生じ得る。テンプレートには秘密はない。試験終了後、該当テンプレートオブジェクトのみ確認して不要なら削除。既存バケット全体をむやみに削除しない。

## 手順
1. 追加ZIPを既存 game に展開。変更対象は infra/src/app.ts と infra/scripts/check-template.cjs、追加は本書、adminテンプレート、deployスクリプト。
2. Git Bashで cd infra、npm run synth -- --quiet、npm run check:template。ローカル確認。
3. RootのMFAで東京のCloudFormationコンソールを開く。新規リソース（標準）で、infra/admin/oso-auth-poc-access.json をアップロード。スタック名 oso-auth-poc-access。既存の実行Role指定欄は空欄。確認画面でIAMの名前付きリソース作成を認め、5 IAM資源の構成を確認して送信。CREATE_COMPLETE を待つ。
4. Rootログアウト。開発者セッション期限切れ時だけ aws login --profile oso-dev --region ap-northeast-1 で再認証。
5. Git Bashの infra 内で bash scripts/deploy-auth-poc.sh --create-disposable-poc。AWS上に課金対象になり得る一時PoC資源を作る。許可一覧の型だけ、CF実行Roleを指定し、テンプレートを直接送る（本体テンプレートのS3は不要）。CREATE_COMPLETEを待つ。失敗時はCREATE_FAILEDの対象と理由、ROLLBACK状態を確認。再試行前に原因をレビューする。
6. AWS_PROFILE=oso-dev npm run poc:cloud -- --run-disposable-poc。PoCユーザー試験結果を確認。ログやJWTを公開しない。
7. 試験完了後直ちに本体スタック oso-auth-poc を削除。aws cloudformation delete-stack --stack-name oso-auth-poc --profile oso-dev --region ap-northeast-1 を実行し、aws cloudformation wait stack-delete-complete --stack-name oso-auth-poc --profile oso-dev --region ap-northeast-1 で完了を待つ。失敗時も残資源確認。DELETE_COMPLETEより前にIAMセットアップを撤去しない。
8. 管理者のRootコンソールで oso-auth-poc-access スタックを削除。一時Role3個・ManagedPolicy2個の削除およびone-stroke-devへの一時権限の解除を確認。SignInLocalDevelopmentAccessとMFA、既存サービスには触れない。
9. Billingで反映を確認。予算アラートは通知であり、厳密な課金停止ではない。PoC用APIに本番ユーザーやApp Store版から接続しない。

注意: アクセス設定スタックを作成しただけでは認証PoCは完了しない。3Aの元文書はローカル検証時点の履歴。3Bの一時Role構成が実際のクラウド試験用となる。

## ローカル検証記録
- bash -n scripts/deploy-auth-poc.sh: 成功
- npm test: 4/4合格
- npm run synth -- --quiet: 成功。テンプレート26857 bytes。
- npm run check:template: 合格（IAM Role作成なし、ロール参照、リソースタイプ許可リスト一致、管理者テンプレートの権限構造）
- AWSのテンプレート実行・IAMサービス側の条件評価・クラウド認証: 未実施。
