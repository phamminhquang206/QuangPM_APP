const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');

function fixture(url = 'https://example.workers.dev') {
    const controls = {};
    const calls = [], storage = new Map();
    let installed = null;
    const reg = { pushManager: {
        getSubscription:async () => installed,
        subscribe:async () => installed = { endpoint:'https://example.org/device', unsubscribe:async () => {installed=null;} }
    }};
    const window = {FLOWHUB_PUSH_URL:url,addEventListener(){},PushManager:{},Notification:{permission:'granted',requestPermission:async ()=>'granted'}};
    const context = {
        window, document:{querySelector:id => controls[id] = {setAttribute(k,v){this[k]=v;}}},
        localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
        navigator:{onLine:true,serviceWorker:{ready:Promise.resolve(reg),getRegistration:async()=>reg}},
        Notification:window.Notification, atob, AbortSignal, clearTimeout, setTimeout,
        fetch:async (input,opts)=>{
            const route=new URL(input).pathname;
            calls.push(route);
            if(route!=='/key') assert.equal(opts.headers.Authorization,'Bearer test');
            return Response.json({key:'AAAA',active:!!installed});
        }
    };
    vm.runInNewContext(read('todo-push.js'),context);
    return {app:window.todoPush,controls,calls,installed:()=>installed};
}

const user={uid:'abc',getIdToken:async()=>'test'};
test('device opt in, test, sync, opt out and logout',async()=>{
    const {app,controls,calls,installed}=fixture();
    await app.accountChanged(user);
    const toggle=controls['#todo-push-toggle'];
    assert.equal(app.active(),false);
    await toggle.onclick();
    assert.equal(app.active(),true);
    assert.equal(toggle['aria-checked'],'true');
    await controls['#todo-push-test'].onclick();
    await app.sync();
    await toggle.onclick();
    assert.equal(installed(),null);
    assert.equal(app.active(),false);
    assert.deepEqual(calls,['/sync','/key','/enable','/test','/sync','/disable']);
    await toggle.onclick();
    await app.logout();
    assert.equal(installed(),null);
    assert.equal(calls.at(-1),'/disable');
});
test('no external request before setup',async()=>{
    const {app,controls,calls}=fixture('');
    await app.accountChanged(user);
    await app.sync();
    assert.equal(controls['#todo-push-toggle'].disabled,true);
    assert.deepEqual(calls,[]);
});
test('push shows one notification and opens Todo with no live window',async()=>{
    const handlers={}, shown=[], opened=[];
    const self={addEventListener:(event,fn)=>handlers[event]=fn,registration:{scope:'https://example.org/app/',showNotification:(...args)=>shown.push(args)}};
    vm.runInNewContext(read('sw.js'),{self, importScripts(){}, URL, clients:{matchAll:async()=>[],openWindow:url=>opened.push(url)}});
    const emit = (type,params)=>new Promise(resolve=>handlers[type]({...params,waitUntil:resolve}));
    await emit('push',{data:{json:()=>({title:'Đến giờ',body:'Test',at:123})}});
    assert.equal(shown.length,1);
    assert.equal(shown[0][1].body,'Test');
    await emit('notificationclick',{notification:{close(){},data:shown[0][1].data}});
    assert.deepEqual(opened,['./#todo']);
});

test('foreground reminders use only Web Push, including during session restore',async()=>{
    const {app,controls}=fixture();
    await app.accountChanged(user);
    await controls['#todo-push-toggle'].onclick();
    const signals=[];
    const task={id:'task',text:'Check',reminder:{enabled:true}};
    function TodoList(){}
    const source=read('app.js');
    vm.runInNewContext(source.slice(source.indexOf('    TodoList.prototype._triggerReminderStage ='),
        source.indexOf('    TodoList.prototype._showReminderAlertModal =')),{
        TodoList, window:{todoPush:app},t:k=>k, playChime:()=>signals.push('chime'),
        PwaManager:{showToast:()=>signals.push('toast')},showSystemNotification:()=>signals.push('system')
    });
    const todo=Object.assign(new TodoList(),{tasks:[task],_getTaskTargetMs:()=>Date.now(),
        _showReminderAlertModal:()=>signals.push('modal')});
    for(const stage of [1,2,3]) todo._triggerReminderStage(task,stage);
    assert.deepEqual(signals,[]);
    const pending=app.accountChanged(user);
    const restoring=app.restoring();
    assert.ok(restoring);
    todo._triggerReminderStage(task,2);
    await pending;
    await restoring;
    assert.deepEqual(signals,[]);
    await controls['#todo-push-toggle'].onclick();
    todo._triggerReminderStage(task,2);
    assert.deepEqual(signals,['chime','modal','toast','system']);
});
