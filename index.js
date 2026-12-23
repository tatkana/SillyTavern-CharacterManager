// 2026-12-23 独立版。旧本体固有のAPIを削除。
import {installChat} from './chat.js';
import {providerName,installVoice} from './voice.js';
import {installImages,upload,postImage,candidates,loadTemplate} from './images.js';
// 2026-12-21 追加 tatkana Lab キャラクターマネージャー
const ctx=()=>SillyTavern.getContext();
const ext=()=>ctx().extensionSettings;
const save=()=>ctx().saveSettingsDebounced();
const db=()=>ext().tatkanaCM??={cards:{},archive:[]};
// 2026-12-23 変更 MMCが未導入の場合は拡張独自の割り当てを使用。
const mm=()=>ext().multi_model_chat?.characterProfiles??(db().profiles??={});
const card=a=>db().cards[a];
function init(){
 if(!ctx().characters?.length)return;
 let changed=false;
 for(const c of ctx().characters){
  if(!c?.avatar||card(c.avatar))continue;
  db().cards[c.avatar]={id:crypto.randomUUID()};
  changed=true;
 }
 if(changed)save();
}
function move(a,b,copy){
 if(!a||!b||a===b)return;
 const d=db(),m=mm();
 const rec=structuredClone(card(a)||{id:crypto.randomUUID()});
 const original=ctx().characters.find(x=>x?.avatar===a)?.name;
 const t=ext().tts;
 const legacy=t?.[t.currentProvider]?.voiceMap?.[original];
 if(!rec.sound&&t?.currentProvider==='OpenAI Compatible'&&['美咲','玲奈','沙織'].includes(legacy)){
  rec.sound='on';rec.audio=legacy+'.mp3';
 }
 if(rec.appearance==null&&looks[original])rec.appearance=looks[original];
 if(copy)rec.id=crypto.randomUUID();
 d.cards[b]=rec;
 if(m&&m[a])m[b]=m[a];
 else if(m)delete m[b];
 if(!copy){delete d.cards[a];if(m)delete m[a];if(d.target===a)d.target=b;}
 save();
}
function remove(a){
 const d=db(),m=mm();
 if(!a)return;
 d.archive.push({avatar:a,at:new Date().toISOString(),data:card(a),profile:m?.[a]});
 delete d.cards[a];if(m)delete m[a];if(d.target===a)delete d.target;save();
}
function active(){
 const c=ctx();
 if(!c.groupId)return c.characters[c.characterId]?.avatar;
 const members=c.groups.find(g=>String(g.id)===String(c.groupId))?.members||[];
 if(members.includes(db().target))return db().target;
 return [...c.chat].reverse().find(x=>!x.is_user&&!x.is_system&&members.includes(x.original_avatar))?.original_avatar;
}
function voice(j){
 if(j.is_user||j.is_system)return;
 const c=ctx(),matches=c.characters.filter(x=>x?.name===j.name);
 const a=j.original_avatar||(!c.groupId&&c.characters[c.characterId]?.name===j.name?c.characters[c.characterId].avatar:matches.length===1?matches[0].avatar:null);
 const r=card(a);
 if(r?.sound==='off')return 'disabled';
 const t=ext().tts;
 if(r?.sound!=='on'||t?.currentProvider!==providerName && (t?.currentProvider!=='OpenAI Compatible'||t[t.currentProvider]?.provider_endpoint!=='http://127.0.0.1:17864/v1/audio/speech'))return;
 return 'cm1:'+JSON.stringify([r.audio,r.ttsModel||'',r.ttsFlow||'']);
}
// 2026-12-21 変更 名前指定を優先し、画風と容姿をリクエスト単位で保持
const looks={
 '美咲':'adult Japanese woman in her late twenties, warm honey brown hair in a high loose ponytail, wispy bangs, amber eyes, small flower earrings, bright cheerful smile',
 '玲奈':'adult Japanese woman in her early thirties, short chin-length straight black bob, side swept bangs, thin dark rectangular eyeglasses, intelligent confident expression',
 '沙織':'38-year-old Japanese woman, long wavy chestnut brown hair swept to one side, gold earrings, gentle mature smile'
};
const styles={anime:'Japanese 2D anime illustration, finely inked outlines, expressive eyes, hand painted background, cel shading',photo:'photorealistic candid photograph, natural human features, realistic skin texture, soft daylight, 50mm lens'};
function image(text=''){
 const c=ctx(),members=c.groupId?c.groups.find(g=>String(g.id)===String(c.groupId))?.members:null;
 const hits=c.characters.filter(x=>x?.name&&(!members||members.includes(x.avatar))&&text.includes(x.name));
 const unique=hits.filter(x=>!hits.some(y=>y.name!==x.name&&y.name.includes(x.name)));
 if(unique.length>1)return {ambiguous:true};
 const a=unique.length===1?unique[0].avatar:active(),r=card(a)||{},name=c.characters.find(x=>x?.avatar===a)?.name;
 const style=/アニメ(?:風|調)/.test(text)?'anime':/実写(?:風|調)/.test(text)?'photo':r.style;
 return {...r,avatar:a,style,appearance:r.appearance??looks[name]??'',ambiguous:unique.length>1};
}
function describe(text,r){
 if(!r||r.ambiguous)return text;
 return [styles[r.style],r.appearance,text].filter(Boolean).join(', ');
}

