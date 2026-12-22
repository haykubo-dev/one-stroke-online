# PHASE14-05A — 正式ランキングドメインとLOCAL結合

2026-12-23。PHASE14-04適用後の差分。確定済み設計（RANK/API/SEC/DB/final review）に従う。
**LOCALでの正式API契約による競技処理・サーバー採点・保存・集計を実装。AWS/iOSの正式大会は未解放。**
新規npm依存関係なし、AWSリソース作成・Codemagic実行なし。

## 1. 確認方法

ゲームのルートへパッチを展開し、前のファイルを上書きする。

```bash
cd /c/work/game
npm run build
cd infra
npm run test:core
cd ..
npm run dev:local
```

既存LOCALアカウントでHOME → RANKING → DAILY / RANKING → 難易度 → ENTRY → PLAY。
DAILYはJST 03:00〜翌00:00（3問）、月次RANKINGは月初10:00〜翌月1日00:00（10問）。
DAILY準備時間の検証は月次RANKINGのNORMALを使う。スケジュールは変更しない。

- 完走し、結果の正式スコア、暫定順位、順位表への反映を確認。
- 同じ難易度で再挑戦してベスト保持を確認。
- コース変更時の警告、変更すると旧ベスト・順位が無効になり、元に戻しても復活しないこと。
- HINTは最大2回/問（RETRYで復活しない）、UNDO/RETRY無制限（証跡保存上限の試験用制約あり）、スタミナ・通常アイテム消費なし。
- 記録送信中に接続が切れた場合は保留操作を再送。別競技の開始より先に同一operationIdを解決する。
- 画面表示・操作感はユーザー受入試験が必要。最終デザインは後続UI刷新に合わせる。

明示的にLOCALの終了済み検証大会を集計したい場合のみ、LOCAL Viteを停止し実行:
```bash
node backend/local/ranking-maintenance.cjs settle daily-YYYY-MM-DD --local-only
```
現在時刻で既に終了している登録済み検証大会のみ。月次の場合は ranking-YYYY-MM。
この操作は .oso-local/dev.sqlite だけに作用する（本番資産ではない）。日付を偽装して集計しない。
この段階では報酬配布を再試行可能な内部バッチで検証し、正式報酬EXP/HINTの端末適用・ACKは次工程。
LOCALのLUXだけは既存サーバー正式値キャッシュ更新経路を通じて確認できる。

## 2. D05/R07 締切基準の承認内容

上様承認（2026-12-23）：**締切前にサーバーへ到着し、集計凍結前に永続保存が完了した結果は有効。**
LOCAL HTTPアダプターで全body受領後のサーバー時刻をacceptedAtに固定し、クライアント時刻を使わない。
締切後の新規受理は不可、受理済み同一operationIdの照会/再送は現行認可を通って返却可能。
結果の合法性を同期検証し、ENTRY/COURSE/PLAY/INFO世代条件・証跡・操作結果の保存を一トランザクションにする。
INFOをSETTLINGへ更新する条件付き取引と先着受理取引を直列化する。凍結が先なら締切前到着でも未受理。
これはDynamoDBの実コミット時刻を直接観測/保証する仕組みではない。AWS API Gatewayの信頼済み入口時刻、Lambda時刻、DynamoDB競合・遅延は後日実検証。

## 3. 構成・変更内容

