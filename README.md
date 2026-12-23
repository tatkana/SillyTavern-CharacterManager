# SillyTavern Character Manager

tatkana Lab · 2.0.0-beta.3 · 2026-12-23

標準の SillyTavern 1.19.1 向けローカルPC用拡張です。本体ファイルの編集、サーバープラグイン、Multi-Model Chat（MMC）は不要です。会話・音声・画像のサービスは別途用意してください。

表示はSillyTavernの言語設定に従います。日本語以外では英語を表示します。モデルに渡す指示は従来通りです。

## 導入

1. 既存環境はバックアップし、まず別の標準版で試してください。旧版や本体改修版と重ねて使うと二重処理になる可能性があります。
2. ZIPを展開し、SillyTavern の data/default-user/extensions/tatkana-manager/manifest.json という配置にします。複数ユーザーの場合は default-user を対象のユーザーに置き換えます。フォルダーの二重化に注意してください。
3. SillyTavern を起動し、同じPCの http://127.0.0.1:8000 で開きます。すでに起動中ならページを再読み込みします。「拡張機能」の「キャラクターマネージャー」でキャラを選び「設定を保存」を押します。
4. Git導入はこの版がリモートに反映された後に利用できます。非公開リポジトリにはアクセス権が必要です。ZIP版との併用は避けてください。

無効化は拡張機能の管理から行い、ページを再読み込みします。設定はユーザーの拡張設定に、登録画像はComfyUI側にも残ります。

## 会話

- Ollama を起動し、ターミナルで `ollama list` を実行してモデル名を確認します。実行場所は任意です。
- 標準のテキスト補完（Text Completion）で Generic (OpenAI-compatible) を選び、URL を http://127.0.0.1:11434/v1 に設定して接続します。モデルを選び、接続マネージャーにURLとモデル名を含むプロファイルをモデルごとに保存します。対象の接続を有効にしたまま使います。
- キャラごとに接続プロファイルを指定して保存します。独立版で切り替えるのはローカルモデル名のみです。プロファイルの全項目は切り替えません。MMCの割り当てが存在する場合はそれを優先します。標準版単体での利用を推奨します。
- グループでは「通常」「自由会話」「実験」と反復抑制を個別に自動保存します。実験では新規チャットにお題を入れてください。発言と話者名に日本語の指示を加え、キャラ設定を含む標準プロンプトを省きます。反復抑制は異常な繰り返しを検出すると1回だけ再試行します。
- 通常送信・再生成・スワイプが対象です。対象の生成はブラウザからローカルOllamaへ直接送信します。Muse-Glimmerは /api/generate、その他は /api/chat を使用します。ストリーミングを有効にしても本文は一括で届きます。未割当で通常モードかつ抑制OFFの会話は標準処理に任せます。

## 画像

- 標準の画像生成で ComfyUI（standard）を選び、http://127.0.0.1:8188 と共通ワークフローを設定します。通常の /sd で動作確認後、キャラの画風や参照元を設定します。例　`/sd 玲奈が浜辺を散歩、アニメ風`
- 候補取得と画像登録にはブラウザからComfyUIに直接アクセスします。CORSで拒否される場合はComfyUIの起動引数に `--enable-cors-header http://127.0.0.1:8000` を追加してください。許可元は実際に開いているSillyTavernのオリジンに合わせ、ワイルドカードは避けてください。候補がなくても既存のinputファイル名は手入力できます。
- モデル名は拡散モデルに U:、チェックポイントに C: を付けます。参照強度は高いほど構図を保ちます。参照にはLoadImageが1個、強度変更には数値denoiseのKSamplerが1個必要です。
- 直接登録が拒否される環境では、画像を先に ComfyUI/input 直下に置きます。「画像だけ変換」でそのファイルを開き、「ComfyUIのinput直下から選んだ画像をそのまま使用」にチェックします。ブラウザから実パスは確認できません。変換対象はサーバー上の同名ファイルです。キャラ設定では「ComfyUI input の画像」にファイル名を入力します。
- 「画像だけ変換」はPCの画像と指示を使います。変換強度は高いほど描き直します。グループに適用するとそのグループの /sd で同じ設定を使えます。通常の /sd に戻す操作で解除します。
- 同梱の reference.json が tatkana_Z-Image_参照画像.json として働きます。ComfyUIのworkflowフォルダーへのコピーは不要です。UNET・CLIP・VAEのモデル本体は含みません。使用前に unet_name、clip_name、vae_name を手元のComfyUIの相対ファイル名に合わせてください。個別の画像モデル指定は「画像だけ変換」には適用されません。

## 音声

標準TTSを有効にしてプロバイダーに「tatkana Irodori」を選択します。既定の声は Character Manager です。キャラ側で音声をONにし、参照音声ファイル名を指定します。音声ワークフロー名は手入力です。別途 cm1: 形式対応のIrodoriブリッジ（http://127.0.0.1:17864/v1/audio/speech）とComfyUIが必要です。同名キャラが複数いるグループでは誤読防止のため読み上げを省略します。

## 検証と制限

標準 1.19.1（210c84f12）で読み込み・保存表示・TTSプロバイダー選択を確認しました。模擬グループと模擬APIでモデル切替、実験モード、反復再試行、通常送信への復帰、画像ワークフローの差し替え、単独変換の結果表示を確認しました。実機ではMMCなしのグループでMuse-Glimmer、Gemma、Qwenの各1回答と、Irodoriで3人のMP3生成、再起動時の設定復元を確認しました。ComfyUI inputの画像で /sd（512×512）と「画像だけ変換」（736×1104）の実生成を確認しました。直接アップロードは検証環境のCORS制限で未確認です。長時間の自動会話と声の類似度は未評価です。

標準イベントに加えて、ページ内の fetch と /sd コールバックを実行中だけラップします。対象APIの仕様変更、他の拡張による同じ処理の変更、並行画像生成には注意してください。画像生成は1件ずつ実行してください。

## English

The interface follows the SillyTavern language setting (Japanese or English fallback). Conversation instructions remain in Japanese. Local-only beta for stock SillyTavern 1.19.1. Extract into data/default-user/extensions/tatkana-manager and reload. No core patches or MMC required. Local Ollama Generic text completion, ComfyUI and an Irodori bridge are separate services. Tested locally with three Ollama models and an Irodori bridge. Long unattended sessions remain untested.

License: AGPL-3.0 (LICENSE.txt).
