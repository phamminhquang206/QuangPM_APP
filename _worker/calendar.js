import google from '../_calendar/google.js';
import sync from '../_calendar/sync.js';
import {readTodos} from './firestore.js';
import {isDeepStrictEqual as equal} from 'node:util';
const {id,check,fromTask,fromEvent,scan,reconcile,signature}=sync;
const sql=(db,q,...args)=>db.prepare(q).bind(...args);
const modes=['google','flowhub','both','off'];
const errors=['auth','scope','stale','invalid','limit','busy','disabled','reauth','duplicate','calendar','ownership','unsupported','reminder','unconfirmed'];
const reason=e=>errors.includes(e.code)?e.code:'provider';
const read=async(db,uid)=>JSON.parse((await sql(db,'SELECT state FROM calendar_accounts WHERE uid=?',uid).first())?.state||'{}');
const publicState=a=>!a.active?{connected:false}:{
    connected:true,sessionOnly:!!a.sessionOnly,email:a.email,generation:a.generation,mode:a.mode,paused:a.paused,readOnly:a.readOnly,
    autoKey:a.autoKey||a.generation,autoNew:a.autoNew!==false,excluded:a.excluded||[],
    error:a.error,last:a.last,pending:a.pending,
    links:a.links.map(({taskId,eventId,status,mute,conflict})=>({taskId,eventId,status,mute,conflict})),
    events:a.events.filter(e=>!a.links.some(l=>l.eventId===e.id))
};
function find(items,key) {
    check(typeof key==='string' && key,'invalid');
    const index=items.findIndex(t=>t.id===key);
    check(index<0 || !items.some((t,i)=>i!==index && t.id===key),'duplicate');
    return index;
}
async function verified(request,env) {
    const authorization=request.headers.get('Authorization');
    check(authorization?.startsWith('Bearer '),'auth');
    const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+env.FIREBASE_API_KEY,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:authorization.slice(7)})
    });
    check(res.ok,'auth');
    const user=(await res.json()).users?.[0];
    check(user?.localId && !user.disabled,'auth');
    const session=request.headers.get('X-Calendar-Session');
    const googleId=user.providerUserInfo?.find(p=>p.providerId==='google.com')?.rawId;
    return {uid:user.localId,authorization,session,googleId};
}
async function callback(url,db) {
    const state=url.searchParams.get('state'),code=url.searchParams.get('code');
    check(state && code,'scope');
    const key=google.digest(state);
    const row=await sql(db,'SELECT * FROM calendar_sessions WHERE id=? AND expires>?',key,Date.now()).first();
    check(row?.verifier,'stale');
    const lock=await sql(db,'UPDATE calendar_sessions SET verifier=NULL WHERE id=? AND verifier IS NOT NULL',key).run();
    check(lock.meta.changes===1,'stale');
    const identity=await google.exchange(code,{...row,readOnly:!!row.extra});
    await sql(db,'UPDATE calendar_sessions SET identity=? WHERE id=?',JSON.stringify(identity),key).run();
}
async function locked(db,uid,fn) {
    const lease=id();
    const result=await sql(db,'UPDATE calendar_accounts SET lease=?,until_ms=? WHERE uid=? AND until_ms<?',
        lease,Date.now()+120000,uid,Date.now()).run();
    check(result.meta.changes===1,'busy');
    try {
        const a=await read(db,uid);
        const guard=async()=>check(await sql(db,'SELECT 1 FROM calendar_accounts WHERE uid=? AND lease=? AND until_ms>?',uid,lease,Date.now()).first(),'busy');
        const save=async()=>{
            const state=JSON.stringify(a);
            check(new TextEncoder().encode(state).length<800000,'limit');
            const active=!!(a.active && !a.paused && a.error!=='reauth');
            const r=await sql(db,'UPDATE calendar_accounts SET state=?,active=?,next_ms=? WHERE uid=? AND lease=?',
                state,Number(active && !a.sessionOnly),Date.now()+Math.min(3600000,90000*2**(a.attempts||0)),uid,lease).run();
            check(r.meta.changes===1,'busy');
        };
        return await fn(a,save,guard);
    } finally {
        await sql(db,'UPDATE calendar_accounts SET lease=NULL,until_ms=0 WHERE uid=? AND lease=?',uid,lease).run();
    }
}
async function pull(a,api) {
    const events=new Map(a.events.map(e=>[e.id,e]));
    const changed=new Set();
    const cursor=await scan(api.list,a.cursor,async(batch,reset)=>{
        if(reset) {events.clear();for(const l of a.links) changed.add(l.eventId);}
        for(const e of batch) {
            changed.add(e.id);
            events.delete(e.id);
            try {events.set(e.id,{id:e.id,etag:e.etag,...fromEvent(e)});} catch {}
        }
        check(events.size<=650,'limit');
    });
    a.events=[...events.values()];a.cursor=cursor;
    for(const l of a.links) if(changed.has(l.eventId)) l.dirty=true;
}
export async function synchronize(a,api,store,input,save,guard) {
    const {items}=store,updates=new Map();
    const {action,taskId,eventId}=input;
    let added;
    if(['export','link','import'].includes(action)) {
        check(a.links.length<150,'limit');
        let task,existing;
        if(action!=='import') {
            task=items[find(items,taskId)];
            check(task && !task.completed && equal(fromTask(task),input.preview),'stale');
            check(!a.links.some(l=>l.taskId===taskId),'duplicate');
        }
        if(action!=='export') {
            check(a.events.some(e=>e.id===eventId && e.etag===input.etag) && !a.links.some(l=>l.eventId===eventId),'stale');
            const e=await api.get(eventId);
            check(e?.etag===input.etag,'stale');
            existing=fromEvent(e);
        }
        if(action==='import') {
            added={id:id(),text:existing.text,startDate:existing.range.start,endDate:existing.range.end,
                calendarBlock:existing.range.start.length===16,completed:false,reminder:null,createdAt:new Date().toISOString()};
            task=added;
            items.push(task);
        }
        const link={taskId:task.id,eventId:existing?eventId:id(),base:existing||fromTask(task),status:'pending'};
        if(!existing) Object.assign(link,{pending:true,proof:id()});
        if(added) link.importTask=added;
        a.links.push(link);
        // Write-ahead intent. A timeout after insert or Firestore PATCH reuses this exact ID.
        await save();
    }
    // Only explicit creation-time markers qualify. Neither edits to old items nor
    // a reconnect, deleted event or manual unlink should resurrect an export.
    const autoKey=a.autoKey||a.generation;
    const known=new Set([...a.links.map(l=>l.taskId),...(a.excluded||[])]);
    let queued=0,waiting=false;
    if(autoKey && ['auto','sync','confirm','resume'].includes(action)) {
        for(const t of items) {
            if(t.calendarAuto!==autoKey || t.completed || !t.id || known.has(t.id)) continue;
            let base;
            try {find(items,t.id);base=fromTask(t);} catch {continue;}
            if(queued>=5 || a.links.length>=150) {waiting=true;break;}
            a.links.push({taskId:t.id,eventId:id(),proof:id(),base,status:'pending',pending:true});
            known.add(t.id);
            queued++;
        }
        if(queued) await save();
    }
    await pull(a,api);
    const completed=[];
    for(const l of [...a.links]) {
        try {
            const index=find(items,l.taskId);
            const t=items[index];
            if(!t) {
                if(l.importTask) {l.status='stale';continue;}
                a.links.splice(a.links.indexOf(l),1);continue;
            }
            if(l.status==='missing') continue;
            const fingerprint=JSON.stringify([fromTask(t),signature(t),a.mode]);
            if(action==='auto' && !l.dirty && l.status==='ok' && l.fingerprint===fingerprint && !a.error) continue;
            const choice=action==='resolve' && l.taskId===taskId?input:null;
            const r=await reconcile(api,l,t,a.mode,choice);
            if(r.status!=='ok') {
                l.status=r.status;l.mute=null;l.conflict=r.status==='conflict'?r:null;continue;
            }
            if(!equal(t,r.task) && t!==added) updates.set(index,r.task);
            if(t===added) added=r.task;
            completed.push([l,r]);
        } catch(e) {
            l.status=reason(e);l.mute=null;
            if(['reauth','busy'].includes(l.status)) throw e;
            if(e.status===429 || e.status>=500) throw e;
        }
    }
    let doc=store.doc;
    if(updates.size || added) {
        await guard();
        doc=await store.save(updates,added);
    }
    for(const [l,r] of completed) {
        delete l.importTask;
        Object.assign(l,{status:'ok',conflict:null,dirty:false,pending:false,base:r.base,etag:r.etag,mute:r.mute,
            fingerprint:JSON.stringify([r.base,signature(r.task),a.mode])});
    }
    a.pending=waiting;a.attempts=0;
    a.error=a.links.some(l=>!['ok','missing','conflict'].includes(l.status))?'partial':null;
    if(waiting && a.links.length>=150) a.error='limit';
    if(!a.error) a.last=Date.now();
    await save();
    return doc;
}
async function command(env,who,input,notify) {
    const {uid,authorization}=who,db=env.DB,action=input.action;
    const sessionOnly=!configured(env);
    if(action==='status') {
        const a=await read(db,uid);
        return {...publicState(a),sessionOnly:!a.secret && sessionOnly,needsUpgrade:!!(a.active && !a.secret && !sessionOnly)};
    }
    let profile;
    if(sessionOnly && !['disconnect','unlink','pause'].includes(action)) {
        check(who.session && who.googleId,'reauth');
        const headers={Authorization:'Bearer '+who.session};
        const info=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers,redirect:'manual'});
        check(info.ok,'reauth');
        profile=await info.json();
        check(profile.email_verified && profile.sub===who.googleId,'ownership');
        if(action==='connect') return {interactive:true,email:profile.email};
    }
    if(action==='connect') {
        const {pending:p,url,session}=google.begin(uid,input.readOnly===true);
        await sql(db,'INSERT INTO calendar_sessions(id,uid,session,expires,verifier,extra) VALUES(?,?,?,?,?,?)',
            p.state,uid,p.session,p.expires,p.verifier,Number(p.readOnly)).run();
        return {url,session,key:p.state};
    }
    if(action==='sources'||action==='overlay') {
        const a=await read(db,uid);
        check(a.active && !a.paused && a.generation===input.generation,'stale');
        if(!sessionOnly)check(a.secret,'reauth');
        if(sessionOnly)check(a.sessionOnly && a.sub===profile.sub,'ownership');
        const result=await google.overlay(uid,a,input,sessionOnly?who.session:null);
        const current=await read(db,uid);
        check(current.active && current.generation===a.generation,'stale');
        return result;
    }
    let identity;
    if(sessionOnly && action==='confirm') {
        check(profile.email===input.email,'stale');
        identity={email:profile.email,sub:profile.sub,sessionOnly:true,readOnly:input.readOnly===true};
        await sql(db,"INSERT OR IGNORE INTO calendar_accounts(uid,state) VALUES(?,'{}')",uid).run();
    } else if(action==='verify'||action==='confirm') {
        check(typeof input.session==='string' && typeof input.key==='string');
        const row=await sql(db,'SELECT identity FROM calendar_sessions WHERE uid=? AND id=? AND session=? AND expires>?',
            uid,input.key,google.digest(input.session),Date.now()).first();
        check(row,'stale');
        identity=JSON.parse(row.identity||'null');
        if(action==='verify')return {email:identity?.email||null};
        check(identity && identity.email===input.email,'stale');
        await sql(db,"INSERT OR IGNORE INTO calendar_accounts(uid,state) VALUES(?,'{}')",uid).run();
    }
    check(['confirm','auto','sync','preferences','mode','export','import','link','unlink','resolve','pause','resume','disconnect'].includes(action));
    return locked(db,uid,async(a,save,guard)=>{
        if(identity) {
            check(!a.sub || a.sub===identity.sub,'ownership');
            if(!sessionOnly) {
                const consumed=await sql(db,'DELETE FROM calendar_sessions WHERE uid=? AND id=? AND expires>?',uid,input.key,Date.now()).run();
                check(consumed.meta.changes===1,'stale');
            } else check(!a.secret,'ownership');
            a.autoKey=a.active?(a.autoKey||a.generation):id();
            a.sessionOnly=sessionOnly;
            Object.assign(a,{links:[],events:[],mode:'google',...a,...identity,active:true,generation:id(),paused:false,error:null});
            await save();
        } else check(a.active && a.generation===input.generation,'stale');
        if(!sessionOnly && !['disconnect','pause','unlink'].includes(action)) check(a.secret,'reauth');
        if(action==='preferences') {
            check(typeof input.autoNew==='boolean');
            a.autoNew=input.autoNew;
            await save();
            return publicState(a);
        }
        if(action==='disconnect') {
            let revokeFailed=false;
            if(input.revoke && a.secret) try {await google.revoke(uid,a.secret);} catch {revokeFailed=true;}
            delete a.secret;delete a.email;
            a.events=[];a.cursor=null;a.active=false;
            for(const l of a.links){l.mute=null;delete l.conflict;}
            await save();
            await notify(a,(await readTodos(env,uid,authorization)).doc);
            return {connected:false,revokeFailed,sessionOnly};
        }
        if(action==='pause'||action==='resume') a.paused=action==='pause';
        if(a.paused || action==='unlink') {
            if(action==='unlink' && a.links.some(l=>l.taskId===input.taskId))
                a.excluded=[...new Set([...(a.excluded||[]),input.taskId])];
            if(action==='unlink') a.links=a.links.filter(l=>l.taskId!==input.taskId);
            if(a.paused) for(const l of a.links) l.mute=null;
            await save();await notify(a,(await readTodos(env,uid,authorization)).doc);
            return publicState(a);
        }
        if(action==='mode') {check(modes.includes(input.mode));a.mode=input.mode;}
        if(sessionOnly)check(a.sessionOnly && profile.sub===a.sub,'ownership');
        const store=await readTodos(env,uid,authorization);
        try {
            const api=await google.provider(uid,a,guard,async()=>{
                check(!a.creating,'calendar');a.creating=true;await save();
            },sessionOnly?who.session:null);
            a.creating=false;await save();
            const doc=await synchronize(a,api,store,input,save,guard);
            await notify(a,doc);
            return publicState(a);
        } catch(e) {
            a.error=reason(e);a.attempts=Math.min(6,(a.attempts||0)+1);
            if(!['stale','invalid','duplicate'].includes(a.error)) for(const l of a.links) l.mute=null;
            await save();await notify(a,store.doc);throw e;
        }
    });
}
export const configured=env=>!!(env.CALENDAR_KEY && env.CALENDAR_CLIENT_ID && env.CALENDAR_CLIENT_SECRET && env.CALENDAR_REDIRECT);
export async function calendarRequest(request,env,notify) {
    const url=new URL(request.url),origin=request.headers.get('Origin');
    const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Vary':'Origin'};
    try {
        if(url.pathname==='/calendar/callback' && request.method==='GET') {
            check(configured(env),'disabled');
            await callback(url,env.DB);
            return new Response('Đã xác minh Google. Quay lại FlowHub để xác nhận tài khoản.',{headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
        }
        if(!origin || ![env.APP_ORIGIN,...(env.CALENDAR_ORIGINS||'').split(',')].includes(origin)) throw Error();
        Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
            'Access-Control-Allow-Headers':'Authorization, Content-Type, X-Calendar-Session'});
        if(request.method==='OPTIONS')return new Response(null,{headers});
        check(configured(env) || env.CALENDAR_SESSION==='1','disabled');
        check(request.method==='POST' && request.headers.get('Content-Type')?.startsWith('application/json'));
        const raw=await request.text();check(raw.length<16000);
        const who=await verified(request,env);
        return Response.json(await command(env,who,JSON.parse(raw),(a,doc)=>notify(who.uid,a,doc)),{headers});
    } catch(e) {
        return Response.json({errorCode:reason(e)},{status:400,headers});
    }
}
// Never persist a Firebase session. Cron fetches Google changes and queues them for
// a conditional Firestore write under the owner's next authenticated request.
export async function calendarTick(env) {
    if(!configured(env))return;
    const db=env.DB;
    await sql(db,'DELETE FROM calendar_sessions WHERE expires<=?',Date.now()).run();
    const {results}=await sql(db,'SELECT uid FROM calendar_accounts WHERE active=1 AND next_ms<=? AND until_ms<=? ORDER BY next_ms LIMIT 3',Date.now(),Date.now()).all();
    for(const {uid} of results) {
        try {
            await locked(db,uid,async(a,save,guard)=>{
                if(!a.active || a.paused || !a.calendarId)return;
                try {
                    const api=await google.provider(uid,a,guard);
                    await pull(a,api);
                    a.pending=a.links.some(l=>l.dirty);
                    a.attempts=0;
                } catch(e) {a.error=reason(e);a.attempts=Math.min(6,(a.attempts||0)+1);}
                await save();
            });
        } catch {}
    }
}
export async function calendarMasks(env,uid) {
    if(!configured(env) && env.CALENDAR_SESSION!=='1')return [];
    const a=await read(env.DB,uid);
    return a.active?a.links:[];
}
export function suppressed(links,t) {
    return links.some(l=>l.taskId===t.id && l.mute===signature(t));
}
