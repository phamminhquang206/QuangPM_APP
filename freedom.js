(function (root) {
    'use strict';

    const kinds = ['days', 'weeks', 'goals'];
    const screens = { today: 'Hôm nay', week: 'Tuần', plan: 'Lộ trình', journal: 'Nhật ký' };
    const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' });
    const today = () => dateFormat.format(new Date());
    const display = day => day.split('-').reverse().join('/');
    const weekday = day => new Date(day + 'T12:00:00Z').getUTCDay();

    function shift(day, offset) {
        const date = new Date(day + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
    }

    function validDay(day) {
        return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day + 'T12:00:00Z')) && shift(day, 0) === day;
    }

    function monday(day) { return shift(day, -((weekday(day) + 6) % 7)); }

    function readRows(script, name) {
        const match = script.match(new RegExp('^\\s*const ' + name + '\\s*=\\s*(\\[[^\\n]*\\])\\s*;\\s*$', 'm'));
        if (!match) throw new Error('Không tìm thấy danh sách ' + name + ' trong file kế hoạch.');
        return JSON.parse(match[1].replace(/'((?:[^'\\]|\\.)*)'/g, (_, value) =>
            JSON.stringify(value.replace(/\\(['\\])/g, '$1'))));
    }

    function readPlan(html) {
        const template = document.createElement('template');
        template.innerHTML = html;
        const page = template.content;
        const script = Array.from(page.querySelectorAll('script')).find(node => node.textContent.includes('const year='));
        if (!script) throw new Error('Hãy chọn file Project_Freedom_2027_Plan.html.');
        const plan = Object.fromEntries(['year', 'months', 'week', 'daily', 'schedule']
            .map(name => [name, readRows(script.textContent, name)]));
        if (!plan.year.every(([title, tasks]) => typeof title === 'string' && Array.isArray(tasks) &&
            tasks.length && tasks.every(task => typeof task === 'string')) ||
            !['months', 'schedule'].every(name => plan[name].every(row => row.length === 2 && row.every(value => typeof value === 'string'))) ||
            !['week', 'daily'].every(name => plan[name].every(([title, value]) => typeof title === 'string' &&
                Number.isFinite(value) && value >= 0)) ||
            !['year', 'months', 'week', 'daily', 'schedule'].every(name => plan[name].length)) {
            throw new Error('Danh sách nhiệm vụ trong file không hợp lệ.');
        }
        const content = value => {
            const copy = value.cloneNode(true);
            for (const br of copy.querySelectorAll('br')) br.replaceWith('\n');
            return copy.textContent.trim();
        };
        const extract = (section) => {
            if (!section) return { tables: [], notes: [], tiles: [] };
            const tables = Array.from(section.querySelectorAll('table')).map(table =>
                Array.from(table.rows).map(row => Array.from(row.cells).map(content))).filter(rows => rows.length);
            return { tables, notes: Array.from(section.querySelectorAll('p')).map(content),
                tiles: Array.from(section.querySelectorAll('.tile')).map(tile =>
                    [tile.querySelector('.big')?.textContent.trim() || '', tile.lastChild.textContent.trim()]) };
        };
        const reference = Object.fromEntries(['vision', 'year', 'month', 'week', 'day', 'quest', 'review']
            .map(id => [id, extract(page.getElementById(id))]));
        reference.kickoff = extract(Array.from(page.querySelectorAll('section')).find(section => !section.id));
        reference.rules = Array.from(page.querySelectorAll('#rules li')).map(content);
        return { version: 1, ...plan, reference };
    }

    function legacyRecords(source) {
        const result = [];
        for (const [kind, pattern] of [['year', /^\d+-\d+$/], ['month', /^\d+$/]]) {
            for (const [id, done] of Object.entries(source[kind] || {})) {
                if (pattern.test(id) && typeof done === 'boolean') result.push(['goals', kind + '_' + id, { done }]);
            }
        }
        for (const [day, value] of Object.entries(source.days || {})) {
            if (!validDay(day) || !value || !Array.isArray(value.done)) continue;
            result.push(['days', day, { done: Object.fromEntries(value.done.map((done, index) => [index, !!done])),
                rest: typeof value.rest === 'boolean' ? value.rest : [0, 6].includes(weekday(day)),
                mood: numberInRange(value.mood, 1, 5), sleep: numberInRange(value.sleep, 0, 24), note: String(value.note || '') }]);
        }
        for (const [day, value] of Object.entries(source.weeks || {})) {
            if (!validDay(day) || day !== monday(day) || !value || !Array.isArray(value.mins)) continue;
            result.push(['weeks', day, { mins: Object.fromEntries(value.mins.map((minutes, index) =>
                [index, numberInRange(minutes, 0, Number.MAX_SAFE_INTEGER)])), win: String(value.win || ''),
                problem: String(value.problem || ''), next: String(value.next || '') }]);
        }
        return result;
    }

    function numberInRange(value, min, max) {
        const number = Number(value);
        return value != null && value !== '' && Number.isFinite(number) && number >= min && number <= max ? number : null;
    }

    function dayScore(tasks, record, day) {
        const rest = record.rest ?? [0, 6].includes(weekday(day));
        return tasks.reduce((score, [, points], index) => {
            if (rest && index === 1) return score;
            return [score[0] + (record.done?.[index] ? points : 0), score[1] + points];
        }, [0, 0]);
    }

    function dailyQuests(plan, day, record) {
        const dayName = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][weekday(day)];
        const schedule = plan.reference?.week?.tables?.[0]?.find(([name]) =>
            name?.toLocaleLowerCase('vi') === dayName?.toLocaleLowerCase('vi'));
        const scheduledTitles = {
            2: schedule?.[1] && 'Buổi sáng · ' + schedule[1],
            4: schedule?.[2] && 'Buổi tối · ' + schedule[2]
        };
        const rest = record.rest ?? [0, 6].includes(weekday(day));
        return plan.daily.map(([title, xp], index) => {
            const off = rest && index === 1;
            return { index, title: scheduledTitles[index] || title, xp, off, done: !off && !!record.done?.[index] };
        });
    }

    function element(tag, value, className) {
        const node = document.createElement(tag);
        if (value != null) node.textContent = value;
        if (className) node.className = className;
        return node;
    }

    function button(label, action, attrs = {}) {
        const node = element('button', label);
        node.type = 'button';
        for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
        node.addEventListener('click', action);
        return node;
    }

    function box(title, ...children) {
        const node = element('article', null, 'freedom-card');
        node.append(element('h3', title), ...children);
        return node;
    }

    function fold(title, ...children) {
        const node = element('details', null, 'freedom-card');
        node.append(element('summary', title), ...children);
        return node;
    }

    function field(label, value, type, change, attrs = {}) {
        const node = element('label', label);
        const input = element(type === 'textarea' || type === 'select' ? type : 'input');
        input.dataset.freedomFocus = 'field:' + label;
        if (type !== 'textarea' && type !== 'select') input.type = type;
        if (type === 'select') {
            for (const [key, title] of Object.entries(attrs.options)) {
                const option = element('option', title);
                option.value = key;
                input.append(option);
            }
        }
        for (const [key, setting] of Object.entries(attrs)) {
            if (key !== 'options') input.setAttribute(key, setting);
        }
        if (type === 'checkbox') {
            input.checked = !!value;
            node.prepend(input);
            node.className = 'freedom-check';
        } else {
            if (type !== 'file') input.value = value ?? '';
            node.append(input);
        }
        const autosave = type === 'textarea' || type === 'number';
        let timer;
        let committed = input.value;
        const submit = () => {
            clearTimeout(timer);
            if (!input.isConnected || !input.reportValidity()) return;
            if (autosave && committed === input.value) return;
            committed = input.value;
            change(type === 'checkbox' ? input.checked : type === 'file' ? input.files[0] : input.value);
        };
        input.addEventListener('change', submit);
        if (autosave) input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(submit, 500); });
        return node;
    }

    function stack(...children) {
        const node = element('div', null, 'freedom-stack');
        node.append(...children);
        return node;
    }

    function tabs(labels, selected, change, label) {
        const node = element('nav', null, 'freedom-tabs');
        node.setAttribute('aria-label', label);
        for (const [id, text] of Object.entries(labels)) {
            node.append(button(text, () => change(id), { 'aria-pressed': String(id === selected), 'data-freedom-focus': id }));
        }
        return node;
    }

    function meter(done, max, label, suffix = '') {
        const progress = element('progress');
        progress.max = max || 1;
        progress.value = done;
        progress.setAttribute('aria-label', [label, suffix].filter(Boolean).join(' '));
        const value = element('strong', label, 'freedom-meter-value');
        if (suffix) value.append(element('span', suffix));
        const node = element('div', null, 'freedom-meter');
        node.append(value, progress);
        return node;
    }

    function lineIcon(path) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('class', 'freedom-icon');
        const shape = document.createElementNS(svg.namespaceURI, 'path');
        shape.setAttribute('d', path);
        svg.append(shape);
        return svg;
    }

    function questIcon(title) {
        const icons = [
            [/buổi sáng|thức dậy|morning/i, 'M2 17h20M5 21h14M6 14a6 6 0 0 1 12 0M12 2v3M3 6l2 2M21 6l-2 2'],
            [/buổi tối|ngủ|sleep|tối/i, 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z'],
            [/tập|chạy|thể dục|exercise|gym/i, 'M2 10v4M5 7v10M8 9v6M8 12h8M16 9v6M19 7v10M22 10v4'],
            [/đọc|sách|học|study/i, 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'],
            [/việc|work|tập trung/i, 'M5 5h14v12H5zM2 20h20']
        ];
        return lineIcon(icons.find(([match]) => match.test(title))?.[1] ||
            'M5 21V4m0 1c5-5 9 5 14 0v10c-5 5-9-5-14 0');
    }

    function dailyProgress(points, max) {
        const pct = max ? Math.round(points / max * 100) : 0;
        const card = element('article', null, 'freedom-progress');
        const ring = element('div', pct + '%', 'freedom-ring');
        ring.style.setProperty('--score', pct + '%');
        ring.setAttribute('aria-hidden', 'true');
        card.append(ring, stack(element('strong', points + ' / ' + max + ' XP'),
            element('span', pct === 100 ? 'Đã hoàn thành' : 'Tiến độ trong ngày')));
        return card;
    }

    function dailyCheckIn(data, write) {
        const mood = element('div', null, 'freedom-mood');
        mood.setAttribute('role', 'group');
        mood.setAttribute('aria-label', 'Tâm trạng');
        const smiles = ['M8 17Q12 11 16 17', 'M8 16Q12 13 16 16', 'M8 15h8', 'M8 14Q12 19 16 14', 'M7 14Q12 22 17 14Z'];
        ['Rất thấp', 'Thấp', 'Bình thường', 'Tốt', 'Rất tốt'].forEach((name, i) => {
            const selected = data.mood === i + 1;
            const face = button('', () => write({ mood: selected ? null : i + 1 }), {
                'aria-label': name, title: name, 'aria-pressed': String(selected), 'data-freedom-focus': 'mood-' + i
            });
            face.append(lineIcon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9v1M15 9v1' + smiles[i]));
            mood.append(face);
        });
        const sleep = field('', data.sleep, 'number', sleep => write({ sleep: numberInRange(sleep, 0, 24) }),
            { min: 0, max: 24, step: 0.25, 'aria-label': 'Số giờ ngủ', placeholder: '—', inputmode: 'decimal' });
        const hours = sleep.firstChild;
        hours.dataset.freedomFocus = 'hours';
        const controls = element('div', null, 'freedom-hours');
        const adjust = delta => button(delta > 0 ? '+' : '−', () => {
            const next = Number(hours.value) + delta;
            hours.value = Math.min(24, Math.max(0, next));
            hours.dispatchEvent(new Event('change'));
        }, { 'aria-label': (delta > 0 ? 'Tăng' : 'Giảm') + ' 15 phút', 'data-freedom-focus': 'hours' + delta });
        controls.append(adjust(-0.25), sleep, adjust(0.25));
        const row = (title, control) => {
            const node = element('div', null, 'freedom-checkin-row');
            node.append(element('span', title), control);
            return node;
        };
        const card = box('Check-in', row('Tâm trạng', mood), row('Số giờ ngủ', controls),
            field('', data.note, 'textarea', note => write({ note }), {
                rows: 3, placeholder: 'Điều đáng nhớ hôm nay…', 'aria-label': 'Hôm nay có điều gì đáng nhớ?'
            }));
        card.classList.add('freedom-checkin');
        return card;
    }

    function pairs(rows) {
        const list = element('dl', null, 'freedom-pairs');
        for (const [label, ...items] of rows) {
            list.append(element('dt', label), element('dd', items.join(' · ')));
        }
        return list;
    }

    function references(section) {
        return [...section.tables.map(table => pairs(table)),
            ...section.notes.map(note => element('p', note))];
    }

    class Freedom {
        constructor(auth, connect, onChange) {
            this.auth = auth;
            this.connect = connect;
            this.onChange = onChange;
            this.tab = document.getElementById('tab-freedom');
            this.panel = document.getElementById('freedom-section');
            this.options = document.getElementById('freedom-options');
            this.enabledSwitch = document.getElementById('freedom-enabled');
            this.todaySwitch = document.getElementById('freedom-in-today');
            this.enabledSwitch.onclick = () => this.changePreference('enabled');
            this.todaySwitch.onclick = () => this.changePreference('inToday');
            this.generation = 0;
            this.stops = [];
            this.clear();
            this.tab.addEventListener('click', () => this.render());
            auth.onIdTokenChanged(user => this.setAccount(user));
            root.addEventListener('online', () => {
                if (this.retryConnection && auth.currentUser) this.setAccount(auth.currentUser);
            });
        }

        clear() {
            this.options.hidden = true;
            this.allowedUser = null;
            this.retryConnection = false;
            this.stops.splice(0).forEach(stop => stop());
            this.session?.close().catch(() => {});
            this.session = this.workspace = this.plan = this.uid = null;
            this.records = Object.fromEntries(kinds.map(kind => [kind, new Map()]));
            this.view = 'today';
            this.part = 'month';
            this.day = this.weekDay = today();
            this.month = '';
            this.loaded = false;
            this.message = '';
            if (this.tab.getAttribute('aria-selected') === 'true') document.getElementById('tab-pomodoro').click();
            this.tab.hidden = true;
            this.panel.hidden = true;
            this.panel.replaceChildren();
            this.onChange();
        }

        showOptions() {
            this.options.hidden = false;
            this.enabledSwitch.setAttribute('aria-checked', String(this.enabled));
            this.todaySwitch.hidden = !this.enabled || !this.plan || this.plannerMode() === 'off';
            this.todaySwitch.setAttribute('aria-checked', String(this.inToday));
        }

        changePreference(key) {
            const user = this.allowedUser;
            if (!user || (this.auth.currentUser && user.uid !== this.auth.currentUser.uid)) return;
            this[key] = !this[key];
            try { localStorage.setItem('flowhub_freedom_' + key + '_' + user.uid, String(this[key])); }
            catch { /* The setting still works for this session. */ }
            if (key === 'enabled') return this.setAccount(user, true);
            this.showOptions();
            this.onChange();
        }

        async setAccount(user, keepPreferences = false) {
            if (!keepPreferences && this.workspace && user?.uid === this.uid && user.emailVerified) return;
            const generation = ++this.generation;
            this.clear();
            if (!user?.emailVerified) return;
            // Turning the module off must work even when the network is down.
            if (keepPreferences && !this.enabled) {
                this.allowedUser = user;
                this.showOptions();
                return;
            }
            if (!keepPreferences) {
                this.enabled = this.inToday = true;
                try {
                    this.enabled = localStorage.getItem('flowhub_freedom_enabled_' + user.uid) !== 'false';
                    this.inToday = localStorage.getItem('flowhub_freedom_inToday_' + user.uid) !== 'false';
                } catch { /* Optional device preferences. */ }
            }
            let session;
            try {
                session = await this.connect(user, generation);
                const workspace = session.db.collection('freedom2027').doc(user.uid);
                const snapshot = await workspace.get({ source: 'server' });
                if (generation !== this.generation) {
                    await session.close();
                    return;
                }
                this.allowedUser = user;
                if (!this.enabled) {
                    this.showOptions();
                    await session.close();
                    return;
                }
                this.plan = JSON.parse(snapshot.data()?.planJson || 'null');
                this.showOptions();
                this.session = session;
                this.workspace = workspace;
                this.uid = user.uid;
                // A plan can be imported on another device after this tab opened.
                if (!this.plan) {
                    this.stops.push(workspace.onSnapshot({includeMetadataChanges:false}, doc => {
                        if (this.workspace !== workspace || this.plan || !doc.data()?.planJson) return;
                        this.plan = JSON.parse(doc.data().planJson);
                        this.showOptions();
                        this.render();
                        this.onChange();
                    }, error => {
                        if (this.workspace === workspace && error.code === 'permission-denied') this.clear();
                    }));
                }
                this.tab.hidden = false;
                const loaded = new Set();
                for (const kind of kinds) {
                    this.stops.push(workspace.collection(kind).onSnapshot({ includeMetadataChanges: true }, result => {
                        if (this.workspace !== workspace) return;
                        if (!result.metadata.fromCache) loaded.add(kind);
                        this.records[kind] = new Map(result.docs.map(doc => [doc.id, doc.data()]));
                        this.loaded = loaded.size === kinds.length;
                        this.render();
                        this.onChange();
                    }, error => {
                        if (this.workspace === workspace && error.code === 'permission-denied') this.clear();
                    }));
                }
                this.render();
                this.onChange();
            } catch (error) {
                if (generation === this.generation) {
                    this.clear();
                    this.retryConnection = error.code !== 'permission-denied';
                }
                await session?.close().catch(() => {});
            }
        }

        status(text) {
            this.message = text;
            if (this.statusNode) this.statusNode.textContent = text;
        }

        assistantToday(uid) {
            if (!this.workspace || uid !== this.uid) return null;
            if (!this.plan || !this.loaded) return { hasPlan: !!this.plan, ready: false };
            const day = today();
            const record = this.records.days.get(day) || {};
            const rest = record.rest ?? [0, 6].includes(weekday(day));
            const [points, maximum] = dayScore(this.plan.daily, record, day);
            return { hasPlan: true, ready: true, day, points, maximum, rest,
                tasks: dailyQuests(this.plan, day, record).filter(task => !task.off),
                sleep: record.sleep ?? null, mood: record.mood ?? null, note: record.note || '' };
        }

        plannerMode() {
            const mode = document.getElementById('todo-section')?.dataset.freedomToday;
            return ['read','write'].includes(mode) ? mode : 'off';
        }

        plannerCalendar(uid) {
            if (!this.workspace || this.uid!==uid || !this.loaded || !this.plan || !this.inToday || this.plannerMode()==='off') return null;
            const workspace=this.workspace;
            return day => {
                if (workspace!==this.workspace || !this.inToday || !this.loaded) return [];
                const record=this.records.days.get(day);
                if (!record && day<today()) return [];
                return dailyQuests(this.plan,day,record||{}).filter(q=>!q.off);
            };
        }

        plannerToday(uid) {
            if (!this.inToday || this.plannerMode() === 'off') return null;
            const current = this.assistantToday(uid);
            if (!current?.ready) return null;
            const workspace = this.workspace;
            return {
                day: current.day, tasks: current.tasks,
                readOnly: this.plannerMode() !== 'write',
                setDone: (index, done) => this.workspace === workspace && this.inToday && this.plannerMode() === 'write' &&
                    this.setAssistantQuest(uid, current.day, index, done),
                open: () => this.workspace === workspace && this.openToday(uid)
            };
        }

        async setAssistantQuest(uid, day, index, done) {
            const current = this.assistantToday(uid);
            if (!current?.ready || current.day !== day || !current.tasks.some(task => task.index === index)) return false;
            return this.save('days', day, { done: { [index]: done } });
        }

        assistantCheckIn(uid, report) {
            const data = this.assistantToday(uid);
            if (!data?.ready) return null;
            const workspace = this.workspace;
            return dailyCheckIn(data, async fields => {
                if (this.workspace !== workspace || this.uid !== uid) return;
                report('Đang lưu…');
                const saved = await this.save('days', data.day, fields);
                if (this.workspace === workspace) report(saved ? 'Đã lưu' : 'Chưa lưu được. Hãy kiểm tra kết nối.');
            });
        }

        openToday(uid) {
            if (!this.assistantToday(uid)) return false;
            this.day = today();
            this.view = 'today';
            this.tab.click();
            this.panel.focus();
            return true;
        }

        async save(kind, id, fields) {
            const workspace = this.workspace;
            if (!workspace) return false;
            this.status('Đang đồng bộ…');
            try {
                await workspace.collection(kind).doc(id).set(fields, { merge: true });
                if (workspace === this.workspace) this.status('Đã lưu');
                return workspace === this.workspace;
            } catch {
                if (workspace === this.workspace) {
                    this.render();
                    this.status('Chưa lưu được. Kiểm tra kết nối và thử lại.');
                }
                return false;
            }
        }

        async importPlan(file) {
            if (!file) return;
            const workspace = this.workspace;
            try {
                if (file.size > 500000) throw new Error('File kế hoạch vượt quá 500 KB.');
                const plan = readPlan(await file.text());
                if (this.workspace !== workspace) return;
                await this.session.db.runTransaction(async transaction => {
                    const snapshot = await transaction.get(workspace);
                    if (this.workspace !== workspace) throw new Error('Tài khoản đã thay đổi.');
                    if (snapshot.exists) return;
                    transaction.set(workspace, { planJson: JSON.stringify(plan) });
                });
                if (this.workspace !== workspace) return;
                const snapshot = await workspace.get({ source: 'server' });
                if (this.workspace !== workspace) return;
                this.plan = JSON.parse(snapshot.data()?.planJson || 'null');
                this.showOptions();
                this.status('Đã nạp kế hoạch.');
                this.render();
                this.onChange();
            } catch (error) {
                if (this.workspace === workspace) this.status(error.message);
            }
        }

        async importProgress(file) {
            if (!file) return;
            const workspace = this.workspace;
            try {
                const data = JSON.parse(await file.text());
                if (!data || !['days', 'weeks', 'year', 'month'].some(key => data[key] && typeof data[key] === 'object')) {
                    throw new Error('Hãy chọn file tiến độ JSON xuất từ Project Freedom.');
                }
                const rows = legacyRecords(data);
                if (!rows.length) throw new Error('File chưa có tiến độ để nhập.');
                if (this.workspace !== workspace) return;
                let count = 0;
                for (let offset = 0; offset < rows.length; offset += 100) {
                    if (this.workspace !== workspace) return;
                    const chunk = rows.slice(offset, offset + 100);
                    count += await this.session.db.runTransaction(async transaction => {
                        const refs = chunk.map(([kind, id]) => workspace.collection(kind).doc(id));
                        const existing = await Promise.all(refs.map(ref => transaction.get(ref)));
                        if (this.workspace !== workspace) throw new Error('Tài khoản đã thay đổi.');
                        let added = 0;
                        for (let index = 0; index < refs.length; index += 1) {
                            if (existing[index].exists) continue;
                            transaction.set(refs[index], chunk[index][2]);
                            added += 1;
                        }
                        return added;
                    });
                }
                if (this.workspace === workspace) this.status('Đã nhập ' + count + ' bản ghi mới.');
            } catch (error) {
                if (this.workspace === workspace) this.status(error.message);
            }
        }

        exportProgress() {
            const data = { year: {}, month: {}, weeks: {}, days: {} };
            for (const [id, record] of this.records.goals) {
                const [kind, key] = id.split('_');
                if (kind === 'year' || kind === 'month') data[kind][key] = record.done;
            }
            for (const [day, record] of this.records.days) {
                data.days[day] = { rest: record.rest ?? [0, 6].includes(weekday(day)),
                    mood: record.mood ?? '', sleep: record.sleep ?? '', note: record.note ?? '',
                    done: this.plan.daily.map((_, index) => !!record.done?.[index]) };
            }
            for (const [day, record] of this.records.weeks) {
                data.weeks[day] = { ...record, mins: this.plan.week.map((_, index) => record.mins?.[index] ?? null) };
            }
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
            const link = element('a');
            link.href = url;
            link.download = 'Project_Freedom_progress_' + today() + '.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        render() {
            if (!this.workspace) return;
            const focused = document.activeElement;
            // Preserve a check-in being typed when another device syncs.
            if (this.panel.contains(focused) && focused.matches('textarea, input[type=number]')) return;
            const focus = focused?.dataset.freedomFocus;
            const openFolds = new Set(Array.from(this.panel.querySelectorAll('details[open]')).map(node => node.firstChild.textContent));
            this.statusNode = element('p', this.message, 'freedom-status');
            this.statusNode.setAttribute('role', 'status');
            const header = element('header', null, 'freedom-header');
            header.append(element('h2', 'Project Freedom 2027'));
            if (!this.plan) {
                this.panel.replaceChildren(header, box('Mở kế hoạch của bạn',
                    field('Chọn Project_Freedom_2027_Plan.html', null, 'file', file => this.importPlan(file), { accept: '.html,.htm' })),
                this.statusNode);
                return;
            }
            const nav = tabs(screens, this.view, selected => { this.view = selected; this.render(); }, 'Project Freedom');
            header.append(nav);
            if (this.view === 'today') header.append(this.dayPicker());
            const content = this.loaded ? this[this.view + 'View']() : element('p', 'Đang tải tiến độ…');
            if (this.view === 'today' && this.loaded) {
                content.querySelector('.freedom-checkin').append(this.statusNode);
                this.panel.replaceChildren(header, content);
            } else {
                this.panel.replaceChildren(header, this.statusNode, content);
            }
            for (const node of this.panel.querySelectorAll('details')) {
                if (openFolds.has(node.firstChild.textContent)) node.open = true;
            }
            if (focus) Array.from(this.panel.querySelectorAll('[data-freedom-focus]'))
                .find(node => node.dataset.freedomFocus === focus)?.focus({ preventScroll: true });
        }

        dateControl(value, update, label, resetLabel) {
            const change = day => { if (validDay(day)) { update(day); this.render(); } };
            const node = element('div', null, 'freedom-date');
            node.append(field(label, value, 'date', change));
            if (resetLabel) node.append(button(resetLabel, () => change(today())));
            return node;
        }

        dayPicker() {
            const picker = element('div', null, 'freedom-day-picker');
            const change = day => {
                if (!validDay(day)) return;
                this.day = day;
                this.render();
            };
            const step = delta => {
                const btn = button('', () => change(shift(this.day, delta)), {
                    'aria-label': delta < 0 ? 'Ngày trước' : 'Ngày sau', 'data-freedom-focus': 'day' + delta
                });
                btn.append(lineIcon(delta < 0 ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'));
                return btn;
            };
            const name = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][weekday(this.day)];
            const date = field(name + ', ' + display(this.day), this.day, 'date', change, { 'aria-label': 'Ngày theo dõi' });
            date.lastChild.dataset.freedomFocus = 'day-picker';
            if (this.day !== today()) picker.append(button('Về hôm nay', () => change(today())));
            picker.append(step(-1), date, step(1));
            return picker;
        }

        todayView() {
            const day = this.day;
            const data = this.records.days.get(day) || {};
            const write = fields => this.save('days', day, fields);
            const rest = data.rest ?? [0, 6].includes(weekday(day));
            const [points, max] = dayScore(this.plan.daily, data, day);
            const quests = element('div', null, 'freedom-quests');
            for (const { title, xp, index, done, off } of dailyQuests(this.plan, day, data)) {
                const quest = field('', done, 'checkbox', value => write({ done: { [index]: value } }),
                    off ? { disabled: '' } : {});
                quest.firstChild.dataset.freedomFocus = 'quest:' + index;
                quest.append(questIcon(title), element('span', title, 'freedom-quest-title'),
                    element('span', off ? 'Không áp dụng' : '+' + xp + ' XP', 'freedom-quest-xp'));
                quests.append(quest);
            }
            const recovery = field('Ngày nghỉ', rest, 'checkbox', value => write({ rest: value }));
            recovery.classList.add('freedom-recovery');
            const tasks = box('Nhiệm vụ trong ngày', recovery, quests,
                ...this.plan.reference.quest.notes.slice(0, 1).map(text => element('p', text, 'freedom-hint')));
            tasks.classList.add('freedom-daily-tasks');
            const schedule = this.plan.reference.day;
            const calendar = fold('Lịch ngày làm việc', pairs(schedule.tiles), pairs(this.plan.schedule), ...references(schedule));
            const layout = element('div', null, 'freedom-daily');
            const taskColumn = stack(tasks, calendar);
            root.__activities?.dashboard(day,taskColumn);
            taskColumn.classList.add('freedom-task-column');
            layout.append(dailyProgress(points, max), taskColumn, dailyCheckIn(data, write));
            return layout;
        }

        weekView() {
            const key = monday(this.weekDay);
            const record = this.records.weeks.get(key) || {};
            const total = this.plan.week.reduce((sum, [, target]) => sum + target, 0);
            const done = this.plan.week.reduce((sum, [, target], index) => sum + Math.min(record.mins?.[index] || 0, target), 0);
            const percent = total ? Math.round(done / total * 100) : 0;
            const write = fields => this.save('weeks', key, fields);
            const targets = this.plan.week.map(([title, target], index) => field(title + ' · mục tiêu ' + target + ' phút',
                record.mins?.[index], 'number', value => write({ mins: { [index]: numberInRange(value, 0, Number.MAX_SAFE_INTEGER) } }),
                { min: 0, step: 1 }));
            const cards = element('div', null, 'freedom-columns');
            cards.append(
                box(display(key) + ' – ' + display(shift(key, 6)), meter(percent, 100, 'Tiến độ thời lượng · ' + percent + '%'), ...targets),
                stack(box('Tổng kết tuần', ...[['win', 'Thành quả trong tuần'], ['problem', 'Điều cần cải thiện'],
                    ['next', 'Nhiệm vụ quan trọng nhất tuần tới']].map(([id, title]) =>
                    field(title, record[id], 'textarea', value => write({ [id]: value }), { rows: 3 }))),
                fold('Lịch sáng và tối', ...references(this.plan.reference.week))));
            return stack(this.dateControl(this.weekDay, day => { this.weekDay = day; }, 'Chọn ngày trong tuần',
                key === monday(today()) ? '' : 'Về tuần này'), cards);
        }

        planView() {
            const nav = tabs({ month: 'Tháng', year: 'Năm', direction: 'Định hướng' }, this.part,
                part => { this.part = part; this.render(); }, 'Các phần của lộ trình');
            const goals = this.records.goals;
            const check = (id, task) => field(task, goals.get(id)?.done, 'checkbox', done => this.save('goals', id, { done }));
            if (this.part === 'year') {
                const groups = this.plan.year.map(([title, tasks], groupIndex) =>
                    fold(title, ...tasks.map((task, index) => check('year_' + groupIndex + '-' + index, task))));
                const entries = this.plan.year.flatMap(([, tasks], group) => tasks.map((_, index) => 'year_' + group + '-' + index));
                const done = entries.filter(id => goals.get(id)?.done).length;
                const year = this.plan.reference.year;
                return stack(nav, box('Mục tiêu 2027', meter(done, entries.length, done + ' / ' + entries.length + ' mục tiêu')),
                    ...groups, fold('Trọng số và lộ trình quý', pairs(year.tiles), ...references(year)));
            }
            if (this.part === 'direction') {
                const source = this.plan.reference;
                const rules = element('ol');
                rules.append(...source.rules.map(rule => element('li', rule)));
                return stack(nav, box('Life Vision', ...references(source.vision)), fold('Life Rules', rules),
                    fold('My Life System và quy trình theo dõi', ...references(source.review)));
            }
            const months = this.plan.months;
            const active = this.month || String(Math.max(0, months.findIndex(([title]) => title.startsWith(today().slice(5, 7) + '/' + today().slice(0, 4)))));
            const [title, task] = months[Number(active)];
            const done = months.filter((_, index) => goals.get('month_' + index)?.done).length;
            return stack(nav, box('Boss Fight', meter(done, months.length, done + ' / ' + months.length + ' tháng'),
                field('Chọn tháng', active, 'select', value => { this.month = value; this.render(); },
                    { options: Object.fromEntries(months.map(([label], index) => [index, label])) }),
                box(title, check('month_' + active, task))), fold('Cấu trúc mỗi tháng', ...references(this.plan.reference.month)),
                fold('Khởi động tháng 12/2026', ...references(this.plan.reference.kickoff)));
        }

        journalView() {
            const entries = Array.from(this.records.days).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
            const rows = entries.map(([day, record]) => {
                const [score, available] = dayScore(this.plan.daily, record, day);
                const text = [score + '/' + available + ' XP', record.sleep == null ? 'Ngủ —' : 'Ngủ ' + record.sleep + ' giờ',
                    record.mood == null ? 'Tâm trạng —' : 'Tâm trạng ' + record.mood + '/5'].join(' · ');
                return fold(display(day) + ' · ' + text, element('p', record.note || 'Chưa có ghi chú.'),
                    button('Mở ngày này', () => { this.day = day; this.view = 'today'; this.render(); }));
            });
            return stack(rows.length ? stack(...rows) : box('Nhật ký gần đây', element('p', 'Chưa có check-in.')),
                fold('Sao lưu và nhập tiến độ', button('Xuất tiến độ JSON', () => this.exportProgress()),
                    field('Nhập bản JSON từ file HTML cũ', null, 'file', file => this.importProgress(file), { accept: '.json' }),
                    element('p', 'Nhập thêm bản ghi còn thiếu. Tiến độ đã lưu trên Firebase được giữ nguyên.')));
        }
    }

    if (typeof module === 'object' && module.exports) module.exports = { readRows, legacyRecords, dayScore, dailyQuests, monday };
    else root.ProjectFreedom = { mount: (auth, connect, onChange = () => {}) => new Freedom(auth, connect, onChange) };
})(typeof window === 'undefined' ? globalThis : window);