// 2026-12-21 追加 画像の向きを反映し、カード情報・撮影情報を含めずに転送
const refFlow='tatkana_Z-Image_参照画像.json';
const avatarURL=a=>'/characters/'+encodeURIComponent(a);
async function raster(blob){
 if(!['image/jpeg','image/png','image/webp'].includes(blob.type)||blob.size>32*1024*1024)throw Error('PNG・JPEG・WebP（32MB以下）を選んでください');
 const bitmap=await createImageBitmap(blob);
 try{
 const canvas=document.createElement('canvas'),scale=Math.min(1,1536/Math.max(bitmap.width,bitmap.height));
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const g=canvas.getContext('2d');g.fillStyle='#eeeeee';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(bitmap,0,0,canvas.width,canvas.height);
 return canvas.toDataURL('image/png');
 }finally{bitmap.close();}
}
async function prepare(r){
 if(!r||r.ambiguous)return r;
 const mode=r.refMode??(r.ref?'input':'');
 if(!mode)return {...r,ref:''};
 let ref=mode==='file'?r.fileRef:r.ref;
 if(mode==='avatar'){
 if(!r.avatar)throw Error('対象のキャラが決まりません');
 const res=await fetch(avatarURL(r.avatar),{cache:'no-store'});
 if(!res.ok)throw Error('キャラのアイコンを取得できません');
 ref=await upload(await raster(await res.blob()));
 }
 if(!ref)throw Error('参照画像を指定してください');
 return {...r,ref,workflow:r.workflow||refFlow};
}


