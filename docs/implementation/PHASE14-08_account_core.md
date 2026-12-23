# PHASE 14-08 — アカウント管理（中核・隔離テスト段階）

日付: 2026-12-23
基準: game-phase14-08(1).zip / PHASE14-07 + final_design_review_v0.1

## 結果

No.05〜11のドメイン処理・ハンドラー分岐、用途別署名、Apple認証用JWT検証／コード交換・失効アダプター、KMS暗号化アダプター、独立HMAC退会除外アダプター、Apple認証通知HTTPアダプター、通信クライアント契約を追加した。現行のAWS/Lambda/ローカルサーバーの起動構成は変更しない。createHandlerにaccountsを明示注入したテスト環境のみ7本が有効。デプロイ・AWS API呼出・CDKリソース新設なし。本番リリース可能とは判定しない。

## API補完契約

- No.03: SESSION_BINDは既存のまま。APPLE_LINK / APPLE_UNLINK / ACCOUNT_DELETEは有効bound session・operationId・fingerprint（canonical JSONのSHA-256 hex）を要求。5分の署名チャレンジを用途、playerId、端末世代、refresh family、操作ID、fingerprintに拘束。
- No.05: operationId、challengeId、Apple identityToken/authorizationCode、X-OSO-Challenge、X-OSO-Signature。発行時のfingerprintは空オブジェクト（Apple nonce発行前）で、最終署名対象は base64url UTF-8 JSON（purpose=APPLE_LINK_REQUEST、challengePayload、fingerprint=実際のbodyのcanonical hash）。Apple nonce、issuer、audience、署名、exp、code交換後のsubを照合。subject逆引き・AUTH・報酬を条件付きトランザクション。初回STAMINA+5、再連携報酬なし。
- No.06: DELETE bodyなし。X-OSO-Challenge / X-OSO-Signature とIdempotency-Key。UNLINKINGに遷移した時点でApple復元不可。外部失効が成功しなければ202。永続 work pointer を再試行。
- No.07〜09: Cognito不要の新端末フロー（D）。サーバーnonceと新鍵所有証明、最小プロフィール、明示確認の署名を要求。TRANSFERRINGに遷移後は旧認可拒否。新Cognito主体を作り、旧主体を削除して同一playerIdに結合する方式。旧refresh familyだけでなく未bind旧JWTも遮断するための設計選択。処理途中は202。新鍵を本番native storageの既存playerIdへ安全に移す作業は未完。
- No.10: operationIdは端末が先に生成する高エントロピーID（deletionIdと同一）。confirmed=true、receiptBinding=端末生成確認秘密のSHA-256 hex、本人再確認署名。DELETINGと永続work pointerを原子的に記録。202は完了ではない。
- No.11: Cognito不要（E）。X-OSO-Deletion-Receiptで43文字base64url秘密を検証、ID単体では拒否。完了状態は7日間の期限。未完了workにTTLなし。404/403を完了と扱わない。端末の初期化は完了確認後の別実装。
- 認証通知: Appleの署名付きpayloadを検証、consent-revoked / account-deletedを対象とし、連携後のイベントに限定して復元を停止。メール情報は保存しない。イベントIDはhash化し短期重複防止。App Store課金通知と別。
- KMS: 専用対称CMK ARNを必須とし、環境・用途・linkIdを暗号contextとして使用。平文 tokenをAUTHに保存しない。CloudTrailに出るcontextへplayerIdを含めない。
- 退会除外: 独立保管先を必須とするHMACアダプター。42日（完了時を基準に更新）の論理期限。物理削除とバックアップ復旧前の照合・アクセス制限は保管先構築・運用テストが必要。HMACキーは環境分離。
- 購入記録: 保持期間未確定。purgeアダプターには preservePurchaseRecords=true を要求。現行取引記録を自動削除しない。法令上の期間、切り離し・照合方式は別途確定。
- Appleコード交換の中断: 暗号化journalを用意。交換済みの同一結果のみ再取得。外部応答喪失で状態が不明な場合、成功を推定せず再認証要求。外部サービスの交換済みコード補償・通知競合は実環境で検証する。

## テスト（2026-12-23）

- Node v24.24.0、npm ci（root/infra）成功。
- node --test backend/test/*.test.cjs: 74/74 PASS（既存62件 + 新規12件）。
- npm run build: PASS（TypeScript/Vite）。
- 新規テストはMemoryStore・Apple/KMS等fixtureを使う。Apple JWTテストはテスト生成RSA鍵による署名確認でありApple実証明書／実端末ではない。
- 前段階の既存回帰テストに含まれるSQLite実HTTPテストもPASS。新規7本は共通Lambda handler呼出し型の結合テスト。
- Apple署名・KMSコンテキスト・署名ボディ結合・旧認証拒否・削除受付と完了分離・障害時保留・HMAC論理期限・型付きクライアントの契約を確認した。
- AWS synth/deploy、Apple実認証、iOS/Xcode実機、ストア申請は未実施。

## リリース開放前の残件（P0、未完了）

1. 実サービスアダプターを構成するAWS専用KMS・Secrets・Cognito AdminDeleteUser権限・Apple credential設定・通知route・バックグラウンドworkerのCDK設計／権限レビュー。未承認のAWS作成は行わない。Apple通知のWebhook接続・障害アラーム、work pointerのページング/並列実行競合の実証。
2. 退会時の完全な消去アダプター: USER本体だけでなく登録/認証challenge/transfer/Apple交換journal、ランキングENTRY/PLAY/操作・集計、購入OWNER参照を網羅。既存データの参照索引漏れを補完し、OPEN人数調整・確定済み順位非改変・GSI遅延・購入保持記録の分離を検証。現時点では消去adapterはfixtureのみで、本番の退会完了を認めない。
3. 退会除外HMACの独立保管先・物理42日削除・PITR復元時照合の統合。独立記録欠損時は復元昇格を拒否。購入取引保持期間を確定。
4. 旧AUTHレコードのauthUsername補完（新規登録は保存、既存はREGISTER記録から取得し、不明なら停止）。新Cognito主体の移行／旧主体削除障害を実環境で検証。
5. native Sign in with Apple・nonce方式、Secure Enclave署名、転送対象の確認UI、端末の鍵/ユーザー/バックアップの原子的切替、確認秘密のKeychain永続化、削除完了後の端末初期化、設定画面と報酬反映を統合。accountClient.tsは通信契約のみで画面・native bridgeには未接続。必ず実機検証後に開放。
6. CDKルート定義のD/Eを未認証専用integrationへ分離、必要最小権限、スロットリング、秘密ログ非出力、Appleコード交換のリカバリと通知順序の検証。実環境ではaccounts依存注入がないためNo.05〜11はFEATURE_NOT_ENABLEDのまま。

## 公式参照（確認日2026-12-23）
- https://developer.apple.com/documentation/signinwithapple/verifying-a-user
- https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens
- https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts
- https://docs.aws.amazon.com/kms/latest/developerguide/encrypt_context.html
