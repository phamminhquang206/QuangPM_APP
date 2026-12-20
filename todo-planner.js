// Responsive views of the same TodoList. Calendar arithmetic uses local date
// strings and integer day numbers so DST changes never shift a bar by a day.
(() => {
    'use strict';
    const $ = id => document.getElementById(id);
    const day = value => Date.parse(value.slice(0, 10)) / 86400000;
    const iso = n => new Date(n * 86400000).toISOString().slice(0, 10);
    const today = () => {
        const d = new Date();
        return day(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString());
    };
    const short = s => s.slice(8, 10) + '/' + s.slice(5, 7);
    const states = [
        { id: 'todo', name: 'Chưa bắt đầu', color: 0 },
        { id: 'doing', name: 'Đang làm', color: 1 },
        { id: 'done', name: 'Hoàn thành', color: 2 }
    ];
    const inbox = { id: '', name: 'Chưa phân loại', color: 5 };
    const status = t => t.completed ? states[2] : t.inProgress ? states[1] : states[0];
    const subs = t => t.subtasks || [];
    const done = t => subs(t).filter(s => s.completed).length;
    const fraction = t => t.completed ? 1 : done(t) / (subs(t).length || 1);
    const late = t => !t.completed && t.endDate &&
        (t.endDate.length > 10 ? Date.parse(t.endDate) < Date.now() : day(t.endDate) < today());
    const onDay = t => !t.completed && t.endDate && day(t.endDate) === today();
    // These rows exist only in the view. Never put a Freedom quest in app.tasks.
    function todayRows(tasks, freedom, date = iso(today()), reminderTime = () => null) {
        const rows = tasks.filter(t => {
            const start = t.startDate?.slice(0, 10);
            const end = t.endDate?.slice(0, 10);
            if (end && end < date) return !t.completed;
            if (end === date || start === date || (start && start < date && (end || !t.completed))) return true;
            const reminder = reminderTime(t);
            if (!Number.isFinite(reminder)) return false;
            const local = new Date(reminder);
            return new Date(reminder - local.getTimezoneOffset() * 60000).toISOString().slice(0, 10) === date;
        }).sort((a,b) => (a.endDate || '9999').localeCompare(b.endDate || '9999'));
        if (freedom) {
            for (const quest of freedom.tasks) {
                rows.push({ quest, text: quest.title, completed: quest.done, endDate: date });
            }
        }
        return rows;
    }
    const icons = {
        board: 'M3 4h18v16H3zM9 4v16M15 4v16',
        timeline: 'M3 3v18h18M7 6h8m-5 5h11M7 16h6',
        list: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
        date: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
        child: 'm3 6 2 2 3-4m-5 9 2 2 3-4m3-5h10m-10 7h10M4 20h17',
        down: 'm6 9 6 6 6-6', edit: 'm15 5 4 4M4 16 17 3a2.8 2.8 0 0 1 4 4L8 20l-5 1z',
        bell: 'M5 11a7 7 0 1 1 14 0l2 6H3zM10 20h4'
    };
    function icon(name) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(svg.namespaceURI, 'path');
        path.setAttribute('d', icons[name]);
        svg.append(path);
        return svg;
    }
    function el(tag, cls, ...children) {
        const node = document.createElement(tag);
        node.className = cls;
        node.append(...children);
        return node;
    }
    const box = (cls, ...children) => el('div', cls, ...children);
    function btn(cls, label, action, ...children) {
        const b = el('button', cls, ...(children.length ? children : [label]));
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        b.onclick = action;
        return b;
    }
    function select(node, options, value) {
        node.replaceChildren(...options.map(o => new Option(o.name, o.id)));
        node.value = value;
        return node;
    }
    function colored(node, topic) {
        node.dataset.tint = topic.color;
        return node;
    }
    const tag = info => colored(el('span', 'tp-tag', info.name), info);
    function check(item, click) {
        const b = btn('tp-check', (item.completed ? 'Mở lại ' : 'Hoàn thành ') + item.text, click, item.completed ? '✓' : '');
        b.setAttribute('aria-pressed', String(item.completed));
        return b;
    }
    function meter(t) {
        const track = el('progress', 'tp-meter');
        track.max = 1;
        track.value = fraction(t);
        track.setAttribute('aria-label', 'Tiến độ ' + t.text);
        return track;
    }
    function deadline(t) {
        const s = t.endDate || t.startDate;
        const date = !s ? 'Chưa đặt hạn' : (late(t) ? 'Quá hạn · ' : !t.endDate ? 'Từ ' : '') +
            (day(s) === today() ? 'Hôm nay' : short(s)) + (s.length > 10 ? ' ' + s.slice(11, 16) : '');
        const d = el('span', 'tp-date' + (late(t) ? ' late' : onDay(t) ? ' today' : ''), icon('date'), date);
        if (t.reminder?.enabled && !t.completed && !t.reminder.completed) d.append(icon('bell'));
        d.title = [t.startDate, t.endDate].filter(Boolean).join(' → ').replaceAll('T', ' ');
        return d;
    }

    class TodoPlanner {
        constructor(app, makeId) {
            this.app = app;
            this.makeId = makeId;
            this.root = $('todo-section');
            this.list = $('todo-list');
            this.wide = matchMedia('(min-width: 768px) and (orientation: landscape), (min-width: 1100px)');
            this.wide.addEventListener('change', () => this.render());
            $('tab-todo').addEventListener('click', () => this.refreshToday());
            this.refreshToday = () => {
                if (this.view === 'today' && this.ready) this.render();
            };
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) this.refreshToday();
            });
            // Recheck deadlines on minute boundaries, including after standby.
            const schedule = () => setTimeout(() => {
                if (!document.hidden && this.root.classList.contains('active')) this.refreshToday();
                schedule();
            }, 60000 - Date.now() % 60000);
            schedule();
            this.view = 'board';
            try {
                const pref = localStorage.getItem('flowhub_todo_view');
                if (['board','timeline','list','today'].includes(pref)) this.view = pref;
            } catch { /* Storage is optional. */ }
            this.span = 14;
            this.origin = today() - (today() + 3) % 7;
            $('btn-add-todo').onclick = () => app.openDateModal();
            $('tp-search').oninput = $('tp-filter').onchange = $('tp-group').onchange = () => this.render();
            $('tp-delete').onclick = () => {
                const id = app.editingDateTaskId;
                app.closeDateModal();
                app.deleteTask(id);
            };
            this.reset();
        }
        resetFilters() {
            $('tp-filter').value = 'all';
            $('tp-search').value = '';
        }
        reset() {
            this.resetFilters();
            this.ready = false;
            this.failed = false;
            this.drag = null;
            this.draft = null;
            this.expanded = new Set();
            this.openCards = new Set();
            this.finished = new Set();
            this.topics = [];
            this.pending = new Map();
            this.savingToday = new Set();
            this.todayError = '';
            $('tp-topic-dialog').close();
            $('btn-add-todo').disabled = true;
        }
        normalizeTopics(topics) {
            return Array.isArray(topics) ? topics :
                ['Công việc','Tài chính','Học tập','Cá nhân'].map((name, color) => ({ id: 'topic-' + color, name, color }));
        }
        load(topics) {
            this.topics = this.normalizeTopics(topics);
            this.ready = true;
            $('btn-add-todo').disabled = false;
        }
        topic(t) { return this.topics.find(c => c.id === t.topicId) || inbox; }
        save() {
            this.app._saveTasks();
            this.render();
        }
        render() {
            const wide = this.wide.matches;
            const view = wide || this.view === 'today' ? this.view : 'list';
            this.root.dataset.mode = view;
            this.root.classList.toggle('tp-small', !wide);
            const freedom = view === 'today' && this.ready ? this.getFreedom?.() : null;
            const activities = window.__activities;
            let tasks = view === 'today' ? todayRows(this.app.tasks, freedom, iso(today()), t => this.app._getTaskTargetMs(t)) : this.app.tasks;
            if (activities) {
                activities.pick.hidden = view !== 'list';
                activities.destination.hidden = view !== 'list' || activities.destination.options.length<=1;
                if (view === 'list') {
                    const {pick,destination,store} = activities;
                    tasks = ['all','task'].includes(pick.value) ? tasks.filter(t=>!destination.value ||
                        store.link('task_'+t.id)?.target===destination.value) : [];
                }
                if (this.ready && (view === 'today' || view === 'list')) {
                    const extra = activities.rows(view,freedom);
                    const represented = new Set(extra.map(t=>t.linkedQuest).filter(Boolean));
                    tasks = tasks.filter(t=>!represented.has(t.quest)).concat(extra);
                }
            }
            const total = tasks.length;
            const completed = tasks.filter(t => t.completed).length;
            $('tp-summary').textContent = completed + '/' + total + ' hoàn thành';
            $('tp-progress').value = completed / (total || 1);
            const views = wide ? ['board','timeline','list','today'] : ['list','today'];
            $('tp-views').replaceChildren(...views.map(key => {
                const label = { board:'Bảng thẻ', timeline:'Dòng thời gian', list:'Danh sách', today:'Hôm nay' }[key];
                const button = btn('tp-view', label, () => {
                    if (view !== key && (view === 'today' || key === 'today')) this.resetFilters();
                    this.view = key;
                    try { localStorage.setItem('flowhub_todo_view', key); } catch { /* Optional. */ }
                    this.render();
                }, icon(key === 'today' ? 'date' : key), label);
                button.dataset.view = key;
                button.setAttribute('aria-pressed', String(view === key));
                return button;
            }));
            $('tp-group-label').hidden = view !== 'board';
            $('tp-period').hidden = view !== 'timeline';
            const filter = $('tp-filter').value;
            $('tp-mobile-filters').replaceChildren(...['all','open','done'].map((key, i) => {
                const b = btn('', ['Tất cả','Chưa xong','Hoàn thành'][i] + ' ' + [total,total-completed,completed][i], () => {
                    $('tp-filter').value = key;
                    this.render();
                });
                b.setAttribute('aria-pressed', String(filter === key));
                return b;
            }));
            const q = $('tp-search').value.trim().toLocaleLowerCase();
            const filtered = tasks.filter(t => {
                if (q && ![t.text, ...subs(t).map(s => s.text)].some(s => s.toLocaleLowerCase().includes(q))) return false;
                if (filter === 'open') return !t.completed;
                if (filter === 'today') return onDay(t);
                if (filter === 'late') return late(t);
                return filter === 'all' || status(t).id === filter;
            });
            const left = this.list.scrollLeft;
            this.list.replaceChildren();
            if (!this.ready) {
                this.list.append(this.failed ? btn('tp-link','Không tải được công việc. Thử lại', () => this.app._loadTasks()) :
                    box('tp-empty', 'Đang tải công việc…'));
                return;
            }
            if (view === 'board') this.board(filtered);
            if (view === 'today') this.agenda(filtered, freedom);
            if (view === 'timeline') this.timeline(filtered);
            if (view === 'list' && filtered.length) {
                const personal=filtered.filter(t=>!t.activity);
                if(personal.length) this.rows(personal, wide);
                const recurring=filtered.filter(t=>t.activity);
                if(recurring.length) this.list.append(box('tp-day-group',...recurring.map(t=>activities.activityRow(t))));
            }
            if (!filtered.length && view !== 'board') this.list.append(box('tp-empty', total ? 'Không có công việc phù hợp' :
                view === 'today' ? 'Hôm nay chưa có việc đến hạn.' : 'Chưa có công việc. Chọn ＋ Thêm để bắt đầu.'));
            this.list.scrollLeft = left;
        }
        agenda(tasks, freedom) {
            const groups = new Map(['Quá hạn','Trong ngày','Thói quen & việc lặp','Freedom','Đã hoàn thành'].map(title=>[title,[]]));
            for (const t of tasks) {
                const group = t.completed ? 'Đã hoàn thành' : t.activity ? 'Thói quen & việc lặp' : t.quest ? 'Freedom' : late(t) ? 'Quá hạn' : 'Trong ngày';
                groups.get(group).push(t);
            }
            const agenda = box('tp-agenda');
            if (this.todayError) {
                const error = box('tp-danger', this.todayError);
                error.setAttribute('role','alert');
                agenda.append(error);
            }
            for (const [title, items] of groups) {
                if (!items.length) continue;
                const section = el('section','tp-day-group',el('h3','',title,el('span','',String(items.length))));
                for (const t of items) {
                    if (t.activity) {
                        section.append(window.__activities.activityRow(t));
                        continue;
                    }
                    const quest = t.quest;
                    const key = quest ? 'quest:' + freedom.day + ':' + quest.index : 'personal';
                    const pending = this.savingToday;
                    const tick = check(t, async () => {
                        if (pending !== this.savingToday || pending.has(key)) return;
                        pending.add(key);
                        tick.disabled = true;
                        this.todayError = '';
                        if (!quest) this.list.querySelectorAll('.tp-day-row:not([data-quest]) .tp-check')
                            .forEach(button => { button.disabled = true; });
                        try {
                            const saved = quest ? await freedom.setDone(quest.index, !t.completed) :
                                await this.app.setTodayStatus(t);
                            if (!saved) throw new Error('Not saved');
                        } catch {
                            if (pending === this.savingToday) this.todayError = 'Chưa lưu được thay đổi. Kiểm tra kết nối và thử lại.';
                        } finally {
                            pending.delete(key);
                            if (pending === this.savingToday) this.refreshToday();
                        }
                    });
                    tick.disabled = pending.has(key) || !!(quest && freedom.readOnly);
                    if (quest && freedom.readOnly) tick.title = 'Mở Freedom để cập nhật';
                    const name = btn('tp-name', t.text, quest ? freedom.open : () => this.app.openDateModal(t.id));
                    const meta = quest ? box('tp-meta',tag({name:'Freedom',color:2}),el('span','tp-date','+' + quest.xp + ' XP')) :
                        box('tp-meta',tag(this.topic(t)),deadline(t));
                    const row = box('tp-day-row' + (t.completed ? ' is-done' : ''),tick,name,meta);
                    if (quest) row.dataset.quest = quest.index;
                    section.append(row);
                }
                agenda.append(section);
            }
            this.list.append(agenda);
        }
        board(tasks) {
            const byTopic = $('tp-group').value === 'topic';
            const groups = byTopic ? [...this.topics] : states;
            if (byTopic && this.app.tasks.some(t => this.topic(t) === inbox)) groups.unshift(inbox);
            const board = box('tp-board');
            for (const g of groups) {
                const lane = colored(box('tp-lane'), g);
                const items = tasks.filter(t => (byTopic ? this.topic(t) : status(t)) === g);
                const fold = byTopic && $('tp-filter').value !== 'done' && !$('tp-search').value;
                const active = items.filter(t => !fold || !t.completed);
                const finished = items.filter(t => fold && t.completed);
                const head = box('tp-lane-head', el('strong','',g.name), el('span','tp-count',String(active.length)));
                if (byTopic && g !== inbox) head.append(btn('tp-more', 'Sửa hoặc sắp xếp chủ đề', () => this.editTopic(g), '•••'));
                const defaults = byTopic ? { topicId: g.id } : { inProgress: g.id === 'doing', completed: g.id === 'done' };
                lane.append(head, btn('tp-new','＋ Thêm việc', () => this.app.openDateModal(null, defaults)));
                const add = t => {
                    const card = box('tp-card' + (t.completed ? ' is-done' : ''));
                    card.draggable = true;
                    card.ondragstart = e => {
                        this.drag = t;
                        e.dataTransfer.setData('text/plain', t.id);
                    };
                    card.ondragend = () => {
                        this.drag = null;
                        board.querySelectorAll('.over').forEach(node => node.classList.remove('over'));
                    };
                    const open = () => this.app.openDateModal(t.id);
                    card.append(box('tp-between', tag(byTopic ? status(t) : this.topic(t)),btn('tp-more','Chi tiết công việc',open,'•••')),
                        box('tp-card-name',check(t, () => this.app.toggleTask(t.id)),btn('tp-name',t.text,open)));
                    const foot = box('tp-between', deadline(t));
                    card.append(foot);
                    if (subs(t).length) {
                        foot.before(meter(t));
                        const ratio = done(t) + '/' + subs(t).length;
                        const children = box('tp-card-subs');
                        const toggle = btn('tp-ratio','Việc con ' + ratio + ' · ' + t.text, () => {
                            if (children.hidden) this.openCards.add(t.id);
                            else this.openCards.delete(t.id);
                            showChildren();
                        },icon('child'),ratio,icon('down'));
                        const showChildren = () => {
                            children.hidden = !this.openCards.has(t.id);
                            toggle.setAttribute('aria-expanded',String(!children.hidden));
                            if (children.hidden || children.childElementCount) return;
                            for (const s of subs(t)) {
                                const tick = check(s, () => { s.completed = !s.completed; this.save(); });
                                children.append(box('tp-sub' + (s.completed ? ' is-done' : ''),tick,el('span','tp-subtext',s.text)));
                            }
                        };
                        showChildren();
                        foot.append(toggle);
                        card.append(children);
                    }
                    card.onclick = e => { if (!e.target.closest('button,.tp-card-subs')) open(); };
                    lane.append(card);
                };
                active.forEach(add);
                if (finished.length) {
                    const shown = this.finished.has(g.id);
                    lane.append(btn('tp-fold', (shown ? '⌄ ' : '› ') + 'Đã xong · ' + finished.length, () => {
                        if (shown) this.finished.delete(g.id); else this.finished.add(g.id);
                        this.render();
                    }));
                    if (shown) finished.forEach(add);
                }
                lane.ondragover = e => { if (this.drag) { e.preventDefault(); lane.classList.add('over'); } };
                lane.ondragleave = e => { if (!lane.contains(e.relatedTarget)) lane.classList.remove('over'); };
                lane.ondrop = e => {
                    e.preventDefault();
                    if (!this.drag) return;
                    if (byTopic) this.drag.topicId = g.id;
                    else this.app.setStatus(this.drag, g.id);
                    this.drag = null;
                    this.save();
                    this.app._scheduleNextTimer();
                };
                board.append(lane);
            }
            this.list.append(board);
            if (byTopic) this.list.append(btn('tp-link','＋ Thêm chủ đề', () => this.editTopic()));
        }
        editTopic(topic) {
            const dialog = $('tp-topic-dialog');
            const input = el('input','');
            input.placeholder = 'Tên chủ đề';
            input.maxLength = 40;
            input.value = topic?.name || '';
            input.required = true;
            const color = select(el('select',''), ['Tím','Xanh dương','Xanh lá','Cam','Hồng','Xám'].map((name,id) => ({name,id})), topic?.color ?? 0);
            const order = select(el('select',''), Array.from({ length: this.topics.length + (topic ? 0 : 1) }, (_,id) => ({id,name:'Vị trí ' + (id+1)})), topic ? this.topics.indexOf(topic) : this.topics.length);
            const form = el('form','',el('h3','',topic ? 'Sửa chủ đề' : 'Thêm chủ đề'),el('label','','Tên chủ đề',input),
                el('label','','Màu',color),el('label','','Thứ tự cột',order));
            const actions = box('tp-between',btn('tp-link','Hủy', () => dialog.close()),el('button','add-btn','Lưu'));
            form.append(actions);
            form.onsubmit = e => {
                e.preventDefault();
                if (!input.value.trim()) return input.focus();
                this.topics = this.topics.filter(t => t !== topic);
                this.topics.splice(+order.value, 0, { id: topic?.id || this.makeId(), name: input.value.trim(), color: +color.value });
                dialog.close();
                this.save();
            };
            dialog.replaceChildren(form);
            dialog.showModal();
        }
        rows(tasks, wide) {
            const tree = box('tp-tree');
            if (wide) {
                const all = tasks.filter(t => subs(t).length);
                const open = all.length && all.every(t => this.expanded.has(t.id));
                const expand = btn('tp-arrow', open ? 'Thu gọn tất cả' : 'Mở rộng tất cả', () => {
                    if (open) this.expanded.clear();
                    else all.forEach(t => this.expanded.add(t.id));
                    this.render();
                }, open ? '−' : '+');
                tree.append(box('tp-row tp-head',expand,...['Công việc','Việc con','Chủ đề','Trạng thái','Thời hạn'].map(s => el('span','',s))));
            }
            tasks.forEach(t => {
                const open = this.expanded.has(t.id);
                const toggle = () => {
                    if (open) this.expanded.delete(t.id); else this.expanded.add(t.id);
                    this.render();
                };
                const edit = () => this.app.openDateModal(t.id);
                const item = box('tp-item' + (open ? ' expanded' : '') + (t.completed ? ' is-done' : ''));
                const arrow = btn('tp-arrow','Việc con',toggle,icon('down'));
                arrow.setAttribute('aria-expanded',String(open));
                const name = btn('tp-name',t.text,edit);
                const tick = check(t,() => this.app.toggleTask(t.id));
                const ratio = done(t) + '/' + subs(t).length;
                if (wide) {
                    const progress = btn('tp-ratio','Việc con ' + ratio,toggle,...(subs(t).length ? [meter(t),ratio] : ['＋']));
                    item.append(box('tp-row', arrow, box('tp-card-name',tick,name),progress,tag(this.topic(t)),
                        colored(el('span','tp-state',status(t).name),status(t)),deadline(t)));
                } else {
                    const meta = box('tp-meta',tag(this.topic(t)),deadline(t));
                    if (subs(t).length) meta.append(el('span','tp-ratio',icon('child'),ratio));
                    name.replaceChildren(el('span','',t.text),meta);
                    const row = box('tp-row',tick,name,arrow);
                    const tools = box('tp-actions',btn('tp-link','Chỉnh sửa',edit),btn('tp-danger','Xóa',() => this.app.deleteTask(t.id)));
                    tools.hidden = true;
                    item.append(row,tools);
                    this.gestures(row,tools,t);
                }
                if (open) item.append(this.checklist(t,false));
                tree.append(item);
            });
            this.list.append(tree);
        }
        gestures(row, tools, task) {
            let start, timer, held;
            row.addEventListener('touchstart', e => {
                if (e.touches.length !== 1) return;
                start = e.touches[0];
                held = false;
                timer = setTimeout(() => {
                    held = true;
                    tools.hidden = false;
                    if (tools.children.length === 2) {
                        for (const step of [-1,1]) {
                            tools.prepend(btn('tp-link', step < 0 ? 'Lên' : 'Xuống', () => {
                                const items = this.app.tasks;
                                const i = items.indexOf(task);
                                if (!items[i+step]) return;
                                items.splice(i,1);
                                items.splice(i+step,0,task);
                                this.save();
                            }));
                        }
                    }
                }, 550);
            }, { passive:true });
            row.addEventListener('touchmove', e => {
                if (!start) return;
                const dx = e.touches[0].clientX - start.clientX;
                const dy = e.touches[0].clientY - start.clientY;
                if (Math.abs(dx)+Math.abs(dy)>10) clearTimeout(timer);
                if (Math.abs(dx)>52 && Math.abs(dy)<24) {
                    tools.hidden = dx > 0;
                    start = null;
                }
            }, {passive:true});
            row.ontouchcancel = () => { clearTimeout(timer); start = null; };
            row.ontouchend = e => {
                clearTimeout(timer);
                if (held && e.cancelable) e.preventDefault();
                start = null;
            };
        }
        checklist(t, draft) {
            const list = box('tp-children');
            const items = t.subtasks ||= [];
            const refresh = () => {
                if (draft) $('tp-detail-subs').replaceChildren(this.checklist(t,true));
                else this.save();
            };
            if (draft) list.append(box('tp-between',el('strong','','Việc con'),done(t)+'/'+items.length),meter(t));
            items.forEach((s,i) => {
                const tick = check(s, () => { s.completed = !s.completed; refresh(); });
                const line = box('tp-sub' + (s.completed ? ' is-done' : ''),tick);
                const text = el('input','tp-subtext');
                text.dataset.editKey = JSON.stringify([t.id,s.id]);
                text.value = s.text;
                text.setAttribute('aria-label','Tên việc con');
                text.onchange = () => {
                    s.text = text.value.trim() || s.text;
                    text.value = s.text;
                    if (!draft) this.app._saveTasks();
                };
                text.onkeydown = e => {
                    if (e.key === 'Enter' && !e.isComposing) text.blur();
                    if (e.key === 'Escape') { text.value = s.text; text.blur(); }
                };
                line.append(text,btn('tp-remove','Xóa việc con', () => {
                    if (!draft && !confirm('Xóa việc con này?')) return;
                    items.splice(i,1);
                    refresh();
                },'×'));
                list.append(line);
            });
            const input = el('input','tp-new-sub');
            input.dataset.editKey = JSON.stringify([t.id]);
            input.placeholder = 'Thêm việc con';
            input.setAttribute('aria-label',input.placeholder);
            input.value = draft ? this.unsavedSub : this.pending.get(t.id) || '';
            input.oninput = () => {
                if (draft) this.unsavedSub = input.value;
                else this.pending.set(t.id,input.value);
            };
            const add = () => {
                if (!input.value.trim()) return input.focus();
                items.push({ id:this.makeId(), text:input.value.trim(), completed:false });
                if (draft) this.unsavedSub = '';
                else this.pending.delete(t.id);
                refresh();
                (draft ? $('tp-detail-subs') : this.list).querySelectorAll('.tp-new-sub').forEach(field => {
                    if (field.dataset.owner === t.id) field.focus({preventScroll:true});
                });
            };
            input.dataset.owner = t.id;
            input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } };
            list.append(box('tp-sub',btn('tp-link','Thêm việc con',add,'＋'),input));
            return list;
        }
        dateInput(value, end) {
            if (!value) return '';
            return value.length === 10 ? value + (end ? 'T23:59' : 'T00:00') : value;
        }
        prepareEditor(t, creating) {
            this.draft = { ...t, subtasks: subs(t).map(s => ({...s})) };
            this.unsavedSub = this.pending.get(t.id) || '';
            $('todo-date-modal-title').textContent = creating ? 'Thêm công việc' : 'Chi tiết công việc';
            $('tp-delete').hidden = creating;
            select($('tp-task-topic'),[inbox,...this.topics],this.topic(t).id);
            select($('tp-task-status'),states,status(t).id);
            $('tp-detail-subs').replaceChildren(this.checklist(this.draft,true));
            this.app.dateModalOverlay.querySelector('.modal-body').scrollTop = 0;
            this.app.modalTaskTitleInput.required = true;
            for (const field of [this.app.modalTaskTitleInput,this.app.modalEndDate]) {
                field.setCustomValidity('');
                field.oninput = () => field.setCustomValidity('');
            }
        }
        validateEditor() {
            const a = this.app;
            a.modalTaskTitleInput.setCustomValidity(a.modalTaskTitleInput.value.trim() ? '' : 'Hãy nhập tên công việc.');
            const start = a.modalStartDate.value, end = a.modalEndDate.value;
            a.modalEndDate.setCustomValidity(start && end && start > end ? 'Ngày kết thúc phải sau ngày bắt đầu.' :
                !start && !end && a.modalReminderEnable.checked ? 'Chọn ngày để bật nhắc nhở.' : '');
            return a.modalTaskTitleInput.reportValidity() && a.modalStartDate.reportValidity() && a.modalEndDate.reportValidity();
        }
        applyEditor(t) {
            t.text = this.app.modalTaskTitleInput.value.trim();
            t.topicId = $('tp-task-topic').value;
            t.subtasks = this.draft.subtasks;
            if (this.unsavedSub.trim()) t.subtasks.push({id:this.makeId(), text:this.unsavedSub.trim(), completed:false});
            this.pending.delete(t.id);
            this.app.setStatus(t,$('tp-task-status').value);
        }
        timeline(tasks) {
            const monthStart = (n, shift = 0) => {
                const d = new Date(n * 86400000);
                return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1) / 86400000;
            };
            if (this.monthly) {
                this.origin = monthStart(this.origin);
                this.span = monthStart(this.origin, 1) - this.origin;
            }
            const start = this.origin, stop = start + this.span - 1;
            const jump = delta => {
                this.origin = this.monthly ? (delta ? monthStart(start, delta) : today()) :
                    (delta ? start + delta * this.span : today() - (today()+3)%7);
                this.render();
                this.list.scrollLeft = 0;
            };
            const zoom = select(el('select',''), [{id:7,name:'Tuần'},{id:14,name:'14 ngày'},{id:'month',name:'Tháng'}],
                this.monthly ? 'month' : this.span);
            zoom.setAttribute('aria-label','Khoảng thời gian');
            zoom.onchange = () => {
                this.monthly = zoom.value === 'month';
                if (!this.monthly) this.span = +zoom.value;
                this.origin = this.monthly ? today() : today() - (today()+3)%7;
                this.render();
                this.list.scrollLeft = 0;
            };
            $('tp-period').replaceChildren(btn('','Kỳ trước',() => jump(-1),'‹'),
                btn('','Hôm nay',() => jump(0),short(iso(start))+' – '+short(iso(stop))+'/'+iso(stop).slice(0,4)),
                btn('','Kỳ sau',() => jump(1),'›'),zoom);
            const grid = box('tp-chart');
            grid.style.setProperty('--days', this.span);
            const times = box('tp-dates');
            const days = ['T2','T3','T4','T5','T6','T7','CN'];
            for (let i=start;i<=stop;i++) {
                const weekday = (i+3)%7;
                times.append(box(i===today()?'now':weekday>4?'weekend':'',days[weekday],el('b','',iso(i).slice(-2))));
            }
            grid.append(box('tp-time tp-head',box('tp-fixed','Công việc'),times));
            const other = box('tp-other',el('strong','','Chưa có lịch hoặc ngoài kỳ'));
            const tracks = times.cloneNode(true);
            for (const cell of tracks.children) cell.replaceChildren();
            for (const t of tasks) {
                const a = day(t.startDate || t.endDate || ''), b = day(t.endDate || t.startDate || '');
                const open = () => this.app.openDateModal(t.id);
                const name = box('tp-fixed',check(t,() => this.app.toggleTask(t.id)),btn('tp-name',t.text,open));
                if (!Number.isFinite(a+b) || a>stop || b<start || b<a) {
                    const item = box('tp-between',name,deadline(t));
                    if (Number.isFinite(a)) item.append(btn('tp-link','Đến ngày',() => {
                        this.origin = a;
                        this.render();
                        this.list.scrollLeft = 0;
                    }));
                    other.append(item);
                    continue;
                }
                const track = tracks.cloneNode(true);
                const bar = colored(btn('tp-bar',t.text+' · '+short(iso(a))+' – '+short(iso(b)),open,el('i','')),this.topic(t));
                bar.style.left = (Math.max(a,start)-start)*100/this.span+'%';
                bar.style.width = (Math.min(b,stop)-Math.max(a,start)+1)*100/this.span+'%';
                bar.firstChild.style.width = fraction(t)*100+'%';
                this.dragBar(bar,track,t);
                track.append(bar);
                if (subs(t).length) name.prepend(btn('tp-arrow','Xem việc con',() => {
                    if (this.expanded.has(t.id)) this.expanded.delete(t.id); else this.expanded.add(t.id);
                    this.render();
                },this.expanded.has(t.id)?'−':'+'));
                grid.append(box('tp-time'+(t.completed?' is-done':''),name,track));
                if (this.expanded.has(t.id)) for (const s of subs(t)) {
                    grid.append(box('tp-time tp-mini'+(s.completed?' is-done':''),box('tp-fixed',
                        check(s,() => {s.completed=!s.completed;this.save();}),btn('tp-name',s.text,open)),tracks.cloneNode(true)));
                }
            }
            this.list.append(grid);
            if (other.children.length>1) this.list.append(other);
        }
        dragBar(bar, track, t) {
            bar.onpointerdown = e => {
                if (e.button !== 0) return;
                const step = track.clientWidth / this.span;
                let delta = 0;
                bar.setPointerCapture(e.pointerId);
                bar.onpointermove = move => {
                    delta = Math.round((move.clientX - e.clientX) / step);
                    bar.style.transform = 'translateX(' + step*delta + 'px)';
                };
                bar.onpointerup = bar.onpointercancel = event => {
                    bar.onpointermove = bar.onpointerup = bar.onpointercancel = null;
                    bar.style.transform = '';
                    if (!delta || event.type === 'pointercancel') return;
                    // Preview the shifted dates in the editor before committing reminders.
                    const click = bar.onclick;
                    bar.onclick = null;
                    setTimeout(() => { bar.onclick = click; }, 350);
                    this.app.openDateModal(t.id);
                    for (const field of [this.app.modalStartDate,this.app.modalEndDate]) {
                        if (field.value) field.value = iso(day(field.value)+delta)+field.value.slice(10);
                    }
                };
            };
        }
    }
    // Three-way merge by ID. Keep untouched server records (including fields
    // unknown to this client) and fail closed on conflicting edits.
    function same(a,b) {
        if (a===b) return true;
        if (!a || !b || typeof a!=='object' || typeof b!=='object') return false;
        if (typeof a.isEqual==='function') return a.isEqual(b);
        return Array.isArray(a)===Array.isArray(b) && Object.keys(a).length===Object.keys(b).length &&
            Object.keys(a).every(k=>Object.hasOwn(b,k) && same(a[k],b[k]));
    }
    function mergeRows(before,after,server,prepend=true) {
        const conflict=()=>{ throw Error('Công việc đã thay đổi trên thiết bị khác.'); };
        if(same(before,after)) return server;
        if(same(after,server)) return server;
        const index=rows=>{
            const map=new Map();
            for(const row of rows) {
                if(row.id==null || map.has(row.id)) conflict();
                map.set(row.id,row);
            }
            return map;
        };
        const old=index(before), next=index(after), fresh=index(server);
        const added=[];
        for(const row of after) {
            const base=old.get(row.id), remote=fresh.get(row.id);
            if(same(row,base) || same(row,remote)) continue;
            if(!base) {
                if(remote) conflict();
                added.push(row);
                continue;
            }
            if(!remote) conflict();
            const merged={...remote};
            for(const field of new Set([...Object.keys(base),...Object.keys(row)])) {
                if(same(base[field],row[field]) || same(row[field],remote[field])) continue;
                if(field==='subtasks' && [base[field],row[field],remote[field]].every(Array.isArray)) {
                    merged[field]=mergeRows(base[field],row[field],remote[field],false);
                    continue;
                }
                if(!same(base[field],remote[field])) conflict();
                if(Object.hasOwn(row,field)) merged[field]=row[field];
                else delete merged[field];
            }
            fresh.set(row.id,merged);
        }
        for(const [id,row] of old) if(!next.has(id) && fresh.has(id)) {
            if(!same(row,fresh.get(id))) conflict();
            fresh.delete(id);
        }
        return prepend?[...added,...fresh.values()]:[...fresh.values(),...added];
    }
    TodoPlanner.mergeRows=mergeRows;
    TodoPlanner.same=same;
    if (typeof module === 'object' && module.exports) module.exports = { todayRows,mergeRows };
    else window.TodoPlanner = TodoPlanner;
})();
