// Run with Node 22+ and a Chromium browser at BROWSER_PATH (or Microsoft Edge).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*>/gi, '');
const methodNames = ['_protectEditorChrome', '_setNoteModalMode', '_renderNoteContent', '_captureNoteDraft', '_saveFromModal'];
const methods = methodNames.map((name) => {
    const start = source.indexOf(`NoteApp.prototype.${name} = function`);
    return source.slice(start, source.indexOf('\n    };', start) + 7);
}).join('\n');
const sanitizerStart = source.indexOf('    function sanitizeNoteHtml(');
const sanitizer = source.slice(sanitizerStart, source.indexOf('\n    }', sanitizerStart) + 6);
const authStart = source.indexOf('        var accountMenu =');
const authMenu = source.slice(authStart, source.indexOf('        // Google login', authStart));
const tabsStart = source.indexOf('    function initTabs()');
const tabs = source.slice(tabsStart, source.indexOf('    // =========================================================', tabsStart));
const freedomSource = fs.readFileSync(path.join(root, 'freedom.js'), 'utf8');
const roomCss = fs.readFileSync(path.join(root, 'focus-room.css'), 'utf8');
const freedomCss = fs.readFileSync(path.join(root, 'freedom.css'), 'utf8');
const assistantSource = fs.readFileSync(path.join(root, 'assistant.js'), 'utf8');
const assistantCss = fs.readFileSync(path.join(root, 'assistant.css'), 'utf8');
const privatePlanPath = path.join(root, 'Project_Freedom_2027_Plan.html');
const planFixture = fs.existsSync(privatePlanPath) ? fs.readFileSync(privatePlanPath, 'utf8') : `
<section id="vision"><table><tr><td>Vision</td><td>Test</td></tr></table></section>
<section id="week"><table>${['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
        .map((day, i) => '<tr><td>' + day + '</td><td>Morning ' + i + '</td><td>Evening ' + i + '</td></tr>').join('')}</table></section>
<script>
const year=[['Test',['Year goal']]];
const months=[['01/2027 · Test','Month goal']];
const week=[['Study',150]];
const daily=[['Sleep',25],['Work',30],['Study',20],['Exercise',15],['Rest',10]];
const schedule=[['07:00–07:15','Wake up']];
</script>`;

