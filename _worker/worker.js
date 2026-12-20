import {calendarRequest,calendarTick,calendarMasks,suppressed} from './calendar.js';
import {readTask} from './firestore.js';
import { buildPushPayload } from '@block65/webcrypto-web-push';

const minute = 60000;
const day = 1440 * minute;
const offset = 420 * minute; // FlowHub stores local dates without a zone. Use Vietnam time.
const labels = ['Còn 5 phút', 'Đến giờ', 'Quá hạn 5 phút'];

function timestamp(value, end = false) {
    if (!value) return NaN;
    const local = value.includes('T') ? value : value + (end ? 'T23:59:59' : 'T09:00');
    return Date.parse(/Z|[+-]\d\d:\d\d$/.test(local) ? local : local + '+07:00');
}

// Only keep the fields needed for notifications. Never persist Firebase tokens.
export function reminders(doc,links=[]) {
    const result = [];
    for (const item of doc.fields?.items?.arrayValue?.values || []) {
        if(links.length && suppressed(links,readTask(item))) continue;
        const t = item.mapValue?.fields;
        const r = t?.reminder?.mapValue?.fields;
        if (!r?.enabled?.booleanValue || t.completed?.booleanValue || r.completed?.booleanValue || r.dismissed?.booleanValue) continue;
        const frequency = r.frequency?.stringValue || 'once';
        const end = t.endDate?.stringValue;
        const start = t.startDate?.stringValue;
        const time = timestamp(r.datetime?.stringValue || (frequency !== 'once' && start) || end || start);
        if (Number.isFinite(time)) result.push({
            lead: Number(r.leadMinutes?.integerValue || 5),
            skipBefore: Number(r.stage?.integerValue || 0) >= 1,
            text: (t.text?.stringValue || 'Công việc').slice(0, 140),
            time, frequency, until: timestamp(end, true) || null
        });
    }
    return result;
}

// Examine only the most recent five minutes, even after a long outage.
export function due(tasks, cursor, now) {
    const hits = [];
    for (const task of tasks) {
        let time = task.time;
        const lead = [5,10,15,30].includes(task.lead) ? task.lead : 5;
        const period = task.frequency === 'daily' ? day : task.frequency === 'weekly' ? day * 7 : 0;
        if (period) time += Math.max(0, Math.floor((now + lead * minute - time) / period)) * period;
        if (task.frequency === 'monthly') {
            const d = new Date(time + offset);
            while (time + 5 * minute < now - 5 * minute) {
                d.setUTCMonth(d.getUTCMonth() + 1);
                time = d.getTime() - offset;
            }
        }
        if (time !== task.time && task.until && time > task.until) continue;
        for (let i = 0; i < 3; i++) {
            if (i === 0 && task.skipBefore && time === task.time) continue;
            const at = time + (i === 0 ? -lead : (i - 1) * 5) * minute;
            if (at > cursor && at <= now && now - at < 5 * minute) {
                hits.push({ at, label: i === 0 ? `Còn ${lead} phút` : labels[i], text: task.text });
            }
        }
    }
    if (!hits.length) return null;
    hits.sort((a,b) => a.at - b.at);
    return {
        at: hits.at(-1).at,
        title: hits.length === 1 ? hits[0].label : hits.length + ' lời nhắc Todo',
        body: hits.slice(0, 4).map(h => hits.length > 1 ? h.label + ' · ' + h.text : h.text).join('\n')
    };
}

function validEndpoint(endpoint) {
    try {
        const u = new URL(endpoint);
        return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
            /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(u.hostname);
    } catch { return false; }
}

