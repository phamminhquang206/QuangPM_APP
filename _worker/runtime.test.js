import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

for(const offline of [false,true]) test('workerd Web Push and Calendar '+(offline?'offline OAuth':'session'), async t => {
    const pair = createECDH('prime256v1');
    pair.generateKeys();
    const sub = {endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{
        p256dh:createECDH('prime256v1').generateKeys().toString('base64url'),auth:randomBytes(16).toString('base64url')
    }};
    const origin = 'https://app.example';
    const {outputFiles} = await build({entryPoints:['worker.js'],format:'esm',external:['node:*'],
        banner:{js:"import { createRequire } from 'node:module'; const require=createRequire('/worker.js');"},bundle:true,write:false});
    const sent = [],newTasks=[],created=new Map();
    let redirect = false, refreshes=0;
    const mf = new Miniflare(convertV4MiniflareOptions({cf:false,
        modules:true, compatibilityFlags:['nodejs_compat'], script:process.env.WORKER_BUNDLE?readFileSync(process.env.WORKER_BUNDLE,'utf8'):outputFiles[0].text, compatibilityDate:'2026-06-01',d1Databases:['DB'],
        bindings:{...(offline?{CALENDAR_CLIENT_ID:'client',CALENDAR_CLIENT_SECRET:'secret',CALENDAR_KEY:randomBytes(32).toString('base64'),
            CALENDAR_REDIRECT:'https://worker.example/calendar/callback'}:{}),CALENDAR_SESSION:'1',APP_ORIGIN:origin,ALLOWED_UIDS:'me',FIREBASE_API_KEY:'test',FIREBASE_PROJECT:'test',
            VAPID_SUBJECT:'mailto:test@example.org',VAPID_PUBLIC:pair.getPublicKey().toString('base64url'),
            VAPID_PRIVATE:Buffer.from(pair.getPrivateKey().toString('hex').padStart(64,'0'),'hex').toString('base64url')},
        outboundService:async req=>{
            if(req.url==='https://oauth2.googleapis.com/token') {
                const form=new URLSearchParams(await req.text());
                assert.equal(form.get('client_secret'),'secret');
                if(form.get('grant_type')==='authorization_code') {
                    assert.ok(form.get('code_verifier'));
                    return Response.json({access_token:'ephemeral',refresh_token:'private-refresh',scope:'https://www.googleapis.com/auth/calendar.app.created'});
                }
                assert.equal(form.get('refresh_token'),'private-refresh');
                refreshes++;
                return Response.json({access_token:'ephemeral'});
            }
            if(req.url.startsWith('https://identitytoolkit.googleapis.com/')) return Response.json({users:[{localId:'me',providerUserInfo:[{providerId:'google.com',rawId:'google-me'}]}]});
            if(req.url.startsWith('https://firestore.googleapis.com/')) return Response.json({fields:{items:{arrayValue:{values:[{mapValue:{fields:{
                id:{stringValue:'existing'},text:{stringValue:'Existing'},startDate:{stringValue:'2028-01-01'},endDate:{stringValue:'2028-01-02'}
            }}},...newTasks]}}}});
            if(req.url.startsWith('https://openidconnect.googleapis.com/')) return Response.json({sub:'google-me',email_verified:true,email:'mock@example.test'});
            if(req.url.startsWith('https://www.googleapis.com/calendar/v3/calendars')) {
                assert.equal(req.headers.get('Authorization'),'Bearer ephemeral');
                const path=new URL(req.url).pathname;
                if(path.endsWith('/events') && req.method==='POST') {
                    const event={...await req.json(),etag:'1'};
                    assert.ok(!created.has(event.id));
                    created.set(event.id,event);
                    return Response.json(event);
                }
                if(created.has(path.split('/').at(-1))) return Response.json(created.get(path.split('/').at(-1)));
                if(path.endsWith('/events')) return Response.json({items:[],nextSyncToken:'cursor'});
                if(path.includes('/events/')) return Response.json({},{status:404});
                return Response.json({id:'dedicated',timeZone:'Asia/Ho_Chi_Minh'});
            }
            sent.push([req.url,req.headers.get('content-encoding'),(await req.arrayBuffer()).byteLength]);
            if (redirect) return Response.redirect('https://example.org/untrusted',307);
            return new Response(null,{status:201});
        }
    }));
    t.after(()=>mf.dispose());
    const db=await mf.getD1Database('DB');
    for(const sql of readFileSync('schema.sql','utf8').split(';').filter(x=>x.trim())) await db.prepare(sql).run();
    for(const sql of readFileSync('calendar.sql','utf8').split(';').filter(x=>x.trim())) await db.prepare(sql).run();
    const calendar=async body=>{
        const res=await mf.dispatchFetch('https://worker.example/calendar',{method:'POST',headers:{
            Origin:origin,Authorization:'Bearer test','Content-Type':'application/json',...(offline?{}:{'X-Calendar-Session':'ephemeral'})
        },body:JSON.stringify(body)});
        const result=await res.json();
        assert.equal(res.status,200,JSON.stringify(result));
        return result;
    };
    assert.equal((await calendar({action:'status'})).connected,false);
    const login=await calendar({action:'connect'});
    if(offline) {
        const params=new URL(login.url).searchParams;
        assert.equal(params.get('access_type'),'offline');
        const callback=params.get('redirect_uri')+'?code=test&state='+params.get('state');
        const res=await mf.dispatchFetch(callback);
        assert.equal(res.status,200,await res.text());
        assert.equal((await mf.dispatchFetch(callback)).status,400);
        login.email=(await calendar({...login,action:'verify'})).email;
        assert.equal(login.email,'mock@example.test');
    }
    const initial=await calendar({...login,action:'confirm'});
    assert.equal(initial.sessionOnly,!offline);
    assert.equal((await calendar({action:'status'})).generation,initial.generation);
    assert.equal(initial.links.length,0);
    const result=await calendar({action:'export',taskId:'existing',generation:initial.generation,
        preview:{text:'Existing',range:{start:'2028-01-01',end:'2028-01-02'}}});
    assert.equal(result.links[0].status,'ok');
    assert.ok(initial.autoKey && initial.autoNew);
    for(const [key,marker] of [['queued',initial.autoKey],['optout',null],['otherSession','old']]) {
        const fields={id:{stringValue:key},text:{stringValue:key},endDate:{stringValue:'2028-01-09'}};
        if(marker) fields.calendarAuto={stringValue:marker};
        newTasks.push({mapValue:{fields}});
    }
    const auto=()=>calendar({action:'auto',generation:initial.generation});
    assert.equal((await auto()).links.length,2);
    assert.equal([...created.values()][1].summary,'queued');
    assert.equal([...created.values()][1].end.date,'2028-01-10');
    await auto();
    assert.equal(created.size,2);
    await calendar({action:'unlink',taskId:'queued',generation:initial.generation});
    assert.equal((await auto()).links.length,1);
    assert.equal(created.size,2);
    const row=await db.prepare('SELECT state FROM calendar_accounts').first();
    assert.ok(!row.state.includes('ephemeral') && !row.state.includes('private-refresh'));
    if(offline) assert.ok(refreshes>=2);
    assert.equal((await calendar({action:'disconnect',generation:initial.generation})).connected,false);
    const call=path=>mf.dispatchFetch('https://worker.example/'+path,{method:'POST',headers:{Origin:origin,Authorization:'Bearer test'},body:JSON.stringify(sub)});
    assert.equal((await call('enable')).status,200);
    assert.equal((await call('test')).status,200);
    assert.deepEqual(sent,[[sub.endpoint,'aes128gcm',4096]]);
    const now = Date.now();
    await db.prepare('UPDATE devices SET cursor_ms=?').bind(now-60000).run();
    await db.prepare('UPDATE schedules SET tasks=?').bind(JSON.stringify([{time:now-1000,text:'Test',frequency:'once'}])).run();
    const worker = await mf.getWorker();
    await worker.scheduled();
    await worker.scheduled();
    assert.equal(sent.length,2);
    assert.equal(sent[1][0],sub.endpoint);
    redirect = true;
    assert.equal((await call('test')).status,502);
    assert.equal(sent.length,3);
    assert.ok(sent.every(([url])=>url===sub.endpoint));
});
