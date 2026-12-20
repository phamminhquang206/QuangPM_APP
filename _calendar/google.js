'use strict';
const crypto=require('node:crypto');
const {check,zone}=require('./sync');
const scope='https://www.googleapis.com/auth/calendar.app.created';
const enc=encodeURIComponent;
const random=()=>crypto.randomBytes(32).toString('base64url');
const digest=s=>crypto.createHash('sha256').update(s).digest('base64url');
function seal(value,uid) {
    const iv=crypto.randomBytes(12);
    const cipher=crypto.createCipheriv('aes-256-gcm',Buffer.from(process.env.CALENDAR_KEY,'base64'),iv);
    cipher.setAAD(Buffer.from(uid));
    return Buffer.concat([iv,cipher.update(Buffer.from(value,'utf8')),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
function open(value,uid) {
    const buf=Buffer.from(value,'base64');
    const cipher=crypto.createDecipheriv('aes-256-gcm',Buffer.from(process.env.CALENDAR_KEY,'base64'),buf.subarray(0,12));
    cipher.setAAD(Buffer.from(uid));
    cipher.setAuthTag(buf.subarray(-16));
    return Buffer.concat([cipher.update(buf.subarray(12,-16)),cipher.final()]).toString();
}
async function request(url,options={}) {
    const res=await fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(10000)});
    const json=await res.json().catch(()=>({}));
    if(!res.ok) throw Object.assign(new Error('provider'),{status:res.status,code:
        json.error==='invalid_grant'||[401,403].includes(res.status)?'reauth':'provider'});
    return json;
}
const token=fields=>request('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
    client_id:process.env.CALENDAR_CLIENT_ID,client_secret:process.env.CALENDAR_CLIENT_SECRET,...fields})});
