const assert = require('node:assert/strict');
const { test } = require('node:test');
const { todayTasks, promptContents, parseGeminiReply, freedomAttachment } = require('../assistant.js');

test('Today groups unfinished tasks once and orders their local dates', () => {
    const now = new Date(2026, 10, 14, 12);
    const reminder = new Date(2026, 10, 14, 13).getTime();
    const tasks = [
        { id: 'late', endDate: '2026-11-13', reminder },
        { id: 'today', endDate: '2026-11-14', reminder },
        { id: 'later-today', endDate: '2026-11-14T19:00' },
        { id: 'remind', endDate: '2026-11-16', reminder },
        { id: 'done', endDate: '2026-11-14', reminder, completed: true },
        { id: 'unscheduled' }
    ];
    const groups = todayTasks(tasks, task => task.reminder, now);
    assert.deepEqual(groups.map(group => group.map(({ task }) => task.id)), [
        ['late'], ['later-today', 'today'], ['remind']
    ]);
});

test('Gemini gets a bounded dialogue and only the current preview as an attachment', () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
        question: 'Question ' + index, reply: 'Reply ' + index, attachment: 'Previous private attachment'
    }));
    const excerpt = 'Selected note excerpt\n  Exact preview whitespace  ';
    const payload = promptContents(history, 'New question', excerpt);
    assert.equal(payload.length, 13);
    assert.equal(payload[0].parts[0].text, 'Question 2');
    assert.deepEqual(payload.at(-1), {
        role: 'user', parts: [{ text: 'New question' }, { text: excerpt }]
    });
    assert.equal(JSON.stringify(payload).includes('Previous private attachment'), false);
});

test('Only usable Gemini plans become task suggestions', () => {
    const reply = 'Bắt đầu theo các bước này.';
    assert.deepEqual(parseGeminiReply(JSON.stringify({
        reply, plan: { title: '  Làm website  ', steps: ['Chọn nội dung', '', 4, 'Chọn nội dung', 'Dựng trang'] }
    })), { reply, plan: { title: 'Làm website', steps: ['Chọn nội dung', 'Dựng trang'] } });
    assert.deepEqual(parseGeminiReply(JSON.stringify({ reply, plan: { title: 'Làm website', steps: [] } })), { reply });
    assert.deepEqual(parseGeminiReply('Câu trả lời thông thường'), { reply: 'Câu trả lời thông thường' });
});

test('Freedom allows explicit task or check-in attachments and keeps private fields separate', () => {
    const data = { ready: true, day: '2027-01-03', points: 15, maximum: 70, rest: true,
        tasks: [{ title: 'Vận động', done: true }], sleep: 0, mood: 2, note: 'Ghi chú riêng' };
    const tasks = freedomAttachment(data, 'quests');
    assert.match(tasks, /15\/70 XP · Recovery\n\[x\] Vận động/);
    assert.doesNotMatch(tasks, /Ngủ|Tâm trạng|Ghi chú riêng/);
    const checkin = freedomAttachment(data, 'checkin');
    assert.match(checkin, /Ngủ 0 giờ\nTâm trạng 2\/5\nGhi chú riêng/);
    assert.doesNotMatch(checkin, /Vận động/);
    assert.equal(freedomAttachment(null, 'checkin'), '');
    assert.equal(freedomAttachment(data, ''), '');
});
