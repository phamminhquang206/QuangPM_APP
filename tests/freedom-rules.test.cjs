const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const host = process.env.FIRESTORE_EMULATOR_HOST;
const project = 'demo-freedom';
const base = 'http://' + host + '/v1/projects/' + project + '/databases/(default)/documents';

function token(uid, email, verified = true) {
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    return encode({ alg: 'none', typ: 'JWT' }) + '.' + encode({
        iss: 'https://securetoken.google.com/' + project, aud: project, auth_time: now,
        sub: uid, user_id: uid, iat: now, exp: now + 3600, email, email_verified: verified,
        firebase: { sign_in_provider: 'google.com', identities: { email: [email] } }
    }) + '.';
}

test('Firestore grants access to the two listed verified accounts and isolates their data', { skip: !host }, async () => {
    assert.match(host, /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/);
    async function expect(status, path, auth, fields) {
        const headers = auth ? { Authorization: 'Bearer ' + auth } : {};
        if (fields) headers['Content-Type'] = 'application/json';
        const response = await fetch(base + path, { method: fields ? 'PATCH' : 'GET', headers,
            body: fields && JSON.stringify({ fields }), signal: AbortSignal.timeout(10000) });
        const body = await response.text();
        assert.equal(response.status, status, body);
    }
    const rules = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');
    const allowlist = rules.match(/email\.lower\(\) in \[([^\]]+)\]/)?.[1];
    const emails = Array.from((allowlist || '').matchAll(/'([^']+)'/g), match => match[1]);
    assert.equal(emails.length, 2);
    assert.equal(new Set(emails).size, 2);
    const first = token('first', emails[0].toUpperCase());
    const second = token('second', emails[1]);
    const other = token('other', 'other@example.test');
    const unverified = token('first', emails[0], false);
    for (const path of ['/calendarPrivate/first','/calendarSessions/first']) {
        await expect(403,path,first);
        await expect(403,path,first,{active:{booleanValue:true}});
    }
    const plan = { planJson: { stringValue: '{}' } };
    const progress = { note: { stringValue: 'test' } };
    for (const [uid, auth] of [['first', first], ['second', second]]) {
        await expect(404, '/freedom2027/' + uid, auth);
        await expect(200, '/freedom2027/' + uid, auth, plan);
        await expect(200, '/freedom2027/' + uid + '/days/2027-01-04', auth, progress);
        await expect(200, '/freedom2027/' + uid + '/days', auth);
    }
    await expect(403, '/freedom2027/first/days/2027-01-04', second);
    await expect(403, '/freedom2027/first', unverified);
    await expect(403, '/freedom2027/other', other, plan);
    await expect(403, '/freedom2027/first', null);
    await expect(200, '/users/other/data/todos', other, progress);
    await expect(200, '/users/other/activityTemplates/example', other, progress);
    await expect(403, '/users/other/activityTemplates/example', first);
    const str = stringValue => ({stringValue});
    const int = n => ({integerValue:String(n)});
    const link = '/freedom2027/first/links/habit_example';
    const version = {mapValue:{fields:{from:str('2027-01-04'),target:str('month_0'),xp:int(15)}}};
    const record = {source:str('habit_example'),rev:int(1),versions:{arrayValue:{values:[version]}}};
    await expect(403,link,second,record);
    await expect(403,'/freedom2027/other/links/habit_example',other,record);
    await expect(200,link,first,record);
    await expect(200,link,first,{...record,rev:int(2),versions:{arrayValue:{values:[version,version]}}});
    await expect(403,link,first,record);
    await expect(200,'/freedom2027/first/questSlots/quest_2',first,{source:record.source});
    const entry = {source:record.source,day:str('2027-01-04'),title:str('Reading'),done:{booleanValue:true},
        linkId:str('v1'),label:str('January'),xp:int(15),target:str('month_0'),rev:int(1),at:int(100)};
    const contribution = '/freedom2027/first/contributions/habit_example_2027-01-04';
    await expect(200,contribution,first,entry);
    await expect(200,contribution,first,{...entry,done:{booleanValue:false}});
    await expect(403,contribution,first,{...entry,xp:int(30)});
    await expect(403,contribution,other);
});
