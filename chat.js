import {ui} from './ui.js';
// 2026-12-23 追加 標準版の生成イベントと、対象リクエストに限定したローカルOllama接続。
const local = url => /^http:\/\/(127\.0\.0\.1|localhost):11434\/v1\/?$/.test(url);
export function installChat(ctx, profiles) {
    const {eventSource: bus, eventTypes: events} = ctx();
    let kind, pending;
    bus.on(events.GENERATION_AFTER_COMMANDS, (type, options, dry) => {
        if (!dry) kind = {type:type || 'normal', automatic:options?.automatic_trigger, schema:options?.jsonSchema};
    });
    const reset = () => { pending = kind = undefined; };
    for (const key of ['CHAT_CHANGED','GENERATION_ENDED','GENERATION_STOPPED']) if(events[key])bus.on(events[key],reset);
    bus.on(events.GENERATE_AFTER_DATA, (data,dry) => {
        if (dry) return;
        pending = undefined;
        const c=ctx();
        if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || !kind || !['normal','swipe','regenerate'].includes(kind.type) || kind.schema || data.json_schema ||
            c.mainApi!=='textgenerationwebui' || data.api_type!=='generic' || !local(data.api_server) ||
            !c.characters[c.characterId]?.avatar || typeof data.prompt!=='string') return;
        const a=c.characters[c.characterId].avatar;
        const s=c.extensionSettings;
        const profile=profiles()[a] || s.multi_model_chat?.groupDefaults?.[c.groupId];
        const p=s.connectionManager?.profiles?.find(x=>x.name===profile);
        // 2026-12-23 未割当・通常設定では標準の送信処理を維持。
        const mode=s.tatkanaCM?.groupModes?.[c.groupId];
        const selected=p?.api==='generic' && p.model && local(p['api-url']);
        if(!selected && !(c.groupId && (mode==='free'||mode==='experiment'||s.tatkanaCM?.repeatGuards?.[c.groupId])))return;
        if(selected)data.model=p.model;
        if(!data.model)return;
        pending={data,c,kind,avatar:a};
    });
    // 2026-12-23 標準版に応答差し替えイベントがないため、生成直前に一致したPOSTだけを扱う。
    const original=window.fetch;
    window.fetch=async function(input,init){
        if (!pending || input!=='/api/backends/text-completions/generate'||init?.method!=='POST'||
            typeof init.body!=='string'||init.body!==JSON.stringify(pending.data)) return original.apply(this,arguments);
        const job=pending;
        pending=undefined;
        const current=ctx();
        if(current.chat!==job.c.chat || current.groupId!==job.c.groupId || current.characters[current.characterId]?.avatar!==job.avatar)
            throw Error(ui("会話対象が変わったため生成を中止しました", "Chat target changed. Generation cancelled."));
        const result=await answer(job.c,job.kind,job.data,init);
        if(job.data.stream) return new Response('data: '+JSON.stringify(result)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
        return Response.json(result);
    };
}
async function answer(c,kind,data,abortController){
    const {groupId:selected_group,characters,characterId:this_chid,extensionSettings:extension_settings,maxContext:max_context}=c;
    const cafeGroup = selected_group != null && selected_group !== '';
    const cafeDirect = !cafeGroup;
    const chat=c.chat.slice();
    if(kind.type==='swipe' && !chat.at(-1)?.is_user)chat.pop();
    if(cafeGroup && kind.automatic && !chat.some(m=>!m.is_system&&m.mes?.trim()) && extension_settings.tatkanaCM?.groupModes?.[selected_group]!=='experiment')
        chat.push({name:c.name1,is_user:true,mes:'最近の出来事や好きなことを一つ具体的に話して座談会を始めてください。'});


    const speaker = characters[this_chid].name;
    const latest = [...chat].reverse().find(m => m.is_user && !m.is_system && m.mes?.trim());
    const focus = latest ? '\n直近のユーザー発言（' + latest.name + '）を再掲：' + latest.mes.slice(-1800) : '';
    // 2026-12-23 追加 グループ別の会話モード。個別チャットと未設定のグループは従来通り。
    const mode = cafeGroup ? extension_settings.tatkanaCM?.groupModes?.[selected_group] : 'normal';
    // 2026-12-23 追加 同じ発言内の異常な連続反復を検出。短い相づちや区切り線は除外。
    const guard = cafeGroup && extension_settings.tatkanaCM?.repeatGuards?.[selected_group] === true;
    const isLoop = value => {
        const compact = value.normalize('NFKC').replace(/[\s\p{P}]/gu, '');
        return /([\p{L}\p{N}]{4,48})\1{4,}|([\p{L}\p{N}]{1,3})\2{11,}/u.test(compact);
    };
    const experiment = mode === 'experiment';
    const free = mode === 'free';
    const instruction = experiment ? '日本語で会話してください。' : 'あなたは' + speaker + '。設定の個性と口調を守り、日本語で自分の台詞だけを二、三文で返す。英訳・下書き・分析・名前の見出しは出さない。'
        + (free ? '' : cafeGroup ? '司会の直近の質問や意見にまず直接答えてから、必要なら他の参加者にも触れる。ほかの人の発言をユーザーの発言と混同しない。' : '目の前の相手と一対一で話す。座談会設定は背景情報だけ。現在この場には相手とあなたしかいない。相手の最新の発言に直接答え、その相手にだけ話す。第三者への呼びかけや質問は禁止。');
    // 2026-12-19 追加：Muse-Glimmer は think 非対応。ATEM のユーザー宛て回答から生成を開始する。
    const muse = /^muse-glimmer(?:[-:]|$)/i.test(data.model);
    // 2026-12-23 変更 実験ではカード・共通プロンプト・司会の再掲を除き、発言と話者だけを渡す。
    const transcript = [];
    if (experiment) {
        let remaining = Math.max(256, Math.floor(((Number(max_context) || 8192) - (data.max_tokens || 350)) * 0.55));
        for (let i = chat.length - 1; i >= 0 && remaining > 0; i--) {
            const m = chat[i];
            if (m.is_system || typeof m.mes !== 'string' || !m.mes.trim()) continue;
            const label = m.is_user ? 'ユーザー' : characters.find(c => c?.avatar === m.original_avatar)?.name || m.name;
            const line = label + '：' + m.mes.trim();
            if (line.length > remaining && transcript.length) break;
            transcript.unshift(line.slice(0, remaining));
            remaining -= line.length + 1;
        }
        if (!transcript.length) throw new Error(ui("実験モードでは最初にお題を入力してください。", "Enter a topic first in experiment mode."));
    }
    const userText = experiment ? transcript.join('\n') + '\n' + speaker + '：' : data.prompt + (free ? '' : focus) + (cafeDirect ? '\n一対一の会話です。ユーザーにだけ返事をしてください。' : '');
    const messages = [{ role: 'system', content: instruction }, { role: 'user', content: userText }];
    // 2026-12-19 追加：Museの座談会では最新の話者と話題を明示し、自分の反復を防ぐ。
    // 2026-12-23 変更 実験はMuse専用の指示・再試行なし。自由会話では司会の再掲なし。
    const roundtable = muse && cafeGroup && !experiment;
    const recent = roundtable ? chat.filter(m => !m.is_system && m.mes?.trim()).slice(-10) : [];
    const normalize = value => value.normalize('NFKC').replace(/[\s\p{P}]/gu, '');
    const previous = new Set(recent.filter(m => !m.is_user && m.name === speaker).map(m => normalize(m.mes)));
    // 2026-12-19 変更：最初の発言には「最後の発言に反応」の指示を付けない。
    const cue = roundtable && !free && recent.length ? '\n直近の会話（古い順）\n' + recent.slice(-4).map(m =>
        (m.is_user ? '司会' : m.name) + '：' + m.mes.slice(-240)).join('\n')
        + '\n今は' + speaker + 'の番。最後の発言の具体的な内容に反応し、自分の新しい意見を一つ述べる。前の台詞は繰り返さない。' : '';
    // 2026-12-19 変更：重複した場合だけ指示を変えて再送する。通常は一回で終了。
    for (let attempt = 0; ; attempt++) {
        const retry = attempt && !guard ? '\n前と同じ返答でした。別の点を選び、自分ならどうするか話してください。' : '';
        const request = muse ? {
            raw: true,
            prompt: '<|start|>system<|message|>' + instruction + '<|eot|><|start|>user<|message|>' +
                (userText + cue + retry).replace(/<\|[^|]*\|>/g, '') + '<|eot|><|start|>assistant to=user<|message|>',
        } : { think: false, messages };
        // 2026-12-19 変更：通常は従来のチャットAPI、Museのみ整形済み入力を使用。
        const reply = await fetch('http://127.0.0.1:11434/api/' + (muse ? 'generate' : 'chat'), {
            method: 'POST', signal: abortController.signal, credentials: 'omit',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: data.model, stream: false, ...request,
                options: { num_ctx: Number(max_context) || 8192, num_predict: data.max_tokens || 350,
                    // 2026-12-23 追加 再試行は指示文を変えず、抑制を強める。
                    ...(guard ? { repeat_last_n: 128, repeat_penalty: attempt ? 1.22 : 1.12 } : {}),
                    temperature: data.temperature, top_p: data.top_p, stop: data.stop },
            }),
        });
        const result = await reply.json();
        // 2026-12-19 変更：モデルごとの回答本文だけを取り出す。
        const text = (muse ? result.response : result.message?.content)?.trim();
        if (!reply.ok || !text) throw new Error(result.error || ui("Ollama: 返信本文が空です (", "Ollama: empty reply (") + result.done_reason + ')');
        // 2026-12-19 追加：直近の自分の台詞と同じなら一度だけ再生成する。
        // 2026-12-23 追加 既存の重複検出と再生成枠を共有し、異常文を履歴へ渡さない。
        if (guard && isLoop(text)) {
            if (attempt) throw new Error(speaker + ui("：連続反復が再発したため、この回答の生成を中止しました。", ": Repetition persisted. Generation stopped."));
            continue;
        }
        if (roundtable && previous.has(normalize(text))) {
            if (attempt) throw new Error(ui("同じ台詞が続いたため、再生成を止めました。", "Duplicate reply. Stopped retrying."));
            continue;
        }
        return { model: result.model, choices: [{ index: 0, text, finish_reason: result.done_reason }] };
    }
}
