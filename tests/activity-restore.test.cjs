// Isolated demo emulator only. Preserve typed wire values including int64.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const host = process.env.FIRESTORE_EMULATOR_HOST;
const root = 'projects/demo-freedom/databases/(default)/documents';

async function request(path, options = {}) {
    assert.match(host, /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/);
    const response = await fetch('http://'+host+'/v1/'+root+path, { ...options,
        headers: {Authorization:'Bearer owner','Content-Type':'application/json'},
        signal: AbortSignal.timeout(10000) });
    assert.ok(response.ok, 'Emulator HTTP ' + response.status);
    return response.json();
}

async function snapshot(uid) {
    const records = {};
    for (const name of ['users/{uid}/data/todos','users/{uid}/data/focus_room','freedom2027/{uid}']) {
        records[name] = (await request('/'+name.replace('{uid}',uid))).fields;
    }
    for (const collection of ['freedom2027/{uid}/days','freedom2027/{uid}/weeks',
        'freedom2027/{uid}/goals','users/{uid}/pomodoro_history']) {
        let token = '';
        do {
            const page = await request('/'+collection.replace('{uid}',uid) + '?pageSize=5&pageToken=' + encodeURIComponent(token));
            for (const doc of page.documents || []) records[collection+'/'+doc.name.split('/').at(-1)] = doc.fields;
            token = page.nextPageToken;
        } while (token);
    }
    return records;
}

async function restoreEmpty(uid, records) {
    const writes = Object.entries(records).map(([path,fields]) => ({
        update:{name:root+'/'+path.replace('{uid}',uid),fields},
        currentDocument:{exists:false}
    }));
    return request(':commit', {method:'POST',body:JSON.stringify({writes})});
}

test('Backup round trip and a nested check-in preserve all other fields', {skip:!host}, async () => {
    const text = stringValue => ({ stringValue });
    const map = fields => ({mapValue:{fields}});
    const list = (...values) => ({arrayValue:{values}});
    const fixture = {
        'users/{uid}/data/todos':{
            topics:list(map({id:text('topic')})),unknown:{integerValue:'9007199254740993'},
            items:list(map({id:text('0'),text:text('Học'),subtasks:list(map({id:text('step')})),
                reminder:map({frequency:text('weekly'),stage:{integerValue:'1'}})}),map({id:text('1'),text:text('Học')}))
        },
        'users/{uid}/data/focus_room':{balance:{integerValue:'60'}},
        'users/{uid}/pomodoro_history/focus-abc':{endedAt:{timestampValue:'2027-01-01T01:02:03Z'}},
        'freedom2027/{uid}':{planJson:text('{"daily":[["Học",20],["Viết",15]]}')},
        'freedom2027/{uid}/goals/year_0':{done:{booleanValue:true}},
        'freedom2027/{uid}/weeks/2027-01-04':{mins:map({0:{integerValue:'0'}}),win:text('Ghi chú tuần')}
    };
    for(let i=1;i<=14;i++) fixture['freedom2027/{uid}/days/2027-01-'+String(i).padStart(2,'0')] = {
        done:map({0:{booleanValue:false},1:{booleanValue:true}}),sleep:{integerValue:'0'},
        note:text('Ngày '+i),mood:{nullValue:null}
    };
    const uid = 'fixture-' + crypto.randomUUID();
    await restoreEmpty(uid,fixture);
    const backup = JSON.stringify(await snapshot(uid));
    assert.deepEqual(JSON.parse(backup),fixture);
    await restoreEmpty(uid+'-copy',JSON.parse(backup));
    assert.deepEqual(await snapshot(uid+'-copy'),fixture);
    const key = 'freedom2027/{uid}/days/2027-01-04';
    await request('/'+key.replace('{uid}',uid)+'?updateMask.fieldPaths=done.%600%60',{
        method:'PATCH',body:JSON.stringify({fields:{done:map({0:{booleanValue:true}})}})
    });
    const expected = JSON.parse(backup);
    expected[key].done.mapValue.fields[0].booleanValue = true;
    assert.deepEqual(await snapshot(uid),expected);
    await assert.rejects(restoreEmpty(uid,fixture),/Emulator HTTP/);
    assert.deepEqual(await snapshot(uid),expected);
});
