# PHASE 14-07 — StoreKit / Apple 取引・広告 DEV 実装
2026-12-23 / 前提: PHASE14-06 適用済み。確定済み収益化・セキュリティ設計を維持する。

## 実装
- No.23 `POST /v1/me/purchases`（DEV明示有効のみ）。区分C/JWT/端末世代・冪等キー。Apple公式 Node library 4.0.0 による JWS と同一取引の App Store Server API 照合。Sandbox固定、bundle固定、quantity=1、商品定義、appAccountToken、購入者本人を検証。Apple署名付き取引の証拠・秘密情報はログにしない。
- USER_TBLの PURCHASE#APPLE#transactionId / OWNER、TX#PURCHASE_OP、購入lot、WALLET、ENTITLEMENTS をCAS・原子的に更新。再送または別の冪等キーでの同一取引も二重付与なし。正式残高/権利versionを返す。商品定義は既存contract.cjsを使用。
- StoreKit 2: SDKのlocalized price、4商品、明示購入、pending/cancelled、未完了取引、同一プレイヤーの広告解除復元。Sandboxアプリ取引のみ購入許可。サーバー確定・端末SQLite永続化後にfinish。ネイティブ側も正式成功レスポンスで確認した取引IDのみfinishを許可。未完了リカバリはHome/foreground/取引更新/SHOP明示ボタン。消費型を別アカウントに移さない。
- 外部通知 `POST /integrations/apple/store-notifications`（24本のアプリAPIとは別）。公式署名、通知UUID、最新取引状態、取引所有者/残高のCAS。全額返金は未消費の対象lotのみ回収、取消は回収済み量のみ復元。他の広告解除権利を残す。通知先行・重複・遅延を検証。CONSUMPTION_REQUESTは手動確認記録のみ、同意前のデータ送信なし。部分返金を自動処理しない。
- AdMob 9.1.1 / Google公式Demo ID / 非パーソナライズ広告指定 / UMP consent / SETTINGS privacy options。バナー・起動時・競技中広告なし。既存No.12のadConfigをSQLiteへキャッシュ。初回強制広告10分免除、共通5分、リワード15分、無料スタミナ+1のみ（開始時自然回復上限未満）。ネイティブ成功Promiseで一度だけ付与、状態と無料資産の原子保存。広告解除保有/権利不明時は強制広告停止。プリロードはHOME、ロード待ちで通常遷移を止めない。
- DEVの広告導線は安全側に限定し、通常クリア確定後のNEXT STAGEのみ強制広告候補、SHOP任意広告。大会終了HOME、他のスタミナ回復UIへの導線拡張は総合UI/実機確認工程で扱う。ローカル/previewに架空課金・架空報酬を追加しない。ブラウザ標準ダイアログはPHASE14-06と同じ、UI刷新で置換する。
- 24本中17本がDEVで明示有効にできるコード状態（既存10、ランキング5、交換1、購入1）。既定構成は10本。残り7本はNo.5–11のAppleアカウント連携・引継ぎ・削除系。未デプロイ。

## 環境設定
通常のWindows確認では feature gate を有効にしない。実課金/広告収益を発生させない。
- `VITE_OSO_AWS_PURCHASE_ENABLED=false` / `VITE_OSO_AWS_ADS_ENABLED=false` が既定。
- DEV CDK `-c purchaseDev=true -c purchaseSecretArn=<実際のDEV専用Secretの完全ARN>` とネイティブ環境の購入フラグを両方有効にする場合のみNo.23とApple通知口を構成する。Secret ARN は東京・同一DEVアカウント・`oso-dev-apple-iap-<6文字>`限定。既存Secrets Manager secretに issuerId、keyId、privateKey（P8文字列）、rootCertificates（Apple PKI公式DERをbase64化した配列）を管理者が登録。AWS管理キー利用前提。ソース/ログ/チャット/.envに秘密を保存しない。Apple Sandbox用資格情報と公式rootを準備してから行う。PRODは明示的にブロック。
- 広告 CDK `-c adsDev=true` とネイティブ `VITE_OSO_AWS_ADS_ENABLED=true` が両方必要。現段階では初期値固定/サーバーフラグ切替。adConfigは不正値を拒否し、より短い広告間隔やバナーを設定から許可しない。
- シークレット新規作成・デプロイ・Apple/Google実APIへの接続・Codemagic起動は行っていない。

## ローカル確認（Git Bash）
```bash
cd /c/work/game
npm ci
npm run build
npx cap sync ios
npm audit --omit=dev
cd infra
npm ci
npm run test:core
npm run synth:dev -- --quiet -c devAccount=111122223333
npm run check:dev
# 架空ARNでのsynthのみ。deployしない。
npm run synth:dev -- --quiet -c devAccount=111122223333 -c rankingDev=true -c economyDev=true -c purchaseDev=true -c adsDev=true -c purchaseSecretArn=arn:aws:secretsmanager:ap-northeast-1:111122223333:secret:oso-dev-apple-iap-AbCd12
npm run check:dev
```

## 作業環境で確認した範囲
- 62/62自動テストPASS（従来51件 + 購入/通知7、広告/購入順序3、SQLite1）。
- Web preview build / AWS DEV build（架空設定） / cap sync ios / DEV基本synth + 全feature有効synth/check:dev PASS。
- frontend runtime `npm audit --omit=dev`: 0。infra `npm audit`: 0。frontend全依存 `npm audit`: high 5報告（既存Capacitor CLIの開発依存plist v3.1.1由来、GHSA-rwwr-mcmf-whxp。以前のlockにも存在。npm提案は古いCLIへの大幅ダウングレードなので今回は自動修正していない）。未知のplistを処理せず、次回依存更新/release gateで再評価。Apple公式ライブラリ内のjsrsasignのdeprecated警告も記録。
- ここはLinux/Windows向け検証。Swiftコンパイル、SPM依存解決、Google SDK/UMP実画面、Apple JWS/OCSP/最新取引/通知の実通信、実SQLite・iOS実機は未検証。単体テストのApple検証器はテスト内注入fixtureのみ。

## 本番開放前に残るもの
1. PHASE14-08: 残りアカウント API、Apple Sign in、機種変更、削除/購入一意性の保持根拠・期間・運用。
2. Apple Developer/App Store Connect/IAP Sandbox 商品4種、キー・通知URL、返金/取消/重複/未完了/クロスゲスト復元の実測。部分返金、通知復旧履歴、退会後の取引保持・削除、CONSUMPTION_REQUESTへの同意/運用未確定につき本番購入は開放しない。
3. AdMob実ID・UMPメッセージ・プライバシー/ATT判断・年齢区分・SDK privacy manifest・App Store申告レビュー。端末時刻の大幅変更、広告イベント順、再起動/通信断、SDK実機の最終検証。現DEVのクールダウンは端末wall clock、初回免除はforeground monotonic差分（大きな時計進みを跨ぐ再起動での厳格な制御は未確定）。
4. UI統合・問題制作・AWS DEV一括デプロイ・署名/TestFlight/総合テスト・本番審査。料金を発生させる設定を自動実行しない。

## 公式参照
- Apple server library: https://apple.github.io/app-store-server-library-node/
- Apple unfinished transactions: https://developer.apple.com/documentation/storekit/transaction/unfinished
- Apple revocationPercentage: https://developer.apple.com/documentation/appstoreserverapi/revocationpercentage
- Google test ad units: https://developers.google.com/admob/ios/test-ads
- Google UMP: https://developers.google.com/admob/ios/privacy
- Advisory: https://github.com/advisories/GHSA-rwwr-mcmf-whxp
