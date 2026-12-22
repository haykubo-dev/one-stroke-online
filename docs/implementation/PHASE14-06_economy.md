# PHASE14-06 正式報酬・LUX交換・資産管理（DEV）

2026-12-23。前提: PHASE14-05B、確定済みlocal_sync §6、monetization §4.3/6.5/6.6、API No.12/14/15/24。通貨名LUX。既存デザイン・価格・自然回復/ランク報酬式・大会報酬表を変更しない。

## 実装

- No.24 POST /v1/me/lux-redemptionsをLOCALと明示DEVオプションに接続。認証済み現行世代・操作ID・商品ID・数量1・表示時価格を検証。LUXの獲得分優先、購入由来ロットFIFO、条件付き原子取引で残高/アイテムまたはスタミナ報酬/台帳を確定。二重交換・残高不足・価格変更・数量不正は拒否。10回/分のDEVユーザー制限。No.23購入・退会は未公開のまま。
- officialAssets.ts: 正式wallet/paid inventory/entitlementsのversion単調性、同一version差分拒否、HINT/UNDO無料分→購入分順。表示は合計、通常消費にAPI追加なし。報告は累計高水位のみ、サーバー確認済み残高と同期中の新規消費を分離。新規端末の初期正式取得時は確認済み累計から初期化。世代切替実装は14-08に残る。
- 正式EXP/HINT/UNDO/STAMINA報酬を一意receiptで一度だけ反映。LUXは正式残高を採用し、再加算しない。EXPは既存ランク成長・報酬式。状態/receiptを同じSQLite書込境界に保存。関連状態の差分がゼロでもACK対象状態を付ける。ACKは最大50件/回、送信時スナップショットに固定。後続適用は次のoutbox。サーバーは同一sync操作の最新確定結果をSYNC本体にも保存し、直近操作TTL消失後の同一再送を識別。
- 交換操作のjournalを先に永続化し、ネットワーク障害時に同一ID/同一金額で再確認。未確定時に別交換を作らない。正式成功時にwallet版/paid版/receipt/保留削除を単一保存境界で更新。
- Native SQLite既存8表のうちofficial_assets、reward_receipts、sync_stateを使用。旧レイアウトも読める。Swift側では明示DEV設定時だけNo.24をHTTPS許可。新しい物理テーブルや依存関係なし。
- 既存SHOPの交換ボタンと確認、手動残高/報酬更新、再確認ボタンだけを接続。IAP、広告削除購入等はボタン無効のまま。UI全面刷新は後続。
- スタミナ1単位の確認済み交換を、自然回復上限5を超えても+1付与する実装案。公式報酬の既定挙動と整合し、購入済み付与を失わない。交換前に明示確認。上限超過可否は最終ユーザーレビューで調整可能。
- UNDOは実行可能性を確認後、消費永続化を待って効果適用。購入分を無料分に戻す擬似返金は行わない。プレイ途中の強制終了による消費・効果の完全な原子復元は未実装（試行状態の復元・実機検証が必要）。

## 検査（AWS/IAPアクセスなし）

- npm run build: PASS
- ダミー設定の npm run build:aws-dev (economy/ranking enabled): PASS
- infra npm run test:core: 51/51 PASS（従前46＋5、既存ローカルHTTPテストも交換/報酬/高水位まで拡張）
- CDK synth/check:dev：rankingDev/economyDev双方有効、および双方無効 PASS
- No.24の同時実行で一方のみ確定、同一操作再送、価格変更/認可拒否、課金API未開放。実際のローカルサーバーで応答消失/再送、報酬二重受取なし、無料優先、購入消費同期を検証。古い版/同一版矛盾、ACK中追加消費、遅れて受けた報酬、SQLite行変換/保留復元も検証。

## ローカル動作確認

```bash
npm run build
cd infra
npm run test:core
npm run synth:dev -- -c devAccount=111111111111 -c rankingDev=true -c economyDev=true --quiet
npm run check:dev
cd ..
npm run dev:local
```

既存アカウントにLUXがない場合、プロフィールの12文字IDを確認。別のGit Bashでプロジェクトルートから次を実行（開発専用SQLiteに対してのみ、アカウントにつき一度、実際のLUXではない）。

```bash
node backend/local/economy-fixture.cjs grant-test-assets PLAYER_ID --local-only
```

50テストLUX、10 EXP、1 HINT。SHOPの「残高と報酬を更新」で取得、各交換/残数を確認。設定の手動同期でACK・購入消費を送信。再付与は同じアカウントで発生しない。fixture操作はAWS lambda asset外、HTTP公開なし。

## 残ゲート・判断

デプロイ・Codemagic・iOS実機・Swiftコンパイル・ブラウザクリック検証未実施。正式公開前にAWS実DB/実iOSの故障注入、返金/消費済み分/世代切替/端末移行と削除の整合を検証する。DEV CDKは -c economyDev=true のみNo.24追加、ネイティブ実機は環境ファイル VITE_OSO_AWS_ECONOMY_ENABLED=true と対にする。デフォルトは従来API10本。購入商品・広告・返金・消費通知・復元はPHASE14-07/08。既存サーバーの報酬/ロット取得1000件上限・履歴保持と負荷/ページング、最新SYNC記録のサイズ上限について、本番長期運用規模の測定/改善が必要。RETRYの正式報酬は現在未発行でありクライアントも未対応。正式名前変更料金は既存設計保留のまま。
