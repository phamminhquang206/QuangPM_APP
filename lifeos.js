(function (root, model) {
    'use strict';

    const statuses = { pending: 'Chờ thực hiện', completed: 'Hoàn thành', skipped: 'Bỏ qua' };
    const periods = { day: 'Ngày', week: 'Tuần', month: 'Tháng', quarter: 'Quý', year: 'Năm' };
    const visionFields = { vision: 'Vision', antiVision: 'Anti-Vision', identity: 'Identity', values: 'Giá trị', rules: 'Nguyên tắc' };
    const contexts = { general: 'Cá nhân', work: 'Công việc', study: 'Học tập' };
    const logFields = [
        ['bed', 'Giờ ngủ', 'time'], ['wake', 'Giờ thức', 'time'], ['mood', 'Tâm trạng (1–5)', 'number', 1, 5],
        ['energy', 'Năng lượng (1–10)', 'number', 1, 10], ['motivation', 'Động lực công việc (1–10)', 'number', 1, 10],
        ['joy', 'Niềm vui ngoài công việc (1–10)', 'number', 1, 10],
        ['exerciseMinutes', 'Vận động (phút)', 'number', 0, 1440], ['studyMinutes', 'Học tập (phút)', 'number', 0, 1440]
    ];
    const earlySchedule = [
        '07:00–07:15 Vệ sinh cá nhân', '07:15–07:30 Vận động nhẹ', '07:30–08:00 Học theo lịch',
        '08:00–08:30 Ăn sáng và chuẩn bị', '08:30–09:30 Di chuyển', '09:30–09:40 Chọn nhiệm vụ quan trọng',
        '09:40–18:15 Công việc và nghỉ trưa', '18:15–18:30 Tổng kết công việc', '18:30–19:30 Di chuyển',
        '19:30–20:30 Ăn tối và gia đình', '20:30–22:30 Sở thích hoặc dự án', '22:30–23:00 Chuẩn bị ngủ', '23:00–07:00 Ngủ'
    ].join('\n');
    const currentSchedule = [
        '07:00–07:15 Vệ sinh cá nhân', '07:15–07:30 Vận động nhẹ', '07:30–08:00 Học theo lịch',
        '08:00–09:00 Ăn sáng và chuẩn bị', '09:00–10:00 Di chuyển', '10:00–10:10 Chọn nhiệm vụ quan trọng',
        '10:10–18:45 Công việc và nghỉ trưa', '18:45–19:00 Tổng kết công việc', '19:00–20:00 Di chuyển',
        '20:00–21:00 Ăn tối và gia đình', '21:00–22:30 Sở thích hoặc dự án', '22:30–23:00 Chuẩn bị ngủ', '23:00–07:00 Ngủ'
    ].join('\n');
    const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const weekPlan = [
        'Review tuần · Nghỉ ngơi và gia đình', 'Tài chính 30 phút · Vọc công nghệ',
        'Chuyên môn 30 phút · Chơi game', 'Đầu tư 30 phút · Dự án cá nhân',
        'Chuyên môn 30 phút · Chơi nhạc', 'Đọc tự do hoặc nghỉ · Giải trí', 'Học tối đa 90 phút · Gia đình hoặc dự án'
    ];
    const defaults = {
        type: 'settings', timezone: model.timezone, template: 'current', current: currentSchedule, early: earlySchedule,
        rest: '07:00–09:00 Nghỉ ngơi và ăn sáng\n09:00–22:30 Thời gian linh hoạt\n22:30–23:00 Chuẩn bị ngủ\n23:00–07:00 Ngủ',
        xpEnabled: false, weekStart: 1, currency: 'VND', dateFormat: 'DMY', coachEnabled: false
    };

    function element(tag, value, className) {
        const node = document.createElement(tag);
        if (value != null) node.textContent = value;
        if (className) node.className = className;
        return node;
    }

    function button(label, action, className) {
        const node = element('button', label, className);
        node.type = 'button';
        node.addEventListener('click', action);
        return node;
    }

    function field(name, label, value, config = {}) {
        const wrap = element('label', label);
        const input = element(config.options ? 'select' : config.type === 'textarea' ? 'textarea' : 'input');
        input.name = name;
        if (config.options) {
            for (const [key, caption] of Object.entries(config.options)) {
                const option = element('option', caption);
                option.value = key;
                input.append(option);
            }
        } else if (input.tagName === 'TEXTAREA') {
            input.rows = config.rows || 3;
        } else {
            input.type = config.type || 'text';
            if (config.min != null) input.min = config.min;
            if (config.max != null) input.max = config.max;
            if (config.step != null) input.step = config.step;
            if (config.accept) input.accept = config.accept;
        }
        if (input.type === 'checkbox') {
            input.checked = !!value;
            wrap.classList.add('lifeos-check');
            wrap.prepend(input);
        } else {
            if (input.type !== 'file') input.value = value ?? '';
            wrap.append(input);
        }
        input.required = !!config.required;
        return wrap;
    }

    function details(title, ...children) {
        const panel = element('details', null, 'lifeos-card');
        panel.append(element('summary', title), ...children);
        return panel;
    }

    function card(title, ...children) {
        const panel = element('article', null, 'lifeos-card');
        panel.append(element('h3', title), ...children);
        return panel;
    }

    function row(...children) {
        const node = element('div', null, 'lifeos-row');
        node.append(...children);
        return node;
    }

    function download(name, body, type) {
        const url = URL.createObjectURL(new Blob([body], { type }));
        const link = element('a');
        link.download = name;
        link.href = url;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function newId(prefix) {
        return prefix + '_' + crypto.randomUUID();
    }

    const textArea = { type: 'textarea' };
    const dateField = { type: 'date', required: true };
    const required = { required: true };
    const defaultQuests = [
        ['sleep', 'Ngủ đủ 7–9 giờ', 'general', false, 25],
        ['work', 'Hoàn thành nhiệm vụ quan trọng', 'work', true, 30],
        ['study', 'Học theo lịch', 'study', true, 20],
        ['move', 'Vận động ít nhất 15 phút', 'general', true, 15],
        ['rest', 'Sở thích hoặc nghỉ ngơi', 'general', false, 10]
    ];
    const financeKinds = {
        asset: 'Tài sản', liability: 'Nợ', income: 'Thu', expense: 'Chi', valuation: 'Giá trị danh mục',
        deposit: 'Nạp danh mục', withdrawal: 'Rút danh mục', fee: 'Phí', tax: 'Thuế', benchmark: 'Benchmark (%)'
    };

    function financeRecord({ day, kind, amount, note }) {
        if (!model.validDay(day) || !Object.hasOwn(financeKinds, kind) || amount === '' ||
            !Number.isFinite(Number(amount)) || (kind !== 'benchmark' && Number(amount) < 0)) {
            throw new Error('Ngày, loại hoặc số tiền tài chính không hợp lệ.');
        }
        return { type: 'finance', day, kind, amount: Number(amount), note: note || '' };
    }

    class LifeOS {
        constructor({ auth, db, connect }) {
            this.auth = auth;
            this.db = db;
            this.connect = connect;
            this.tab = document.getElementById('tab-lifeos');
            this.section = document.getElementById('lifeos-section');
            this.cleanups = [];
            this.records = new Map();
            this.legacyLogs = new Map();
            this.legacyTasks = [];
            this.drafts = new Map();
            this.generation = 0;
            this.view = 'today';
            this.mode = 'week';
            this.planMode = 'month';
            this.tab.addEventListener('click', () => this.render());
            this.auth.onIdTokenChanged(user => this.setAccount(user));
            root.addEventListener('online', () => {
                if (!this.workspace && this.auth.currentUser) this.setAccount(this.auth.currentUser);
            });
            root.addEventListener('beforeunload', event => {
                if (!this.pending) return;
                event.preventDefault();
                event.returnValue = true;
            });
            setInterval(() => {
                if (this.workspace && !this.section.hidden && !this.drafts.size && this.renderedToday !== this.today) this.render();
            }, 60000);
        }

        async setAccount(user) {
            const generation = ++this.generation;
            const same = user && this.user?.uid === user.uid && this.workspace;
            if (!same) this.reset();
            if (!user || !user.emailVerified) {
                if (same) this.reset();
                return;
            }
            let session;
            try {
                await this.db.collection('lifeosAccess').doc(user.uid).get({ source: 'server' });
                if (generation !== this.generation || same) return;
                session = await this.connect(user, generation);
            } catch (error) {
                if (generation === this.generation && (!same || error.code === 'permission-denied')) this.reset();
                return;
            }
            if (generation !== this.generation) {
                session.close().catch(() => {});
                return;
            }
            const account = session.db.collection('users').doc(user.uid);
            const workspace = account.collection('lifeos').doc('workspace');
            this.session = session;
            this.user = user;
            this.workspace = workspace;
            this.collection = workspace.collection('records');
            this.tab.hidden = false;
            this.render();
            const onSnapshot = (ref, callback) => {
                this.cleanups.push(ref.onSnapshot({ includeMetadataChanges: true }, snapshot => {
                    if (this.workspace !== workspace) return;
                    callback(snapshot);
                }, error => {
                    if (this.workspace === workspace && error.code === 'permission-denied' && ref === this.collection) {
                        this.reset();
                    }
                }));
            };
            onSnapshot(this.collection, snapshot => {
                this.records = new Map(snapshot.docs.map(doc => [doc.id, doc.data()]));
                this.ready = !snapshot.metadata.fromCache || this.ready;
                this.pending = snapshot.metadata.hasPendingWrites;
                this.cached = snapshot.metadata.fromCache;
                this.refresh();
            });
            onSnapshot(account.collection('assistant_checkins'), snapshot => {
                this.legacyLogs = new Map(snapshot.docs.map(doc => [doc.id, doc.data()]));
                this.refresh();
            });
            onSnapshot(account.collection('data').doc('todos'), snapshot => {
                this.legacyTasks = snapshot.data()?.items || [];
                this.refresh();
            });
        }

        reset() {
            this.cleanups.splice(0).forEach(stop => stop());
            this.session?.close().catch(() => {});
            this.session = null;
            this.workspace = this.collection = this.user = null;
            this.ready = false;
            this.records.clear();
            this.legacyLogs.clear();
            this.legacyTasks = [];
            this.drafts.clear();
            this.day = this.goal = this.task = this.rule = this.lastUndo = this.coachDraft = this.coachReply = null;
            this.message = '';
            this.view = 'today';
            this.pending = this.cached = false;
            if (this.tab.getAttribute('aria-selected') === 'true') document.getElementById('tab-pomodoro').click();
            this.tab.hidden = true;
            this.section.hidden = true;
            this.section.replaceChildren();
        }

        get settings() { return { ...defaults, ...this.records.get('settings') }; }
        get today() { return model.dayKey(new Date(), this.settings.timezone); }
        get selectedDay() { return this.day || this.today; }

        scheduleFor(day) {
            const revisions = [...this.records.values()].filter(item => item.type === 'schedule' && item.day <= day)
                .sort((a, b) => b.day.localeCompare(a.day));
            return { ...defaults, ...revisions[0] };
        }

        refresh() {
            if (this.drafts.size) {
                if (this.status && (this.pending || this.cached)) this.status.textContent = this.statusText();
                return;
            }
            this.render();
        }

        statusText() {
            if (this.pending) return 'Đang chờ đồng bộ · giữ tab mở để lưu thay đổi';
            if (this.message) return this.message;
            if (this.cached) return 'Đang dùng dữ liệu trên thiết bị';
            return '';
        }

        feedback(message) {
            this.message = message;
            if (this.status) this.status.textContent = this.statusText();
        }

        changeView(view) {
            if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) return;
            this.drafts.clear();
            this.message = '';
            this.view = view;
            this.render();
        }

        form(fields, save, label = 'Lưu', key = '') {
            const form = element('form', null, 'lifeos-form');
            form.append(...fields);
            const submit = element('button', label, 'lifeos-primary');
            submit.type = 'submit';
            form.append(submit);
            const token = key || form;
            form.addEventListener('input', () => this.drafts.set(token, form));
            form.addEventListener('submit', event => {
                event.preventDefault();
                this.drafts.delete(token);
                this.feedback('');
                try {
                    const result = save(Object.fromEntries(new FormData(form)), form);
                    if (result?.catch) {
                        const workspace = this.workspace;
                        submit.disabled = true;
                        result.catch(error => {
                            if (this.workspace === workspace) {
                                this.drafts.set(token, form);
                                this.feedback(error.message);
                            }
                        }).finally(() => { submit.disabled = false; });
                    }
                } catch (error) {
                    this.drafts.set(token, form);
                    this.feedback(error.message);
                }
            });
            return form;
        }

        write(id, record, merge = false) {
            const collection = this.collection;
            if (!collection) return;
            this.feedback('Đang lưu…');
            collection.doc(id).set(record, { merge }).then(() => {
                if (this.collection === collection) this.feedback('Đã lưu.');
            }, () => {
                if (this.collection === collection) this.feedback('Không lưu được. Kiểm tra quyền truy cập hoặc kết nối.');
            });
        }

        remove(id) {
            const record = this.records.get(id);
            if (!this.collection || !record || !root.confirm('Xóa bản ghi này?')) return;
            if (record.type === 'goal' && [...this.records.values()].some(child =>
                child.parentId === id || child.goalId === id || child.supportIds?.includes(id))) {
                this.feedback('Hãy gỡ các liên kết đến mục tiêu trước khi xóa.');
                return;
            }
            const collection = this.collection;
            collection.doc(id).delete().catch(() => {
                if (this.collection === collection) this.feedback('Không xóa được bản ghi.');
            });
        }

        render() {
            if (!this.workspace || this.drafts.size) return;
            if (!this.ready) {
                this.section.replaceChildren(element('p', 'Đang tải LifeOS…', 'lifeos-card'));
                return;
            }
            this.renderedToday = this.today;
            const before = document.activeElement;
            const focusKey = this.section.contains(before) ? before?.dataset.lifeosFocus : null;
            const openDetails = new Set([...this.section.querySelectorAll('details[open]')]
                .map(panel => panel.firstElementChild.textContent));
            const nav = element('nav', null, 'lifeos-row lifeos-nav');
            nav.setAttribute('aria-label', 'LifeOS');
            const views = { today: 'Hôm nay', plan: 'Kế hoạch', review: 'Tổng kết', journal: 'Nhật ký', settings: 'Cài đặt' };
            for (const [key, label] of Object.entries(views)) {
                const tab = button(label, () => this.changeView(key));
                tab.dataset.lifeosFocus = key;
                tab.setAttribute('aria-pressed', String(this.view === key));
                nav.append(tab);
            }
            this.status = element('p', this.statusText(), 'lifeos-status');
            this.status.setAttribute('role', 'status');
            this.section.replaceChildren(element('h2', 'LifeOS'), nav, this.status, this[this.view + 'View']());
            for (const panel of this.section.querySelectorAll('details')) {
                if (openDetails.has(panel.firstElementChild.textContent)) panel.open = true;
            }
            if (focusKey) Array.from(nav.children).find(node => node.dataset.lifeosFocus === focusKey)?.focus();
        }

        dayPicker() {
            const picker = field('day', 'Ngày', this.selectedDay, dateField);
            picker.querySelector('input').addEventListener('change', event => {
                if (!model.validDay(event.target.value)) return;
                if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) {
                    event.target.value = this.selectedDay;
                    return;
                }
                this.drafts.clear();
                this.day = event.target.value;
                this.render();
            });
            return row(button('Ngày trước', () => this.moveDay(-1)), picker, button('Ngày sau', () => this.moveDay(1)),
                button('Hôm nay', () => this.moveDay(0)));
        }

        moveDay(offset) {
            if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) return;
            this.drafts.clear();
            this.day = offset ? model.addDays(this.selectedDay, offset) : null;
            this.render();
        }

        formatDay(day) {
            if (!model.validDay(day)) return '—';
            if (this.settings.dateFormat === 'ISO') return day;
            return day.split('-').reverse().join('/');
        }

        get goals() { return [...this.records].filter(([, record]) => record.type === 'goal'); }

        get taskRecords() {
            const records = new Map(this.records);
            for (const item of this.legacyTasks) {
                const day = item.endDate?.slice(0, 10) || item.startDate?.slice(0, 10);
                if (!model.validDay(day)) continue;
                const id = 'legacy_' + item.id;
                records.set(id, { type: 'task', title: item.text, day, status: item.completed ? 'completed' : 'pending',
                    goalId: records.get(id)?.goalId || '', legacy: true, context: 'general',
                    checklist: (item.subtasks || []).map(sub => ({ text: sub.text, done: sub.completed })) });
            }
            return records;
        }

        goalOptions(excluded) {
            return Object.fromEntries([['', '—'], ...this.goals.filter(([id]) => id !== excluded)
                .map(([id, goal]) => [id, goal.title])]);
        }

        todayView() {
            const day = this.selectedDay;
            const options = model.optionsForDay(day, this.records);
            const tasks = model.dayTasks(day, this.taskRecords);
            const next = tasks.find(task => task.applies && task.status === 'pending');
            const timeline = element('ul', null, 'lifeos-timeline');
            const template = this.scheduleFor(day);
            const schedule = options.off ? template.rest : template[template.template];
            for (const block of String(schedule || '').split('\n').filter(Boolean)) timeline.append(element('li', block));
            const dayOptions = this.form([
                field('off', 'Ngày nghỉ', options.off, { type: 'checkbox' }),
                field('study', 'Có lịch học', options.study, { type: 'checkbox' }),
                field('recovery', 'Recovery Mode · ẩn việc tùy chọn', options.recovery, { type: 'checkbox' })
            ], input => this.write('day_' + day, { type: 'day', day, off: !!input.off,
                study: !!input.study, recovery: !!input.recovery }), 'Lưu chế độ ngày');
            const list = element('div', null, 'lifeos-list');
            if (!tasks.length) list.append(element('p', 'Chưa có nhiệm vụ cho ngày này.'));
            for (const task of tasks) list.append(this.taskRow(task));
            const taskCard = card('Nhiệm vụ', list);
            if (this.settings.xpEnabled) {
                const xp = model.dailyXP(tasks);
                taskCard.append(element('p', xp.available ? xp.earned + ' / ' + xp.available + ' XP' : 'XP · N/A'));
                const summary = model.xpSummary(this.records, this.today);
                taskCard.append(element('p', 'Cấp ' + summary.level + ' · ' + summary.total + ' XP tích lũy'));
                if (this.settings.streakEnabled) taskCard.append(element('p', 'Chuỗi tự chọn · ' + summary.streak + ' ngày'));
                if (summary.achievements.length) taskCard.append(element('p', summary.achievements.join(' · ')));
            }
            if (this.lastUndo) taskCard.append(button('Hoàn tác lần cuối', () => this.undo()));
            const goals = this.goals.filter(([, goal]) => goal.period === 'month' && goal.start <= day && goal.due >= day);
            const heading = next ? next.title : 'Không có việc cần làm tiếp';
            const nextCard = card('Việc tiếp theo', element('p', heading), element('p', weekPlan[model.weekday(day)]));
            for (const [, goal] of goals) nextCard.append(element('p', 'Mục tiêu tháng · ' + goal.title));
            const container = element('div', null, 'lifeos-layout');
            container.append(this.dayPicker(), nextCard, taskCard,
                card('Check-in', this.checkinForm(day)), details('Lịch và chế độ ngày', timeline, dayOptions));
            return container;
        }

        taskRow(task) {
            const title = element('strong', [task.time, task.title].filter(Boolean).join(' · '));
            const info = element('div');
            const goal = this.records.get(task.goalId);
            info.append(title, element('p', [goal ? 'Mục tiêu · ' + goal.title : '', task.applies ? statuses[task.status] : 'Không áp dụng']
                .filter(Boolean).join(' · ')));
            if (goal?.criteria) info.append(element('p', goal.criteria));
            if (!task.legacy && task.checklist?.length) {
                const checklist = element('div');
                for (const [index, item] of task.checklist.entries()) {
                    const input = field('item', item.text, item.done, { type: 'checkbox' });
                    input.querySelector('input').addEventListener('change', event => {
                        const current = this.records.get(task.id);
                        if (!current) return;
                        const items = current.checklist.map((entry, itemIndex) => itemIndex === index
                            ? { ...entry, done: event.target.checked } : entry);
                        this.write(task.id, { checklist: items }, true);
                    });
                    checklist.append(input);
                }
                info.append(checklist);
            }
            if (task.legacy) {
                info.append(this.form([field('goalId', 'Liên kết mục tiêu', task.goalId, { options: this.goalOptions() })],
                    input => this.write(task.id, { type: 'taskLink', goalId: input.goalId }), 'Liên kết'),
                button('Mở To-do', () => document.getElementById('tab-todo').click()));
                return info;
            }
            const actions = row();
            if (task.applies || task.status !== 'pending') {
                actions.append(button(task.status === 'completed' ? 'Bỏ hoàn thành' : 'Hoàn thành', () =>
                    this.updateTask(task, { status: task.status === 'completed' ? 'pending' : 'completed' })));
                if (task.status !== 'completed') actions.append(button(task.status === 'skipped' ? 'Khôi phục' : 'Bỏ qua', () =>
                    this.updateTask(task, { status: task.status === 'skipped' ? 'pending' : 'skipped' })));
            }
            const actionsPanel = element('details');
            actionsPanel.append(element('summary', 'Dời lịch'), this.form([field('day', 'Ngày mới', task.day, dateField)], input =>
                this.updateTask(task, { day: input.day }), 'Dời'));
            info.append(actions, actionsPanel);
            return info;
        }

        updateTask(task, changes) {
            const { id, applies, ...record } = task;
            const previous = this.records.get(id);
            this.lastUndo = { id, previous, applied: { ...record, ...changes } };
            this.write(id, previous ? changes : this.lastUndo.applied, !!previous);
        }

        undo() {
            const change = this.lastUndo;
            if (!change || !this.collection) return;
            this.lastUndo = null;
            const collection = this.collection;
            const now = this.records.get(change.id);
            if (JSON.stringify(now) === JSON.stringify(change.previous)) {
                this.render();
                return;
            }
            if (!now || Object.entries(change.applied).some(([key, value]) => JSON.stringify(now[key]) !== JSON.stringify(value))) {
                this.feedback('Bản ghi đã thay đổi. Hãy hoàn tác trực tiếp trên nhiệm vụ.');
                return;
            }
            if (change.previous) this.write(change.id, change.previous);
            else collection.doc(change.id).delete().catch(() => {
                if (this.collection === collection) this.feedback('Không hoàn tác được.');
            });
        }

        checkinForm(day) {
            const saved = this.records.get('log_' + day) || {};
            const legacy = this.legacyLogs.get(day);
            const dirty = new Set();
            const save = (input, changes) => {
                const fields = Object.fromEntries(logFields.filter(([key]) => !changes || changes.has(key))
                    .map(([key, , type]) => [key, type === 'number' ? model.numberOrNull(input[key]) : input[key] || null]));
                if (!changes || changes.has('note')) fields.note = input.note.trim();
                this.write('log_' + day, { type: 'log', day, ...fields }, true);
            };
            const form = this.form([
                ...logFields.map(([key, label, type, min, max]) => field(key, label, saved[key], { type, min, max })),
                field('note', 'Ghi chú', saved.note, textArea)
            ], input => {
                clearTimeout(this.checkinTimer);
                save(input, dirty.size ? dirty : null);
                dirty.clear();
            }, 'Lưu check-in');
            const duration = element('p');
            const updateDuration = () => {
                const minutes = model.sleepMinutes(form.elements.bed.value, form.elements.wake.value);
                duration.textContent = minutes == null ? 'Giấc ngủ · chưa có dữ liệu' : 'Giấc ngủ · ' + (minutes / 60).toFixed(1) + ' giờ';
            };
            form.addEventListener('input', event => {
                updateDuration();
                dirty.add(event.target.name);
                clearTimeout(this.checkinTimer);
                this.checkinTimer = setTimeout(() => {
                    if (!this.section.contains(form) || !this.drafts.has(form) || !form.checkValidity()) return;
                    save(Object.fromEntries(new FormData(form)), dirty);
                    dirty.clear();
                    if (!form.contains(document.activeElement)) this.drafts.delete(form);
                }, 700);
            });
            form.addEventListener('focusout', event => {
                if (!form.contains(event.relatedTarget) && !dirty.size) this.drafts.delete(form);
            });
            updateDuration();
            const content = element('div');
            if (legacy) {
                const label = { low: 'Thấp', medium: 'Vừa', high: 'Cao' }[legacy.energy];
                content.append(element('p', 'Check-in cũ · ' + (label || '—') + (legacy.note ? ' · ' + legacy.note : '')));
            }
            content.append(duration, form);
            return content;
        }

        planView() {
            const container = element('div', null, 'lifeos-layout');
            const mode = field('mode', 'Xem theo', this.planMode,
                { options: { day: 'Ngày', week: 'Tuần', month: 'Tháng', year: 'Năm' } });
            mode.querySelector('select').addEventListener('change', event => {
                if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) {
                    event.target.value = this.planMode;
                    return;
                }
                this.drafts.clear();
                this.planMode = event.target.value;
                this.render();
            });
            const [start, end] = model.period(this.selectedDay, this.planMode, this.settings.weekStart);
            const working = this.taskRecords;
            const report = model.report(working, start, end, this.today);
            const visible = this.goals.filter(([, goal]) => goal.start <= end && goal.due >= start);
            const lists = element('div', null, 'lifeos-list');
            for (const [id, goal] of visible) {
                const progress = model.goalProgress(id, working, report.tasks);
                const parent = this.records.get(goal.parentId);
                lists.append(row(element('strong', goal.title),
                    element('span', [periods[goal.period], goal.category, parent?.title, progress == null ? '—' : progress + '%']
                        .filter(Boolean).join(' · ')),
                    button('Sửa', () => this.openEditor('goal', id))));
            }
            if (!visible.length) lists.append(element('p', 'Chưa có mục tiêu trong kỳ này.'));
            const taskList = element('div', null, 'lifeos-list');
            for (const [id, task] of working) {
                if (task.type !== 'task' || task.legacy || task.day < start || task.day > end) continue;
                taskList.append(row(element('span', this.formatDay(task.day) + ' · ' + task.title),
                    button('Sửa', () => this.openEditor('task', id))));
            }
            const rules = new Map();
            for (const [id, rule] of this.records) {
                if (rule.type === 'rule' && (!rules.has(rule.ruleId) || rules.get(rule.ruleId)[1].effective < rule.effective)) {
                    rules.set(rule.ruleId, [id, rule]);
                }
            }
            for (const [id, rule] of rules.values()) taskList.append(row(element('span', rule.title + ' · ' +
                rule.weekdays.map(day => weekdays[day]).join(', ') + ' · ' + this.formatDay(rule.effective) +
                (rule.active ? '' : ' · Dừng')), button('Sửa lịch lặp', () => this.openEditor('rule', id))));
            container.append(this.dayPicker(), mode,
                card('Mục tiêu', lists, button('Tạo mục tiêu', () => this.openEditor('goal', '')), this.goalForm()),
                card('Kế hoạch nhiệm vụ', taskList, row(
                    button('Tạo nhiệm vụ', () => this.openEditor('task', '')),
                    button('Tạo nhiệm vụ lặp', () => this.openEditor('rule', ''))), this.taskForm()),
                this.visionPanel(), this.projectPanel(), this.careerPanel());
            return container;
        }

        openEditor(kind, id) {
            if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) return;
            this.drafts.clear();
            this.goal = this.task = this.rule = null;
            this[kind] = id;
            this.render();
            this.section.querySelector('[data-lifeos-editor] input')?.focus();
        }

        goalForm() {
            if (this.goal == null) return element('div');
            const id = this.goal || newId('goal');
            const goal = this.records.get(id) || {};
            const [start, due] = model.period(this.selectedDay, this.planMode, this.settings.weekStart);
            const form = this.form([
                field('title', 'Mục tiêu', goal.title, required), field('category', 'Lĩnh vực', goal.category),
                field('period', 'Kỳ', goal.period || this.planMode, { options: periods }),
                field('parentId', 'Mục tiêu cha', goal.parentId, { options: this.goalOptions(id) }),
                ...this.goals.filter(([goalId]) => goalId !== id).map(([goalId, item]) =>
                    field('supports_' + goalId, 'Hỗ trợ · ' + item.title, goal.supportIds?.includes(goalId), { type: 'checkbox' })),
                field('start', 'Bắt đầu', goal.start || start, dateField), field('due', 'Hạn', goal.due || due, dateField),
                field('status', 'Trạng thái', goal.status || 'active',
                    { options: { active: 'Đang thực hiện', paused: 'Tạm dừng', completed: 'Hoàn thành' } }),
                field('progressMode', 'Tiến độ', goal.progressMode || 'auto', { options: { auto: 'Theo nhiệm vụ', manual: 'Nhập tay' } }),
                field('progress', 'Tiến độ nhập tay (%)', goal.progress, { type: 'number', min: 0, max: 100 }),
                field('criteria', 'Tiêu chí hoàn thành', goal.criteria, textArea)
            ], async input => {
                if (input.start > input.due) throw new Error('Ngày bắt đầu phải trước hoặc bằng hạn.');
                const { title, period, start, due, parentId, category, criteria, status, progressMode, progress } = input;
                const supportIds = this.goals.filter(([goalId]) => parentId !== goalId && input['supports_' + goalId])
                    .map(([goalId]) => goalId);
                if (!title.trim()) throw new Error('Nhập tên mục tiêu.');
                const collection = this.collection;
                const record = { type: 'goal', title: title.trim(), period, start, due, parentId, supportIds, category,
                    criteria, status, progressMode, progress: model.numberOrNull(progress) };
                await this.session.db.runTransaction(async transaction => {
                    const next = [parentId, ...supportIds].filter(Boolean);
                    const seen = new Set();
                    while (next.length) {
                        const candidate = next.pop();
                        if (candidate === id) throw new Error('Liên kết này tạo vòng lặp mục tiêu.');
                        if (seen.has(candidate)) continue;
                        seen.add(candidate);
                        const doc = await transaction.get(collection.doc(candidate));
                        const goal = doc.data();
                        if (goal?.type !== 'goal') throw new Error('Một mục tiêu liên kết đã bị xóa.');
                        next.push(...[goal.parentId, ...(goal.supportIds || [])].filter(Boolean));
                    }
                    if (this.collection !== collection) throw new Error('Tài khoản đã thay đổi.');
                    transaction.set(collection.doc(id), record);
                });
                if (this.collection !== collection) return;
                this.goal = null;
                this.render();
                this.feedback('Đã lưu mục tiêu.');
            }, 'Lưu mục tiêu');
            form.dataset.lifeosEditor = '';
            if (this.goal) form.append(button('Xóa mục tiêu', () => { this.goal = null; this.remove(id); }));
            return form;
        }

        taskForm() {
            if (this.task == null && this.rule == null) return element('div');
            const recurring = this.rule != null;
            const id = recurring ? this.rule : this.task;
            const task = this.records.get(id) || {};
            const effective = model.addDays(this.today, id ? 1 : 0);
            const dates = recurring
                ? [field('effective', 'Áp dụng từ', task.effective > effective ? task.effective : effective,
                    { ...dateField, min: effective }),
                ...weekdays.map((label, index) => field('weekday' + index, label, (task.weekdays || [1, 2, 3, 4, 5]).includes(index),
                    { type: 'checkbox' })),
                field('inactive', 'Dừng lịch lặp từ ngày áp dụng', task.active === false, { type: 'checkbox' })]
                : [field('day', 'Ngày', task.day || this.selectedDay, dateField),
                    field('checklist', 'Checklist · mỗi dòng một mục', task.checklist?.map(item => item.text).join('\n'), textArea)];
            const form = this.form([
                field('title', 'Nhiệm vụ', task.title, required), field('goalId', 'Mục tiêu', task.goalId, { options: this.goalOptions() }),
                field('time', 'Giờ', task.time, { type: 'time' }), field('context', 'Loại nhiệm vụ', task.context || 'general', { options: contexts }),
                field('xp', 'XP khi hoàn thành', task.xp || 0, { type: 'number', min: 0, max: 1000 }),
                field('optional', 'Có thể bỏ trong Recovery Mode', task.optional, { type: 'checkbox' }), ...dates
            ], input => {
                const title = input.title.trim();
                if (!title) throw new Error('Nhập tên nhiệm vụ.');
                const base = { title, goalId: input.goalId, time: input.time, xp: Number(input.xp || 0),
                    optional: !!input.optional, context: input.context };
                if (recurring) {
                    const selected = weekdays.map((_, index) => index).filter(index => input['weekday' + index]);
                    if (!selected.length && !input.inactive) throw new Error('Chọn ít nhất một ngày lặp.');
                    if (input.effective < effective) throw new Error('Ngày áp dụng phải từ ' + this.formatDay(effective) + '.');
                    const ruleId = task.ruleId || newId('rule');
                    const recordId = ruleId + '_' + input.effective;
                    this.rule = null;
                    this.write(recordId, { ...base, type: 'rule', ruleId,
                        weekdays: selected, effective: input.effective, active: !input.inactive });
                } else {
                    const checklist = input.checklist.split('\n').map(text => text.trim()).filter(Boolean)
                        .map(text => ({ text, done: task.checklist?.find(item => item.text === text)?.done || false }));
                    this.task = null;
                    this.write(id || newId('task'), { ...base, type: 'task', day: input.day,
                        status: task.status || 'pending', checklist });
                }
            }, recurring ? 'Lưu lịch lặp' : 'Lưu nhiệm vụ');
            form.dataset.lifeosEditor = '';
            if (this.task) form.append(button('Xóa nhiệm vụ', () => { this.task = null; this.remove(id); }));
            return form;
        }

        visionPanel() {
            const versions = [...this.records].filter(([, item]) => item.type === 'vision')
                .sort((a, b) => b[1].createdAt.localeCompare(a[1].createdAt));
            const current = versions[0]?.[1] || {};
            const history = details('Lịch sử Vision');
            for (const [, version] of versions) {
                const revision = details(new Date(version.createdAt).toLocaleString('vi-VN', { timeZone: this.settings.timezone }));
                for (const [key, label] of Object.entries(visionFields)) {
                    if (version[key]) revision.append(element('p', label + ' · ' + version[key]));
                }
                history.append(revision);
            }
            return details('Life Vision', this.form(Object.entries(visionFields)
                .map(([key, label]) => field(key, label, current[key], textArea)), values =>
                this.write(newId('vision'), { ...values, createdAt: new Date().toISOString(), type: 'vision' }), 'Lưu phiên bản'), history);
        }

        reviewView() {
            const [start, end] = model.period(this.selectedDay, this.mode, this.settings.weekStart);
            const mode = field('mode', 'Kỳ tổng kết', this.mode,
                { options: { week: 'Tuần', month: 'Tháng', quarter: 'Quý', year: 'Năm' } });
            mode.querySelector('select').addEventListener('change', event => {
                if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) {
                    event.target.value = this.mode;
                    return;
                }
                this.drafts.clear();
                this.mode = event.target.value;
                this.render();
            });
            const recordId = 'review_' + this.mode + '_' + start;
            const review = this.records.get(recordId) || {};
            const records = this.taskRecords;
            const report = model.report(records, start, end, this.today);
            const value = (number, unit, decimals = 0) => number == null ? 'Chưa nhập' : number.toFixed(decimals) + ' ' + unit;
            const summary = element('dl', null, 'lifeos-metrics');
            for (const [label, metric] of [
                ['Giấc ngủ trung bình', value(report.sleep == null ? null : report.sleep / 60, 'giờ', 1)],
                ['Tâm trạng trung bình', value(report.mood, '/ 5', 1)],
                ['Thời gian học', value(report.study, 'phút')],
                ['Nhiệm vụ hoàn thành', report.tasks.filter(task => task.status === 'completed').length + ' / ' + report.tasks.length]
            ]) {
                const item = element('div');
                item.append(element('dt', label), element('dd', metric));
                summary.append(item);
            }
            const trends = element('ul', null, 'lifeos-timeline lifeos-trends');
            for (const log of report.logs) {
                const legacy = this.legacyLogs.get(log.day);
                const energy = { low: 'thấp', medium: 'vừa', high: 'cao' }[legacy?.energy];
                const item = element('li', [this.formatDay(log.day),
                    'Ngủ ' + value(log.sleepMinutes == null ? null : log.sleepMinutes / 60, 'giờ', 1),
                    'Tâm trạng ' + value(log.mood, '/ 5'), energy ? 'Năng lượng cũ: ' + energy : ''].filter(Boolean).join(' · '));
                const bars = row();
                for (const [label, amount, max] of [
                    ['Giấc ngủ (giờ)', log.sleepMinutes == null ? null : log.sleepMinutes / 60, 12],
                    ['Tâm trạng', log.mood, 5]
                ]) {
                    if (amount == null) continue;
                    const meter = element('meter');
                    meter.max = Math.max(max, amount);
                    meter.value = amount;
                    meter.setAttribute('aria-label', this.formatDay(log.day) + ' · ' + label);
                    bars.append(meter);
                }
                if (bars.childElementCount) item.append(bars);
                trends.append(item);
            }
            const goals = element('ul', null, 'lifeos-list');
            for (const [id, goal] of this.goals.filter(([, goal]) => goal.start <= end && goal.due >= start)) {
                const progress = model.goalProgress(id, records, report.tasks);
                goals.append(element('li', goal.title + ' · ' + (progress == null ? 'Chưa có tiến độ' : progress + '%')));
            }
            const form = this.form([
                field('wins', 'Thành quả', review.wins, textArea), field('obstacles', 'Trở ngại', review.obstacles, textArea),
                field('health', 'Sức khỏe và trải nghiệm', review.health, textArea),
                field('priority', 'Ưu tiên kỳ tới', review.priority, textArea)
            ], input => this.write(recordId, { type: 'review', ...input, start, end, period: this.mode }), 'Lưu tổng kết');
            const container = element('div', null, 'lifeos-layout');
            container.append(this.dayPicker(), mode, card(this.formatDay(start) + ' – ' + this.formatDay(end), summary),
                details('Xu hướng theo ngày', trends), details('Tiến độ mục tiêu', goals), card('Ghi nhận và ưu tiên', form));
            return container;
        }

        recordPanel(title, type, fields, describe, build = values => values) {
            const result = details(title);
            const entries = [...this.records].filter(([, record]) => record.type === type).reverse();
            for (const [id, record] of entries) {
                const editor = details(describe(record, id));
                editor.append(this.form(fields(record), values => this.write(id, { ...build(values), type }), 'Lưu'),
                    button('Xóa', () => this.remove(id)));
                if (type === 'project' && this.settings.primaryProject !== id && record.status !== 'completed') {
                    editor.append(button('Đặt làm dự án chính', () => this.write('settings', { type: 'settings', primaryProject: id }, true)));
                }
                result.append(editor);
            }
            const form = this.form(fields({}), values => {
                const id = newId(type);
                const record = { ...build(values), type };
                const primary = this.records.get(this.settings.primaryProject);
                if (type === 'project' && (!primary || primary.status === 'completed') && record.status !== 'completed') {
                    const collection = this.collection;
                    const dbBatch = this.session.db.batch();
                    dbBatch.set(collection.doc(id), record);
                    dbBatch.set(collection.doc('settings'), { type: 'settings', primaryProject: id }, { merge: true });
                    dbBatch.commit().catch(() => {
                        if (this.collection === collection) this.feedback('Không lưu được dự án.');
                    });
                } else this.write(id, record);
            }, 'Thêm');
            result.append(form);
            return result;
        }

        projectPanel() {
            return this.recordPanel('Dự án', 'project', record => [
                field('title', 'Tên dự án', record.title, required),
                field('status', 'Trạng thái', record.status || 'backlog', { options: {
                    backlog: 'Backlog', paused: 'Tạm dừng', completed: 'Hoàn thành'
                } }),
                field('next', 'Bước tiếp theo', record.next), field('done', 'Tiêu chí hoàn thành', record.done, textArea),
                field('backlog', 'Backlog', record.backlog, textArea),
                field('repo', 'URL repo', record.repo, { type: 'url' })
            ], (record, id) => record.title + (this.settings.primaryProject === id && record.status !== 'completed' ? ' · Dự án chính' : ''));
        }

        careerPanel() {
            const panel = this.recordPanel('Sự nghiệp', 'career', record => [
                field('kind', 'Loại', record.kind || 'achievement', { options: {
                    task: 'Nhiệm vụ chính', skill: 'Lộ trình kỹ năng', achievement: 'Thành tích',
                    cv: 'CV', income: 'Lịch sử thu nhập', opportunity: 'Cơ hội'
                } }),
                field('title', 'Tên mục', record.title, required),
                field('day', 'Ngày', record.day || this.selectedDay, dateField),
                field('status', 'Trạng thái', record.status || 'pending', { options: statuses }),
                field('notes', 'Chi tiết và bước tiếp theo', record.notes, textArea)
            ], record => this.formatDay(record.day) + ' · ' + record.title);
            panel.append(this.recordPanel('Cây kỹ năng', 'skill', record => [
                field('title', 'Kỹ năng', record.title, required), field('track', 'Nhánh kỹ năng', record.track, required),
                field('status', 'Trạng thái', record.status || 'pending', { options: statuses }),
                field('notes', 'Kỹ năng nền tảng và bước luyện tập', record.notes, textArea)
            ], record => record.track + ' → ' + record.title + ' · ' + statuses[record.status]));
            return panel;
        }

        financePanel() {
            const entries = [...this.records.values()].filter(item => item.type === 'finance');
            const month = model.period(this.selectedDay, 'month');
            const monthly = entries.filter(row => row.day >= month[0] && row.day <= month[1]);
            const total = (rows, kind) => rows.filter(row => row.kind === kind).reduce((sum, row) => sum + row.amount, 0);
            const money = value => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: this.settings.currency }).format(value);
            const latestAssets = new Map();
            for (const entry of entries.filter(item => ['asset', 'liability'].includes(item.kind) && item.day <= month[1])
                .sort((a, b) => a.day.localeCompare(b.day))) {
                latestAssets.set(entry.kind + '|' + entry.note, entry);
            }
            const assets = [...latestAssets.values()];
            const year = model.period(this.selectedDay, 'year');
            const summary = model.portfolioSummary(entries.filter(row => row.day >= year[0] && row.day <= year[1]));
            const benchmark = entries.filter(row => row.kind === 'benchmark' && row.day >= year[0] && row.day <= year[1])
                .sort((a, b) => b.day.localeCompare(a.day))[0];
            const settings = this.settings;
            const metrics = element('div', null, 'lifeos-list');
            metrics.append(element('p', 'Tài sản ròng · ' + (assets.length ? money(total(assets, 'asset') - total(assets, 'liability')) : 'Chưa nhập')),
                element('p', 'Tiết kiệm tháng · ' + (monthly.some(row => ['income', 'expense'].includes(row.kind))
                    ? money(total(monthly, 'income') - total(monthly, 'expense')) : 'Chưa nhập')),
                element('p', 'Hiệu suất năm · ' + (summary ? summary.performance.toFixed(2) + '%' : 'Cần ít nhất hai mốc định giá hợp lệ')),
                element('p', 'Drawdown theo mốc định giá · ' + (summary ? summary.drawdown.toFixed(2) + '%' : 'Chưa có dữ liệu')),
                element('p', 'Benchmark năm · ' + (benchmark ? benchmark.amount + '%' : 'Chưa nhập') +
                    (settings.financeBenchmark ? ' · ' + settings.financeBenchmark : '')),
                element('p', 'Khát vọng 2027 · 50%. Hiệu suất dùng Modified Dietz theo từng kỳ định giá và nối chuỗi. Nhập định giá sau phí và thuế.'),
                element('p', 'Phí tháng · ' + money(total(monthly, 'fee')) + ' · Thuế tháng · ' + money(total(monthly, 'tax'))));
            if (summary) metrics.append(element('p', 'Kỳ đo · ' + this.formatDay(summary.start) + ' – ' + this.formatDay(summary.end)));
            const limits = this.form([
                field('financeCapital', 'Vốn theo kế hoạch', settings.financeCapital, { type: 'number', min: 0, step: 'any' }),
                field('financeLoss', 'Mức lỗ chấp nhận (%)', settings.financeLoss, { type: 'number', min: 0, max: 100, step: 'any' }),
                field('financeBenchmark', 'Tên benchmark', settings.financeBenchmark)
            ], input => this.write('settings', { type: 'settings', financeCapital: model.numberOrNull(input.financeCapital),
                financeLoss: model.numberOrNull(input.financeLoss), financeBenchmark: input.financeBenchmark.trim() }, true), 'Lưu giới hạn');
            return details('Tài chính', metrics, details('Vốn, giới hạn và benchmark', limits), this.recordPanel('Sổ tài chính', 'finance', record => [
                field('day', 'Ngày', record.day || this.selectedDay, dateField),
                field('kind', 'Loại', record.kind || 'asset', { options: financeKinds }),
                field('amount', 'Giá trị', record.amount, { type: 'number', step: 'any', required: true }),
                field('note', 'Tên tài khoản / tài sản / ghi chú', record.note)
            ], record => this.formatDay(record.day) + ' · ' + financeKinds[record.kind] + ' · ' +
                (record.kind === 'benchmark' ? record.amount + '%' : money(record.amount)) +
                (record.note ? ' · ' + record.note : ''), financeRecord),
            this.recordPanel('Vị thế trong danh mục', 'holding', record => [
                field('symbol', 'Mã hoặc tên tài sản', record.symbol, required),
                field('quantity', 'Số lượng', record.quantity, { type: 'number', min: 0, step: 'any', required: true }),
                field('basis', 'Giá vốn mỗi đơn vị', record.basis, { type: 'number', min: 0, step: 'any' }),
                field('price', 'Giá hiện tại nhập tay', record.price, { type: 'number', min: 0, step: 'any' })
            ], record => record.symbol + ' · ' + record.quantity + ' đơn vị' +
                (record.price == null ? '' : ' · ' + money(record.price * record.quantity)),
            input => ({ symbol: input.symbol.trim(), quantity: Number(input.quantity),
                basis: model.numberOrNull(input.basis), price: model.numberOrNull(input.price) })),
            this.recordPanel('Nhật ký đầu tư', 'journal', record => [
                field('day', 'Ngày', record.day || this.selectedDay, dateField),
                field('title', 'Chủ đề', record.title, required), field('note', 'Luận điểm, rủi ro và bài học', record.note, textArea)
            ], record => this.formatDay(record.day) + ' · ' + record.title));
        }

        journalView() {
            const container = element('div', null, 'lifeos-layout');
            const logs = [...new Set([...this.legacyLogs.keys(), ...[...this.records.values()].filter(log => log.type === 'log')
                .map(log => log.day)])].sort().reverse();
            const history = details('Lịch sử check-in');
            for (const day of logs) {
                const record = this.records.get('log_' + day);
                const legacy = this.legacyLogs.get(day);
                history.append(row(button(this.formatDay(day), () => {
                    if (this.drafts.size && !root.confirm('Bỏ các thay đổi chưa lưu?')) return;
                    this.drafts.clear();
                    this.day = day;
                    this.view = 'today';
                    this.render();
                }), element('span', record?.note || legacy?.note || '')));
            }
            container.append(history, this.financePanel());
            if (this.settings.coachEnabled) container.append(this.coachPanel());
            return container;
        }

        settingsView() {
            const settings = this.settings;
            const template = this.scheduleFor(this.today);
            const settingsForm = this.form([
                field('timezone', 'Múi giờ IANA', settings.timezone, required),
                field('weekStart', 'Tuần bắt đầu', settings.weekStart, { options: { 1: 'Thứ Hai', 0: 'Chủ nhật' } }),
                field('dateFormat', 'Định dạng ngày', settings.dateFormat, { options: { DMY: 'dd/MM/yyyy', ISO: 'yyyy-MM-dd' } }),
                field('currency', 'Đơn vị tiền tệ', settings.currency, { options: { VND: 'VND', USD: 'USD', EUR: 'EUR' } }),
                field('xpEnabled', 'Hiển thị XP', settings.xpEnabled, { type: 'checkbox' }),
                field('streakEnabled', 'Hiển thị chuỗi ngày', settings.streakEnabled, { type: 'checkbox' }),
                field('coachEnabled', 'Mở AI Coach', settings.coachEnabled, { type: 'checkbox' }),
                field('provider', 'Nhà cung cấp AI Coach', settings.provider || 'gemini', { options: { gemini: 'Gemini', openai: 'OpenAI' } })
            ], values => {
                try { model.dayKey(new Date(), values.timezone.trim()); }
                catch { throw new Error('Múi giờ không hợp lệ. Ví dụ Asia/Ho_Chi_Minh.'); }
                if (values.currency !== settings.currency && [...this.records.values()]
                    .some(record => ['finance', 'holding'].includes(record.type))) {
                    throw new Error('Hãy xuất dữ liệu tài chính và chuyển đổi số tiền trước khi đổi đơn vị tiền tệ.');
                }
                this.write('settings', { ...values, type: 'settings', timezone: values.timezone.trim(),
                    weekStart: Number(values.weekStart), xpEnabled: !!values.xpEnabled, streakEnabled: !!values.streakEnabled,
                    coachEnabled: !!values.coachEnabled }, true);
            }, 'Lưu cài đặt');
            const scheduleForm = this.form([
                field('template', 'Lịch làm việc', template.template, { options: { current: 'Hiện tại', early: 'Đi sớm' } }),
                field('current', 'Lịch hiện tại · mỗi dòng một khung giờ', template.current, { type: 'textarea', rows: 6 }),
                field('early', 'Lịch đi sớm · mỗi dòng một khung giờ', template.early, { type: 'textarea', rows: 6 }),
                field('rest', 'Lịch ngày nghỉ · mỗi dòng một khung giờ', template.rest, { type: 'textarea', rows: 4 })
            ], values => {
                const day = this.today;
                this.write('schedule_' + day, { ...values, type: 'schedule', day });
            }, 'Áp dụng lịch từ hôm nay');
            const seed = this.form([field('file', 'Chọn LifeOS_Project_Freedom_2027.md', null,
                { type: 'file', accept: '.md,text/markdown', required: true })], async ({ file }) => {
                const collection = this.collection;
                const records = model.parseSeed(await file.text());
                if (!records.length) throw new Error('Không tìm thấy bảng mục tiêu trong tệp.');
                await this.importRecords(collection, records);
            }, 'Nạp kế hoạch');
            const json = this.form([field('file', 'Tệp JSON LifeOS', null,
                { type: 'file', accept: '.json,application/json', required: true })], async ({ file }) => {
                const collection = this.collection;
                const records = model.decodeBackup(await file.text());
                await this.importRecords(collection, records);
            }, 'Khôi phục JSON');
            const csv = this.form([field('file', 'CSV tài chính (day,kind,amount,note)', null,
                { type: 'file', accept: '.csv,text/csv', required: true })], async ({ file }) => {
                const collection = this.collection;
                const [header, ...rows] = model.decodeCSV(await file.text());
                if (header?.join(',') !== 'day,kind,amount,note') throw new Error('CSV cần cột day,kind,amount,note theo mẫu đã xuất.');
                const entries = await Promise.all(rows.map(async ([day, kind, amount, note], index) => {
                    const record = financeRecord({ day, kind, amount, note });
                    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([record, index])));
                    const id = 'csv_' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
                    return { id, record };
                }));
                await this.importRecords(collection, entries);
            }, 'Nhập CSV');
            const container = element('div', null, 'lifeos-layout');
            container.append(card('Tùy chọn', settingsForm), details('Mẫu lịch', scheduleForm),
                details('Kế hoạch Freedom 2027', seed, button('Thêm 5 Daily Quest mẫu', () => this.addDefaultQuests())),
                details('Dữ liệu LifeOS', row(button('Sao lưu JSON', () => this.exportBackup()), button('Xuất CSV tài chính', () => this.exportFinance())),
                    element('p', 'Khôi phục thêm các bản ghi còn thiếu. Giữ nguyên các bản ghi trùng ID.'), json, csv,
                    button('Xóa toàn bộ dữ liệu LifeOS', () => this.erase())));
            return container;
        }

        async addDefaultQuests() {
            const today = this.today;
            const collection = this.collection;
            const entries = defaultQuests.map(([name, title, context, optional, xp]) => {
                const ruleId = 'rule_default_' + name;
                return { id: ruleId, record: { type: 'rule', ruleId, effective: today, title, context, optional, xp,
                    active: true, goalId: '', time: '', weekdays: [0, 1, 2, 3, 4, 5, 6] } };
            });
            try { await this.importRecords(collection, entries); }
            catch (error) { if (this.collection === collection) this.feedback(error.message); }
        }

        exportBackup() {
            const records = [...this.records].map(([id, record]) => ({ id, record }));
            download('lifeos-' + this.today + '.json', JSON.stringify({ format: 'lifeos', version: 1, records }, null, 2), 'application/json');
        }

        exportFinance() {
            const rows = [['day', 'kind', 'amount', 'note']];
            for (const record of this.records.values()) {
                if (record.type === 'finance') {
                    const note = /^[\s]*[=+@-]/.test(record.note) ? "'" + record.note : record.note;
                    rows.push([record.day, record.kind, record.amount, note]);
                }
            }
            download('lifeos-finance-' + this.today + '.csv', '\uFEFF' + model.encodeCSV(rows), 'text/csv;charset=utf-8');
        }

        async importRecords(collection, entries) {
            if (!collection || this.collection !== collection) return;
            if (!navigator.onLine) throw new Error('Cần kết nối để nhập dữ liệu.');
            const combined = new Map(this.records);
            for (const { id, record } of entries) if (!combined.has(id)) combined.set(id, record);
            for (const [id, goal] of combined) {
                if (goal.type === 'goal' && model.createsCycle(combined, id, goal.parentId, goal.supportIds)) {
                    throw new Error('Dữ liệu nhập tạo vòng lặp mục tiêu.');
                }
            }
            let added = 0;
            for (let index = 0; index < entries.length; index += 100) {
                if (this.collection !== collection) return;
                const chunk = entries.slice(index, index + 100);
                added += await this.session.db.runTransaction(async transaction => {
                    if (this.collection !== collection) throw new Error('Tài khoản đã thay đổi.');
                    const refs = chunk.map(({ id }) => collection.doc(id));
                    const docs = await Promise.all(refs.map(ref => transaction.get(ref)));
                    if (this.collection !== collection) throw new Error('Tài khoản đã thay đổi.');
                    let count = 0;
                    for (const [offset, doc] of docs.entries()) {
                        if (doc.exists) continue;
                        transaction.set(refs[offset], chunk[offset].record);
                        count += 1;
                    }
                    return count;
                });
            }
            if (this.collection === collection) this.feedback('Đã thêm ' + added + ' bản ghi.');
        }

        async erase() {
            if (!navigator.onLine) { this.feedback('Cần kết nối để xóa dữ liệu.'); return; }
            if (!root.confirm('Xóa toàn bộ dữ liệu LifeOS của tài khoản này? Hãy sao lưu JSON trước.')) return;
            const collection = this.collection;
            try {
                await collection.get({ source: 'server' }).then(async snapshot => {
                    for (let offset = 0; offset < snapshot.docs.length; offset += 400) {
                        if (this.collection !== collection) return;
                        const batch = this.session.db.batch();
                        for (const doc of snapshot.docs.slice(offset, offset + 400)) batch.delete(doc.ref);
                        await batch.commit();
                    }
                });
                if (this.collection === collection) this.feedback('Đã xóa dữ liệu LifeOS.');
            } catch {
                if (this.collection === collection) this.feedback('Không xóa xong dữ liệu LifeOS.');
            }
        }

        coachPanel() {
            const panel = details('AI Coach');
            const textarea = field('prompt', 'Nội dung gửi · nhập hoặc dán phần bạn muốn chia sẻ', this.coachDraft, textArea);
            const content = this.form([textarea], async ({ prompt }) => {
                if (!prompt.trim()) throw new Error('Nhập nội dung để gửi.');
                if (!root.confirm('Gửi nội dung đang hiển thị cho nhà cung cấp AI đã chọn?')) return;
                const collection = this.collection;
                const user = this.auth.currentUser;
                if (!user || user.uid !== this.user.uid) return;
                const token = await user.getIdToken();
                if (this.collection !== collection) return;
                const projectId = this.db.app.options.projectId;
                const url = 'https://asia-southeast1-' + projectId + '.cloudfunctions.net/lifeosCoach';
                this.coachDraft = prompt;
                this.coachReply = null;
                let result;
                try {
                    const response = await fetch(url, { method: 'POST',
                        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
                        body: JSON.stringify({ data: { prompt, provider: this.settings.provider || 'gemini' } }),
                        signal: AbortSignal.timeout(30000) });
                    if (!response.ok) throw new Error();
                    result = (await response.json()).result;
                    if (!result?.text) throw new Error();
                } catch {
                    throw new Error('Coach chưa sẵn sàng hoặc không phản hồi. Các tính năng LifeOS vẫn dùng được.');
                }
                if (this.collection !== collection) return;
                this.coachReply = result;
                this.render();
            }, 'Duyệt và gửi');
            content.append(button('Chèn tóm tắt tuần để xem trước', () => {
                const [start, end] = model.period(this.selectedDay, 'week', this.settings.weekStart);
                const report = model.report(this.taskRecords, start, end, this.today);
                textarea.querySelector('textarea').value = [
                    'Giúp tôi chọn một ưu tiên cho tuần tới.',
                    'Nhiệm vụ hoàn thành: ' + report.tasks.filter(task => task.status === 'completed').length + '/' + report.tasks.length,
                    'Tổng phút học: ' + (report.study ?? 'chưa nhập')
                ].join('\n');
                textarea.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true }));
            }));
            panel.append(content);
            if (this.coachReply) {
                panel.open = true;
                panel.append(element('p', this.coachReply.text, 'lifeos-prewrap'));
                if (this.coachReply.goal) panel.append(button('Duyệt tạo mục tiêu · ' + this.coachReply.goal, () => {
                    const [start, due] = model.period(this.today, 'week', this.settings.weekStart);
                    const title = this.coachReply.goal;
                    this.coachReply = null;
                    this.write(newId('goal'), { type: 'goal', title, period: 'week', start, due, parentId: '',
                        category: '', criteria: '', status: 'active', progressMode: 'auto', progress: null });
                }));
            }
            return panel;
        }
    }

    root.LifeOS = { mount: options => new LifeOS(options) };
})(window, window.LifeOSModel);
