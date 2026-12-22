# ONE STROKE ONLINE — PHASE 14-02 環境切替・ローカルAPI基盤

2026-12-22 JST。PHASE14-01の取込成功後の差分。既存の設計書、PoC、AWSスタックは変更しない。
AWSのデプロイやCodemagic起動はこの工程では行わない。

## 起動モード（リポジトリのルートから）

| コマンド | モード | API / 保存先 |
|---|---|---|
| npm run dev （または dev:preview） | preview | 従来の画面確認。新しい正式APIには接続しない。 |
| npm run dev:local | local-api | ViteとローカルHTTPバックエンドをまとめて起動。127.0.0.1限定、SQLite。 |
| npm run dev:aws | aws-dev | Viteの同一オリジンproxyからDEV HTTP APIへ。DEV設定必須。 |
| npm run build | preview | 従来通りのWebビルド。 |
| npm run build:aws-dev | aws-dev | AWS HTTPS直接接続用設定を組込むビルド。DEV設定必須。 |

Windows Git Bash、既存のNode.js 24系を利用する。新しいnpm依存なし。
local-apiの場合は http://127.0.0.1:5173 で開く。localhostやLAN IPではなくこのURLを使用。
別のGit Bashで `curl http://127.0.0.1:5173/__oso_local/health` を実行すると
data が {"mode":"local-api","store":"sqlite","aws":false} の成功応答になる。
終了は起動側でCtrl+C。`npm run api:local` はバックエンドのみ起動する診断用。
local-apiとapi:localを同時に起動しない（同じポートを使用）。

## 設定ファイル

- `config/local-api.env.example` は任意のローカル設定サンプル。必要なら `cp config/local-api.env.example .env.local-api.local`。
  OSO_LOCAL_API_PORT=4317 が既定。Viteのブラウザ側は5173固定。
- `config/aws-dev.env.example` を `cp config/aws-dev.env.example .env.aws-dev.local` でコピーし、正式DEVスタックの出力から以下を記入する（今回の工程では未デプロイ、まだ値を入れない）。
  - VITE_OSO_AWS_API_ORIGIN — 東京リージョン DEV API Gateway のHTTPS origin（パスなし）
  - VITE_OSO_COGNITO_POOL_ID — DEVユーザープールID
  - VITE_OSO_COGNITO_CLIENT_ID — DEVクライアントID
- VITE_ 接頭辞の値は公開可能な設定のみ。秘密鍵、AWS認証情報、アクセストークン、クライアントsecretを絶対に置かない。
- .env.* と .oso-local/ はGit管理外。API設定は環境名・URL形式・リージョンを起動時に検査するが、URL文字列から実際のAWSアカウントや本番/開発の区別は保証できない。出力元のスタックとアカウントを別途確認する。
- 不明なモード、aws-prod、設定不足をエラーにする。勝手にpreviewやAWSへフォールバックしない。実機配布用にlocal-apiをビルドできない。
- ローカルHTTPは固定loopback originのみ。AWSはHTTPS、DEVブラウザでは同一オリジンproxy。実際のiOS WKWebView / CORS / native HTTP通信は連携工程で要確認。PCのloopbackへiPhoneから接続できない。

## 構成と責務

    src/services/online/
      environment.ts  環境名と公開設定の検証・決定（純関数）
      runtime.ts      Viteの環境変数を読込み、ApiClient生成
      apiClient.ts    共通HTTP契約。開発専用loopbackを厳密に限定
    vite.config.ts    モード別proxy、ローカルAPI起動制御
    backend/
      src/            既存の業務処理・DynamoDB実装（変更なし）
      local/
        server.cjs        loopback HTTP API / 本物の業務handlerへ委譲
        sqlite-store.cjs  共通repository契約、永続化、CASの原子性
        local-auth.cjs    ローカル署名チャレンジ、認証済みトークン発行
      test/environment.test.cjs  モード・実HTTP・再起動テスト

業務処理は既存のbackend/srcを再利用。ローカル専用コードはLambdaのasset外に置き、AWS SDK通信を発生させない。ローカルの認証も登録、ソフトウェア鍵の署名証明、session bindを省略しない。ローカルトークンはプロセスごとの鍵で署名し、署名・期限・issuer・client IDを検証する。再起動時のトークンは無効化し再認証する。DBの永続化先は .oso-local/dev.sqlite。テストデータだけを使用し、ここに正式プレイヤーデータを保存しない。DBは暗号化済みの実機保管庫の代替ではない。SQLiteのrepositoryはDynamoDBの厳密な再現ではなく、GSI、TTLによる物理削除、料金、AWS障害特性等は実AWSで検証する。ローカルrefresh tokenは未実装。

## 確認済み・残工程

- PHASE14-01: ユーザー環境でフロントbuild、バックエンド24件、インフラcheckが成功。
  テスト中のDEPENDENCY_ERRORは外部障害を注入し同一登録を再開できるか確認するための意図したログ。
- 今回の作業環境 Node 24: フロント通常build、全28件のtest:coreが成功。追加4件はpreviewの無接続、ローカル限定と未公開モード拒否、AWS設定検査、実HTTP登録→署名→bind→同期→SQLite再起動復元および偽造拒否。
- Vite同一origin proxy経由のhealth 200、異なるoriginの403、未認証/v1/meの401、トップページ200を確認。
- ダミーの公開設定でAWS DEV用build成功（実AWS通信なし）。ローカル専用バックエンドがbundleに含まれないこと、設定欠落AWS buildとlocal-api buildの拒否を確認。
- 既存ゲーム画面・実機Keychain/SQLite・Cognitoのクライアントフローはまだ新しいAPIへ未接続。現在は環境切替と通信の土台、ローカルバックエンドを利用可能にした段階である。画面操作で正式API登録や同期ができるという意味ではない。
- 次工程で認証クライアントと保存基盤を接続し、API未公開の残りの機能を実装する。正式DEVのデプロイと総合試験は別工程。

参考: Node.js Packages https://nodejs.org/api/packages.html 、Vite Env Variables and Modes https://vite.dev/guide/env-and-mode.html
