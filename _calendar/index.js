'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {onDocumentWritten}=require('firebase-functions/v2/firestore');
const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore}=require('firebase-admin/firestore');
const {service,visible,reason}=require('./service');
const {check,id}=require('./sync');
const google=require('./google');
initializeApp();
const db=getFirestore(), {refFor,run,deliver}=service(db);
const opts={region:'asia-southeast1',timeoutSeconds:150,maxInstances:5,
    secrets:['CALENDAR_KEY','CALENDAR_CLIENT_SECRET','CALENDAR_PUSH_SECRET']};
const enabled=uid=>process.env.CALENDAR_USERS?.split(',').includes(uid);
const sessions=db.collection('calendarSessions');
async function callback(req,res) {
    const {code,state}=req.query;
    check(typeof state==='string' && typeof code==='string');
    const ref=sessions.doc(google.digest(state));
    const pending=await db.runTransaction(async tx=>{
        const p=(await tx.get(ref)).data();
        check(p && !p.used && p.expires>Date.now() && enabled(p.uid));
        tx.update(ref,{used:true});
        return p;
    });
    const identity=await google.exchange(code,pending);
    await ref.update({identity});
    res.type('text/plain').send('Đã xác minh Google. Quay lại FlowHub để xác nhận tài khoản và lịch riêng.');
}
async function api(uid,body) {
    const ref=refFor(uid);
    switch(body.action) {
    case 'status': return visible((await ref.get()).data());
    case 'sources':
    case 'overlay': {
        const a=(await ref.get()).data();
        check(a?.active && !a.paused && a.generation===body.generation,'stale');
        const result=await google.overlay(uid,a,body);
        const latest=(await ref.get()).data();
        check(latest?.active && latest.generation===a.generation,'stale');
        return result;
    }
    case 'connect': {
        const {pending,url,session}=google.begin(uid,body.readOnly===true);
        await sessions.doc(pending.state).create({...pending,expireAt:new Date(pending.expires)});
        return {url,session,key:pending.state};
    }
    case 'verify':
    case 'confirm': {
        check(/^[\w-]{43}$/.test(body.key) && typeof body.session==='string');
        const session=sessions.doc(body.key);
        const info=await db.runTransaction(async tx=>{
            const p=(await tx.get(session)).data();
            check(p?.uid===uid && p.session===google.digest(body.session) && p.expires>Date.now(),'stale');
            if(body.action==='verify') return {email:p.identity?.email||null};
            check(p.identity && p.identity.email===body.email,'stale');
            const old=(await tx.get(ref)).data();
            check(!old?.sub || old.sub===p.identity.sub,'ownership');
            check(!old?.until || old.until<Date.now(),'busy');
            const generation=id();
            tx.set(ref,{links:[],events:[],mode:'google',...old,...p.identity,
                generation,active:true,error:null,retryAt:0,revokeFailed:false});
            tx.delete(session);
            return {generation};
        });
        if(body.action==='verify') return info;
        return run(uid,{action:'sync',...info});
    }
    default:
        check(['sync','pause','resume','mode','export','link','import','unlink','resolve','disconnect'].includes(body.action));
        return run(uid,body);
    }
}
exports.calendar=onRequest(opts,async(req,res)=>{
    res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
    try {
        if(req.method==='GET' && req.path==='/callback') return await callback(req,res);
        const origin=req.get('origin');
        check(origin && process.env.CALENDAR_ORIGINS?.split(',').includes(origin));
        res.set({'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Headers':'Authorization, Content-Type',
            'Access-Control-Allow-Methods':'POST, OPTIONS'});
        if(req.method==='OPTIONS') return res.status(204).end();
        check(req.method==='POST' && req.is('application/json') && req.rawBody.length<16000);
        const auth=req.get('authorization');
        check(auth?.startsWith('Bearer '));
        const {uid}=await getAuth().verifyIdToken(auth.slice(7),true);
        if(!enabled(uid)) return res.status(403).json({errorCode:'disabled'});
        res.json(await api(uid,req.body));
    } catch(e) {
        res.status(400).json({errorCode:reason(e)});
    }
});
// One durable, coalescing job per account. Never trust the event payload or its order.
exports.calendarChanged=onDocumentWritten({...opts,document:'users/{uid}/data/todos'},async event=>{
    const uid=event.params.uid;
    if(!enabled(uid)) return;
    const ref=refFor(uid);
    const a=(await ref.get()).data();
    if(!a?.active || a.paused || a.error==='reauth' || !a.links.length) return;
    await ref.update({dirty:true});
    if(a.until>Date.now() || a.retryAt>Date.now()) return;
    try {await run(uid,{action:'auto',generation:a.generation});} catch {}
});
exports.calendarPoll=onSchedule({...opts,schedule:'every 2 minutes'},async()=>{
    const retries=await db.collection('calendarPrivate').where('pendingPush','!=',null).get();
    for(const doc of retries.docs) {
        if(enabled(doc.id) && !(doc.data().until>Date.now())) {
            try {await deliver(doc.ref);} catch {}
        }
    }
    const docs=await db.collection('calendarPrivate').where('active','==',true).get();
    await Promise.all(docs.docs.map(async doc=>{
        const a=doc.data();
        if(!enabled(doc.id) || a.paused || a.until>Date.now() || a.retryAt>Date.now() || a.error==='reauth') return;
        try {await run(doc.id,{action:'auto',generation:a.generation});} catch {}
    }));
});
