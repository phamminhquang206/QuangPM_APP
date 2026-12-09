(function (root) {
    'use strict';

    const timezone = 'Asia/Ho_Chi_Minh';
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const recordId = /^[a-zA-Z0-9_-]{1,160}$/;
    const types = Object.freeze(['settings', 'vision', 'goal', 'task', 'rule', 'occurrence', 'log',
        'day', 'review', 'career', 'project', 'finance', 'holding', 'journal', 'skill', 'insight', 'taskLink', 'schedule']);

    function dayKey(date = new Date(), zone = timezone) {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'
        }).formatToParts(date);
        const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
        return [values.year, values.month, values.day].join('-');
    }

    function addDays(day, offset) {
        const date = new Date(day + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
    }

    function validDay(day) {
        return typeof day === 'string' && datePattern.test(day) &&
            Number.isFinite(Date.parse(day + 'T12:00:00Z')) && addDays(day, 0) === day;
    }

    function weekday(day) {
        return new Date(day + 'T12:00:00Z').getUTCDay();
    }

    function period(day, mode, weekStart = 1) {
        const month = Number(day.slice(5, 7));
        const monthStart = (value) => {
            const date = new Date(day + 'T12:00:00Z');
            date.setUTCMonth(value, 1);
            return date.toISOString().slice(0, 10);
        };
        if (mode === 'year') return [monthStart(0), addDays(monthStart(12), -1)];
        if (mode === 'month') return [monthStart(month - 1), addDays(monthStart(month), -1)];
        if (mode === 'quarter') {
            const start = Math.floor((month - 1) / 3) * 3;
            return [monthStart(start), addDays(monthStart(start + 3), -1)];
        }
        if (mode === 'week') {
            const start = addDays(day, -((weekday(day) - weekStart + 7) % 7));
            return [start, addDays(start, 6)];
        }
        return [day, day];
    }

    function minutes(value) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return null;
        const [hour, minute] = value.split(':').map(Number);
        return hour * 60 + minute;
    }

    function sleepMinutes(bed, wake) {
        const start = minutes(bed);
        const end = minutes(wake);
        return start === null || end === null ? null : (end - start + 1440) % 1440;
    }

    function numberOrNull(value) {
        return value === '' || value == null ? null : Number(value);
    }

    function optionsForDay(day, records) {
        const override = records.get('day_' + day) || {};
        const workingDay = weekday(day) >= 1 && weekday(day) <= 5;
        const studyDay = [1, 2, 3, 4, 6].includes(weekday(day));
        return { off: override.off ?? !workingDay, study: override.study ?? studyDay,
            recovery: override.recovery ?? false };
    }

    function occurrences(day, records) {
        const options = optionsForDay(day, records);
        const revisions = new Map();
        const results = new Map();
        for (const [id, record] of records) {
            if (record.type === 'rule' && record.effective <= day) {
                const current = revisions.get(record.ruleId);
                if (!current || current.effective < record.effective) revisions.set(record.ruleId, record);
            }
            if (record.type === 'occurrence' && record.plannedDay === day) results.set(id, { ...record, id });
        }
        for (const rule of revisions.values()) {
            const id = 'occ_' + rule.ruleId + '_' + day;
            const eligible = rule.active && rule.weekdays.includes(weekday(day)) &&
                !(rule.context === 'work' && options.off) && !(rule.context === 'study' && !options.study) &&
                !(rule.optional && options.recovery);
            if (eligible && !results.has(id)) {
                results.set(id, { id, type: 'occurrence', ruleId: rule.ruleId, plannedDay: day,
                    day, title: rule.title, goalId: rule.goalId, time: rule.time, xp: rule.xp,
                    context: rule.context, optional: rule.optional, status: 'pending' });
            }
        }
        for (const [id, record] of records) {
            if (record.type === 'occurrence' && record.day === day && record.plannedDay !== day) {
                results.set(id, { ...record, id });
            }
        }
        return [...results.values()].filter(item => item.day === day);
    }

    function dayTasks(day, records) {
        const options = optionsForDay(day, records);
        return [...records.entries()].filter(([, record]) => record.type === 'task' && record.day === day)
            .map(([id, record]) => ({ ...record, id })).concat(occurrences(day, records))
            .map(task => ({ ...task, applies: task.status === 'completed' ||
                (!(task.context === 'work' && options.off) && !(task.context === 'study' && !options.study) &&
                    !(task.optional && options.recovery)) }))
            .sort((a, b) => (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title));
    }

    function createsCycle(goals, id, parentId, supportIds = []) {
        const seen = new Set();
        const pending = [parentId, ...supportIds];
        while (pending.length) {
            const candidate = pending.pop();
            if (!candidate || seen.has(candidate)) continue;
            if (candidate === id) return true;
            seen.add(candidate);
            const goal = goals.get(candidate);
            if (goal?.type === 'goal') pending.push(goal.parentId, ...(goal.supportIds || []));
        }
        return false;
    }

    function goalProgress(goalId, records, tasks) {
        const goal = records.get(goalId);
        if (!goal) return null;
        if (goal.status === 'completed') return 100;
        if (goal.progressMode === 'manual') return goal.progress;
        const related = new Set([goalId]);
        for (const [id, item] of records) {
            if (item.type === 'goal' && createsCycle(records, goalId, item.parentId, item.supportIds)) related.add(id);
        }
        const unique = new Map(tasks.filter(task => task.applies && related.has(task.goalId)).map(task => [task.id, task]));
        if (!unique.size) return null;
        return Math.round(100 * [...unique.values()].filter(task => task.status === 'completed').length / unique.size);
    }

    function average(values) {
        const present = values.filter(Number.isFinite);
        return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
    }

    function report(records, start, end, today) {
        const logs = [];
        const tasks = [];
        for (let day = start; day <= end && day <= today; day = addDays(day, 1)) {
            const log = records.get('log_' + day) || {};
            const duration = Object.hasOwn(log, 'bed') || Object.hasOwn(log, 'wake') ? sleepMinutes(log.bed, log.wake) : log.sleepMinutes;
            logs.push({ ...log, day, sleepMinutes: duration ?? null });
            tasks.push(...dayTasks(day, records).filter(task => task.applies));
        }
        const study = logs.map(log => log.studyMinutes).filter(Number.isFinite);
        return { logs, tasks, sleep: average(logs.map(log => log.sleepMinutes)), mood: average(logs.map(log => log.mood)),
            study: study.length ? study.reduce((sum, value) => sum + value, 0) : null };
    }

    function dailyXP(tasks) {
        const applicable = tasks.filter(task => task.applies && task.status !== 'skipped');
        return {
            earned: applicable.filter(task => task.status === 'completed').reduce((total, task) => total + (task.xp || 0), 0),
            available: applicable.reduce((total, task) => total + (task.xp || 0), 0)
        };
    }

    function xpSummary(records, today) {
        const byDay = new Map();
        for (const task of records.values()) {
            if (!['task', 'occurrence'].includes(task.type) || task.status !== 'completed' || !task.xp) continue;
            byDay.set(task.day, (byDay.get(task.day) || 0) + task.xp);
        }
        const total = [...byDay.values()].reduce((sum, value) => sum + value, 0);
        let streak = 0;
        const end = byDay.has(today) ? today : addDays(today, -1);
        for (let day = end; byDay.has(day); day = addDays(day, -1)) streak += 1;
        const achievements = [];
        if (total >= 100) achievements.push('100 XP');
        if (byDay.size >= 7) achievements.push('7 ngày có tiến bộ');
        if (byDay.size >= 30) achievements.push('30 ngày có tiến bộ');
        return { total, level: Math.floor(total / 100) + 1, streak, achievements };
    }

    function parseSeed(markdown) {
        const section = markdown.split(/^## 4\. .+$/m)[1]?.split(/^## 5\. .+$/m)[0] || '';
        const result = [];
        const annual = markdown.split(/^## 3\. .+$/m)[1]?.split(/^## 4\. .+$/m)[0] || '';
        for (const line of annual.split(/\r?\n/)) {
            const [, code, category, title, criteria] = line.split('|').map(value => value.trim());
            if (!/^Y[1-6]$/.test(code || '') || !title) continue;
            result.push({ id: 'seed_2027_' + code, record: { type: 'goal', period: 'year', title, category,
                criteria, start: '2027-01-01', due: '2027-12-31', parentId: '', status: 'active',
                progressMode: 'auto', progress: null } });
        }
        for (const line of section.split(/\r?\n/)) {
            const [, month, title, criteria, parent] = line.split('|').map(value => value.trim());
            const match = /^(0[1-9]|1[0-2])\/(202[67])$/.exec(month || '');
            if (!match || !title) continue;
            const start = match[2] + '-' + match[1] + '-01';
            const [, due] = period(start, 'month');
            const codes = parent?.match(/Y[1-6]/g) || [];
            const range = parent?.match(/^(Y[1-6])\s*[–-]\s*(Y[1-6])$/);
            const links = range ? Array.from({ length: Number(range[2][1]) - Number(range[1][1]) + 1 },
                (_, index) => 'Y' + (Number(range[1][1]) + index)) : codes;
            result.push({ id: 'seed_2027_' + start.slice(0, 7), record: { type: 'goal',
                period: 'month', title, criteria, category: '', start, due, status: 'active',
                parentId: links.length ? 'seed_2027_' + links[0] : '',
                supportIds: links.slice(1).map(code => 'seed_2027_' + code),
                progressMode: 'auto', progress: null } });
        }
        return result;
    }

    function decodeBackup(json) {
        const backup = JSON.parse(json);
        if (backup?.format !== 'lifeos' || backup.version !== 1 || !Array.isArray(backup.records)) {
            throw new Error('Tệp sao lưu LifeOS không hợp lệ.');
        }
        const ids = new Set();
        for (const entry of backup.records) {
            if (!entry || !recordId.test(entry.id || '') || ids.has(entry.id) ||
                !types.includes(entry.record?.type) || !validRecord(entry.record)) {
                throw new Error('Tệp sao lưu có bản ghi không hợp lệ hoặc trùng ID.');
            }
            ids.add(entry.id);
        }
        const goals = new Map(backup.records.filter(entry => entry.record.type === 'goal').map(entry => [entry.id, entry.record]));
        for (const [id, goal] of goals) {
            if (createsCycle(goals, id, goal.parentId, goal.supportIds)) throw new Error('Mục tiêu trong tệp chứa liên kết vòng.');
        }
        return backup.records;
    }

    function validRecord(record) {
        const text = value => typeof value === 'string';
        switch (record.type) {
            case 'settings':
                try { if (record.timezone != null) dayKey(new Date(), record.timezone); }
                catch { return false; }
                return record.currency == null || ['VND', 'USD', 'EUR'].includes(record.currency);
            case 'vision': return text(record.createdAt) && Number.isFinite(Date.parse(record.createdAt));
            case 'goal': return text(record.title) && validDay(record.start) && validDay(record.due) && record.start <= record.due &&
                (record.supportIds == null || Array.isArray(record.supportIds) && record.supportIds.every(text));
            case 'task': return text(record.title) && validDay(record.day);
            case 'rule': return text(record.title) && recordId.test(record.ruleId || '') && validDay(record.effective) &&
                Array.isArray(record.weekdays) && record.weekdays.every(day => Number.isInteger(day) && day >= 0 && day <= 6);
            case 'occurrence': return text(record.title) && validDay(record.day) && validDay(record.plannedDay);
            case 'day':
            case 'log':
            case 'schedule': return validDay(record.day);
            case 'finance': return validDay(record.day) && Number.isFinite(record.amount) && text(record.note);
            case 'review': return validDay(record.start) && validDay(record.end);
            default: return true;
        }
    }

    function portfolioSummary(entries) {
        const valuations = entries.filter(row => row.kind === 'valuation').sort((a, b) => a.day.localeCompare(b.day));
        if (valuations.length < 2) return null;
        const distance = (start, end) => (Date.parse(end) - Date.parse(start)) / 86400000;
        let growth = 1;
        let high = 1;
        let drawdown = 0;
        for (let index = 1; index < valuations.length; index += 1) {
            const previous = valuations[index - 1];
            const current = valuations[index];
            const days = distance(previous.day, current.day);
            if (days <= 0) return null;
            const flows = entries.filter(row => ['deposit', 'withdrawal'].includes(row.kind) &&
                row.day > previous.day && row.day <= current.day);
            const signed = row => row.kind === 'withdrawal' ? -row.amount : row.amount;
            const net = flows.reduce((sum, row) => sum + signed(row), 0);
            const weighted = flows.reduce((sum, row) => sum + signed(row) * distance(row.day, current.day) / days, 0);
            const capital = previous.amount + weighted;
            if (!(capital > 0)) return null;
            growth *= 1 + (current.amount - previous.amount - net) / capital;
            high = Math.max(high, growth);
            drawdown = Math.max(drawdown, (high - growth) / high);
        }
        return { performance: (growth - 1) * 100, drawdown: drawdown * 100,
            start: valuations[0].day, end: valuations.at(-1).day };
    }

    function encodeCSV(rows) {
        return rows.map(row => row.map(value => {
            const text = String(value ?? '');
            return '"' + text.replaceAll('"', '""') + '"';
        }).join(',')).join('\r\n');
    }

    function decodeCSV(file) {
        const rows = [];
        let row = [];
        let value = '';
        let quoted = false;
        const input = file.replace(/^\uFEFF/, '');
        for (let index = 0; index < input.length; index += 1) {
            const character = input[index];
            if (character === '"') {
                if (quoted && input[index + 1] === '"') {
                    value += '"';
                    index += 1;
                } else quoted = !quoted;
            } else if (!quoted && (character === ',' || character === '\n' || character === '\r')) {
                row.push(value);
                value = '';
                if (character !== ',') {
                    if (character === '\r' && input[index + 1] === '\n') index += 1;
                    if (row.some(Boolean)) rows.push(row);
                    row = [];
                }
            } else value += character;
        }
        if (quoted) throw new Error('Dấu ngoặc kép trong CSV chưa đóng.');
        row.push(value);
        if (row.some(Boolean)) rows.push(row);
        return rows;
    }

    const api = { timezone, dayKey, addDays, validDay, weekday, period, minutes, sleepMinutes, numberOrNull,
        optionsForDay, occurrences, dayTasks, createsCycle, goalProgress, report, dailyXP, xpSummary, parseSeed, decodeBackup,
        portfolioSummary, encodeCSV, decodeCSV };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.LifeOSModel = api;
})(typeof window === 'undefined' ? globalThis : window);
