# PHASE14-05B AWSランキング基盤（DEV、未デプロイ）

2026-12-23。PHASE14-05Aの承認済み設計と締切（API Gateway到着時刻が締切前、INFOの集計凍結より先に保存完了）を維持する。課金通貨表記はLUX。

## 構成

- `ranking-packs.cjs`: 非公開S3、versionId固定、SHA-256/UTF-8/192KiB/全グラフ検証。短期署名GETは300秒以内かつ大会終了まで。URLは操作ジャーナルに保存しない。
- `ranking-cloud.cjs`: No.16〜22を既存認証・同期基盤へ接続。DEVのみ、コース500名の仮上限（本番負荷試験前）。RankingIndex / PlayerHistoryIndex のKEYS_ONLYを参照し、基表の強整合読取で古い索引を検査。暫定順位は索引の反映遅延があり、取得不能ならnull。カーソルは推測困難なUUIDで、本人/種別/コースに拘束したDynamoDB一時行、15分論理期限とTTL。内部IDを直接返さない。
- `ranking-worker.cjs`: JST DAILY 03:00開始/00:00終了、RANKING月初10:00開始/翌月初00:00終了、00:30再処理。EventBridge Scheduler入力の予定時刻を使い、遅延でも対象大会を取り違えない。事前登録した4つのパックがすべて検証できた場合だけOPEN。INFOの条件更新で凍結、基表ENTRYの全件・COURSEカウンタ照合、順位確定と冪等報酬付与をチェックポイントで再開。集計後、証跡/操作/PLAY/チェックポイントに30日TTLを付ける。正式ENTRY・報酬・S3パックは保持。
- `register-ranking-packs.cjs`: オペレータ用。4ファイルを明示指定する。デフォルトはローカル検査だけ、--apply時のみ指定アカウントのDEVへ登録。S3の条件付き作成と固定版検証、DBの一括条件作成。開催後の上書き不可。中断時にはS3の孤立版が残り得るため、同版・同hashで再実行する。登録済みの変更や削除は自動化しない。IAM権限は後日レビュー。
- Native: optional ENVでAWSランキングを有効化。native HTTPSの許可パス、S3専用ホスト/版/署名のチェック、認証トークンを付加しないGET・ネイティブSHA-256、連続単調時計の開始/完了サンプル。SQLiteの保留操作保存を維持しダウンロード失敗時は同一operationIdを再送。キャッシュはメモリ1件、この段階は永続ファイルキャッシュではない。
- CDK: 明示 `-c rankingDev=true` のみ追加5ルート、private/versioned S3、1 worker、5 schedules、限定IAM。デフォルトは従来の10ルート、3 Lambda。S3はRETAIN（スタック削除時も保有・課金の可能性）、本番用スタックではない。esbuildでSDK依存を同梱。

## ローカル検証手順（AWSアクセスなし）

```bash
cd /c/work/game
npm run build
cd infra
npm ci
npm run test:core
npm run synth:dev -- -c devAccount=111111111111 -c rankingDev=true --quiet
npm run check:dev
npm run synth:dev -- -c devAccount=111111111111 --quiet
npm run check:dev
```

111111111111はテンプレート検査専用ダミー。deploy、--apply、AWSログイン、Codemagicはこの工程では不要。
将来、実アカウントとIAMレビュー完了後にDEVへ明示デプロイし、`.env.aws-dev.local`の `VITE_OSO_AWS_RANKING_BUCKET` に出力RankingBucketを設定する（公開設定、秘密情報なし）。
登録プログラムの引数例（実パックの存在が必要）:
```bash
node scripts/register-ranking-packs.cjs --account 111111111111 --tournament daily-2026-12-24 --version release-v1 --dir /path/to/reviewed-packs
```
4ファイル normal.json / hard.json / expert.json / master.json。同じ大会・版・コースを含む既存pack schema。今は検査だけ。正式問題制作・難易度品質保証は別工程。

## 作業環境での実行結果

- 通常Webビルド / ダミー設定AWS DEV Webビルド: PASS
- test:core: 46件 PASS（従前41件 + AWSアダプタ/worker/署名URL/ジャーナル5件）
- CDK synth / check:dev: ランキング有効・無効の両方 PASS

## 今回の未検証・制約

- 実AWSのIAM、S3/署名URLアクセス、Scheduler実行、DynamoDB実競合/GSI伝播、API Gateway入口時刻は未検証。
- Swiftコンパイル/iOS実機/バックグラウンド遷移、端末時計の検証は未実施。ブラウザperformance時計の各問操作証跡とnative連続時計の完走時間を照合する段階で、ネイティブの時刻詳細記録、永続・保護済みファイルキャッシュと期限削除は残る。
- 500名/コース・回復キュー256件・2分処理上限はDEVガード。大規模集計の再開頻度/性能、異常時通知・手動再開、障害注入は総合テストで調整。また回復キューの上限超過を避ける運用が必要。長時間停止/重複実行・一部報酬失敗は実AWS未検証。運用監視、退会による記録削除と世代切替が未統合。
- EXP/HINT receipt端末適用/ACK、課金/広告/LUX交換、退会/復元、UI刷新、本問題制作、App Store審査は後続。
- 競技プレイの時間や内容の偽装不能を証明するものではない。実機・負荷・セキュリティの確認までは本番ランキングを有効にしない。

出典: 確定済みranking_design_v0.1、API設計No.16〜22、PHASE14-05A、2026-12-23ユーザー承認、AWS Scheduler schedule context・S3 presigned URL仕様。
