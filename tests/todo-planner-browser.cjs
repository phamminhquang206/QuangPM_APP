// Exercised by notes-account-browser.test.cjs using its isolated Chromium profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function testPlanner({ evaluate, send, sessionId, source }) {
    const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const resize = async (width, height, deviceScaleFactor = 1) => {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: width < 768 }, sessionId);
        await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    };
    await resize(1024,640);
    await evaluate(`
        style.textContent += ${JSON.stringify(read('todo-planner.css'))};
        style.textContent += ${JSON.stringify(read('calendar.css'))};
        ${read('calendar-core.js')}
        ${read('calendar-views.js')}
        ${read('todo-planner.js')}
        var todo = (() => {
            const currentUser = { uid: 'test' };
            const generateId = () => crypto.randomUUID ? crypto.randomUUID() : String(Math.random());
            const stamp = n => { const d = new Date(); d.setDate(d.getDate()+n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
            let data = {items:[
                'Hoàn thiện báo cáo tuần','Gửi biên bản cuộc họp','Lên kế hoạch tháng tới','Đọc báo cáo tài chính quý III',
                'Cập nhật danh mục đầu tư','Ôn tiếng Anh','Học SQL nâng cao','Đặt vé tàu về quê','Chuẩn bị quà sinh nhật'
            ].map((text,i)=>({id:String(i),text,completed:i===2,topicId:'topic-'+[0,0,0,1,1,2,2,3,3][i],
                startDate:stamp(i-2),endDate:stamp(i===1?-1:i),inProgress:i%3===0,
                subtasks:i%3?[]:['Tổng hợp số liệu','Viết nhận xét','Gửi báo cáo cho nhóm'].map((s,j)=>({text:s,id:String(j),completed:j<2}))}))};
            data.items[0].reminder={enabled:true,frequency:'weekly',datetime:stamp(7)+'T09:00',stage:1};
            data.items.push({id:'old',text:'Việc cũ chưa phân loại',completed:false});
            const db={runTransaction:mockTx};
            window.taskDoc=mockDoc(data,patch=>{data=structuredClone(patch)});
            function userDocRef(){return {doc:()=>taskDoc}}
            ${source.slice(source.indexOf('    function TodoList()'),source.indexOf('    //  QUICK NOTES'))}
            for(const f of ['_startScheduler','_scheduleNextTimer','_syncRemindersToWorker','_checkReminders','_notifyDateSet']) TodoList.prototype[f]=()=>{};
            return new TodoList();
        })();
        // The isolated about:blank test page has no persistent storage.
        var localPlan = new Map();
        var previousStorage = Object.getOwnPropertyDescriptor(window,'localStorage');
        Object.defineProperty(window,'localStorage',{configurable:true,value:{
            getItem:k=>localPlan.get(k)??null,setItem:(k,v)=>localPlan.set(k,v),removeItem:k=>localPlan.delete(k)
        }});
        var tq = selector=>document.querySelector(selector);
        var tc = selector=>tq(selector).click();
        tc('#tab-todo');
        document.documentElement.dataset.theme='light';
    `);
    assert.equal(await evaluate("document.querySelectorAll('.tp-card').length"),9);
    assert.equal(await evaluate(`(() => {
        const toggle = '.tp-card button.tp-ratio';
        tc(toggle);
        const list = tq('.tp-card-subs:not([hidden])');
        if (list.children.length !== 3 || !list.innerText.includes('Viết nhận xét')) return false;
        list.querySelector('.tp-subtext').click();
        list.querySelector('.tp-check').click();
        if (tq(toggle).textContent !== '1/3' || tq(toggle).getAttribute('aria-expanded') !== 'true') return false;
        tc('.tp-card-subs:not([hidden]) .tp-check');
        tc(toggle);
        return tq(toggle).textContent === '2/3' && !tq('.tp-card-subs:not([hidden])') && !tq('#todo-date-modal-overlay.active');
    })()`),true,'Board checklist opens, updates and collapses without opening details');
    assert.equal(await evaluate("tq('.tp-lane').innerText.includes('Chưa phân loại')"),true);
    for (const [width,height,scale] of [[1601,900,1],[1920,1080,1],[2560,1280,1.5],[3840,2160,1]]) {
        await resize(width,height,scale);
        assert.equal(await evaluate(`(() => {
            const list = tq('#todo-list');
            const lane = tq('.tp-lane');
            return tq('.app-container').offsetWidth >= document.documentElement.clientWidth - 1 &&
                list.scrollWidth <= list.clientWidth + 1 &&
                lane.offsetHeight >= innerHeight * .65 &&
                list.querySelector('.tp-link').getBoundingClientRect().bottom <= innerHeight &&
                document.documentElement.scrollWidth <= innerWidth;
        })()`),true,`Desktop board fits at ${width}px and scale ${scale}`);
    }
    await resize(1024,640);
    assert.equal(await evaluate(`(() => {
        const dataTransfer = new DataTransfer();
        const lanes = document.querySelectorAll('.tp-lane');
        const card = lanes[1].querySelector('.tp-card');
        const visible = parseFloat(getComputedStyle(card.querySelector('.tp-check')).borderTopWidth) > 0;
        card.dispatchEvent(new DragEvent('dragstart',{dataTransfer}));
        lanes[2].dispatchEvent(new DragEvent('drop',{dataTransfer}));
        return visible && todo.tasks[0].topicId==='topic-1' && todo.tasks[0].reminder.stage===1;
    })()`),true,'Board drop reassigns the task without rescheduling');
    assert.equal(await evaluate(`
        tq('#tp-group').value='status';todo._render();
        document.querySelectorAll('.tp-lane').length`),3);
    assert.equal(await evaluate(`
        tq('#tp-group').value='topic';todo._render();
        tc('.tp-lane .tp-new');tc('#tp-quick .tp-link');tq('#modal-task-title-input').value='ABC <b>test</b>';tc('#modal-task-date-save');
        todo.tasks[0].text === 'ABC <b>test</b>' && !tq('.tp-card b')`),true);
    assert.equal(await evaluate(`
        tc('.tp-lane-head .tp-more');tq('#tp-topic-dialog input').value='Dự án';
        tq('#tp-topic-dialog form').requestSubmit();
        todo.planner.topics[0].name`),'Dự án');
    assert.equal(await evaluate(`
        tc('#tp-views button:nth-child(2)');
        const barCount=document.querySelectorAll('.tp-bar').length;
        !!barCount && tq('.tp-other').innerText.includes('Việc cũ')`),true);
    const bar = await evaluate(`(() => {
        const r=tq('.tp-bar').getBoundingClientRect();
        return {x:r.left+r.width/2, y:r.top+r.height/2, step:tq('.tp-dates').offsetWidth/14};
    })()`);
    for (const [type,x,buttons] of [['mousePressed',bar.x,1],['mouseMoved',bar.x+bar.step,1],['mouseReleased',bar.x+bar.step,0]]) {
        await send('Input.dispatchMouseEvent',{type,x,y:bar.y,button:'left',buttons,clickCount:1},sessionId);
    }
    assert.equal(await evaluate(`(() => {
        const preview=todo.modalEndDate.value.slice(0,10);
        tc('#modal-task-date-cancel');
        return Date.parse(preview)-Date.parse(todo.tasks[1].endDate)===86400000;
    })()`),true,'Dragging one day previews a change and cancel preserves original deadline');
    const drag = async (x,y,dx,dy) => {
        for (const [type,offset,buttons] of [['mousePressed',0,1],['mouseMoved',1,1],['mouseReleased',1,0]]) {
            await send('Input.dispatchMouseEvent',{type,x:x+dx*offset,y:y+dy*offset,button:'left',buttons,clickCount:1},sessionId);
        }
    };
    for (const edge of ['start','end']) {
        const p = await evaluate(`(() => {
            const grip = tq('.tp-bar [data-edge=${edge}]');
            const rect = grip.getBoundingClientRect();
            return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,step:grip.closest('.tp-dates').offsetWidth/14};
        })()`);
        await drag(p.x,p.y,edge==='start'?-p.step:p.step,0);
        assert.deepEqual(await evaluate(`(() => {
            const task = todo.tasks.find(t=>t.id===todo.editingDateTaskId);
            const delta = ['start','end'].map(key=>(Date.parse(tq('#modal-task-'+key+'-date').value.slice(0,10))-Date.parse(task[key+'Date']))/86400000);
            tc('#modal-task-date-cancel');
            return delta;
        })()`),edge==='start'?[-1,0]:[0,1],'Resize only '+edge);
    }
    assert.equal(await evaluate(`(() => {
        const zoom=tq('#tp-period select');
        zoom.value='month';zoom.dispatchEvent(new Event('change'));
        const days=tq('.tp-dates').children.length;
        return days>=28 && days<=31;
    })()`),true,'Calendar month');
    assert.equal(await evaluate(`(() => {
        const zoom=tq('#tp-period select');
        for (const span of ['month','7','14']) {
            zoom.value=span;zoom.dispatchEvent(new Event('change'));
            const cells=[...document.querySelectorAll('.tp-time .now')];
            if (cells.length<2 || cells.length!==document.querySelectorAll('.tp-time').length) return false;
            if (!cells.slice(1).every(cell=>{
                const line=getComputedStyle(cell,'::after');
                return line.pointerEvents==='none' && line.width==='2px' && cell.offsetHeight<=parseFloat(line.height)+1 &&
                    Math.abs(cell.getBoundingClientRect().left-cells[0].getBoundingClientRect().left)<1;
            })) return false;
            tc('#tp-period button[aria-label="Kỳ sau"]');
            if (tq('.tp-chart .now')) return false;
            tc('#tp-period button[aria-label="Hôm nay"]');
        }
        return true;
    })()`),true,'Today marker aligns across rows and only appears in the current period');
    assert.equal(await evaluate(`
        tc('#tp-views button:nth-child(3)');
        tq('#tp-search').value='Hoàn thiện';todo._render();
        tc('.tp-item .tp-arrow');tc('.tp-item .tp-sub .tp-check');
        todo.tasks[1].subtasks[0].completed`),false);
    await resize(390,844);
    assert.equal(await evaluate(`
        tc('.tp-item .tp-name');tq('#tp-detail-subs .tp-new-sub').value='Xác nhận';
        tq('#tp-detail-subs .tp-new-sub').dispatchEvent(new Event('input'));
        tc('#modal-task-date-save');todo.tasks[1].subtasks.length===4 && todo.tasks[1].reminder.stage===1`),true);
    assert.equal(await evaluate(`
        tc('.tp-item .tp-name');tc('#tp-detail-subs .tp-check');tc('#modal-task-date-cancel');
        !todo.tasks[1].subtasks[0].completed`),true);
    assert.equal(await evaluate(`(() => {
        tc('.tp-item .tp-name');
        todo.modalStartDate.value='2030-12-22T10:00';
        todo.modalEndDate.value='2030-12-20T10:00';
        tc('#modal-task-date-save');
        const blocked=!!todo.editingDateTaskId && !todo.modalEndDate.validity.valid;
        tc('#modal-task-date-cancel');
        return blocked;
    })()`),true,'Invalid interval is rejected');
    await evaluate("todo._loadTasks()");
    assert.equal(await evaluate("todo.tasks[1].subtasks.length===4 && todo.planner.topics[0].name==='Dự án'"),true);
    for (const [width,height] of [[320,640],[390,844],[853,533],[1024,640],[1440,900]]) {
        await resize(width,height);
        assert.equal(await evaluate(`tq('#todo-section').scrollWidth<=tq('#todo-section').clientWidth+1 &&
            tq('#tp-scope [data-scope=today]').offsetWidth > 0`),true,'Responsive Todo at '+width);
    }
    assert.equal(await evaluate(`(async () => {
        todo.openDateModal('0');
        todo.modalTaskTitleInput.value='Bản nháp trên máy này';
        const remote=taskDoc.get().data();
        remote.items.find(t=>t.id==='0').subtasks[0].completed=true;
        remote.items.unshift({id:'remote',text:'Thêm trên máy kia',completed:false});
        taskDoc.remote(remote);
        if (!tq('#todo-list').innerText.includes('Thêm trên máy kia') ||
            todo.modalTaskTitleInput.value!=='Bản nháp trên máy này') return false;
        tc('#modal-task-date-save');
        await afterSync();
        const items=taskDoc.get().data().items;
        const task=items.find(t=>t.id==='0');
        return task.text==='Bản nháp trên máy này' && task.subtasks[0].completed && items[0].id==='remote';
    })()`),true,'Live task update preserves an open draft and merges a remote subtask');
    assert.equal(await evaluate(`(async () => {
        todo.planner.getFreedom = () => freedom.plannerToday('allowed');
        const original = JSON.stringify(todo.tasks);
        const history = JSON.stringify([...store]);
        tc('#tp-scope [data-scope=today]');
        if (history !== JSON.stringify([...store]) || !tq('[data-quest="0"]')) return false;
        const source = freedom.assistantToday('allowed');
        const count = document.querySelectorAll('[data-quest]').length;
        if (count !== source.tasks.length || source.tasks[0].done !== true) return false;
        tc('#tp-views [data-view=board]');
        if (document.querySelectorAll('.tp-lane').length!==3 || tq('[data-quest]').closest('.tp-card').draggable) return false;
        tc('#tp-views [data-view=timeline]');
        if (document.querySelectorAll('.tp-hour').length!==24 || !tq('[data-quest]')) return false;
        const card = tq('.tp-tray .tp-block');
        const name = card.querySelector('.tp-name').textContent;
        card.ondragstart({dataTransfer:new DataTransfer()});
        tq('.tp-clock').children[10].ondrop({preventDefault(){}});
        const event = tq('.tp-clock .tp-block');
        if (event.querySelector('.tp-name').textContent!==name) return false;
        const quest = tq('.tp-tray [data-quest]')?.closest('.tp-block');
        if (!quest) return false;
        quest.ondragstart({dataTransfer:new DataTransfer()});
        tq('.tp-clock').children[15].ondrop({preventDefault(){}});
        const projectedCard = tq('.tp-clock .tp-quest-block');
        if (!projectedCard?.textContent.includes('XP') || history!==JSON.stringify([...store]) ||
                original!==JSON.stringify(todo.tasks)) return false;
        tc('.tp-clock .tp-hour-btn');
        tq('#tp-slot input').value='11:15';
        tq('#tp-slot input').dispatchEvent(new Event('input'));
        tq('#tp-slot form').requestSubmit();
        tc('#tp-scope [data-scope=all]');
        if (tq('[data-quest]') || tq('.tp-clock')) return false;
        tc('#tp-scope [data-scope=today]');
        if (tq('.tp-clock .tp-hour-btn').textContent!=='11:15') return false;
        tc('#tp-views [data-view=board]');
        if (!tq('.tp-board').textContent.includes('11:15')) return false;
        tc('#tp-views [data-view=list]');
        if (!tq('.tp-agenda').textContent.includes('11:15')) return false;
        const root = tq('#todo-section');
        const projected = freedom.plannerToday('allowed');
        root.dataset.freedomToday='read';
        todo._render();
        if (!tq('[data-quest="0"] .tp-check').disabled || await projected.setDone(0,false)) return false;
        root.dataset.freedomToday='off';
        todo._render();
        if (tq('[data-quest]') || !tq('.tp-day-row')) return false;
        root.dataset.freedomToday='write';
        todo._render();
        await tq('[data-quest="0"] .tp-check').onclick();
        if (freedom.assistantToday('allowed').points !== source.points - source.tasks[0].xp) return false;
        await freedom.setAssistantQuest('allowed',source.day,0,true);
        if (tq('[data-quest="0"] .tp-check').getAttribute('aria-pressed')!=='true') return false;
        tc('#freedom-in-today');
        if (tq('[data-quest]') || tq('#tab-freedom').hidden) return false;
        tc('#freedom-in-today');
        await tq('#freedom-enabled').onclick();
        if (!tq('#tab-freedom').hidden || tq('[data-quest]') || listeners.size) return false;
        await tq('#freedom-enabled').onclick();
        return !!tq('[data-quest]') && JSON.stringify(todo.tasks)===original && JSON.stringify([...store])===history;
    })()`),true,'Two-way check-in, preference switches and unchanged history');
    assert.equal(await evaluate(`(async () => {
        const stale = freedom.plannerToday('allowed');
        await handleUser({uid:'other',emailVerified:true});
        if (tq('[data-quest]') || !tq('#freedom-options').hidden || await stale.setDone(0,false)) return false;
        const task = tq('.tp-day-row .tp-name').textContent;
        await tq('.tp-day-row .tp-check').onclick();
        if (!todo.tasks.find(t=>t.text===task)?.completed) return false;
        await handleUser({uid:'other',emailVerified:false});
        for (const view of ['board','timeline','list']) {
            tc('#tp-views [data-view='+view+']');
            if (tq('[data-quest]') || tq('#todo-list').textContent.includes('Freedom')) return false;
        }
        return !tq('[data-quest]') && !tq('#todo-list').textContent.includes('Freedom') && !!tq('.tp-day-row');
    })()`),true,'Personal tasks work without Freedom and stale actions cannot write');
    for (const [width,height] of [[320,640],[390,844],[853,533],[1024,640],[1440,900],[2560,1280]]) {
        await resize(width,height);
        assert.equal(await evaluate(`tq('#todo-section').scrollWidth<=tq('#todo-section').clientWidth+1 &&
            tq('#todo-list').scrollWidth<=tq('#todo-list').clientWidth+1`),true,'Today fits at '+width);
    }
    await evaluate(`(async () => {
        await handleUser({uid:'allowed',emailVerified:true});
        tc('#tp-scope [data-scope=all]');
    })()`);
    await require('./activities-browser.cjs')({evaluate,resize,read});
    await resize(1440,900);
    const point = await evaluate(`(() => {
        tc('#tp-scope [data-scope=today]');
        tc('#tp-views [data-view=timeline]');
        const clock = tq('.tp-clock');
        clock.scrollTop = clock.children[8].offsetTop;
        const r = clock.children[9].querySelector('.tp-events').getBoundingClientRect();
        return {x:r.left+70,y:r.top+3,h:r.height};
    })()`);
    await drag(point.x,point.y,0,point.h*1.5);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#tp-quick[open] input[type=time]')].map(e=>e.value)`),['09:00','10:30']);
    assert.equal(await evaluate(`(async()=>{
        const name=tq('#tp-quick input[type=text]');
        name.value='Calendar test';
        name.dispatchEvent(new Event('input',{bubbles:true}));
        tq('#tp-quick textarea').value='Description';
        tq('#tp-quick form').requestSubmit();
        await afterSync();
        const saved=todo.tasks[0];
        return saved.calendarBlock && saved.description==='Description' && saved.startDate.endsWith('09:00') && saved.endDate.endsWith('10:30');
    })()`),true,'Create a dated task directly on calendar');
    const locate = async where => evaluate(`(() => {
        const card=[...document.querySelectorAll('.tp-clock .tp-block')].find(n=>n.textContent.includes('Calendar test'));
        const r=card.getBoundingClientRect();
        return {x:r.left+r.width/2,y:${where==='edge'?'r.bottom-4':'r.top+10'}};
    })()`);
    const grip = await locate('edge');
    await drag(grip.x,grip.y,0,point.h/2);
    assert.equal(await evaluate("afterSync().then(()=>todo.tasks[0].endDate.slice(11))"),'11:00');
    const move = await locate('center');
    await drag(move.x,move.y,0,point.h/4);
    assert.deepEqual(await evaluate("afterSync().then(()=>[todo.tasks[0].startDate.slice(11),todo.tasks[0].endDate.slice(11)])"),['09:15','11:15']);
    await drag(point.x,point.y,0,0);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#tp-quick[open] input[type=time]')].map(e=>e.value)`),['09:00','09:30']);
    assert.equal(await evaluate(`(async()=>{
        const form = tq('#tp-quick form');
        form.querySelector('input[type=text]').value='Recurring';
        form.querySelectorAll('select')[1].value='7';
        form.querySelectorAll('select')[2].value='10';
        form.dispatchEvent(new Event('input',{bubbles:true}));
        form.requestSubmit();
        await afterSync();
        const [a,b] = todo.tasks;
        const cards = [...document.querySelectorAll('.tp-clock .tp-block')].filter(n=>/Calendar test|Recurring/.test(n.innerText));
        return a.id!==b.id && b.text==='Recurring' && a.reminder.leadMinutes===10 &&
            a.startDate===a.reminder.datetime && Date.parse(b.startDate)-Date.parse(a.startDate)===604800000 &&
            cards.length===2 && cards[0].getBoundingClientRect().right<=cards[1].getBoundingClientRect().left;
    })()`),true,'Overlaps, independent repeats and advance notice');
    for (const [width,height] of [[320,568],[390,844],[853,533],[1024,640],[1440,900],[2560,1280]]) {
        await resize(width,height);
        assert.equal(await evaluate(`(() => {
            tc('#btn-add-todo');
            const dialog=tq('#tp-quick'), r=dialog.getBoundingClientRect();
            const ok=r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && dialog.scrollWidth<=dialog.clientWidth+1;
            dialog.close();
            return ok;
        })()`),true,'Quick form fits '+width);
    }
    await evaluate("tc('#tp-scope [data-scope=all]');tc('#tp-views [data-view=timeline]');var beforeCalendar=JSON.stringify(todo.tasks)");
    for(const [width,height] of [[320,568],[853,533],[1440,900],[2560,1280]]) {
        await resize(width,height);
        assert.equal(await evaluate(`(()=>{
            tc('[data-calendar=month]');
            const cell=tq('.cal-cell.cal-today');
            if(!cell || !cell.offsetWidth || tq('.cal-month').scrollWidth>innerWidth+1) return false;
            cell.querySelector('.cal-plus').click();
            const date=tq('#tp-quick input[type=date]').value;
            tq('#tp-quick').close();
            tc('[data-calendar=week]');
            const days=document.querySelectorAll('.cal-column');
            const ok=days.length===7 && [...days].some(n=>n.dataset.date===date && n.querySelector('.cal-chip'));
            tc('[data-calendar=gantt]');
            return ok && date===cell.dataset.date && beforeCalendar===JSON.stringify(todo.tasks);
        })()`),true,'Calendar navigation and creation at '+width);
    }
    await require('./calendar-browser.cjs')({read,evaluate,resize});
    await evaluate("tc('#tp-scope [data-scope=all]');tc('#tp-views [data-view=list]');Object.defineProperty(window,'localStorage',previousStorage); true");
    console.log('Todo planner browser checks passed.');
};