- backend/src/ranking-proof.cjs: 正規グラフ検証（連結・オイラー性・重複辺禁止、有限座標）、操作証跡の再生（s=START, m=MOVE, u=UNDO, r=RETRY, h=HINT）、全辺通過・問題順・カウンター・経過時間の整合。申告スコアを採用せず score-v1 で算出。現段階は無向単純グラフ（ギミック付き問題は拒否）。タイムはサーバー発行〜受理の上限と照合し、端末の人間操作/不正短縮を完全証明するものではない。
- backend/src/ranking-play.cjs: No.19/20ドメイン。PLAY ID/entryGeneration/deviceGeneration/pack hash、現在試行条件、同一操作の冪等性、bestScore・複合順位キー・rankedCount、証跡の分割保存（512 KiB入力上限、試験用12,000操作/問、各証跡チャンクを60,000文字以下に分割）。将来AWS実用上限は合法MASTERの最大ケース実測とTTL/削除設計を要する。
- backend/src/competition.cjs: 既存No.18で旧コースのrankedCountを同時調整。既存 distribute を再利用。
- backend/local/ranking-local.cjs: LOCALのみの当日/当月の4コースpackを準備。検証用合成グラフであり本番440問枠の制作ではない。LOCAL限定のinlineJson + SHA-256（No.19）で1コース分だけ返す。pack不整合時は開催を止める。No.16〜22（7 API）を認証済みLOCAL HTTPアダプターに接続。LOCALは1000件上限のbase-table readと単純ページ番号カーソル（本番のGSI/署名付きカーソル方式ではない）。
- backend/local/ranking-maintenance.cjs: 手動終了バッチ、INFO凍結→コース別順位確定→RANKS_FROZEN→既存冪等報酬配布→CLOSED。正式履歴No.22はCLOSED済みのみ。後日Scheduler・大量参加者パーティション分割/チェックポイント/証跡30日保持・削除処理・監視を実装する。LOCAL証跡は手動QA DBの中にのみ保持（自動TTL未実装、個人データを投入しない）。
- src/services/online/rankingClient.ts: 既存セッション/通信環境を再利用、写しの操作ID/body永続化、応答消失時再送、pack hash照合。
- src/screens/ranking/OnlineRankingScreen.ts: 既存NEONの様式を維持する検証用画面、難易度・参加人数・順位・報酬表・注意表示・完走結果・過去大会。3秒カウントダウン、performance.now()の大会共通タイマー、ステージ間350ms自動遷移。競技中APIなし、完走後のみまとめて結果送信。未完走強制終了は再開させない。証跡上限超過は無効を明示。Browser時計はiOS実機用の確定時計ではない。
- src/screens/play/PlayScreen.ts: 正常に受理した操作だけ証跡収集、HINT無料2回/問、RETRYで加点/使用回数保持。通常ゲームのアイテム永続化は前工程を維持。
- PREVIEW試作ランキングは従来の独立したデモ（正式記録ではない）。正式ローカル履歴と混ぜない。AWS DEVの新規大会writeは従来のfeature gateを維持。クラウド本番用pack配信などを完了していない状態で誤って有効化しない。

## 4. 検証結果（作業環境）

- TypeScript/Vite 通常build: PASS
- ダミー公開環境設定のAWS DEV build: PASS（AWSアクセスなし、LOCAL専用画面・キーコード非混入検査）
- Vite dev:local の起動、主要ソース配信HTTP 200、LOCAL health 200: PASS
- npm run test:core : **41/41 PASS**（従前35 + 新規6）
  - 8 pack全コースの正規解、hash、偽の操作/時間/カウンタ拒否。
  - UNDO/RETRYの操作再生、重複辺の不正移動拒否。
  - 実HTTP・SQLite、登録認証・エントリー・開始・結果・自己ベスト・変更・再送・締切後新規拒否・集計・報酬一意・履歴。
  - 条件付き取引の凍結競合、acceptedAt境界、締切後同一操作の再送。
  - 2人で同一pack、順位とページング、旧コースの人数/有効記録数。
  - ローカル操作ジャーナル、ネットワーク応答消失再送、hash不整合拒否。
- CDK synth:dev（devAccount=111111111111 のダミー設定）と check:dev: PASS。既存2表/2GSI/JWT/IAM/feature gateを維持。AWS deployなし。
- 端末環境ではChromiumランチャーは存在したがブラウザ実行ファイルがなかったため、実ブラウザのクリック/タッチ・画面レイアウトUATは未実施。

## 5. 次の工程（14-05B）

正式AWSランキングを有効化するまでの残ゲート:
- private S3・非破壊版/hash・管理用問題登録・短期署名URL・端末キャッシュ、正式問題供給と品質検査。
- AWSの認可済みNo.18〜22接続、native HTTPS/packダウンロードと時計・バックグラウンド検証、GSIとカーソル、EventBridge集計、証跡保持/削除、負荷・異常終了・実機。
- 正式ランキング報酬の端末receipt/ACK、同期/世代切替/退会との接続、正式asset管理。
- 後続のStoreKit・AdMob・LUX交換・引継ぎ/退会・復元、画面デザイン刷新、問題制作、総合テスト。

出典: docs/architecture/ONE_STROKE_ONLINE_ranking_design_v0.1.md §1〜11、API design No.16〜22、final_design_review_v0.1 R06/R07/D05、PHASE14-01〜04、今回のユーザー承認。
