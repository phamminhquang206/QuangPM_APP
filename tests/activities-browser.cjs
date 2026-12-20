const assert=require('node:assert/strict');
module.exports=async function({evaluate,resize,read}) {
    await evaluate(`
        style.textContent += ${JSON.stringify(read('activities.css'))};
        ${read('activity-core.js')}
        ${read('activity-store.js')}
        ${read('activities.js')}
        var testNotices=[];
        var habits=window.__activities=new FlowActivities(db,todo,freedom,message=>testNotices.push(message));
        todo.planner.getFreedom=()=>freedom.plannerToday(habits.store.uid);
        habits.account({uid:'allowed'});
        habits.tasksLoaded();
        var oldTasks=JSON.stringify(todo.tasks);
        var oldScore=freedom.assistantToday('allowed').points;
        var dialog=habits.dialog;
        var clickLabel=label=>[...dialog.querySelectorAll('button')].find(b=>b.textContent===label).click();
        var settled=()=>new Promise(resolve=>setTimeout(resolve,60));
        tc('#activity-open');
        clickLabel('＋ Tạo mới');
        dialog.querySelector('input[type=text]').value='Đọc sách <b>mới</b>';
        dialog.querySelector('select').value='minutes';
        dialog.querySelector('select').onchange();
        dialog.querySelector('input[type=number][step]').value=60;
        clickLabel('Lưu');
    `);
    assert.equal(await evaluate(`(async()=>{
        await settled();
        if(!habits.store.templates.size || !habits.store.linksReady) throw Error(dialog.innerText+' '+JSON.stringify(testNotices));
        return habits.store.templates.size===1 && !dialog.querySelector('b') && dialog.textContent.includes('Sức bền') && habits.store.linksReady;
    })()`),true,'Create a habit without creating a To-do copy');
    for(const [width,height] of [[320,640],[390,844],[1024,640],[1440,900],[2560,1440]]) {
        await resize(width,height);
        assert.equal(await evaluate(`dialog.scrollWidth<=dialog.clientWidth+1 && dialog.getBoundingClientRect().right<=innerWidth`),true,'Habit detail fits '+width);
    }
    await evaluate(`
        var habitId=[...habits.store.templates.keys()][0], habitSource='habit_'+habitId;
        var currentDay=ActivityCore.dayKey();
        clickLabel('Liên kết Freedom');
        dialog.querySelector('select').value='month_0';
        dialog.querySelector('select').onchange();
        dialog.querySelector('input[type=number]').value=20;
        clickLabel('Lưu liên kết');
    `);
    assert.equal(await evaluate(`(async()=>{
        await settled();
        habits.begin(habitSource);
        const result=habits.focusTarget('allowed');
        const valid=result?.source===habitSource && habits.focusTarget('other')===null &&
            tq('#garden-focus-view').getBoundingClientRect().width>0 && !tq('#activity-focus-hint').hidden;
        tc('#tab-todo');
        return valid;
    })()`),true,'Focus selection scoped to the current account');
    assert.equal(await evaluate(`(async()=>{
        await settled();
        tc('#tp-scope [data-scope=today]');
        if(!tq('.act-entry') || habits.store.link(habitSource)?.xp!==20) return false;
        const total = tq('#tp-summary').textContent;
        for (const view of ['board','timeline','list']) {
            tc('#tp-views [data-view='+view+']');
            if (!tq('.act-entry') || !tq('[data-quest]') || total!==tq('#tp-summary').textContent) return false;
        }
        const session={id:'test-a',minutes:25,endsAt:Date.now(),activity:{source:habitSource}};
        await habits.finishFocus('allowed',session);
        await habits.finishFocus('allowed',session);
        const state=()=>ActivityCore.state(habits.store.templates.get(habitId),habits.store.entries,currentDay);
        if(state().amount!==25 || state().done) return false;
        await habits.finishFocus('allowed',{...session,minutes:35,id:'test-b'});
        if(state().amount!==60 || !state().done || habits.store.credits.size!==1) return false;
        const entry=habits.store.entries.get(ActivityCore.key(habitId,currentDay));
        await habits.store.record(habitId,currentDay,{type:'undo',source:entry.changes[0].id});
        if(state().amount!==35 || [...habits.store.credits.values()][0].done) return false;
        await habits.finishFocus('allowed',session);
        if(state().amount!==35) return false;
        await habits.store.record(habitId,currentDay,{type:'add',amount:25});
        if(habits.store.credits.size!==1 || ![...habits.store.credits.values()][0].done) return false;
        return JSON.stringify(todo.tasks)===oldTasks && freedom.assistantToday('allowed').points===oldScore && !testNotices.length;
    })()`),true,'25+35 minutes, replay, undo, XP, original tasks and Freedom score');
    assert.equal(await evaluate(`(async()=>{
        const s=habits.store;
        const manual=freedom.assistantToday('allowed').tasks[0];
        const task=todo.tasks.find(t=>!t.completed);
        const source='task_'+task.id;
        await s.bind(source,task.text,'quest_'+manual.index,0,currentDay);
        await todo.setTodayStatus(task);
        await settled();
        if(!s.credits.get(source)?.done || s.credits.get(source)?.owned) return false;
        await todo.setTodayStatus(todo.tasks.find(t=>t.id===task.id));
        await settled();
        if(s.credits.get(source)?.done || !freedom.assistantToday('allowed').tasks[0].done) return false;
        await s.bind(source,task.text,'',0,currentDay);
        const target=freedom.assistantToday('allowed').tasks.find(q=>!q.done);
        const fresh=await s.saveTemplate(null,{title:'Test',kind:'check',from:currentDay,target:1,schedule:'daily',unit:'lần'});
        await s.bind('habit_'+fresh.id,'Test','quest_'+target.index,0,currentDay);
        for (const view of ['board','timeline','list']) {
            tc('#tp-views [data-view='+view+']');
            if (tq('[data-quest="'+target.index+'"]') || !tq('.act-entry')) return false;
        }
        await s.record(fresh.id,currentDay,{type:'check',checked:true});
        if(freedom.assistantToday('allowed').points!==oldScore+target.xp) return false;
        await s.record(fresh.id,currentDay,{type:'check',checked:false});
        return freedom.assistantToday('allowed').points===oldScore;
    })()`),true,'Manual quest completion survives task undo, linked habit modifies only its own quest');
    assert.equal(await evaluate(`(async()=>{
        const originalClick=HTMLAnchorElement.prototype.click;
        const originalURL=URL.createObjectURL;
        let blob;
        try {
            store.set('users/allowed/data/todos',{items:JSON.parse(oldTasks)});
            HTMLAnchorElement.prototype.click=()=>{};
            URL.createObjectURL=data=>{blob=data;return 'blob:test'};
            await habits.store.exportData(true);
            const {documents}=JSON.parse(await blob.text());
            return documents['users/allowed/data/todos'].items.length===todo.tasks.length &&
                documents['freedom2027/allowed'].planJson===store.get('freedom2027/allowed').planJson &&
                documents['users/allowed/activityTemplates/'+habitId].id===habitId;
        } finally {
            HTMLAnchorElement.prototype.click=originalClick;
            URL.createObjectURL=originalURL;
        }
    })()`),true,'Explicit JSON backup includes existing plan, tasks and new activity paths');
    assert.equal(await evaluate(`(async()=>{
        const stored=habits.store;
        await stored.bind(habitSource,'Đọc sách','',0,currentDay);
        if(stored.link(habitSource) || stored.credits.size!==3) return false;
        habits.account({uid:'allowed-other'});
        tc('#activity-open');
        const empty=!stored.templates.size && !stored.linksReady && !tq('[data-quest]')?.offsetWidth &&
            !dialog.innerText.includes('Freedom');
        const personal=await stored.saveTemplate(null,{title:'Walk',kind:'check',from:currentDay,target:1,schedule:'daily',unit:'lần'});
        await stored.record(personal.id,currentDay,{type:'check',checked:true});
        const beforeRepeat=JSON.stringify(todo.tasks);
        const privateOnly=stored.entries.size===1 && !stored.links.size && !stored.credits.size;
        dialog.close();
        tc('#btn-add-todo');
        const f=tq('#tp-quick form');
        f.querySelector('input[type=text]').value='Monthly report';
        f.querySelectorAll('select')[1].value='monthly';
        f.dispatchEvent(new Event('input',{bubbles:true}));
        f.requestSubmit();
        clickLabel('Lưu');
        await settled();
        const repeat=[...stored.templates.values()].find(t=>t.versions[0].title==='Monthly report');
        if(!repeat || repeat.versions[0].schedule!=='monthly' || repeat.versions[0].kind!=='repeat' ||
            JSON.stringify(todo.tasks)!==beforeRepeat || stored.links.size) throw Error(dialog.innerText);
        const cal=todo.planner.calendar;
        const owner=todo.planner.uid;
        const day=FlowCalendar.day(currentDay);
        const rows=()=>cal.projected(day,day+32,null,'','all',[]).filter(r=>r.activity===repeat.id);
        if(rows().length) throw Error('Cross-account recurrence');
        todo.planner.uid=stored.uid;
        const upcoming=rows();
        todo.planner.uid=owner;
        if(upcoming.length!==2 || upcoming[0].first!==day || upcoming[1].completed) throw Error('Monthly projection');
        habits.account(null);
        clearInterval(habits.watch);
        window.__activities=null;
        todo.planner.getFreedom=()=>freedom.plannerToday('allowed');
        tc('#tp-scope [data-scope=all]');
        return empty && privateOnly;
    })()`),true,'Account swap clears activity details and permissions');
    console.log('Activity browser checks passed.');
};