function apply(w,r){
 if(!r.model&&!r.ref&&r.picture!=='off')return w;
 const graph=JSON.parse(w),nodes=Object.values(graph);
 if(r.picture==='off')throw Error('このキャラの画像生成はOFFです');
 if(r.model){
 const key=r.model.startsWith('U:')?'unet_name':'ckpt_name';
 const matches=nodes.filter(x=>typeof x.inputs?.[key]==='string');
 if(matches.length!==1)throw Error('画像モデルとワークフローの種類を確認してください');
 matches[0].inputs[key]=r.model.slice(2);
 }
 if(r.ref){
 const loaders=nodes.filter(x=>x.class_type==='LoadImage');
 if(loaders.length!==1)throw Error('参照画像には LoadImage が1つあるワークフローを選んでください');
 loaders[0].inputs.image=r.ref;
 // 2026-12-21 追加 強度をノイズ除去量に換算
 const samplers=nodes.filter(x=>x.class_type==='KSampler'&&typeof x.inputs.denoise==='number');
 if(r.strength&&samplers.length===1)samplers[0].inputs.denoise=(100-Math.min(90,Math.max(5,Number(r.strength))))/100;
 }
 return JSON.stringify(graph);
}
const api={voice,image,apply,describe,prepare};
// 2026-12-21 追加 持ち込み専用。キャラ、会話履歴、共通プロンプトを参照しない
const pureStyles={
 anime:'Full-color Japanese 2D anime film still, completely hand-drawn cel animation. Crisp tapered colored outlines, simplified shapes, large expressive anime eyes, solid flat color fills, two-tone cel shadows, luminous vibrant colors, softly painted background. Preserve the original subject, pose, expression, composition and color palette. フルカラーの日本の劇場アニメ、鮮やかな色彩、セル塗り。',
 watercolor:'Full color watercolor illustration on textured paper, transparent flowing pigments, soft edges, preserve composition and subject.',
 photo:'Natural color photographic portrait, realistic textures, soft daylight, preserve original composition and subject.',
 custom:''
};
function pureGraph(template,ref,w,h,mode,extra,amount,seed){
 const g=JSON.parse(template);
 if(g[60]?.class_type!=='LoadImage'||g[61]?.class_type!=='ImageScale'||g[3]?.class_type!=='KSampler'||g[6]?.class_type!=='CLIPTextEncode'||g[9]?.class_type!=='SaveImage')throw Error('参照画像用のワークフローを確認してください');
 const scale=Math.min(1152/Math.max(w,h),Math.sqrt(896*896/(w*h)));
 const fit=x=>Math.max(64,Math.round(x*scale/16)*16);
 Object.assign(g[61].inputs,{width:fit(w),height:fit(h),crop:'disabled'});
 g[60].inputs.image=ref;
 g[6].inputs.text=[pureStyles[mode],extra.trim()].filter(Boolean).join(' ');
 if(!g[6].inputs.text)throw Error('変換の指示を入力してください');
 Object.assign(g[3].inputs,{denoise:Number(amount)/100,seed});
 g[9].inputs.filename_prefix='tatkanaCM/Convert';
 return g;
}
function mountPure(box){
 const display=(img,url)=>new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('画像を表示できません'));img.src=url;});
 const host=box.querySelector('.inline-drawer-content'),normal=host.querySelector('.cmPanel');
 const bar=document.createElement('div'),p=document.createElement('div');
 bar.className='cmLine';bar.innerHTML='<button type="button" class="menu_button" aria-pressed="true">キャラ設定</button><button type="button" class="menu_button" aria-pressed="false">画像だけ変換</button>';
 p.id='tcPure';p.hidden=true;
 p.innerHTML=`<small>キャラ設定・会話履歴は使いません。画像はローカルのComfyUIに保存されます。</small>
 <input type="file" hidden accept="image/png,image/jpeg,image/webp">
 <button type="button" class="menu_button" id="pureOpen">PCの画像を開く…</button>
 <label><input type="checkbox" id="tcInPlace"> ComfyUIのinput直下から選んだ画像をそのまま使用（再登録しない）</label><img hidden alt="元画像">
 <label>画風<select id="pureStyle"><option value="anime">フルカラーアニメ</option><option value="watercolor">水彩画</option><option value="photo">実写風</option><option value="custom">自由入力のみ</option></select></label>
 <label>追加の指示<textarea class="text_pole" rows="2" placeholder="任意。例：背景を夕焼けに"></textarea></label>
 <label>変換強度　<output>72%</output><input type="range" min="5" max="95" value="72"><small>低いほど元画像に近く、高いほど描き直します。</small></label>
 <button type="button" class="menu_button" id="pureRun" disabled>変換する</button>
 <small role="status"></small><img hidden alt="変換結果">
 <a hidden download="tatkana.png">変換画像を保存</a>
 <button type="button" class="menu_button" id="pureReset">画面をクリア</button>`;
 host.prepend(bar,p);
 const [left,right]=bar.children;
 function change(pure){
 normal.hidden=pure;p.hidden=!pure;
 left.setAttribute('aria-pressed',String(!pure));right.setAttribute('aria-pressed',String(pure));
 }
 left.onclick=()=>change(false);right.onclick=()=>change(true);
 const q=x=>p.querySelector(x),file=q('input[type=file]'),range=q('input[type=range]'),go=q('#pureRun'),link=q('a'),status=q('[role=status]'),[src,dst]=p.querySelectorAll('img');
