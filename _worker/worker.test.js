import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createECDH, randomBytes } from 'node:crypto';
import worker, { tick, due, reminders } from './worker.js';

import {readTodos} from './firestore.js';

test('Calendar writes only the owner’s items at the original revision, preserving raw legacy fields',async t=>{
    const fields={id:{stringValue:'abc'},text:{stringValue:'Initial'},custom:{integerValue:'9223372036854775806'},
        reminder:{mapValue:{fields:{datetime:{stringValue:'2028-01-01T12:00'},stage:{integerValue:'1'},history:{arrayValue:{values:[{stringValue:'past'}]}}}}},
        subtasks:{arrayValue:{values:[{mapValue:{fields:{text:{stringValue:'step'}}}}]}}};
    const items={arrayValue:{values:[{mapValue:{fields}},{mapValue:{fields:{old:{timestampValue:'2020-01-01T00:00:00Z'}}}}]}};
    const updateTime='2028-01-01T02:30:00.123456Z';
    t.mock.method(globalThis,'fetch',async (url,options)=>{
        const req=new URL(url);
        assert.equal(req.pathname,'/v1/projects/demo/databases/(default)/documents/users/user/data/todos');
        assert.equal(options.headers.authorization,'Bearer current');
        if(options.method!=='PATCH') return Response.json({fields:{items},updateTime});
        assert.equal(req.searchParams.get('currentDocument.updateTime'),updateTime);
        assert.equal(req.searchParams.get('updateMask.fieldPaths'),'items');
        const expected=structuredClone(items);
        expected.arrayValue.values[0].mapValue.fields.text.stringValue='Revised';
        assert.deepEqual(JSON.parse(options.body),{fields:{items:expected}});
        return Response.json({},{status:409});
    });
    const store=await readTodos({FIREBASE_PROJECT:'demo'},'user','Bearer current');
    await assert.rejects(store.save(new Map([[0,{...store.items[0],text:'Revised'}]])),/stale/);
});
function database() {
    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'));
    return {
        prepare(sql) {
            const q = db.prepare(sql);
            return { bind(...args) { return {
                first:()=>q.get(...args), all:()=>({results:q.all(...args)}), run:()=>({meta:q.run(...args)})
            }; }};
        },
        batch:statements=>statements.map(s=>s.run())
    };
}
test('Calendar refresh requires server credentials, an existing device and monotonically increasing revision',async()=>{
    const key='a'.repeat(40),DB=database(),env={CALENDAR_PUSH_SECRET:key,DB,ALLOWED_UIDS:'one'};
    const send=(uid,secret=key,items=[],s=0)=>worker.fetch(new Request('https://worker.test/calendar',{
        method:'POST',headers:{Authorization:'Bearer '+secret},body:JSON.stringify({uid,items,
            revision:'2028-01-01T00:00:00.000000000Z:2028-01-01T00:00:0'+s+'.000000000Z'})
    }),env);
    assert.equal((await send('one','bad')).status,403);
    assert.equal((await (await send('one')).json()).active,false);
    await DB.prepare('INSERT INTO devices(endpoint,uid,subscription,cursor_ms) VALUES(?,?,?,?)').bind('x','one','{}',0).run();
    assert.equal((await (await send('two')).json()).active,false);
    const items=[{text:'Reminder',datetime:'2028-01-01T09:00',frequency:'once'}];
    assert.equal((await send('one',key,items)).status,200);
    const get=async()=>JSON.parse((await DB.prepare('SELECT tasks FROM schedules WHERE uid=?').bind('one').first()).tasks);
    assert.equal((await get())[0].time,Date.parse('2028-01-01T02:00Z'));
    await send('one',key,[],1);
    await send('one',key,items);
    assert.deepEqual(await get(),[]);
});
const m = 60000, day = 1440*m;
const time = Date.parse('2026-12-20T02:00:00Z');
const todo = {text:'Báo cáo',time,frequency:'once'};
test('three stages, no stale notifications, daily, weekly and monthly recurrence',()=>{
    for (const delta of [-5,0,5]) {
        const now = time + delta*m;
        assert.equal(due([todo],now-m,now+59000).at,now);
        assert.equal(due([todo],now,now+59000),null);
    }
    assert.equal(due([todo],0,time+10*m),null);
    for (const [frequency,days] of [['daily',20],['weekly',28],['monthly',31]]) {
        const when = time+days*day;
        assert.equal(due([{...todo,frequency}],0,when).at,when);
        assert.equal(due([{...todo,frequency,until:time}],0,when),null);
    }
});
function documentAt(when, completed=false) {
    return {updateTime:when,fields:{items:{arrayValue:{values:[{mapValue:{fields:{
        completed:{booleanValue:completed},text:{stringValue:todo.text},reminder:{mapValue:{fields:{
            enabled:{booleanValue:true},datetime:{stringValue:'2026-12-20T09:00'}
        }}}
    }}}]}}}};
}
test('Firebase REST data and Vietnam timezone',()=>{
    assert.equal(reminders(documentAt(''))[0].time,time);
    assert.deepEqual(reminders(documentAt('',true)),[]);
});
test('calendar reminders use the selected advance notice without moving the start',()=>{
    const doc = documentAt('');
    doc.fields.items.arrayValue.values[0].mapValue.fields.reminder.mapValue.fields.leadMinutes={integerValue:'10'};
    const tasks = reminders(doc);
    assert.equal(due(tasks,time-11*m,time-10*m).title,'Còn 10 phút');
    assert.equal(due(tasks,time-6*m,time-5*m),null);
    assert.equal(due(tasks,time-m,time).at,time);
});
test('D1 lease, device isolation, retries, expiry and deduplication', async()=>{
    const DB = database();
    DB.prepare('INSERT INTO schedules VALUES(?,?,?)').bind('me','1',JSON.stringify([todo])).run();
    for(const endpoint of ['a','b','c']) DB.prepare('INSERT INTO devices VALUES(?,?,?,?,0)').bind(endpoint,'me',JSON.stringify({endpoint}),time-m).run();
    const sent = [];
    const send = async (_,sub) => {sent.push(sub.endpoint);return {a:201,b:503,c:410}[sub.endpoint]};
    await Promise.all([tick({DB,ALLOWED_UIDS:'me'},time,send),tick({DB,ALLOWED_UIDS:'me'},time,send)]);
    assert.deepEqual(sent.sort(),['a','b','c']);
    await tick({DB,ALLOWED_UIDS:'me'},time+m,send);
    assert.deepEqual(sent,['a','b','c','b']);
    assert.equal(DB.prepare('SELECT count(*) n FROM devices').bind().first().n,2);
});
test('register, encrypted test push, update, reject stale sync, disable and enforce access',async t=>{
    const pair = createECDH('prime256v1');
    pair.generateKeys();
    const env = {DB:database(),APP_ORIGIN:'https://app.example',ALLOWED_UIDS:'me',VAPID_SUBJECT:'mailto:user@example.org',
        VAPID_PUBLIC:pair.getPublicKey().toString('base64url'),VAPID_PRIVATE:pair.getPrivateKey().toString('base64url')};
    const sub = {endpoint:'https://fcm.googleapis.com/fcm/send/sample',keys:{p256dh:createECDH('prime256v1').generateKeys().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
    let doc=documentAt('2026-12-19T00:00:00Z'), sent;
    t.mock.method(globalThis,'fetch',async(url,opts)=>{
        if(url.startsWith('https://identitytoolkit.')) return Response.json({users:[{localId:'me'}]});
        if(url.startsWith('https://firestore.')) return Response.json(doc);
        assert.equal(url,sub.endpoint);
        sent=opts;
        return new Response(null,{status:201});
    });
    const call = async (path, body=sub, origin=env.APP_ORIGIN)=> (await worker.fetch(new Request('https://worker.example/'+path,{
        method:'POST',headers:{Origin:origin,authorization:'Bearer mock'},body:JSON.stringify(body)
    }),env)).status;
    assert.equal(await call('enable',sub,'https://other.example'),403);
    assert.equal(await call('enable',{...sub,endpoint:'https://invalid.example'}),400);
    env.ALLOWED_UIDS='other';
    assert.equal(await call('enable'),403);
    env.ALLOWED_UIDS='me';
    assert.equal(await call('enable'),200);
    assert.equal(await call('enable'),200);
    assert.equal(await call('test'),200);
    assert.equal(sent.headers['content-encoding'],'aes128gcm');
    assert.equal(sent.body.byteLength,4096);
    doc=documentAt('2026-12-19T01:00:00Z',true);
    assert.equal(await call('sync'),200);
    doc=documentAt('2026-12-19T00:00:00Z');
    assert.equal(await call('sync'),200);
    assert.equal(env.DB.prepare('SELECT tasks FROM schedules').bind().first().tasks,'[]');
    assert.equal(await call('disable'),200);
    assert.equal(await call('test'),404);
    assert.equal(env.DB.prepare('SELECT count(*) n FROM schedules').bind().first().n,0);
});
