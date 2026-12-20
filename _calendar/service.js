'use strict';
const {isDeepStrictEqual:eq}=require('node:util');
const {check,id,fromEvent,fromTask,scan,reconcile,signature}=require('./sync');
const google=require('./google');
const modes=['google','flowhub','both','off'];
const one=(items,key)=>{
    const matches=items.filter(t=>t.id===key);
    check(typeof key==='string' && key && matches.length<=1,'duplicate');
    return matches[0];
};
const allowedErrors=['missing','unsupported','ownership','unconfirmed','invalid','duplicate','reminder','stale','reauth','calendar','busy','limit','scope','push'];
const reason=e=>allowedErrors.includes(e.code)?e.code:'provider';
function visible(a={}) {
    if(!a.active) return {connected:false};
    const links=a.links.map(({taskId,eventId,status,conflict,mute})=>({taskId,eventId,status,conflict,mute}));
    return {connected:true,paused:!!a.paused,readOnly:!!a.readOnly,email:a.email,mode:a.mode,links,error:a.error,last:a.last,
        generation:a.generation,events:(a.events||[]).filter(e=>!links.some(l=>l.eventId===e.id))};
}
function revision(stamp) {
    return new Date(stamp.seconds*1000).toISOString().slice(0,19)+'.'+String(stamp.nanoseconds).padStart(9,'0')+'Z';
}
async function push(uid,a,doc,stamp) {
    if(!process.env.CALENDAR_PUSH_UIDS?.split(',').includes(uid)) return;
    const secret=process.env.CALENDAR_PUSH_SECRET;
    const url=process.env.CALENDAR_PUSH_URL;
    check(secret?.length>=32 && url?.startsWith('https://'),'push');
    const post=async body=>{
        const res=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
            headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({uid,...body})});
        check(res.ok,'push');
        return res.json();
    };
    if(!(await post({})).active || !doc.exists) return;
    const items=[];
    for(const t of doc.data().items||[]) {
        const r=t.reminder;
        if(!r?.enabled || r.completed || r.dismissed || t.completed) continue;
        if(a.active && a.links.some(l=>l.mute===signature(t) || (a.mode==='off' && l.taskId===t.id && l.status!=='missing'))) continue;
        items.push({text:t.text.slice(0,140),startDate:t.startDate,endDate:t.endDate,datetime:r.datetime,
            frequency:r.frequency,stage:r.stage,leadMinutes:r.leadMinutes});
    }
    await post({items,revision:revision(doc.updateTime)+':'+revision(stamp)});
}
function service(db,provider=google.provider,notify=push) {
    async function deliver(ref) {
        const [doc,snapshot]=await db.getAll(db.doc('users/'+ref.id+'/data/todos'),ref);
        const state=snapshot.data();
        if(!state?.pendingPush) return;
        await notify(ref.id,state,doc,snapshot.updateTime);
        await db.runTransaction(async tx=>{
            const current=(await tx.get(ref)).data();
            if(current.pendingPush===state.pendingPush) tx.update(ref,{pendingPush:null});
        });
    }
    const refFor=uid=>db.collection('calendarPrivate').doc(uid);
    async function run(uid,input) {
        const ref=refFor(uid),todos=db.doc('users/'+uid+'/data/todos');
        const lock=id(),action=input.action;
        const a=await db.runTransaction(async tx=>{
            const data=(await tx.get(ref)).data();
            check(data?.active && data.generation===input.generation,'stale');
            check(!(data.until>Date.now()),'busy');
            tx.update(ref,{lock,until:Date.now()+170000});
            return data;
        });
        const guard=async tx=>{
            const doc=tx?await tx.get(ref):await ref.get();
            check(doc.get('lock')===lock && doc.get('until')>Date.now(),'busy');
        };
        const save=async (fn=()=>{})=>db.runTransaction(async tx=>{
            await guard(tx);
            await fn(tx);
            check(Buffer.byteLength(JSON.stringify(a))<800000,'limit');
            tx.set(ref,{...a,lock,until:Date.now()+170000});
        });
        const finish=async()=>{
            a.pendingPush=id();
            await save();
            await deliver(ref);
        };
        try {
            if(action==='disconnect') {
                if(input.revoke && a.secret) {
                    try { await google.revoke(uid,a.secret); } catch { a.revokeFailed=true; }
                }
                a.active=false;a.events=[];a.cursor=null;
                delete a.secret;delete a.email;
                for(const link of a.links) {link.mute=null;delete link.conflict;}
                await finish();
                return {connected:false,revokeFailed:!!a.revokeFailed};
            }
            if(action==='pause') {
                a.paused=true;
                for(const l of a.links) l.mute=null;
                await finish();return visible(a);
            }
            if(action==='resume') a.paused=false;
            if(a.paused) return visible(a);
            if(action==='mode') {
                check(modes.includes(input.mode));a.mode=input.mode;
            }
            if(action==='unlink') {
                a.links=a.links.filter(l=>l.taskId!==input.taskId);
                await finish();return visible(a);
            }
            const api=await provider(uid,a,guard,async()=>{
                check(!a.creating,'calendar');
                a.creating=true;
                await save();
            });
            a.creating=false;
            await save();
            const items=(await todos.get()).data()?.items||[];
            if(['export','import','link'].includes(action)) {
                check(a.links.length<150,'limit');
                if(action==='export') {
                    const t=one(items,input.taskId);
                    check(t && !t.completed && eq(input.preview,fromTask(t)),'stale');
                    check(!a.links.some(l=>l.taskId===t.id),'duplicate');
                    a.links.push({taskId:t.id,eventId:id(),proof:id(),pending:true,base:input.preview,status:'pending'});
                    await save();
                } else {
                    const e=a.events.find(e=>e.id===input.eventId && e.etag===input.etag);
                    check(e && !a.links.some(l=>l.eventId===e.id),'stale');
                    const current=await api.get(e.id);
                    check(current?.etag===e.etag,'stale');
                    const base=fromEvent(current);
                    if(action==='link') {
                        const t=one(items,input.taskId);
                        check(t && !a.links.some(l=>l.taskId===t.id) && eq(input.preview,fromTask(t)),'stale');
                        // Linking explicitly keeps the selected To-do title and times.
                        a.links.push({taskId:t.id,eventId:e.id,base,status:'pending'});
                        await save();
                    } else {
                        const task={id:id(),text:base.text,startDate:base.range.start,endDate:base.range.end,
                            completed:false,calendarBlock:base.range.start.length===16,reminder:null,subtasks:[],createdAt:new Date().toISOString()};
                        a.links.push({taskId:task.id,eventId:e.id,base,status:'pending'});
                        try {
                            await save(async tx=>{
                                const old=(await tx.get(todos)).data()?.items||[];
                                check(!one(old,task.id),'duplicate');
                                tx.set(todos,{items:[task,...old]},{merge:true});
                            });
                        } catch(e) {a.links.pop();throw e;}
                        items.unshift(task);
                    }
                }
            }
            const events=new Map(a.events.map(e=>[e.id,e]));
            const changed=new Set();
            const cursor=await scan(api.list,a.cursor,async (batch,reset)=>{
                if(reset) {
                    events.clear();
                    for(const link of a.links) changed.add(link.eventId);
                }
                for(const e of batch) {
                    changed.add(e.id);
                    events.delete(e.id);
                    try { events.set(e.id,{id:e.id,etag:e.etag,...fromEvent(e)}); } catch {}
                }
                check(events.size<=650,'limit');
            });
            a.events=[...events.values()];
            a.cursor=cursor;
            let failed=false;
            for(const link of [...a.links]) {
                try {
                    const t=one(items,link.taskId);
                    if(!t) {a.links.splice(a.links.indexOf(link),1);continue;}
                    if(link.status==='missing') continue;
                    const fingerprint=JSON.stringify([fromTask(t),signature(t),a.mode]);
                    if(action==='auto' && !changed.has(link.eventId) && link.status==='ok' &&
                        link.fingerprint===fingerprint && !a.error) continue;
                    const resolve=action==='resolve' && link.taskId===input.taskId?input:null;
                    const result=await reconcile(api,link,t,a.mode,resolve);
                    link.status=result.status;
                    link.mute=result.mute||null;
                    delete link.conflict;
                    if(result.status==='conflict') link.conflict=result;
                    if(result.status!=='ok') continue;
                    const next=result.task;
                    const previous={...link};
                    Object.assign(link,{pending:false,etag:result.etag,base:result.base,
                        fingerprint:JSON.stringify([result.base,signature(next),a.mode])});
                    if(!eq(t,next)) {
                        try {
                            await save(async tx=>{
                                const latest=(await tx.get(todos)).data().items;
                                const row=one(latest,t.id);
                                check(row && eq(fromTask(row),fromTask(t)) && eq(row.reminder,t.reminder) &&
                                    row.completed===t.completed && row.calendarBlock===t.calendarBlock,'stale');
                                const update={...row,text:next.text,startDate:next.startDate,endDate:next.endDate};
                                if(next.reminder) update.reminder=next.reminder;
                                tx.update(todos,{items:latest.map(x=>x===row?update:x)});
                            });
                        } catch(e) {Object.assign(link,previous);throw e;}
                    }
                } catch(e) {
                    link.status=reason(e);link.mute=null;failed=true;
                    if(['reauth','busy'].includes(link.status)) throw e;
                }
            }
            a.dirty=false;
            a.error=failed?'partial':null;
            if(!failed) a.last=Date.now();
            a.attempts=0;a.retryAt=0;
            await finish();
            return visible(a);
        } catch(e) {
            a.error=reason(e);
            if(!['duplicate','invalid','stale'].includes(a.error)) {
                for(const l of a.links) if(a.mode!=='off') l.mute=null;
                a.attempts=(a.attempts||0)+1;
                a.retryAt=Date.now()+Math.min(3600000,30000*2**Math.min(7,a.attempts));
            }
            try {await finish();} catch {}
            throw e;
        } finally {
            await db.runTransaction(async tx=>{
                if((await tx.get(ref)).get('lock')===lock) tx.update(ref,{until:0,lock:null});
            });
        }
    }
    return {run,refFor,deliver};
}
module.exports={service,visible,reason,revision};