const readScopes=['calendar.calendarlist.readonly','calendar.events.readonly'].map(s=>'https://www.googleapis.com/auth/'+s);
function begin(uid,readOnly=false) {
    const verifier=random(),state=random(),session=random();
    const params=new URLSearchParams({client_id:process.env.CALENDAR_CLIENT_ID,redirect_uri:process.env.CALENDAR_REDIRECT,
        scope:['openid','email',scope,...(readOnly?readScopes:[])].join(' '),response_type:'code',access_type:'offline',prompt:'select_account consent',
        state,code_challenge:digest(verifier),code_challenge_method:'S256'});
    return {url:'https://accounts.google.com/o/oauth2/v2/auth?'+params,session,
        pending:{uid,readOnly,state:digest(state),session:digest(session),verifier,expires:Date.now()+600000}};
}
async function exchange(code,pending) {
    const result=await token({code,code_verifier:pending.verifier,redirect_uri:process.env.CALENDAR_REDIRECT,
        grant_type:'authorization_code'});
    check(result.refresh_token && result.scope?.split(' ').includes(scope),'scope');
    const info=await request('https://openidconnect.googleapis.com/v1/userinfo',
        {headers:{Authorization:'Bearer '+result.access_token}});
    check(info.sub && info.email && info.email_verified,'scope');
    return {readOnly:!!pending.readOnly && readScopes.every(s=>result.scope.split(' ').includes(s)),sub:info.sub,email:info.email,secret:seal(result.refresh_token,pending.uid)};
}
async function provider(uid,account,guard,reserve,sessionToken) {
    const refresh_token=sessionToken ? null : open(account.secret,uid);
    const refresh=async()=> (await token({refresh_token,grant_type:'refresh_token'})).access_token;
    let access=sessionToken || await refresh();
    async function call(path,method='GET',body,etag) {
        if(method!=='GET') await guard();
        const run=()=>request('https://www.googleapis.com/calendar/v3/calendars'+path,{
            method,headers:{Authorization:'Bearer '+access,'Content-Type':'application/json',...(etag?{'If-Match':etag}:{})},
            body:body?JSON.stringify(body):undefined});
        try {return await run();}
        catch(e) { if(e.status!==401 || sessionToken) throw e; access=await refresh();return run(); }
    }
    if(!account.calendarId) {
        // A lost response must be reconciled manually, never create a second calendar on retry.
        await reserve();
        let result;
        try {
            result=await call('','POST',{summary:'FlowHub',timeZone:zone,description:'FlowHub · '+account.generation});
        } catch(e) {
            if([400,401,403,429].includes(e.status)) account.creating=false;
            throw e;
        }
        check(result.id,'calendar');
        account.calendarId=result.id;
    }
    const root='/'+enc(account.calendarId);
    const events=root+'/events';
    const path=key=>{
        check(typeof key==='string' && /^[a-zA-Z0-9_-]+$/.test(key));
        return events+'/'+enc(key);
    };
    const calendar=await call(root);
    check(calendar.id===account.calendarId && calendar.timeZone===zone,'calendar');
    return {
        get:async key=>{
            try{return await call(path(key));}
            catch(e){if([404,410].includes(e.status)){await call(root);return null;}throw e;}
        },
        insert:body=>call(events+'?sendUpdates=none','POST',body),
        patch:(key,etag,body)=>call(path(key)+'?sendUpdates=none','PATCH',body,etag),
        list:params=>call(events+'?'+new URLSearchParams({maxResults:200,showDeleted:true,
            fields:'nextPageToken,nextSyncToken,items(id,etag,status,summary,start,end,recurrence,recurringEventId,eventType,attendees(self),attendeesOmitted,organizer(self),locked)',...params}))
    };
}
async function revoke(uid,secret) {
    await request('https://oauth2.googleapis.com/revoke',{method:'POST',
        body:new URLSearchParams({token:open(secret,uid)})});
}
// Optional personal calendars are range-limited and never go through the write adapter.
async function overlay(uid,a,{source,first,last,action},sessionToken) {
    check(a.calendarId && (!source || (a.readOnly && typeof source==='string' &&
        source!==a.calendarId && source!=='.' && source!=='..')),'scope');
    const access_token=sessionToken || (await token({refresh_token:open(a.secret,uid),grant_type:'refresh_token'})).access_token;
    const headers={Authorization:'Bearer '+access_token};
    const base='https://www.googleapis.com/calendar/v3/';
    if(action==='sources') {
        check(a.readOnly,'scope');
        const list=await request(base+'users/me/calendarList?minAccessRole=reader&maxResults=250&fields=items(id,summary)',{headers});
        return {sources:(list.items||[]).filter(s=>s.id!==a.calendarId)};
    }
    const {DateTime}=require('luxon');
    const start=DateTime.fromISO(first,{zone}),end=DateTime.fromISO(last,{zone}).plus({days:1});
    check(start.isValid && end.isValid && end>start && end.diff(start,'days').days<=43);
    const query=new URLSearchParams({timeMin:start.toISO(),timeMax:end.toISO(),singleEvents:true,
        timeZone:zone,maxResults:500,fields:'nextPageToken,items(id,summary,start,end,status,recurringEventId)'});
    const events=[];
    do {
        const data=await request(base+'calendars/'+enc(source||a.calendarId)+'/events?'+query,{headers});
        for(const e of data.items||[]) {
            if(e.status==='cancelled'||(!source&&!e.recurringEventId)) continue;
            const moment=x=>DateTime.fromISO(x,{zone}).toFormat("yyyy-MM-dd'T'HH:mm");
            const range=e.start?.date?{start:e.start.date,end:DateTime.fromISO(e.end.date,{zone}).minus({days:1}).toISODate()}:
                {start:moment(e.start.dateTime),end:moment(e.end.dateTime)};
            events.push({id:'view-'+e.id,text:e.summary||'Bận',range});
        }
        if(!data.nextPageToken) break;
        check(events.length<1500,'limit');
        query.set('pageToken',data.nextPageToken);
    } while(true);
    return {events};
}
module.exports={overlay,begin,exchange,provider,digest,seal,open,revoke};