// 2026-12-21 追加 持ち込み設定は明示的に選んだグループだけに保存
 const group=()=>ctx().groups?.find(g=>String(g.id)===String(ctx().groupId));
 const panel=document.createElement('div');
 panel.id='tcGroupConvert';
 panel.innerHTML=`<b></b><small></small>
 <button type="button" class="menu_button" id="tcSendExact">変換結果をそのままチャットに追加</button>
 <button type="button" class="menu_button" id="tcUse">このグループの /sd に適用</button>
 <button type="button" class="menu_button" id="tcOff">通常の /sd に戻す</button>
 <small>適用後は /sd に続く文で追加の指示を置き換えます。「/sd 同じ設定」で保存した指示を使います。設定は解除するまで有効です。</small>`;
 p.insertBefore(panel,q('#pureReset'));
 const use=q('#tcUse'),off=q('#tcOff'),exact=q('#tcSendExact');
 let resultCaption='',posted=false,working=false;
 function redraw(){
 const g=group(),v=g&&db().groupImages?.[g.id];
 panel.querySelector('b').textContent=g?'対象：'+g.name:'グループを開くと連携できます';
 panel.querySelector('small').textContent=v?'適用中 ｜ '+v.styleName+'・変換強度 '+v.amount+'% ｜ '+(v.extra||'指示なし'):'通常の /sd';
 use.disabled=working||!g||src.hidden;exact.disabled=working||!g||dst.hidden||posted;off.disabled=working||!v;
 }
 ctx().eventSource.on(ctx().event_types.CHAT_CHANGED,redraw);
 redraw();
 off.onclick=()=>{const g=group();if(!g||!db().groupImages)return;delete db().groupImages[g.id];save();redraw();status.textContent='通常の /sd に戻しました';};
 use.onclick=async()=>{
 const g=group();if(!g||src.hidden||working)return;
 const mode=q('select').value,extra=q('textarea').value.trim();
 if(mode==='custom'&&!extra){status.textContent='追加の指示を入力してください';return;}
 const config={mode,extra,amount:Number(range.value),w:src.naturalWidth,h:src.naturalHeight,styleName:q('select').selectedOptions[0].text};
 busy(true);
 try{
 config.ref=await resolveSource();
 if(group()?.id!==g.id)throw Error('対象グループが変わりました。もう一度適用してください');
 (db().groupImages??={})[g.id]=config;save();status.textContent=g.name+' に適用しました';
 }catch(e){status.textContent=e.message;}finally{busy(false);}
 };
 exact.onclick=async()=>{
 const g=group();if(!g||working||dst.hidden||posted)return;
 busy(true);
 try{
 await postImage(dst.src.split(',')[1],resultCaption,false);
 posted=true;status.textContent=g.name+' に追加しました';
 }catch(e){status.textContent=e.message;}finally{busy(false);}
 };
 api.groupConvert=async(text,quiet)=>{
 const g=group(),v=g&&db().groupImages?.[g.id];
 if(!v)return null;
 const id=ctx().getCurrentChatId(),extra=(!text.trim()||text.trim()==='同じ設定')?v.extra:text.trim();
 const template=await post('workflow',{file_name:refFlow});
 const graph=pureGraph(template,v.ref,v.w,v.h,v.mode,extra,v.amount,crypto.getRandomValues(new Uint32Array(1))[0]);
 const result=await post('generate',{url:'http://127.0.0.1:8188',prompt:JSON.stringify({prompt:graph})});
 if(group()?.id!==g.id||ctx().getCurrentChatId()!==id)throw Error('チャットが変わったため追加を中止しました');
 return postImage(result.data,extra||v.styleName,quiet);
 };

 // 2026-12-23 CORSを変更せず、input直下の画像を明示的に選んで使えるようにする。
 const existing=q('#tcInPlace');
 const resolveSource=async()=>{
  if(!existing.checked)return upload(src.src);
  const name=src.dataset.filename;
  if(!name||/[\\/:]/.test(name)||! /\.(png|jpe?g|webp)$/i.test(name))throw Error('input直下の画像を選んでください');
  return name;
 };
 existing.onchange=()=>{clear();redraw();status.textContent=existing.checked?'input直下の同名ファイルを使用します。選択した画像と同じことを確認してください。':'';};
 const clear=()=>{posted=false;dst.hidden=link.hidden=true;dst.removeAttribute('src');link.removeAttribute('href');};
 const busy=v=>{working=v;for(const x of p.querySelectorAll('button,input,select,textarea'))x.disabled=v;go.disabled=v||src.hidden;redraw();};
 q('#pureOpen').onclick=()=>file.click();
 q('#pureReset').onclick=()=>{clear();existing.checked=false;src.hidden=true;src.removeAttribute('src');file.value='';q('textarea').value='';status.textContent='';go.disabled=true;redraw();};
 range.oninput=()=>q('output').textContent=range.value+'%';
 file.onchange=async()=>{
 const f=file.files[0];if(!f)return;
 busy(true);clear();src.hidden=true;status.textContent='読み込み中…';
 try{await display(src,await raster(f));src.dataset.filename=f.name;src.hidden=false;status.textContent=f.name+(existing.checked?'（input直下の同名画像を使用）':'');}
 catch(e){status.textContent=e.message;}
 finally{file.value='';busy(false);}
 };
 async function post(action,data){
 if(action==='workflow'&&data.file_name===refFlow)return loadTemplate();
 const res=await fetch('/api/sd/comfy/'+action,{method:'POST',headers:ctx().getRequestHeaders(),body:JSON.stringify(data)});
 if(!res.ok)throw Error('ComfyUI接続とワークフローを確認してください（'+res.status+'）');
 return res.json();
 }
 go.onclick=async()=>{
 if(src.hidden||go.disabled)return;
 busy(true);clear();status.textContent='ローカルで変換中…';
 try{
 const template=await post('workflow',{file_name:refFlow});
 const graph=pureGraph(template,'',src.naturalWidth,src.naturalHeight,q('select').value,q('textarea').value,range.value,crypto.getRandomValues(new Uint32Array(1))[0]);
 graph[60].inputs.image=await resolveSource();
 const result=await post('generate',{url:'http://127.0.0.1:8188',prompt:JSON.stringify({prompt:graph})});
 await display(dst,'data:image/png;base64,'+result.data);
 resultCaption=q('textarea').value.trim()||q('select').selectedOptions[0].text;link.href=dst.src;link.download='tatkana_'+Date.now()+'.png';dst.hidden=link.hidden=false;status.textContent='変換完了';
 }catch(e){status.textContent=e.message;}
 finally{busy(false);}
 };
}

