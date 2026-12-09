const assert = require('node:assert/strict');
const { test } = require('node:test');

const host = process.env.FIRESTORE_EMULATOR_HOST;
const project = 'demo-lifeos';
const database = 'projects/' + project + '/databases/(default)';
const base = 'http://' + host + '/v1/' + database + '/documents';

function token(uid, email, verified = true) {
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const claims = {
        iss: 'https://securetoken.google.com/' + project, aud: project, auth_time: now,
        sub: uid, user_id: uid, iat: now, exp: now + 3600, email, email_verified: verified,
        firebase: { sign_in_provider: 'google.com', identities: { email: [email] } }
    };
    return encode({ alg: 'none', typ: 'JWT' }) + '.' + encode(claims) + '.';
}

async function request(path, auth, method = 'GET', body) {
    const headers = auth ? { Authorization: 'Bearer ' + auth } : {};
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(10000) });
    return { status: response.status, text: await response.text() };
}

test('deployed rules isolate the two verified Firebase accounts', { skip: !host }, async () => {
    assert.match(host, /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/);
    const a = token('a', 'PhamMinhQuang206@gmail.com');
    const b = token('b', 'quangphamminh704@gmail.com');
    const other = token('other', 'other@example.com');
    const unverified = token('unverified', 'phamminhquang206@gmail.com', false);
    const collection = uid => '/users/' + uid + '/lifeos/workspace/records';
    const body = { fields: { type: { stringValue: 'log' } } };
    const expect = async (status, ...args) => {
        const got = await request(...args);
        assert.equal(got.status, status, got.text);
    };
    for (const [uid, auth] of [['a', a], ['b', b]]) {
        await expect(404, '/lifeosAccess/' + uid, auth);
        await expect(200, ':batchGet', auth, 'POST', { documents: [database + '/documents/lifeosAccess/' + uid] });
        await expect(200, collection(uid) + '/log', auth, 'PATCH', body);
        await expect(200, collection(uid) + '/log', auth);
        await expect(200, collection(uid), auth);
    }
    for (const [uid, auth] of [['other', other], ['unverified', unverified], ['a', null]]) {
        await expect(403, '/lifeosAccess/' + uid, auth);
        await expect(403, ':batchGet', auth, 'POST', { documents: [database + '/documents/lifeosAccess/' + uid] });
        await expect(403, collection(uid) + '/log', auth, 'PATCH', body);
        await expect(403, collection(uid) + '/log', auth);
    }
    await expect(403, collection('a') + '/log', b);
    await expect(403, collection('b') + '/log', a);
    await expect(403, '/lifeosAccess/a', a, 'PATCH', body);
    await expect(200, '/users/other/data/todos', other, 'PATCH', body);
    await expect(200, '/users/other/data/todos', other);
    await expect(403, '/users/other/data/todos', a);
    await expect(200, collection('a') + '/log', a, 'DELETE');
});