async function deliver(env, sub, data) {
    if (!validEndpoint(sub.endpoint)) return 400;
    const payload = await buildPushPayload({ data, options: { ttl: 240, urgency: 'high' } }, sub, {
        subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE
    });
    // Do not forward signed requests to redirects. Workers returns 3xx for manual mode.
    const response = await fetch(sub.endpoint, { ...payload, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    return response.status;
}

export async function tick(env, now = Date.now(), send = deliver) {
    const db = env.DB;
    const { results } = await db.prepare(
        'SELECT d.*,s.tasks,s.revision FROM devices d JOIN schedules s USING(uid) WHERE retry_ms <= ? ORDER BY retry_ms'
    ).bind(now).all();
    for (const row of results) {
        if (!allowed(env, row.uid)) {
            await remove(env, row.uid, row.endpoint);
            continue;
        }
        const notice = due(JSON.parse(row.tasks), row.cursor_ms, now);
        if (!notice) continue;
        // A short lease prevents concurrent Cron runs sending the same reminder.
        const lease = now + 50000;
        const claim = await db.prepare(
            'UPDATE devices SET retry_ms=? WHERE endpoint=? AND uid=? AND cursor_ms=? AND retry_ms<=? AND EXISTS (SELECT 1 FROM schedules WHERE uid=? AND revision=?)'
        ).bind(lease,row.endpoint,row.uid,row.cursor_ms,now,row.uid,row.revision).run();
        if (!claim.meta.changes) continue;
        let status;
        try { status = await send(env, JSON.parse(row.subscription), notice); }
        catch { status = 0; }
        if (status === 404 || status === 410) {
            await remove(env, row.uid, row.endpoint);
        } else if (status >= 200 && status < 300) {
            await db.prepare('UPDATE devices SET cursor_ms=?,retry_ms=0 WHERE endpoint=? AND uid=? AND retry_ms=?')
                .bind(notice.at,row.endpoint,row.uid,lease).run();
        } else console.warn('Web Push failed', status);
    }
}

async function remove(env, uid, endpoint) {
    await env.DB.batch([
        env.DB.prepare('DELETE FROM devices WHERE uid=? AND endpoint=?').bind(uid,endpoint),
        env.DB.prepare('DELETE FROM schedules WHERE uid=? AND NOT EXISTS (SELECT 1 FROM devices WHERE uid=?)').bind(uid,uid)
    ]);
}

function allowed(env, uid) {
    return !!uid && env.ALLOWED_UIDS.split(',').map(s => s.trim()).includes(uid);
}

async function api(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/key') return { key: env.VAPID_PUBLIC };
    if (request.method !== 'POST' || !['/sync','/enable','/disable','/test'].includes(path)) throw 404;
    const authorization = request.headers.get('Authorization') || '';
    if (!authorization.startsWith('Bearer ')) throw 401;
    const auth = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + env.FIREBASE_API_KEY, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({idToken:authorization.slice(7)})
    });
    if (!auth.ok) throw 401;
    const uid = (await auth.json()).users?.[0]?.localId;
    if (!allowed(env, uid)) throw 403;
    if (Number(request.headers.get('Content-Length')) > 8192) throw 413;
    const body = await request.json();
    const sub = {endpoint:body.endpoint, keys:{p256dh:body.keys?.p256dh, auth:body.keys?.auth}};
    if (path !== '/sync' && !validEndpoint(sub.endpoint)) throw 400;
    if (path === '/disable') {
        await remove(env,uid,sub.endpoint);
        return { ok:true };
    }
    if (path === '/test') {
        const device = await env.DB.prepare('SELECT subscription FROM devices WHERE uid=? AND endpoint=?').bind(uid,sub.endpoint).first();
        if (!device) throw 404;
        const status = await deliver(env, JSON.parse(device.subscription), { title:'FlowHub', body:'Thiết bị đã nhận được thông báo thử.' });
        if (status === 410 || status === 404) await remove(env,uid,sub.endpoint);
        if (status < 200 || status >= 300) throw 502;
        return { ok:true };
    }
    if (path === '/enable') {
        if (!/^[\w-]{87}$/.test(sub.keys?.p256dh || '') || !/^[\w-]{22}$/.test(sub.keys?.auth || '')) throw 400;
    } else if (!await env.DB.prepare('SELECT 1 FROM devices WHERE uid=? LIMIT 1').bind(uid).first()) {
        return { active:false };
    }
    const url = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT +
        '/databases/(default)/documents/users/' + encodeURIComponent(uid) + '/data/todos?mask.fieldPaths=items';
    const res = await fetch(url, { headers:{ authorization } });
    if (!res.ok && res.status !== 404) throw 502;
    const doc = res.ok ? await res.json() : {};
    const revision = (doc.updateTime || new Date().toISOString()).replace(/(?:\.(\d+))?Z$/, (_,f='') => '.'+f.padEnd(9,'0')+'Z');
    const links=await calendarMasks(env,uid).catch(()=>[]);
    const statements = [];
    if (path === '/enable') {
        statements.push(env.DB.prepare('INSERT INTO devices(endpoint,uid,subscription,cursor_ms) VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription, uid=excluded.uid, cursor_ms=CASE WHEN uid=excluded.uid THEN cursor_ms ELSE excluded.cursor_ms END')
            .bind(sub.endpoint,uid,JSON.stringify(sub),Date.now()));
    }
    statements.push(env.DB.prepare('INSERT INTO schedules VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET revision=excluded.revision,tasks=excluded.tasks WHERE excluded.revision>revision')
        .bind(uid,revision,JSON.stringify(reminders(doc,links))));
    await env.DB.batch(statements);
    return { active:true };
}

