import {ui} from './ui.js';
// 2026-12-23 追加 標準のワークフローAPIとローカルComfyUIを使用。サーバーの独自ルートは不要。
import {saveBase64AsFile} from '../../../utils.js';
import {getMessageTimeStamp} from '../../../RossAscends-mods.js';
import {MEDIA_DISPLAY,MEDIA_SOURCE,MEDIA_TYPE} from '../../../constants.js';
const ctx=()=>SillyTavern.getContext();
const base='http://127.0.0.1:8188';
const local=()=>/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const ref='tatkana_Z-Image_参照画像.json';
const endpoint='/api/sd/comfy/workflow';
export async function loadTemplate(){
    const response=await fetch(new URL('./reference.json',import.meta.url));
    if(!response.ok)throw Error(ui("reference.json が見つかりません", "Missing reference.json"));
    return response.text();
}
export async function upload(data){
    if(!local())throw Error(ui("画像登録はローカルPC専用です", "Image uploads require a local connection"));
    if(!data.startsWith('data:image/png;base64,') || data.length>12582912)throw Error(ui("PNGの容量を確認してください", "Check the PNG file size"));
    const bytes=Uint8Array.from(atob(data.split(',')[1]),x=>x.charCodeAt(0));
    const form=new FormData();
    form.append('image',new Blob([bytes],{type:'image/png'}),'tatkana_'+crypto.randomUUID()+'.png');
    const r=await fetch(base+'/upload/image',{method:'POST',body:form,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(30000)}).catch(()=>{
        throw Error(ui("ComfyUI接続とCORS許可元を確認してください ", "Check ComfyUI and its allowed CORS origin: ")+location.origin);
    });
    if(!r.ok)throw Error(ui("ComfyUI画像登録失敗 ", "ComfyUI upload failed: ")+r.status);
    const result=await r.json();
    if(!result.name)throw Error(ui("ComfyUIから画像名が返りませんでした", "ComfyUI returned no filename"));
    return result.name;
}
export async function candidates(){
    const r=await fetch('/api/sd/comfy/workflows',{method:'POST',headers:ctx().getRequestHeaders(),body:'{}'});
    const flows=r.ok?await r.json():[];
    const lists={flows:[...new Set([...flows,ref])]};
    if(!local())return lists;
    async function options(node,key) {
        try{
            const r=await fetch(base+'/object_info/'+node,{credentials:'omit',signal:AbortSignal.timeout(3500)});
            const field=(await r.json())[node]?.input?.required?.[key];
            const items=field?.[0]==='COMBO'?field[1]?.options:field?.[0];
            return Array.isArray(items)?items:[];
        }catch{return []}
    }
    [lists.images,lists.audio,lists.unet,lists.ckpt,lists.tts]=await Promise.all([
        options('LoadImage','image'),options('LoadAudio','audio'),options('UNETLoader','unet_name'),
        options('CheckpointLoaderSimple','ckpt_name'),options('jupo.IrodoriTTS.Sampler','model_name')]);
    return lists;
}
export async function postImage(data,caption,quiet=false){
    const c=ctx(),id=c.getCurrentChatId();
    if(!c.groupId||!id)throw Error(ui("グループを開いてください", "Open a group first"));
    const url=await saveBase64AsFile(data,String(c.groupId),'Convert_'+crypto.randomUUID(),'png');
    if(ctx().groupId!==c.groupId||ctx().getCurrentChatId()!==id)throw Error(ui("チャットが変わりました", "Chat changed"));
    if(!quiet){
        const m={name:'SillyTavern System',is_user:false,is_system:true,send_date:getMessageTimeStamp(),mes:caption,
            extra:{media:[{url,type:MEDIA_TYPE.IMAGE,title:caption,source:MEDIA_SOURCE.GENERATED}],media_index:0,media_display:MEDIA_DISPLAY.GALLERY,inline_image:false}};
        const i=c.chat.push(m)-1;
        await c.eventSource.emit(c.eventTypes.MESSAGE_RECEIVED,i,'extension');
        c.addOneMessage(m);
        await c.eventSource.emit(c.eventTypes.CHARACTER_MESSAGE_RENDERED,i,'extension');
        await c.saveChat();
    }
    return url;
}
export function installImages(cm){
    const c=ctx();
    const enabled=()=>{
        const s=ctx().extensionSettings.sd;
        return local()&&s?.source==='comfy'&&(!s.comfy_type||s.comfy_type==='standard')&&
            /^http:\/\/(localhost|127\.0\.0\.1):8188\/?$/.test(s.comfy_url);
    };
    let job;
    // 2026-12-23 標準の /sd の引数処理を残し、単独変換と個別OFFを先に判定。
    function bind(){
        const cmd=c.SlashCommandParser.commands.sd;
        if(!cmd||cmd.callback?.tatkana)return;
        const original=cmd.callback;
        cmd.callback=async function(args,trigger){
            if(local()&&ctx().extensionSettings.tatkanaCM?.groupImages?.[ctx().groupId]){
                const result=await cm.groupConvert?.(String(trigger??''),/^(true|1|yes|on)$/i.test(args?.quiet));
                if(result!=null)return result;
            }
            if(enabled()&&cm.image(String(trigger??'')).picture==='off'){toastr.info(ui("このキャラの画像生成はOFFです", "Image generation is disabled for this character"));return '';}
            return original.apply(this,arguments);
        };
        cmd.callback.tatkana=true;
    }
    bind();
    c.eventSource.on(c.eventTypes.APP_READY,bind);
    c.eventSource.on(c.eventTypes.CHAT_CHANGED,()=>{job=null});
    c.eventSource.on(c.eventTypes.SD_PROMPT_PROCESSING,ev=>{
        job=null;
        if(!enabled())return;
        const r=cm.image(String(ev.trigger??''));
        if(r.ambiguous){toastr.warning(ui("複数の名前が一致したため共通設定を使います", "Multiple matching names. Using shared settings."));return;}
        ev.prompt=cm.describe(ev.prompt,r);
        if(!r.model&&!r.workflow&&!r.refMode&&!r.ref&&r.picture!=='off')return;
        const current=job={r,workflow:ctx().extensionSettings.sd.comfy_workflow};
        setTimeout(()=>{if(job===current)job=null},5000);
    });
    const original=window.fetch;
    window.fetch=async function(url,init){
        if(!job||url!==endpoint||init?.method!=='POST'||!enabled()||
            init.body!==JSON.stringify({file_name:job.workflow}))return original.apply(this,arguments);
        const current=job;job=null;
        if(current.r.picture==='off')throw Error(ui("このキャラの画像生成はOFFです", "Image generation is disabled for this character"));
        const r=await cm.prepare(current.r);
        const file=r.workflow||current.workflow;
        let graph;
        if(file===ref)graph=await loadTemplate();
        else{
            const response=await original.call(window,url,{...init,body:JSON.stringify({file_name:file})});
            if(!response.ok)return response;
            graph=await response.json();
        }
        return Response.json(cm.apply(graph,r));
    };
}

