# PHASE 13-13-05 広告・収益化 技術PoC

## 目的・実施範囲

13-12収益化詳細設計（ONE_STROKE_ONLINE_monetization_design_v0.1.md）を優先し、旧JEM/GEM・旧ショップ価格は再採用しない。
既存のゲームソース・iOS Xcodeプロジェクト・パッケージ・AWS基盤を変更しない。新規PoCファイルだけ追加。
Windowsで検証可能な05A（広告/購入/返金/購入済み消費の整合性モデル）を作成し、05B（実SDK/実機・Sandbox）は保留台帳に明記する。
架空取引・仮想広告のみ。広告SDK・StoreKit・Apple Server Notifications・AWSに通信しない。実広告・実課金は発生しない。
ローカルの自前ES256署名はApple証明書署名の代替ではない。PoCコードを本番APIに組み込まない。

## 05A 実行

リポジトリルートにZIPを展開（全ファイル新規）。
Windows Git Bash:

```bash
cd /c/work/game/infra
node scripts/monetization-poc.cjs --local
```

Node.js 24の node:sqlite と node:crypto を利用。npm依存追加なし。
一時SQLite DBを生成し、実際のSQLiteのトランザクション、再オープン、ロールバックを検証。終了時に一時ファイルを削除。
作成者環境（Node 24.24.0）で **21/21 PASS**。
期待出力:

```text
LOCAL MONETIZATION POC PASS (21 scenarios; fixture signatures and SQLite only)
```

### 検証項目

- 広告: 初回600秒、共通全画面300秒、任意報酬900秒、許可された保存済み遷移のみ、競技中/同意なし/在庫なしの拒否。失敗/キャンセル/中断のロック解除。
- リワード: 無料スタミナ+1のみ、attempt成功1回、保存後再起動、重複通知、自然回復で5到達後も正当な視聴は+1の候補挙動。回数上限は日次で設けない。
- 権利: 永久広告削除は強制広告だけ停止（取得判定を含む）、任意リワードは利用可。古い権利応答を採用しない。
- 商品: remove_ads（非消費型、目標1,000円）、lux_pack_100/210/440（消費型、目標500/1,000/2,000円）。価格は目標値であり本番のStoreKit localized価格とは別。
- 購入: 偽・改変・別環境・数量不正・別アカウント・旧端末拒否、実SQLite一意台帳、未完了キュー、ACK消失・再起動・finish失敗・異なる取引の確定応答の拒否。同じ取引を再付与しない。
- 交換: stamina_1=5、hint_1=10、undo_1=5 LUX。正式価格・残高・冪等性、途中SQL失敗からロールバック、スタミナの一意receipt。
- 返金: 購入元の未使用分のみ回収、全消費済みや大会由来（earned）を回収しない、負残高なし、REFUND_REVERSEDでは実回収分だけ復元、通知重複/逆順/購入前返金。複数非消費型権利のうち対象のみ失効。
- 購入済みアイテム: 無料分優先、正式購入量と累計消費、送信中の新規消費保持、ACK逆順、旧世代・逆行・超過・複数アイテム更新のrollback。
- 口座停止fixture: 旧アカウントを購入/通知から復活させない。退会者の法定保管や正当な復元は別試験。

## 05B SDK候補と確認事項（ネイティブ検証は未実施）

- Capacitor core/cli/ios 9.2.0の既存固定版を維持。
- 上流のAdMob v9.0.0リリースはCapacitor 9、iOS 16以上、Google Mobile Ads 13.13.0、SPMによる解決を記載。npm公開ページには9.1.1があるが、実パッケージ依存/ライセンス/脆弱性/SPM/Xcodeビルド確認前に採用版は固定しない。
- Apple StoreKit 2をネイティブで利用する方針維持。Product.products / displayPrice / purchase(appAccountToken) / Transaction.updates / unfinished / currentEntitlements / finish を実際に確認。
- Node側のApple公式ライブラリ候補: @apple/app-store-server-library。Apple CAチェーン、bundleId、production appAppleId、environment、失効/最新取引状態、verifyAndDecodeTransaction/verifyAndDecodeNotificationを公式ライブラリで行う。
- メタデータ確認のみ（依存追加/ビルドなし）:
  npm view @capacitor-community/admob@9.1.1 version peerDependencies dependencies license engines
  npm view @apple/app-store-server-library version license engines
