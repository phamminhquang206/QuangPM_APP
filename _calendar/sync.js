'use strict';
const {isDeepStrictEqual:eq}=require('node:util');
const {randomBytes}=require('node:crypto');
const zone='Asia/Ho_Chi_Minh';
const id=()=>randomBytes(16).toString('hex');
function check(ok,code='invalid') {
    if(!ok) throw Object.assign(new Error(code),{code});
}
function date(s) {
    check(typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
        Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s));
    return s;
}
function shift(s,n) {
    const d=new Date(date(s));
    d.setUTCDate(d.getUTCDate()+n);
    return d.toISOString().slice(0,10);
}
function clock(s) {
    check(typeof s==='string' && /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s));
    date(s.slice(0,10));
    return s;
}
function local(s) {
    check(typeof s==='string' && /(Z|[+-]\d\d:\d\d)$/.test(s) && Date.parse(s)%60000===0);
    return new Date(Date.parse(s)+420*60000).toISOString().slice(0,16);
}
function projection(text,start,end) {
    check(typeof text==='string' && text.trim() && text.length<=500);
    if(start?.length===10 && end?.length===10) check(date(start)<=date(end));
    else check(clock(start)<clock(end));
    return {text,range:{start,end}};
}
function fromTask(t) {
    let {startDate:a,endDate:b}=t;
    if(t.calendarAuto && !a && b?.length===10) a=b;
    if(!t.calendarBlock && a?.endsWith('T00:00') && b?.endsWith('T23:59')) {
        a=a.slice(0,10);b=b.slice(0,10);
    }
    return projection(t.text,a,b);
}
function fromEvent(e) {
    check(e.status!=='cancelled' && !e.recurrence && !e.recurringEventId &&
        (!e.eventType || e.eventType==='default') && !e.attendees?.length && !e.attendeesOmitted &&
        !e.locked && e.organizer?.self!==false && e.etag,'unsupported');
    return e.start?.date ? projection(e.summary,e.start.date,shift(e.end.date,-1)):
        projection(e.summary,local(e.start?.dateTime),local(e.end?.dateTime));
}
function googleFields(p) {
    const {start,end}=p.range;
    const timed=s=>({dateTime:s+':00+07:00',timeZone:zone});
    return {summary:p.text,...(start.length===10 ?
        {start:{date:start},end:{date:shift(end,1)}}:{start:timed(start),end:timed(end)})};
}
function merge(base,here,there,choice) {
    const merged={},conflicts=[];
    for(const k of ['text','range']) {
        if(eq(here[k],there[k]) || eq(there[k],base[k])) merged[k]=here[k];
        else if(eq(here[k],base[k])) merged[k]=there[k];
        else if(choice) merged[k]=choice==='local'?here[k]:there[k];
        else conflicts.push(k);
    }
    return {merged,conflicts};
}
function apply(t,p) {
    const next={...t,text:p.text};
    if(eq(fromTask(t).range,p.range)) return next;
    next.startDate=p.range.start;
    next.endDate=p.range.end;
    const r=t.reminder;
    if(r?.enabled && !r.completed && !r.dismissed && !t.completed) {
        // Snoozes, recurring reminders and date-only transitions require manual review.
        check(r.frequency==='once' && next.startDate.length===16 && t.startDate.length===16,'reminder');
        const key=t.calendarBlock?'startDate':'endDate';
        check(t[key]===r.datetime,'reminder');
        next.reminder={...r,datetime:next[key],stage:0};
    }
    return next;
}
function policy(t,mode) {
    const r=t.reminder,lead=r?.leadMinutes??5;
    const active=r?.enabled && !t.completed && !r.completed && !r.dismissed;
    const google=!!(active && ['google','both'].includes(mode) && r.frequency==='once' &&
        t.startDate===r.datetime && t.startDate?.length===16 && [5,10,15,30].includes(lead));
    return {mute:mode==='off'||(google && mode==='google'),
        reminders:{useDefault:false,overrides:google?[lead,0].map(minutes=>({method:'popup',minutes})):[]}};
}
function matches(actual,expected) {
    const norm=r=>(r?.overrides||[]).map(o=>o.method+o.minutes).sort();
    return actual?.useDefault===false && eq(norm(actual),norm(expected));
}
function signature(t) {
    return JSON.stringify([t.id,t.startDate,t.endDate,t.reminder?.datetime,t.reminder?.leadMinutes??5,
        t.reminder?.frequency,!!t.reminder?.enabled,!!t.completed,!!t.reminder?.completed,!!t.reminder?.dismissed]);
}
// The caller persists a pending link (including its random ID and proof) before insertion.
// Never infer ownership from a Google title or a client-provided tag.
async function reconcile(api,link,t,mode,resolve) {
    const here=fromTask(t);
    let event=await api.get(link.eventId);
    if(!event && link.pending) {
        event=await api.insert({id:link.eventId,...googleFields(here),reminders:policy(t,mode).reminders,
            extendedProperties:{private:{flowhub:link.proof}}});
    }
    if(!event || event.status==='cancelled') return {status:'missing'};
    check(event.id===link.eventId && (!link.proof || event.extendedProperties?.private?.flowhub===link.proof),'ownership');
    const there=fromEvent(event);
    if(resolve) check(resolve.etag===event.etag && eq(resolve.here,here) && ['local','google'].includes(resolve.choice),'stale');
    const {merged,conflicts}=merge(link.base,here,there,resolve?.choice);
    if(conflicts.length) return {status:'conflict',here,there,etag:event.etag,conflicts};
    const task=apply(t,merged);
    const fields=googleFields(merged),patch={};
    if(merged.text!==there.text) patch.summary=fields.summary;
    if(!eq(merged.range,there.range)) Object.assign(patch,{start:fields.start,end:fields.end});
    const {mute,reminders}=policy(task,mode);
    if(!matches(event.reminders,reminders)) patch.reminders=reminders;
    if(Object.keys(patch).length) event=await api.patch(event.id,event.etag,patch);
    check(eq(fromEvent(event),merged) && matches(event.reminders,reminders),'unconfirmed');
    return {task,base:merged,etag:event.etag,status:'ok',mute:mute?signature(task):null};
}
async function scan(list,cursor,save) {
    let pageToken,reset=false;
    for(;;) {
        let page;
        try { page=await list({...(cursor?{syncToken:cursor}:{}),...(pageToken?{pageToken}:{})}); }
        catch(err) {
            if(err.status!==410 || !cursor) throw err;
            cursor=pageToken=undefined;reset=true;continue;
        }
        await save(page.items||[],reset);
        reset=false;
        if(!page.nextPageToken) {
            check(page.nextSyncToken,'incomplete');
            return page.nextSyncToken;
        }
        pageToken=page.nextPageToken;
    }
}
module.exports={check,id,zone,fromTask,fromEvent,googleFields,merge,apply,policy,signature,reconcile,scan};