// Server-to-server only. A calendar connection cannot register a device or grant push access.
export async function calendarSchedule(request,env) {
    const key=env.CALENDAR_PUSH_SECRET;
    if(request.method!=='POST' || !key || key.length<32 || request.headers.get('Authorization')!=='Bearer '+key) throw 403;
    const {uid,items,revision}=await request.json();
    if(!allowed(env,uid) || !await env.DB.prepare('SELECT 1 FROM devices WHERE uid=? LIMIT 1').bind(uid).first())
        return {active:false};
    if(items===undefined) return {active:true};
    if(!Array.isArray(items) || !/^\d{4}-.{24}Z:\d{4}-.{24}Z$/.test(revision)) throw 400;
    const tasks=items.map(t=>({
        lead:Number(t.leadMinutes||5),skipBefore:Number(t.stage||0)>=1,
        text:t.text.slice(0,140),time:timestamp(t.datetime || (t.frequency!=='once'&&t.startDate) || t.endDate || t.startDate),
        frequency:t.frequency||'once',until:timestamp(t.endDate,true)||null
    })).filter(t=>Number.isFinite(t.time));
    await env.DB.prepare('INSERT INTO schedules VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET revision=excluded.revision,tasks=excluded.tasks WHERE excluded.revision>revision')
        .bind(uid,revision,JSON.stringify(tasks)).run();
    return {active:true};
}

async function refreshDeviceSchedule(env,uid,a,doc) {
    if(!allowed(env,uid) || !doc.updateTime) return;
    const revision=doc.updateTime.replace(/(?:\.(\d+))?Z$/,(_,f='')=>'.'+f.padEnd(9,'0')+'Z');
    const tasks=reminders(doc,a.active?a.links:[]);
    await env.DB.prepare('INSERT INTO schedules SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM devices WHERE uid=?) ON CONFLICT(uid) DO UPDATE SET revision=excluded.revision,tasks=excluded.tasks WHERE excluded.revision>=revision')
        .bind(uid,revision,JSON.stringify(tasks),uid).run();
}
export default {
    async scheduled(controller, env) {
        await tick(env);
        await calendarTick(env);
    },
    async fetch(request,env) {
        const path=new URL(request.url).pathname;
        if(path==='/calendar'||path==='/calendar/callback') {
            if(path==='/calendar' && env.CALENDAR_PUSH_SECRET && !request.headers.get('Origin')) {
                try { return Response.json(await calendarSchedule(request,env)); }
                catch(error) { return new Response(null,{status:Number.isInteger(error)?error:500}); }
            }
            return calendarRequest(request,env,(uid,a,doc)=>refreshDeviceSchedule(env,uid,a,doc));
        }
        if (request.headers.get('Origin') !== env.APP_ORIGIN) return new Response(null,{status:403});
        const headers = { 'Access-Control-Allow-Origin':env.APP_ORIGIN, 'Access-Control-Allow-Headers':'Authorization, Content-Type',
            'Access-Control-Allow-Methods':'POST, GET, OPTIONS', 'Cache-Control':'no-store' };
        if (request.method === 'OPTIONS') return new Response(null,{headers});
        try { return Response.json(await api(request,env),{headers}); }
        catch (error) { return Response.json({ok:false},{status:Number.isInteger(error)?error:500,headers}); }
    }
};