(async () => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'flowhub-ui-test-'));
    const browser = spawn(process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-allow-origins=*', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
        { stdio: ['ignore', 'ignore', 'pipe'] });
    let socket;
    try {
        const endpoint = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Browser startup timed out')), 20000);
            let output = '';
            browser.on('error', reject);
            browser.stderr.on('data', (data) => {
                output += data;
                const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
                if (match) { clearTimeout(timeout); resolve(match[1]); }
            });
        });
        socket = new WebSocket(endpoint.replace('localhost', '127.0.0.1'));
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = event => reject(new Error(`Cannot connect to ${endpoint}: ${event.message || event.error || 'WebSocket error'}`)); });
        let nextId = 0;
        const pending = new Map();
        socket.onmessage = ({ data }) => {
            const message = JSON.parse(data);
            if (!pending.has(message.id)) return;
            const { resolve, reject, timer } = pending.get(message.id);
            clearTimeout(timer);
            pending.delete(message.id);
            if (message.error) reject(new Error(JSON.stringify(message.error)));
            else resolve(message.result);
        };
        const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
            const id = ++nextId;
            const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 15000);
            pending.set(id, { resolve, reject, timer });
            socket.send(JSON.stringify({ id, method, params, sessionId }));
        });
        const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        const evaluate = async (expression) => {
            const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
            assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
            return result.result.value;
        };
        await evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close();
            ${fs.readFileSync(path.join(root,'flow-sync.js'),'utf8')}
            window.afterSync = () => new Promise(resolve=>setTimeout(resolve,0));
            window.mockDoc = (value,save) => {
                let handler;
                const snapshot = () => ({exists:true,metadata:{},data:()=>structuredClone(value)});
                return {
                    onSnapshot(_,cb) { handler=cb; cb(snapshot()); return ()=>{ handler=null; }; },
                    remote(patch) { value={...value,...structuredClone(patch)};handler?.(snapshot()); },
                    get:snapshot,
                    set(patch) { save(patch); this.remote(patch); }
                };
            };
            window.mockTx = cb=>cb({ get:ref=>ref.get(),set:(ref,value)=>ref.set(value),delete:ref=>ref.delete() });
            var style = document.createElement('style'); style.textContent = ${JSON.stringify(css + roomCss + assistantCss + '\n* { animation: none !important; transition: none !important; }')}; document.head.appendChild(style);
            document.getElementById('app-container').classList.remove('hidden');
            document.getElementById('app-container').style.display = '';
            document.getElementById('login-page').remove(); document.getElementById('loading-overlay').remove();
            ${source.slice(source.indexOf('var THEME_STORAGE_KEY'), source.indexOf('// ===== UTILITY FUNCTIONS'))}
            initThemeToggle();
            ${authMenu}
            function NoteApp() {};
            function t(key) { return key; }
            function notionHtmlToMarkdown(html) { return html; }
            ${sanitizer}
            ${source.slice(source.indexOf('    function notePlainLines('), source.indexOf('    function containsMarkdownSyntax('))}
            ${methods}
            var app = new NoteApp();
            app.contentEditor = document.getElementById('note-content-editor');
            app.modalContainer = document.querySelector('#note-modal-overlay .notion-modal-container');
            app.titleInput = document.getElementById('note-title-input') || document.createElement('input');
            app.notes = [{id: 'nested', contentHtml: '<div contenteditable="false"><ul><li>Parent<ul><li id="child" contenteditable="false">Child</li></ul></li></ul><div class="notion-todo-row" data-level="1" contenteditable="false"><div class="notion-todo-text" id="todo-child" contenteditable="false">Task</div></div><div class="notion-callout"><div class="callout-header">NOTE</div><div class="callout-content" id="callout-child" contenteditable="false">Details</div></div></div>'}];
            app.editingNoteId = 'nested'; app.pendingImageUploads = 0;
            app._saveNotes = app._renderFolders = app._render = function() {};
            app._renderNoteContent(app.notes[0]); app._setNoteModalMode(true);
            document.getElementById('note-modal-overlay').classList.add('active');`);
        for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
            await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
            for (const theme of ['dark', 'light']) {
                await evaluate(`document.documentElement.dataset.theme = '${theme}';
                    document.getElementById('note-modal-overlay').classList.add('active'); app._setNoteModalMode(true);`);
                for (const id of ['child', 'todo-child', 'callout-child']) {
                    assert.equal(await evaluate(`(function() {
                        var child = document.getElementById('${id}');
                        if (!child.isContentEditable) return false;
                        var range = document.createRange(); range.selectNodeContents(child);
                        var selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
                        document.execCommand('insertText', false, 'Updated ${id}');
                        return child.textContent === 'Updated ${id}';
                    })()`), true, `${id} editable at ${width}px in ${theme}`);
                }
                assert.equal(await evaluate(`document.querySelector('#note-content-editor .callout-header').isContentEditable`), false, 'Callout labels stay protected');
                assert.equal(await evaluate(`app.editorDirty = true; app._saveFromModal(true);
                    app._renderNoteContent(app.notes[0]); app._setNoteModalMode(false);
                    ['child', 'todo-child', 'callout-child'].every(id => !document.getElementById(id).isContentEditable && document.getElementById(id).textContent === 'Updated ' + id)`), true);
                const menuState = await evaluate(`document.getElementById('note-modal-overlay').classList.remove('active');
                    document.getElementById('account-menu-toggle').click();
                    new Promise(resolve => setTimeout(resolve, 400)).then(() => {
                        var popover = document.getElementById('account-popover');
                        var r = popover.getBoundingClientRect();
                        return {hidden: popover.hidden, rect: r.toJSON(), viewport: [innerWidth, innerHeight],
                            targets: [r.top + 8, r.bottom - 8].map(y => {var el = document.elementFromPoint(r.left + r.width / 2, y); return el && [el.tagName, el.id, el.className];}),
                            visible: !popover.hidden && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
                            [r.top + 8, r.bottom - 8].every(y => popover.contains(document.elementFromPoint(r.left + r.width / 2, y)))};
                    })`);
                assert.equal(menuState.visible, true, `Account menu visible at ${width}px in ${theme}: ${JSON.stringify(menuState)}`);
                assert.equal(await evaluate(`(function () {
                    var toggle = document.querySelector('#account-popover #btn-theme-toggle');
                    toggle.click();
                    var switched = document.documentElement.dataset.theme !== '${theme}' &&
                        toggle.getAttribute('aria-checked') === String('${theme}' === 'light');
                    toggle.click();
                    return switched && document.documentElement.dataset.theme === '${theme}';
                })()`), true, 'Setting switches the theme and restores it');
                assert.equal(await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'})); document.getElementById('account-popover').hidden`), true);
                assert.equal(await evaluate(`document.getElementById('account-menu-toggle').click(); document.body.click(); document.getElementById('account-popover').hidden`), true, 'Outside click closes account menu');
            }
        }
        console.log('Browser checks passed: nested note edits/save/reopen and account menu visibility at 1440, 390 and 320px, light and dark.');
        await evaluate(`
            style.textContent += ${JSON.stringify(freedomCss)};
            ${tabs}
            initTabs();
            ${freedomSource}
            ${assistantSource}
            document.querySelectorAll('.modal-overlay').forEach(node => node.classList.remove('active'));
            var handleUser;
            var store = new Map();
            var listeners = new Map();
            var closures = 0;
            function ref(path) {
                var doc = { path, ref:{path}, metadata:{fromCache:false,hasPendingWrites:false},
                    id: path.split('/').at(-1), exists: store.has(path), data: () => store.get(path) };
                return {
                    ...doc,
                    doc: part => ref(path + '/' + part),
                    collection: part => ref(path + '/' + part),
                    where: () => ref(path),
                    get: () => path.includes('/allowed') ? Promise.resolve(path.split('/').length%2===0 ? doc :
                        {metadata:doc.metadata,docs:[...store.keys()].filter(key=>key.startsWith(path+'/')).map(ref)})
                        : Promise.reject({ code: 'permission-denied' }),
                    onSnapshot: (_, handler) => {
                        if (typeof _==='function') handler=_;
                        var refresh = () => handler({ data:()=>store.get(path), metadata: { fromCache: false }, docs: [...store.keys()]
                            .filter(key => key.startsWith(path + '/')).map(ref) });
                        listeners.set(path, refresh);
                        refresh();
                        return () => listeners.delete(path);
                    },
                    set: async fields => {
                        const previous = store.get(path);
                        store.set(path, { ...previous, ...fields,
                            ...(fields.done && typeof fields.done === 'object' ? { done: { ...previous?.done, ...fields.done } } : {}) });
                        listeners.get(path.slice(0, path.lastIndexOf('/')))?.();
                    }
                };
            }
            var db = { collection: ref, runTransaction: callback => callback({
                get: doc => doc.get(), set: (doc, record) => doc.set(record)
            }) };
            var freedom = ProjectFreedom.mount({ onIdTokenChanged: callback => { handleUser = callback; } },
                async () => ({ db, close: async () => { closures++; } }), () => {
                    window.todo?.planner.refreshToday();
                    assistant?.refreshFreedom();
                });
            var assistant = new FlowHubAssistant({
                getTasks: () => [],
                createFreedomCheckIn: (uid, report) => freedom.assistantCheckIn(uid, report),
                getFreedomToday: uid => freedom.assistantToday(uid),
                setFreedomQuest: (uid, day, id, done) => freedom.setAssistantQuest(uid, day, id, done),
                openFreedomToday: uid => freedom.openToday(uid)
            });
            assistant.user = { uid: 'allowed' };
        `);
        assert.equal(await evaluate(`
            document.querySelector('.tab-btn.active[aria-selected="true"][tabindex="0"]')?.id === 'tab-todo' &&
            document.querySelectorAll('.section.active:not([hidden])').length === 1 &&
            document.querySelector('.section.active:not([hidden])').id === 'todo-section' &&
            document.getElementById('pomodoro-section').hidden
        `), true, 'Todo is selected on initial load');
        assert.equal(await evaluate(`handleUser({ uid: 'other', emailVerified: true }).then(() => document.getElementById('tab-freedom').hidden)`), true);
        assert.equal(await evaluate(`(async () => {
            await handleUser({ uid: 'allowed', emailVerified: true });
            document.getElementById('tab-freedom').click();
            var input = document.querySelector('#freedom-section input[type=file]');
            var transfer = new DataTransfer();
            transfer.items.add(new File([${JSON.stringify(planFixture)}], 'Project_Freedom_2027_Plan.html', { type: 'text/html' }));
            input.files = transfer.files;
            input.dispatchEvent(new Event('change'));
            await new Promise(resolve => setTimeout(resolve, 300));
            var plan = JSON.parse(store.get('freedom2027/allowed').planJson);
            return plan.daily.length === 5 && !!document.querySelector('[data-freedom-focus="today"]');
        })()`), true, 'Uploads the original HTML as private Firestore data and opens Today');
        assert.equal(await evaluate(`(() => {
            // Emulate a second device that was waiting at the import screen.
            freedom.plan=null;
            listeners.get('freedom2027/allowed')();
            return freedom.assistantToday('allowed').ready && !!document.querySelector('[data-freedom-focus="today"]');
        })()`),true,'A remote plan import unlocks Freedom and its Assistant check-in');
        assert.equal(await evaluate(`(async () => {
            var quest = document.querySelectorAll('#freedom-section input[type=checkbox]')[1];
            quest.click();
            var hours = document.querySelector('#freedom-section input[type=number]');
            hours.focus(); hours.value = '0'; hours.dispatchEvent(new Event('input'));
            await new Promise(resolve => setTimeout(resolve, 600));
            hours.blur();
            var day = [...store].find(([key]) => key.includes('/days/'))?.[1];
            return !!day?.done?.[0] && day.sleep === 0;
        })()`), true, 'Completes a source quest and autosaves an explicit zero');
        assert.equal(await evaluate(`(async () => {
            const panel = document.getElementById('freedom-section');
            const click = selector => panel.querySelector(selector).click();
            const start = freedom.day;
            click('.freedom-mood [aria-label="Tốt"]');
            click('.freedom-hours [aria-label="Tăng 15 phút"]');
            if (freedom.assistantToday('allowed').mood !== 4 || freedom.assistantToday('allowed').sleep !== .25) return false;
            click('.freedom-hours [aria-label="Giảm 15 phút"]');
            click('[aria-label="Ngày sau"]');
            if (freedom.day === start || panel.querySelector('.freedom-ring').textContent !== '0%') return false;
            click('[aria-label="Ngày trước"]');
            return freedom.day === start && panel.querySelector('.freedom-mood [aria-pressed=true]').title === 'Tốt' &&
                panel.querySelector('.freedom-hours input').value === '0';
        })()`), true, 'Freedom check-in and date navigation keep daily records separate');
        await require('./todo-planner-browser.cjs')({ evaluate, send, sessionId, source });
        for (const [width, height] of [[853, 533], [1024, 640], [1280, 800], [1440, 900], [2560, 1280], [3840, 2160]]) {
            await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
            assert.equal(await evaluate(`(function() {
                document.getElementById('tab-pomodoro').click();
                const rect = selector => document.querySelector(selector).getBoundingClientRect();
                const logo = rect('#btn-app-reload');
                const nav = rect('.tab-nav');
                return !!document.querySelector('button#btn-app-reload .app-title') &&
                    logo.bottom <= nav.top && nav.bottom <= rect('.header-actions').top &&
                    nav.right <= rect('#pomodoro-section').left &&
                    rect('.header-actions').bottom <= innerHeight &&
                    rect('#room-focus-scene').right <= rect('#garden-focus-view .room-focus-panel').left &&
                    rect('#garden-action').bottom <= innerHeight;
            })()`), true, `Sidebar and focus controls fit at ${width}x${height}`);
            assert.equal(await evaluate(`(function() {
                const toggle = document.getElementById('sidebar-toggle');
                const header = document.querySelector('.app-header');
                const originalWidth = header.offsetWidth;
                toggle.click();
                const collapsed = header.offsetWidth < originalWidth && !toggle.textContent.trim() &&
                    toggle.getAttribute('aria-expanded') === 'false' &&
                    [...header.querySelectorAll('.tab-label, .app-title')].every(el => !el.getClientRects().length);
                document.getElementById('tab-todo').click();
                const cards = [...document.querySelectorAll('#todo-section .tp-item')];
                const aligned = cards.length > 0 && cards.every(card => card.offsetWidth === cards[0].offsetWidth && card.offsetWidth > 0);
                toggle.click();
                return collapsed && aligned && header.offsetWidth === originalWidth;
            })()`), true, `Icon-only sidebar and aligned Todo cards at ${width}px`);
        }
        for (const width of [320, 390, 853, 1024, 1440, 2560, 3840]) {
            await send('Emulation.setDeviceMetricsOverride', { width, height: width === 853 ? 533 : width === 1024 ? 640 : 900, deviceScaleFactor: 1, mobile: width < 768 }, sessionId);
            assert.equal(await evaluate(`(function() {
                var tab = document.getElementById('tab-freedom');
                var panel = document.getElementById('freedom-section');
                var visible = Array.from(document.querySelectorAll('.tab-nav .tab-btn')).filter(node => node.getClientRects().length);
                tab.click();
                document.getElementById('tab-prices').click();
                return visible.length === 4 && !visible.some(node => node.dataset.tab === 'prices') &&
                    document.getElementById('prices-section').hidden && !panel.hidden && tab.tabIndex === 0 && !document.getElementById('habits-section');
            })()`), true, `Freedom uses the correct navigation at ${width}px`);
            for (const view of ['today', 'week', 'plan', 'journal']) {
                assert.equal(await evaluate(`(function() {
                    document.querySelector('[data-freedom-focus="${view}"]').click();
                    var panel = document.getElementById('freedom-section');
                    var nav = document.querySelector('.tab-nav');
                    return panel.scrollWidth <= panel.clientWidth + 1 && nav.scrollWidth <= nav.clientWidth + 1;
                })()`), true, `${view} fits at ${width}px`);
            }
        }
        assert.equal(await evaluate(`(async () => {
            assistant.open();
            var toggle = document.querySelector('#assistant-freedom-tasks input');
            var checkin = document.getElementById('assistant-freedom-checkin');
            if (!toggle?.checked || checkin.querySelector('input[type=number]').value !== '0') return false;
            var freedomToday = freedom.assistantToday('allowed');
            var weekday = new Date(freedomToday.day + 'T12:00:00Z').getUTCDay();
            var expectedDay = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][weekday];
            var weekly = JSON.parse(store.get('freedom2027/allowed').planJson).reference.week.tables[0].find(row => row[0] === expectedDay);
            var freedomTasks = document.getElementById('assistant-freedom-tasks').textContent;
            if (!freedomTasks.includes('Buổi sáng · ' + weekly[1]) || !freedomTasks.includes('Buổi tối · ' + weekly[2])) return false;
            toggle.click();
            await new Promise(resolve => setTimeout(resolve, 50));
            if (freedom.assistantToday('allowed').tasks[0].done) return false;
            checkin.querySelector('[aria-label="Rất tốt"]').click();
            checkin.querySelector('[aria-label="Tăng 15 phút"]').click();
            const note = checkin.querySelector('textarea');
            note.focus();
            note.value = 'Ghi chú riêng';
            note.dispatchEvent(new Event('input'));
            await new Promise(resolve => setTimeout(resolve, 550));
            if (note !== document.activeElement || !assistant.ui.attachment.hidden) return false;
            note.blur();
            const saved = freedom.assistantToday('allowed');
            if (saved.mood !== 5 || saved.sleep !== 0.25 || saved.note !== 'Ghi chú riêng') return false;
            assistant.renderChat();
            assistant.show('chat');
            assistant.ui.messages.querySelector('.assistant-welcome button').click();
            if (!assistant.ui.attach.open || assistant.ui.source.value !== 'task' || !assistant.ui.prompt.value || assistant.request) return false;
            var source = document.getElementById('assistant-source');
            source.value = 'freedom';
            source.dispatchEvent(new Event('change'));
            if (!document.getElementById('assistant-attachment').hidden) return false;
            var item = document.getElementById('assistant-item');
            item.value = 'checkin';
            item.dispatchEvent(new Event('change'));
            return document.getElementById('assistant-excerpt').value.includes('Ghi chú riêng') &&
                !document.getElementById('assistant-freedom-source').hidden;
        })()`), true, 'Assistant reads and writes the same Daily Quest and previews only the selected check-in');
        for (const [width,height] of [[320,640],[390,844],[853,533],[1024,640],[1440,900]]) {
            await send('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width<768},sessionId);
            for (const view of ['today','chat']) {
                assert.equal(await evaluate(`(async () => {
                    assistant.show('${view}');
                    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                    const panel = assistant.ui.overlay.querySelector('.assistant-panel');
                    const current = assistant.ui['${view}'];
                    return panel.scrollWidth <= panel.clientWidth + 1 && current.scrollWidth <= current.clientWidth + 1 &&
                        panel.getBoundingClientRect().right <= innerWidth+1;
                })()`),true,`Assistant ${view} fits at ${width}px`);
            }
        }
        assert.equal(await evaluate(`var closedBeforeSwitch = closures;
            handleUser({ uid: 'other', emailVerified: true }).then(() =>
            document.getElementById('tab-freedom').hidden && document.getElementById('freedom-section').childElementCount === 0 &&
            document.getElementById('assistant-freedom').hidden && document.getElementById('assistant-freedom-source').hidden &&
            document.getElementById('assistant-excerpt').value === '' && document.getElementById('assistant-checkin-panel').hidden &&
            document.querySelectorAll('.tab-nav .tab-btn:not([hidden])').length === 3 && listeners.size === 0 && closures === closedBeforeSwitch + 2)`), true,
        'Switching accounts hides Freedom and clears its attachment');
        console.log('Project Freedom browser checks passed: scope, autosave, navigation and Assistant sync.');
        if (process.argv.includes('--activities')) return;
        await evaluate(fs.readFileSync(path.join(root, 'marked.min.js'), 'utf8'));
        await evaluate(fs.readFileSync(path.join(root, 'markdown.js'), 'utf8'));
        await evaluate(fs.readFileSync(path.join(root, 'note-tools.js'), 'utf8'));
        // Exercise the complete Notes workspace with isolated in-memory persistence.
        await evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close();
            (() => {
                const sheet = document.createElement('style');
                sheet.textContent = ${JSON.stringify(css + roomCss + assistantCss + fs.readFileSync(path.join(root, 'note-tools.css'), 'utf8'))};
                document.head.append(sheet);
                document.getElementById('app-container').style.display = '';
                document.getElementById('app-container').classList.remove('hidden');
                document.getElementById('login-page').remove();
                document.getElementById('loading-overlay').remove();
                ${source.slice(source.indexOf('var LANG ='), source.indexOf('var THEME_STORAGE_KEY'))}
                ${source.slice(source.indexOf('    function generateId()'), source.indexOf('    function escapeHtml('))}
                function escapeHtml(value) { const el = document.createElement('div'); el.textContent = value; return el.innerHTML; }
                var currentUser = null;
                window.versions = new Map();
                const PwaManager = {showToast:()=>{}};
                const db = {runTransaction:mockTx, batch: () => ({
                    set: (ref, data) => ref.set(data), delete: ref => ref.delete(), commit: async () => {}
                }) };
                function userDocRef(collection) {
                    return { doc: id => collection === 'data' ?
                        window.noteDoc :
                        { collection: () => ({
                            doc: slot => ({
                                set: data => versions.set(id+'/'+slot,structuredClone(data)),
                                delete: () => versions.delete(id+'/'+slot)
                            }),
                            get: async () => ({docs:[...versions].filter(([key]) => key.startsWith(id+'/'))
                                .map(([,data]) => ({data:()=>data}))})
                        }) }
                    };
                }
                ${tabs}
                ${source.slice(sanitizerStart,source.indexOf('    var PwaManager'))}
                ${source.slice(source.indexOf('    function initAccessibleModals()'),source.indexOf('    // =====',source.indexOf('    function initAccessibleModals()')))}
                initTabs();
                initAccessibleModals();
                const library = window.__noteApp = new NoteApp();
                currentUser = { uid: 'fake' };
                library.notes = [
                    {id:'a',title:'Kế hoạch',contentHtml:'<p>Ghi chú đầu</p>',updatedAt:'2026-01-02'},
                    {id:'b',title:'Du lịch',contentHtml:'<p>'+'x'.repeat(240)+' Đà Lạt</p>',updatedAt:'2026-01-01'}
                ];
                window.noteDoc = mockDoc({items:library.notes,folders:[]},value=>window.noteWrite=structuredClone(value));
                library._loadNotes();
                document.getElementById('tab-notes').click();
            })();`);
        assert.equal(await evaluate(`window.lib = window.__noteApp; lib.editingNoteId`), 'a');
        assert.equal(await evaluate(`(async () => {
            const text = lib.contentEditor.firstChild.firstChild;
            text.data = 'Nội dung mới';
            lib.contentEditor.focus();
            getSelection().collapse(text, 4);
            lib.contentEditor.dispatchEvent(new Event('input', {bubbles:true}));
            await new Promise(resolve => setTimeout(resolve, 1100));
            return noteWrite.items[0].contentHtml.includes('Nội dung mới') &&
                getSelection().anchorNode === text && getSelection().anchorOffset === 4;
        })()`), true, 'Autosave preserves caret');
        assert.equal(await evaluate(`lib.titleInput.value='Đã đổi'; lib.query.value='đà lạt';
            lib.query.dispatchEvent(new Event('input')); afterSync().then(()=>lib.editingNoteId==='b' && noteWrite.items[0].title==='Đã đổi')`), true,
            'Changing search saves the previous draft and matches text beyond preview');
        assert.equal(await evaluate(`lib.pin.click(); lib.query.value=''; lib.query.dispatchEvent(new Event('input'));
            afterSync().then(()=>lib.gridEl.querySelector('.note-card').dataset.id==='b' && noteWrite.items[1].pinned)`), true);
        assert.equal(await evaluate(`document.getElementById('notes-view').click();
            lib.section.classList.contains('notes-tiles') && !lib.overlay.classList.contains('active')`), true);
        await evaluate(`document.getElementById('notes-view').click();
            document.getElementById('note-add-btn').click(); lib.titleInput.value='Mới';
            lib.gridEl.querySelector('.note-card').click();`);
        assert.equal(await evaluate('noteWrite.items.length'), 3, 'Switching saves a new note once');
        for (const [width,height] of [[320,568],[390,844],[853,533],[1024,640],[1280,800],[1440,900],[1920,1080],[2560,1280],[3840,2160]]) {
            await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768},sessionId);
            for (const theme of ['light','dark']) {
                assert.equal(await evaluate(`(async () => {
                    document.documentElement.dataset.theme='${theme}';
                    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                    const rect = lib.overlay.getBoundingClientRect();
                    const tools = lib.toolbar.getBoundingClientRect();
                    return lib.section.classList.contains('notes-split') === ${width>=768} &&
                        rect.width > 0 && rect.right <= innerWidth+1 && rect.bottom <= innerHeight+1 &&
                        tools.height > 0 && tools.height < 70 && tools.bottom <= innerHeight+1 &&
                        tools.top >= lib.modalContainer.querySelector('.notion-modal-body').getBoundingClientRect().bottom-1 &&
                        [...lib.toolbar.querySelectorAll('.nt-bar button')].slice(0,3).every(b=>b.offsetWidth>30 && b.getBoundingClientRect().top>=tools.top) &&
                        lib.toolbar.querySelectorAll('[data-command="table"]').length===1 &&
                        lib.toolbar.scrollWidth <= lib.toolbar.clientWidth+1 && lib.editingNoteId === 'b';
                })()`),true,`Notes editor fits after rotation at ${width}px in ${theme}`);
            }
            const layout = await evaluate(`(() => {
                const editor = lib.contentEditor, body = editor.closest('.notion-modal-body');
                const prose = editor.clientWidth, pane = body.clientWidth;
                const sample = document.createElement('div');
                sample.className = 'notion-table-container';
                sample.innerHTML = '<table class="notion-table">'+
                    '<tr><td>Device</td><td>Model</td><td>Usage</td><td>Plans</td></tr>'.repeat(50)+'</table>';
                editor.append(sample);
                const result = {pane, prose, table:sample.clientWidth, height:sample.clientHeight,
                    overflow:body.scrollWidth-pane, content:sample.scrollWidth};
                lib._setNoteModalMode(false);
                const split = lib.section.classList.contains('notes-split');
                if (split) lib.expander.click();
                result.readTable = sample.clientWidth;
                result.readOverflow = body.scrollWidth-body.clientWidth;
                sample.remove();
                result.readText = editor.clientWidth;
                if (split) lib.expander.click();
                lib._setNoteModalMode(true);
                return result;
            })()`);
            assert.ok(layout.readOverflow<=1 && layout.readText<=1021 && layout.readTable>=layout.table-1,
                'Expanded reader keeps prose bounded and makes room for tables at '+width);
            assert.ok(layout.content<=layout.table+1, 'Four columns fit '+width);
            assert.ok(layout.overflow <= 1 && layout.prose >= Math.min(layout.pane-50, 640), 'Notes pane fits '+width);
            if (width>=2560) assert.ok(layout.prose>=950 && layout.table>=1300 && layout.height>height*.65);
        }
        assert.equal(await evaluate(`document.body.classList.contains('modal-open')`), false, 'Split editor does not trap focus');
        await evaluate(`lib.expander.click()`);
        assert.equal(await evaluate(`document.body.classList.contains('modal-open')`), true, 'Full screen editor takes focus');
        await evaluate(`lib.expander.click(); lib.folders=[{id:'work',name:'Công việc'}]; lib._renderFolders();
            document.getElementById('notes-select').click();
            lib.gridEl.querySelectorAll('.note-card')[0].click();
            lib.gridEl.querySelectorAll('.note-card')[1].click();`);
        assert.equal(await evaluate('lib.selectedIds.size'), 2);
        assert.equal(await evaluate(`lib.moveBtn.click(); lib.moveList.querySelector('[data-folder-id="work"]').click();
            lib.foldersBar.querySelector('[data-folder-id="work"]').click();
            lib.gridEl.querySelectorAll('.note-card').length===2 && !lib.selecting && lib.folderSelect.value==='work'`),true,
            'Moving selected notes updates the folder and the editor');
        assert.equal(await evaluate(`document.getElementById('note-more').click();
            lib.toolbar.querySelector('[data-command="number"]').offsetWidth > 0`), true, 'More tools exposes numbered lists');
        const md = ['### Ethernet', '- **Frame**', '  - Destination', '', '#### Header',
            '| Name | Bytes |', '| --- | --- |', '| MAC | 6 |'].join('\n');
        const nativeHtml = md.split('\n').map((line,i) => i ? '<div>' + (line || '<br>') + '</div>' : line).join('');
        await evaluate(`window.rawNote = ${JSON.stringify(nativeHtml)};
            window.sampleMd = ${JSON.stringify(md)};
            window.formatted = () => !!lib.contentEditor.querySelector('h3') &&
                !!lib.contentEditor.querySelector('strong') && !!lib.contentEditor.querySelector('li li') &&
                lib.contentEditor.querySelectorAll('table td').length === 2;
            lib.notes.push({id:'raw',contentHtml:rawNote,content:'lossy',folderId:'work'});
            lib._openModal('raw');`);
        assert.equal(await evaluate(`formatted() && !lib._hasUnsavedChanges() &&
            lib.notes.find(n=>n.id==='raw').contentHtml === rawNote`),true,'Recover native line blocks without rewriting stored HTML');
        for (const type of ['text/plain','text/markdown','text/html','native']) {
            assert.equal(await evaluate(`(async () => {
                lib._openModal(null);
                lib.titleInput.value='Ethernet';
                lib._flushDraft();
                const editor=lib.contentEditor;
                editor.focus();
                if ('${type}'==='native') {
                    editor.innerHTML=rawNote;
                    editor.dispatchEvent(new InputEvent('input',{inputType:'insertFromPaste',bubbles:true}));
                } else {
                    const clipboardData=new DataTransfer();
                    clipboardData.setData('${type}', '${type}'==='text/html' ? rawNote : sampleMd);
                    editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
                }
                if (!formatted()) return false;
                lib._flushDraft();
                await afterSync();
                const saved=noteWrite.items.find(n=>n.id===lib.editingNoteId);
                lib._openModal(saved.id);
                return saved.originalMarkdown===sampleMd && formatted() && !lib._hasUnsavedChanges();
            })()`),true, 'Markdown immediately after paste and after autosave: '+type);
        }
        await require('./note-tools-browser.cjs')({evaluate,send,sessionId});
        assert.equal(await evaluate(`(async () => {
            await afterSync();
            lib._openModal('a');
            const data=noteDoc.get().data();
            const note=data.items.find(n=>n.id==='a');
            note.title='Tiêu đề từ máy khác';
            noteDoc.remote(data);
            if (lib.titleInput.value!==note.title) return false;
            lib.titleInput.value='Đang sửa trên máy này';
            const editor=lib.contentEditor.firstChild;
            data.items.find(n=>n.id==='b').title='Thay đổi độc lập';
            noteDoc.remote(data);
            if (lib.contentEditor.firstChild!==editor || lib.editingNoteId!=='a') return false;
            note.title='Sửa đồng thời';
            noteDoc.remote(data);
            lib._flushDraft();
            await afterSync();
            const items=noteDoc.get().data().items;
            return items.find(n=>n.id==='a').title==='Sửa đồng thời' &&
                items.some(n=>n.id!=='a' && n.title==='Đang sửa trên máy này');
        })()`),true,'Notes refreshes clean editors and keeps both concurrent drafts');
        console.log('Notes workspace browser checks passed.');
    } finally {
        if (socket) socket.close();
        browser.kill();
        // Only remove the unique temporary profile created by this test.
        await new Promise(resolve => browser.exitCode !== null ? resolve() : browser.once('exit', resolve));
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
