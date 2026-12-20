const assert=require('node:assert/strict');
module.exports=async({read,evaluate,resize})=>{
    await resize(390,844);
    await evaluate(`
        window.FLOWHUB_CALENDAR_URL='https://calendar.invalid';
        ${read('calendar-client.js')}
    `);
    assert.equal(await evaluate(`(async()=>{
        const original=window.fetch,c=window.__calendar,d=tq('#google-dialog');
        const user={uid:'calendarTest',getIdToken:async()=>'fake'};
        const local=JSON.stringify(todo.tasks),requests=[];
        const task=todo.tasks.find(t=>t.calendarBlock);
        const stamp=task.startDate.slice(0,10);
        const event={text:'<img src=x> Google',id:'one',range:{start:stamp,end:stamp}};
        const data={email:'demo@example.test',mode:'google',connected:true,events:[event],links:[],generation:'1',autoKey:'key',autoNew:true};
        const wait=()=>new Promise(resolve=>setTimeout(resolve,60));
        try {
            window.fetch=async(url,req)=>{
                const body=JSON.parse(req.body);
                requests.push(body);
                if(body.action==='mode') data.mode=body.mode;
                return Response.json(data);
            };
            c.account(user,todo);
            await wait();
            if(requests.length) throw Error('Unconnected request');
            tc('#google-open');
            await wait();
            if(!d.open || d.querySelector('img') || !d.innerText.includes(event.text) ||
                d.scrollWidth>d.clientWidth+1) throw Error(d.innerText);
            const select=d.querySelector('select');
            select.value='both';select.onchange();await wait();
            if(requests[1].mode!=='both') throw Error('mode');
            const picker=d.querySelectorAll('select')[1];
            picker.value=task.id;picker.onchange();
            [...d.querySelectorAll('button')].find(b=>b.innerText==='Xuất việc').click();
            await wait();
            if(requests[2].preview.text!==task.text || JSON.stringify(requests).includes('subtasks')) throw Error('preview');
            d.close();
            tc('[data-calendar=month]');
            if(![...document.querySelectorAll('.cal-chip')].some(n=>n.textContent.includes(event.text)) &&
                ![...todo.planner.calendar.rows.values()].flat().some(r=>r.google)) throw Error('event');
            todo.openDateModal(task.id);
            if(tq('#calendar-task-check').checked) throw Error('Old task selected automatically');
            todo.closeDateModal();
            todo.planner.quickAdd(null,{}, {start:540,end:600},stamp);
            const sync=tq('#tp-quick .tp-google input');
            if(!sync.checked || !sync.offsetWidth) throw Error('Missing Google default');
            sync.click();
            tq('#tp-quick input[type=text]').value='Local';
            tq('#tp-quick input[type=text]').dispatchEvent(new Event('input',{bubbles:true}));
            tc('#tp-quick .tp-link');
            if(tq('#calendar-task-check').checked) throw Error('Lost opt out');
            const fresh={...task,id:'new'};
            c.mark(fresh);
            if(fresh.calendarAuto) throw Error('Opt out');
            tq('#calendar-task-check').click();
            c.mark(fresh);
            if(fresh.calendarAuto!=='key' || !c.badge(fresh)) throw Error('New event');
            todo.closeDateModal();
            tc('#google-open');
            c.account({uid:'other'},todo);
            await wait();
            if(d.open || d.innerText || c.events().length || c.muted(task)) throw Error('stale session');
            requests.length=0;
            data.sessionOnly=false;
            data.needsUpgrade=true;
            c.account(user,todo);
            await new Promise(resolve=>setTimeout(resolve,1000));
            if(!c.options().needsLogin || requests.some(r=>r.action==='auto')) throw Error('Missing upgrade guard');
            data.needsUpgrade=false;
            requests.length=0;
            c.account(user,todo);
            await new Promise(resolve=>setTimeout(resolve,1100));
            if(c.options().needsLogin || requests[0]?.action!=='status' || !requests.some(r=>r.action==='auto')) throw Error('Restore failed');
            return local===JSON.stringify(todo.tasks);
        } finally {
            c.account(null,todo);window.fetch=original;
            localStorage.removeItem('flowhub_calendar_connected:calendarTest');
            delete window.__calendar;
        }
    })()`),true,'Google Calendar preview, notifications, event isolation and mobile panel');
};
