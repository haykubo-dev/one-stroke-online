# Puzzle generator (PHASE 7-11)

プロジェクトルートから実行してください。Python 3.11 以上を推奨します。

- `core`: グラフ、解答経路、配置、描画検証
- `modes`: CLASSIC / CHALLENGE / NEXUS、候補探索
- `quality`: 幾何品質、難易度、類似性、レビュー、品質ゲート
- `management`: ID・ハッシュ・登録・シーズン・カタログ・保守・リリース
- `integration`: 実際の TypeScript エンジンによる解答検証
- `tools`: 監査、移行、プレビュー
- `tests`: unittest 自動テスト
- `legacy`: 旧実験コード。現行運用対象外。描画実験には matplotlib が別途必要。
- `../docs/archive`: 旧プレビュー・試作データ・工程資料

Windows Git Bash:

```bash
python -m venv generator/.venv
source generator/.venv/Scripts/activate
python -m pip install -r generator/requirements.txt
npm ci
npm run dev:studio
# 別ターミナル
npm run dev:game
```

```bash
python -m unittest discover -s generator/tests -t . -v
python -m generator.tools.audit --attempts 60 --allow-adjacent --allow-impact-review --output data/supply_audit.json
python -m generator.integration.engine_verifier --registered
python -m generator.quality.quality_gate --season 1
```

旧 audit/verify/register/migrate/quality_gate の CLI ファイルは互換入口として維持。旧テスト名での実行は新しい discover コマンドに変更。

既知のテストエラー: test_layout.test_generated (HARD seed42 の旧配置探索失敗)、test_season.test_seasons (旧テストがシーズン間重複を期待するが現在は禁止)。いずれも変更前で再現。生成・登録ロジックを変えないため今回は維持。

既存の品質レポートはソースのパス変更で fingerprint が変わるため再実行が必要。正式データは変更していない。元の ZIP に候補・バックアップ・仮想環境・node_modules は含まれていないため、この版にも含まれない。旧環境を削除せず保管すること。
