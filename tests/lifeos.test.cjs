const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const model = require('../lifeos-model.js');

const day = '2027-01-04';
const rule = { type: 'rule', ruleId: 'work', effective: day, active: true, weekdays: [1, 2],
    title: 'Việc chính', context: 'work', optional: true, xp: 30, goalId: 'year', time: '09:00' };

test('calendar periods use local days and weeks can start Monday or Sunday', () => {
    assert.equal(model.dayKey(new Date('2027-01-03T17:01:00Z')), day);
    assert.equal(model.validDay('2027-02-29'), false);
    assert.deepEqual(model.period('2027-12-31', 'quarter'), ['2027-10-01', '2027-12-31']);
    assert.deepEqual(model.period(day, 'week'), [day, '2027-01-10']);
    assert.deepEqual(model.period(day, 'week', 0), ['2027-01-03', '2027-01-09']);
    assert.equal(model.sleepMinutes('23:30', '07:00'), 450);
    assert.equal(model.sleepMinutes('', '07:00'), null);
});

test('each recurrence has one stable identity after revision, reschedule and undo', () => {
    const records = new Map([['rule_work', rule]]);
    const [instance] = model.occurrences(day, records);
    assert.equal(instance.id, 'occ_work_' + day);
    records.set('revision', { ...rule, effective: '2027-01-05', title: 'Việc mới' });
    assert.equal(model.occurrences(day, records)[0].title, rule.title);
    records.set(instance.id, { ...instance, day: '2027-01-05', status: 'completed' });
    assert.equal(model.occurrences(day, records).length, 0);
    const nextDay = model.dayTasks('2027-01-05', records);
    assert.equal(nextDay.length, 2);
    assert.equal(new Set(nextDay.map(task => task.id)).size, 2);
    assert.deepEqual(model.dailyXP(nextDay), { earned: 30, available: 60 });
    assert.equal(model.xpSummary(records, '2027-01-05').total, 30);
    records.delete(instance.id);
    assert.equal(model.occurrences(day, records)[0].status, 'pending');
    assert.equal(model.xpSummary(records, '2027-01-05').total, 0);
});

test('days off and Recovery omit pending quests while retaining completed XP', () => {
    const records = new Map([['rule_work', rule]]);
    const [instance] = model.occurrences(day, records);
    for (const override of [{ off: true }, { recovery: true }]) {
        records.set('day_' + day, override);
        assert.deepEqual(model.dailyXP(model.dayTasks(day, records)), { earned: 0, available: 0 });
    }
    records.set(instance.id, { ...instance, status: 'completed' });
    assert.deepEqual(model.dailyXP(model.dayTasks(day, records)), { earned: 30, available: 30 });
});

test('report keeps missing values distinct and computes sleep from synchronized fields', () => {
    const records = new Map([['log_' + day, { type: 'log', sleepMinutes: 0, bed: '23:30', wake: '07:00',
        mood: null, studyMinutes: 0 }]]);
    const review = model.report(records, day, '2027-01-06', '2027-01-05');
    assert.equal(review.logs.length, 2);
    assert.equal(review.sleep, 450);
    assert.equal(review.study, 0);
    assert.equal(review.mood, null);
    assert.equal(model.report(new Map(), day, day, day).study, null);
});

test('goal graphs reject cycles through support links and count shared quests once', () => {
    const records = new Map([
        ['year', { type: 'goal' }],
        ['quarter', { type: 'goal', parentId: 'year' }],
        ['month', { type: 'goal', parentId: 'quarter', supportIds: ['year'] }]
    ]);
    assert.equal(model.createsCycle(records, 'year', '', ['month']), true);
    assert.equal(model.createsCycle(records, 'year', '', []), false);
    const completed = { id: 'a', goalId: 'month', applies: true, status: 'completed' };
    const pending = { id: 'b', goalId: 'quarter', applies: true, status: 'pending' };
    assert.equal(model.goalProgress('year', records, [completed, completed, pending]), 50);
});