function mount(){
 const c=ctx(),ev=c.eventSource,t=c.event_types;
 ev.on(t.CHARACTER_DUPLICATED,({oldAvatar,newAvatar})=>move(oldAvatar,newAvatar,true));
 ev.on(t.CHARACTER_RENAMED,(a,b)=>move(a,b,false));
 ev.on(t.CHARACTER_DELETED,({character})=>remove(character.avatar));
 for(const k of ['CHAT_CHANGED','CHARACTER_EDITED','CHARACTER_PAGE_LOADED','APP_READY'])if(t[k])ev.on(t[k],init);
 init();
 const box=document.createElement('div');
 box.id='tatkanaCM';
 box.innerHTML=`<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>⚗ キャラクターマネージャー 2.0.0-beta.2</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
 <div class="inline-drawer-content"><div class="cmPanel">
 <div class="cmLine"><select id="tcWho"></select><button class="menu_button" id="tcRefresh">再読込</button></div>
 <small id="tcId"></small><div id="tcFields"></div>
 <label><input type="checkbox" id="tcPin"> グループの画像生成でこの人を優先</label>
 <small>未指定時は直前のキャラを使用。音声はTTS全体の有効化が必要です。</small>
 <div class="cmLine"><button class="menu_button" id="tcSave">設定を保存</button><button class="menu_button" id="tcUndo">変更を戻す</button></div><div id="tcStatus" role="status"></div>
 </div></div></div>`;
 document.querySelector('#extensions_settings2,#extensions_settings').append(box);
 // 2026-12-23 追加 会話モードは現在のグループ単位で即時保存。画像・音声設定とは独立。
 const section=document.createElement('section');
 section.innerHTML='<label>会話モード · <strong></strong><select class="text_pole"><option value="normal">通常（司会の発言を再掲）</option><option value="free">自由会話（再掲なし）</option><option value="experiment">実験（日本語指定のみ）</option></select></label><label><input type="checkbox" class="tcRepeatGuard"> 反復抑制（このグループ）</label><small>ONで同じ語句の連続を抑制。異常な反復は1回だけ再生成します。</small><br><small>ローカルOllamaの通常生成用。変更は自動保存。比較は新規チャットで。</small><hr>';
 box.querySelector('.inline-drawer-content').prepend(section);
 const modeSelect=section.querySelector('select');
 // 2026-12-23 追加 会話モードとは独立してグループ単位で反復抑制を保存。
 const guard=section.querySelector('.tcRepeatGuard');
 guard.onchange=()=>{
  if(!ctx().groupId||modeSelect.dataset.group!==String(ctx().groupId))return showMode();
  (db().repeatGuards??={})[ctx().groupId]=guard.checked;
  save();
 };
 function showMode(){
  const group=ctx().groups?.find(g=>String(g.id)===String(ctx().groupId));
  section.hidden=!group;
  if(!group)return;
  section.querySelector('strong').textContent=group.name;
  guard.checked=db().repeatGuards?.[group.id]===true;
  modeSelect.dataset.group=String(group.id);
  modeSelect.value=db().groupModes?.[group.id]||'normal';
 }
 modeSelect.onchange=()=>{
  if(!ctx().groupId||modeSelect.dataset.group!==String(ctx().groupId))return showMode();
  (db().groupModes??={})[ctx().groupId]=modeSelect.value;
  save();
 };
 for(const key of ['CHAT_CHANGED','APP_READY'])if(t[key])ev.on(t[key],showMode);
 box.querySelector('.inline-drawer-toggle').addEventListener('click',showMode);
 showMode();
 mountPure(box);
 // 2026-12-21 変更 保存成功だけ3秒後に消し、新しい通知は残す
 const q=id=>box.querySelector('#tc'+id);
 let statusTimer;
 function say(message, delay=0){
  clearTimeout(statusTimer);
  q('Status').textContent=message;
  if(delay)statusTimer=setTimeout(()=>{q('Status').textContent='';},delay);
 }
 let lists={},a,controls={};
 function fill(s,opts,value){
 s.replaceChildren();for(const [k,v] of opts)s.add(new Option(v,k));
 if(value&&!opts.some(o=>o[0]===value))s.add(new Option('未検出：'+value,value));s.value=value||'';
 }
 function render(){
 a=q('Who').value;const r=card(a);q('Fields').replaceChildren();controls={};q('Save').disabled=!r;if(!r)return;
 q('Id').textContent='ID  '+r.id.slice(0,8)+'　／　'+a;
 q('Pin').checked=db().target===a;
 const add=(k,title,arr,def='共通設定を使用',value=r[k])=>{
 const label=document.createElement('label'),s=document.createElement('select');
 label.textContent=title;
 // 2026-12-23 追加 端末固有のファイル名は任意入力。モデル名には U: または C: を付ける。
 if(['audio','ttsModel','ttsFlow','ref','model'].includes(k)){
  const input=document.createElement('input'),list=document.createElement('datalist');
  input.className='text_pole';input.placeholder=k==='model'?'U:拡散モデル / C:チェックポイント':def;
  input.value=value||'';list.id='tatkana-options-'+k;input.setAttribute('list',list.id);
  for(const item of arr)list.append(Array.isArray(item)?new Option(item[1],item[0]):new Option(item,item));
  label.append(input,list);q('Fields').append(label);controls[k]=input;return;
 }
 if(arr.length>24){
 const search=document.createElement('input');search.type='search';search.className='text_pole';search.placeholder='候補を絞り込む（'+arr.length+'件）';
 search.oninput=()=>{for(const o of s.options)o.hidden=!!o.value&&!o.text.toLowerCase().includes(search.value.toLowerCase());};
 label.append(search);
 }
 label.append(s);q('Fields').append(label);
 fill(s,[['',def],...arr.map(x=>Array.isArray(x)?x:[x,x])],value);controls[k]=s;
 };
 add('profile','会話 ・ 接続プロファイル（ローカルOllama / MMC）',(ext().connectionManager?.profiles||[]).map(p=>p.name),'既定',mm()?.[a]);
 add('sound','音声 ・ 読み上げ',[['on','ON　個別指定'],['off','OFF']],'TTS設定に従う');
 add('audio','参照音声 ・ ComfyUI input',lists.audio||[],'選択してください');
 add('ttsFlow','音声ワークフロー',lists.speech||[],'夜ふかし座談会（標準）');
 add('ttsModel','Irodori モデル',lists.tts||[],'ワークフローに従う');
 add('picture','画像 ・ 生成',[['off','OFF']],'ON');
 add('workflow','画像ワークフロー',lists.flows||[]);
 add('model','画像モデル',[...(lists.unet||[]).map(x=>['U:'+x,'UNET ｜ '+x]),...(lists.ckpt||[]).map(x=>['C:'+x,'CKPT ｜ '+x])],'ワークフローに従う');
 // 2026-12-21 追加 参照方法と強度
 add('refMode','画像の参照元',[['avatar','キャラクターのアイコン'],['file','PCから画像を選択'],['input','ComfyUI input の画像']],'参照なし',r.refMode??(r.ref?'input':''));
 const pick=document.createElement('input'),preview=document.createElement('img'),caption=document.createElement('small');
 pick.type='file';pick.accept='image/png,image/jpeg,image/webp';pick.style.width='100%';
 preview.style.cssText='max-height:150px;max-width:100%;object-fit:contain;margin:6px auto';preview.alt='参照画像';
 // 2026-12-21 修正 本体CSSで非表示のfile入力を専用ボタンで開く
 const browse=document.createElement('button');
 browse.type='button';browse.id='tcBrowse';browse.className='menu_button';browse.textContent='PCの画像ファイルを開く…';
 browse.onclick=()=>pick.click();
 pick.hidden=true;
 q('Fields').append(browse,pick,caption,preview);
 let serial=0;
 pick.onchange=async()=>{
 const f=pick.files[0];if(!f)return;
 const n=++serial;pick.pending=true;
 try{const data=await raster(f);if(n!==serial)return;pick.data=data;pick.label=f.name;showRef();if(local.refMode.value==='file')caption.textContent=f.name+'（保存前）';}
 catch(err){if(n===serial){pick.value='';say(err.message);}}
 finally{if(n===serial)pick.pending=false;}
 };
 add('ref','ComfyUI input',lists.images||[],'選択してください');
 const strength=document.createElement('input'),scaleLabel=document.createElement('label'),scaleTitle=document.createElement('span');
 strength.type='range';strength.min='5';strength.max='90';strength.value=r.strength||38;strength.style.width='100%';
 strength.oninput=()=>scaleTitle.textContent='参照強度　'+strength.value+'%　（高いほど元の構図を残す）';strength.oninput();
 scaleLabel.append(scaleTitle,strength);q('Fields').append(scaleLabel);controls.strength=strength;
 const local=controls;
 function showRef(){
 const mode=local.refMode.value;
 local.ref.parentElement.hidden=mode!=='input';browse.hidden=mode!=='file';
 caption.hidden=mode!=='file';caption.textContent=pick.label||r.fileLabel||'上のボタンから選択してください。チャット添付は対象外です。PNG・JPEG・WebP / 32MBまで';
 preview.hidden=!(mode==='avatar'||(mode==='file'&&pick.data));
 if(mode==='avatar')preview.src=avatarURL(a);else if(mode==='file'&&pick.data)preview.src=pick.data;
 scaleLabel.hidden=!mode;
 if(mode&&['','Z-Image-Turbo-BF16.json'].includes(local.workflow.value)){
 if(!Array.from(local.workflow.options).some(o=>o.value===refFlow))local.workflow.add(new Option(refFlow,refFlow));
 local.workflow.value=refFlow;
 }
 if(!mode&&local.workflow.value===refFlow)local.workflow.value='';
 }
 local.refMode.onchange=showRef;showRef();local.refMode.pick=pick;

 // 2026-12-21 追加 画風・容姿をカード別に編集
 add('style','画風（ /sd 内の指定が優先）',[['anime','アニメ風'],['photo','実写風']],'指定なし');
 const label=document.createElement('label'),area=document.createElement('textarea');
 label.textContent='画像生成用の容姿（日本語・英語）';area.rows=5;area.className='text_pole';
 area.value=r.appearance??looks[ctx().characters.find(x=>x.avatar===a)?.name]??'';
 area.placeholder='例：黒髪のボブ、細い眼鏡';controls.appearance=area;label.append(area);q('Fields').append(label);
 const tip=document.createElement('small');tip.textContent='例　/sd 玲奈が浜辺を散歩、アニメ風　｜　名前指定はグループの優先設定より先に適用します。';q('Fields').append(tip);
 const sync=()=>{for(const k of ['audio','ttsFlow','ttsModel'])controls[k].disabled=controls.sound.value!=='on';for(const k of ['workflow','model','ref','strength','refMode','style','appearance'])controls[k].disabled=controls.picture.value==='off';};
 controls.sound.onchange=controls.picture.onchange=sync;sync();
 }
 async function refresh(){
 init();say('候補を確認中…');
 const chars=ctx().characters.filter(x=>x?.avatar);
 fill(q('Who'),chars.map(x=>[x.avatar,x.name+'　·　'+x.avatar]),active()||chars[0]?.avatar);
 try{
 lists=await candidates();say(lists.unet?.length?'候補を更新しました':'ComfyUI候補未取得。接続・CORSを確認。ファイル名は手入力できます。');
 }catch(e){say('候補取得エラー '+e.message);}
 render();
 }
 q('Who').onchange=()=>{render();say('')};q('Refresh').onclick=refresh;q('Undo').onclick=()=>{render();say('保存済みの内容に戻しました')};
 q('Save').onclick=async()=>{
 const r=card(a),m=mm();if(!r||!m)return say('キャラクターを再確認してください');
 const v=Object.fromEntries(Object.entries(controls).map(([k,s])=>[k,s.value]));
 if(v.sound==='on'&&!v.audio)return say('参照音声を選んでください');
 // 2026-12-21 変更 参照なしに戻しても保存したファイルを再利用可能
 if(v.model&&!/^[UC]:.+/.test(v.model))return say('モデル名の先頭に U: または C: を付けてください');
 const pick=controls.refMode.pick;
 if(v.refMode==='input'&&!v.ref)return say('ComfyUI input の画像を選んでください');
 if(v.refMode==='file'){
 if(pick.pending)return say('画像を読み込み中です');
 if(!pick.data&&!r.fileRef){pick.previousElementSibling.focus();return say('「PCの画像ファイルを開く…」から選んでください');}
 }
 if(v.refMode&&(!v.workflow||v.workflow==='Z-Image-Turbo-BF16.json'))return say('参照画像用ワークフローを選んでください');
 if(!v.refMode&&v.workflow===refFlow)return say('参照元を指定してください');
 if(v.refMode==='file'&&pick.data){
 const before=controls;q('Save').disabled=true;
 try{v.fileRef=await upload(pick.data);v.fileLabel=pick.label;}
 catch(err){return say(err.message);}
 finally{q('Save').disabled=false;}
 if(controls!==before||card(a)!==r)return say('キャラが変わったため保存を中止しました');
 pick.data=null;pick.nextElementSibling.textContent=v.fileLabel;pick.value='';
 }

 // 2026-12-23 変更 未取得の音声候補は手入力を許可。
 if(v.profile)m[a]=v.profile;else delete m[a];delete v.profile;
 const legacy=ext().multi_model_chat?.legacyNameProfiles;if(legacy)delete legacy[ctx().characters.find(x=>x.avatar===a)?.name];
 Object.assign(r,v);
 for(const el of document.querySelectorAll('#rm_group_members .mmc-profile-select')){
 const row=el.closest('[data-chid],[chid]');
 const idx=row?.getAttribute('data-chid')??row?.getAttribute('chid');
 if(ctx().characters[idx]?.avatar===a)el.value=m[a]||'';
 }
 if(q('Pin').checked)db().target=a;else if(db().target===a)delete db().target;
 save();say('保存しました　次の生成から反映',3000);
 };
 box.querySelector('.inline-drawer-toggle').addEventListener('click',()=>{if(!box.querySelector('.inline-drawer-content').offsetHeight||!a)refresh()},{capture:true});
}
// 2026-12-23 追加 外部拡張として各機能を登録。
jQuery(()=>{
 mount();
 installChat(ctx,mm);
 installImages(api);

});



// 2026-12-23 標準TTSが保存済みのプロバイダーを復元する前に登録。
export async function registerVoice(){
 if(ext().disabledExtensions?.includes('tts'))return;
 try{await installVoice(ctx,voice);}catch(e){console.warn('[tatkana] TTS未登録',e);}
}