- Mac借用時は先に現在の成果をブランチへ保存し、AdMobを採用版に固定して npm ci/audit/cap sync、SPMとInfo.plist（Googleのテスト用App IDのみ）を確認。広告SDK二重導入なし。Googleテスト広告ユニットのみ、実広告を自分で視聴/クリックしない。
- UMP consent情報更新、canRequestAds、必要時ATT、同意変更時のキャッシュ破棄、SDK実イベント順序、OS音響、背景復帰、端末時計、実機起動/描画負荷を確認。
- StoreKit Testing in Xcodeで4商品のローカル設定、決済画面、cancel/pending/unfinished/finish、購入復元を検証可能。署名済み実機ビルド/SimulatorにはMac・Xcode等が必要。XcodeローカルテストはApp Store Server API/Notificationsの代替ではない。
- Apple Developer Program/実App Store Connect/Sandbox設定後にApple署名の検証、サーバー通知V2及び復旧、実取引の最新状態照合、ゲスト新IDへの広告削除の正当な復元、消費型の再付与拒否を確認する。AdMob本番アカウント/広告IDも後工程で設定。
- 既存のiOS unsigned build成功はこれらの新しいSDKのビルド成功を意味しない。現時点で追加Codemagicビルドは不要。ネイティブ実装後に署名/実機試験と合わせて検証する。

## PoCで未確定の設計・制約（本番へコピーしない）

1. Node SQLiteのローカルモデル。DynamoDB/実APIの原子的な課金台帳や実際の並列Lambda、正式JWT/端末署名との結合は未検証。前回のDynamoDB原子性検証は課金APIを直接検証したものではない。
2. テスト署名と最新状態は同一プロセスの自前fixture、単調な revision は人工的な仕様。Apple通知にはこのrevision契約を仮定しない。Appleの正式JWS検証、返金の部分量、外部API一時障害、通知配送遅延、CONSUMPTION_REQUESTの同意・実回答、運用復旧は未実装。
3. 端末の広告時計は注入された単調経過deltaであり本番のOS時計/再起動・スリープ測定は未検証。広告SDKの真の成功/閉じるイベント・失敗のバックオフ・音声処理・同意実体・購入とのUI排他は別途。
4. earned優先/purchased FIFO、視聴成功で自然上限を1だけ超過、1単位交換、設定の保守的下限等は設計書に記載された候補を検証。ユーザーの最終仕様変更ではない。
5. 同じゲームアカウント内の購入者・端末世代検証。非消費型権利の別ゲームIDへの正当な復元は意図的に未実装（旧JWSだけで他者に権利付与しない）。Apple連携なしゲストでの権利復元実機PoCがリリース条件。
6. 購入操作のグローバル一意な取引IDを利用するモデル。実APIのIdempotency-Key、全共通DTO、同時実行・署名付き要求を含む最終設計は未確定。取引拒否/失効時にStoreKitをfinishする実契約も別途確認。
7. 購入済み消費のトランザクションはNo.14の一部を単独で検証。進捗・報酬ACKとの全体不可分な同期、付与/消費versionと端末復元・デバイス切替結合は別途。全体同期の合格とみなさない。
8. 旧ショップ/GEM名称の本番コード・保存データ更新は未実施。LUXへの単位1:1移行と価格変更・正式サーバー残高管理の切替は本実装で行う。ランキングの名称移行も同時。
9. 本番価格帯、プライバシーラベル、利用規約、年齢区分・Apple/Google審査要件は公開前に確認。ここで本番の外部契約・収益を保証しない。

## 参照資料

- 収益化詳細設計書 v0.1（13-12）
- 端末保存・データ同期設計書 v0.1（13-09）
- AdMob community releases: https://github.com/capacitor-community/admob/releases
- AdMob npm: https://www.npmjs.com/package/@capacitor-community/admob
- Google UMP: https://developers.google.com/admob/ios/privacy
- Google test ads: https://developers.google.com/admob/ios/test-ads
- Apple StoreKit Testing: https://developer.apple.com/documentation/xcode/setting-up-storekit-testing-in-xcode
- Apple Transaction.unfinished: https://developer.apple.com/documentation/storekit/transaction/unfinished
- Apple Transaction.currentEntitlements: https://developer.apple.com/documentation/storekit/transaction/currententitlements
- Apple official Node library: https://github.com/apple/app-store-server-library-node

