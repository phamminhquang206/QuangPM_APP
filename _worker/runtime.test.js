import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

test('workerd sends test Web Push using D1 and simulated providers', async t => {
    const pair = createECDH('prime256v1');
    pair.generateKeys();
    const sub = {endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{
        p256dh:createECDH('prime256v1').generateKeys().toString('base64url'),auth:randomBytes(16).toString('base64url')
    }};
    const origin = 'https://app.example';
    const {outputFiles} = await build({entryPoints:['worker.js'],format:'esm',bundle:true,write:false});
    const sent = [];
    let redirect = false;
    const mf = new Miniflare(convertV4MiniflareOptions({cf:false,
        modules:true, script:outputFiles[0].text, compatibilityDate:'2026-06-01',d1Databases:['DB'],
        bindings:{APP_ORIGIN:origin,ALLOWED_UIDS:'me',FIREBASE_API_KEY:'test',FIREBASE_PROJECT:'test',
            VAPID_SUBJECT:'mailto:test@example.org',VAPID_PUBLIC:pair.getPublicKey().toString('base64url'),
            VAPID_PRIVATE:Buffer.from(pair.getPrivateKey().toString('hex').padStart(64,'0'),'hex').toString('base64url')},
        outboundService:async req=>{
            if(req.url.startsWith('https://identitytoolkit.googleapis.com/')) return Response.json({users:[{localId:'me'}]});
            if(req.url.startsWith('https://firestore.googleapis.com/')) return Response.json({});
            sent.push([req.url,req.headers.get('content-encoding'),(await req.arrayBuffer()).byteLength]);
            if (redirect) return Response.redirect('https://example.org/untrusted',307);
            return new Response(null,{status:201});
        }
    }));
    t.after(()=>mf.dispose());
    const db=await mf.getD1Database('DB');
    for(const sql of readFileSync('schema.sql','utf8').split(';').filter(x=>x.trim())) await db.prepare(sql).run();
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
