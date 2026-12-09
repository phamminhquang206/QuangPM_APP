const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readRows, legacyRecords, dayScore, dailyQuests, monday } = require('../freedom.js');

test('reads only literal plan rows and preserves wording, order and XP', () => {
    const source = "const daily=[['Ngủ đủ 7–9 tiếng',25],['Việc công ty',30]];\nthrow new Error('never run');";
    assert.deepEqual(readRows(source, 'daily'), [['Ngủ đủ 7–9 tiếng', 25], ['Việc công ty', 30]]);
    assert.throws(() => readRows('const daily=[window.alert(1)];', 'daily'));
});

test('legacy export preserves completion and actual zero values without filling missing values', () => {
    const rows = legacyRecords({
        year: { '0-0': true }, month: { 0: false },
        weeks: { '2027-01-04': { mins: [0, 60], win: 'Kế hoạch' } },
        days: { '2027-01-04': { done: [false, true], rest: false, sleep: '0' } }
    });
    assert.equal(rows.length, 4);
    assert.deepEqual(rows[1], ['goals', 'month_0', { done: false }]);
    assert.deepEqual(rows[2][2], { done: { 0: false, 1: true }, rest: false, sleep: 0, mood: null, note: '' });
    assert.deepEqual(rows[3][2].mins, { 0: 0, 1: 60 });
    assert.equal(monday('2027-01-10'), '2027-01-04');
});

test('a rest day excludes the company task without changing its stored completion', () => {
    const schedule = [['Ngủ', 25], ['Việc công ty', 30], ['Học', 20], ['Vận động', 15], ['Sở thích', 10]];
    const record = { done: { 0: true, 1: true } };
    assert.deepEqual(dayScore(schedule, record, '2027-01-09'), [25, 70]);
    assert.deepEqual(dayScore(schedule, { ...record, rest: false }, '2027-01-09'), [55, 100]);
    assert.equal(record.done[1], true);
});

test('daily quests use the exact morning and evening text of the selected weekday', () => {
    const table = [['Ngày', 'Buổi sáng', 'Buổi tối'], ['Chủ nhật', 'Tổng kết tuần 15 phút', 'Gia đình, nghỉ ngơi'],
        ['Thứ 2', 'Học chứng khoán 30 phút', 'Vọc công nghệ'], ['Thứ 6', 'Tự do, nghỉ ngơi', 'Giải trí tự do']];
    const daily = [['Ngủ', 25], ['Việc công ty', 30], ['Học', 20], ['Vận động', 15], ['Sở thích', 10]];
    const plan = { daily, reference: { week: { tables: [table] } } };
    const record = { done: { 1: true, 2: true, 4: true } };
    for (const [day, expected] of [['2027-01-03', table[1]], ['2027-01-04', table[2]], ['2027-01-08', table[3]]]) {
        const tasks = dailyQuests(plan, day, record);
        assert.deepEqual(tasks[2], { index: 2, title: 'Buổi sáng · ' + expected[1], xp: 20, off: false, done: true });
        assert.deepEqual(tasks[4], { index: 4, title: 'Buổi tối · ' + expected[2], xp: 10, off: false, done: true });
        assert.equal(tasks[1].off, day === '2027-01-03');
        assert.equal(tasks[3].title, 'Vận động');
    }
    assert.equal(dailyQuests({ daily }, '2027-01-04', record)[2].title, 'Học');
});
