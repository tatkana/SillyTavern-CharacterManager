import {ui} from './ui.js';
// 2026-12-23 追加 TTS標準の登録APIを利用。外部サービスに音声や設定を転送しない。
export const providerName='tatkana Irodori';
const auto='Character Manager';
export async function installVoice(ctx,voice){
    const {registerTtsProvider}=await import('../../tts/index.js');
    class LocalVoice {
        settingsHtml=`<small>${ui("キャラクターマネージャーで音声をONにし、参照音声を設定します。既定はローカルのIrodoriブリッジです。", "Enable speech and choose reference audio in Character Manager. Uses the local Irodori bridge.")}</small>`;
        separator='。';
        async loadSettings(s){
            this.settings=s;
            s.voiceMap={'[Default Voice]':auto,...s.voiceMap};
        }
        async checkReady(){}
        async onRefreshClick(){}
        async fetchTtsVoiceObjects(){return [{name:auto,voice_id:auto,lang:'ja-JP'}]}
        async getVoice(){return {name:auto,voice_id:auto}}
        async previewTtsVoice(){toastr.info(ui("対象のチャットの読み上げボタンで試してください", "Use the narration button in the selected chat"));}
        async *generateTts(text,id,key){
            const name=key?.split(' (')[0];
            const c=ctx();
            if(!name || name===c.name1 || name==='SillyTavern System')return;
            const matches=c.characters.filter(x=>x?.name===name);
            if(c.groupId && matches.length>1){toastr.warning(ui("同名のため読み上げを省略しました", "Duplicate character name. Skipping speech."));return;}
            const mapped=voice({name});
            if(mapped==='disabled')return;
            const fallback=c.extensionSettings.tts['OpenAI Compatible']?.voiceMap?.[name];
            const selected=mapped||fallback;
            if(!selected||selected==='disabled'||selected==='[Default Voice]')return;
            const response=await fetch('/api/openai/custom/generate-voice',{
                method:'POST',headers:c.getRequestHeaders(),
                body:JSON.stringify({provider_endpoint:'http://127.0.0.1:17864/v1/audio/speech',
                    model:'tts-1',input:text,voice:selected,response_format:'mp3',speed:1})
            });
            if(!response.ok)throw Error(ui("Irodoriの接続または音声設定を確認してください (", "Check the Irodori connection and voice settings (")+response.status+')');
            yield response;
        }
    }
    const s=ctx().extensionSettings.tts;
    const restore=s?.currentProvider===providerName;
    if(restore)delete s.currentProvider;
    try{registerTtsProvider(providerName,LocalVoice);}
    finally{if(restore)s.currentProvider=providerName;}
}