test('seed IDs are stable and JSON round-trips goals and legacy links', () => {
    const seed = [
        '## 3. Mục tiêu', '| Y1 | Sức khỏe | Giữ sức khỏe | Lịch ngủ |',
        '## 4. Kế hoạch tháng', '| 12/2027 | Tổng kết | Báo cáo | Y1–Y6 |',
        '## 5. Kế hoạch tuần'
    ].join('\n');
    const entries = model.parseSeed(seed);
    assert.deepEqual(entries.map(row => row.id), ['seed_2027_Y1', 'seed_2027_2027-12']);
    assert.deepEqual(entries[1].record.supportIds, [2, 3, 4, 5, 6].map(index => 'seed_2027_Y' + index));
    const records = [...entries, { id: 'old', record: { type: 'taskLink', goalId: entries[0].id } }];
    const backup = { format: 'lifeos', version: 1, records };
    assert.deepEqual(model.decodeBackup(JSON.stringify(backup)), records);
    assert.throws(() => model.decodeBackup(JSON.stringify({ ...backup, records: [entries[0], entries[0]] })), /trùng ID/);
});

test('financial CSV preserves escaped text and portfolio returns remove external cash flows', () => {
    const rows = [['day', 'kind', 'amount', 'note'], [day, 'deposit', '10', 'a,"b"\nc']];
    assert.deepEqual(model.decodeCSV('\uFEFF' + model.encodeCSV(rows)), rows);
    const entries = [
        { day, kind: 'valuation', amount: 100 },
        { day: '2027-01-08', kind: 'deposit', amount: 50 },
        { day: '2027-01-10', kind: 'valuation', amount: 150 }
    ];
    assert.equal(model.portfolioSummary(entries).performance, 0);
    entries.push({ day: '2027-01-20', kind: 'valuation', amount: 120 });
    assert.equal(Math.round(model.portfolioSummary(entries).drawdown), 20);
});

test('Coach calls the provider only after Firestore grants access and forwards only the approved prompt', async () => {
    class HttpsError extends Error {
        constructor(code, message) {
            super(message);
            this.code = code;
        }
    }
    const calls = [];
    const exports = {};
    let allowed = false;
    const context = {
        exports, AbortSignal, process: { env: { GCLOUD_PROJECT: 'demo-lifeos' } },
        require: name => name === 'firebase-functions/v2/https' ? { HttpsError, onCall: (_, fn) => fn } : {
            defineJsonSecret: () => ({ value: () => ({ gemini: 'test-secret' }) }),
            defineString: (_, { default: value }) => ({ value: () => value })
        },
        fetch: async (url, options) => {
            calls.push([url, options]);
            if (url.includes('firestore.googleapis.com')) {
                return { ok: allowed, json: async () => [{ missing: JSON.parse(options.body).documents[0] }] };
            }
            return { ok: true, json: async () => ({
                candidates: [{ content: { parts: [{ text: '{"text":"Câu trả lời","goal":"Mục tiêu"}' }] } }]
            }) };
        }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../functions/index.js'), 'utf8'), context);
    const request = { auth: { uid: 'user' }, rawRequest: { get: () => 'Bearer test-token' },
        data: { provider: 'gemini', prompt: 'Nội dung đã duyệt', unrelated: 'Dữ liệu riêng khác' } };
    await assert.rejects(exports.lifeosCoach(request), { code: 'permission-denied' });
    assert.equal(calls.length, 1);
    allowed = true;
    const result = await exports.lifeosCoach(request);
    assert.equal(result.goal, 'Mục tiêu');
    const [, provider] = calls.at(-1);
    assert.equal(provider.headers['x-goog-api-key'], 'test-secret');
    assert.equal(JSON.parse(provider.body).contents[0].parts[0].text, request.data.prompt);
    assert.equal(provider.body.includes(request.data.unrelated), false);
});
