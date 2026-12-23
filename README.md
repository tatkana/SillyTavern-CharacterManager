# SillyTavern Character Manager
tatkana Lab · v1.5.1 · 開発版

キャラクターごとの会話モデル（MMC接続プロファイル）、読み上げ、参照画像、画像生成の設定を管理します。「画像だけ変換」とグループ別の会話モード・反復抑制も設定できます。

## 動作条件
この版は拡張機能部分の保存用です。SillyTavern 1.19.1 の改修環境向けで、標準環境にこのフォルダーを置くだけでは全機能は動きません。

- 会話には改修版の Multi-Model Chat と SillyTavern の生成処理、ローカルの Ollama を使用します。
- 音声と画像には改修済みの連携処理、ComfyUI、対応ワークフローなどが必要です。
- 本体差分、モデル、設定、チャット履歴、参照素材は含みません。

## 操作
対応環境で「拡張機能」から「キャラクターマネージャー」を開きます。キャラ設定は「設定を保存」で反映します。会話モードと反復抑制はグループを開いた状態で変更すると自動保存されます。

## English
Development snapshot of the extension for managing per-character MMC profiles, speech and image generation. Group conversation modes and repetition control require a modified SillyTavern setup. This repository alone does not provide a standalone installation.

## License
GNU Affero General Public License v3. See [LICENSE.txt](LICENSE.txt).
