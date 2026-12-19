const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../flow-sync.js'),'utf8');

function fixture() {
    const storage = new Map();
    const events = new EventTarget();
    const ctx = {
        structuredClone, queueMicrotask, setTimeout, clearTimeout,
        addEventListener:events.addEventListener.bind(events),
        removeEventListener:events.removeEventListener.bind(events),
        localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
    };
    vm.runInNewContext(source,ctx);
    const listeners = new Set();
    const store = {items:[{id:'a',text:'original',subtasks:[{id:'sub',completed:false}]},{id:'b',text:'B'}]};
    const snap = () => ({metadata:{},exists:true,data:()=>structuredClone(store)});
    const notify = () => listeners.forEach(fn=>fn(snap()));
    let offline = false;
    const ref = {path:'users/test/data/todos',onSnapshot(_,cb) {
        listeners.add(cb);
        cb(snap());
        return () => listeners.delete(cb);
    }};
    let chain = Promise.resolve();
    const db = {runTransaction(fn) {
        const promise = chain.then(async () => {
            if (offline) throw Object.assign(new Error('offline'),{code:'unavailable'});
            const result = await fn({get:snap,set:(_,patch)=>Object.assign(store,structuredClone(patch))});
            notify();
            return result;
        });
        chain = promise.catch(()=>{});
        return promise;
    }};
    const open = () => {
        const ui = {changes:0};
        ui.sync = ctx.FlowSync.watch({db,ref,initial:{items:[]},normalize:d=>d,error:()=>{},
            apply:d=>{ui.value=d;ui.changes++;}});
        return ui;
    };
    return {open,store,storage,events,listeners,api:ctx.FlowSync,disconnect:value=>{offline=value;}};
}

test('two devices merge concurrent edits by task and subtask and unsubscribe on logout',async()=>{
    const f=fixture(), a=f.open(), b=f.open();
    a.value.items[0].text='A';
    b.value.items[0].subtasks[0].completed=true;
    b.value.items.splice(1,1);
    await Promise.all([a.sync.save(a.value), b.sync.save(b.value)]);
    assert.deepEqual(a.value,b.value);
    assert.equal(a.value.items.length,1);
    assert.equal(a.value.items[0].text,'A');
    assert.equal(a.value.items[0].subtasks[0].completed,true);
    a.sync.close();
    const changes=a.changes;
    b.value.items.unshift({id:'new',text:'new'});
    await b.sync.save(b.value);
    assert.equal(a.changes,changes);
    b.sync.close();
    assert.equal(f.listeners.size,0);
});

test('an offline edit survives reload, then merges with a new server item',async()=>{
    const f=fixture(), a=f.open();
    f.disconnect(true);
    a.value.items[0].text='offline';
    const save=a.sync.save(a.value).catch(()=>{});
    await new Promise(resolve=>setImmediate(resolve));
    a.sync.close();
    await save;
    f.store.items.unshift({id:'remote',text:'online'});
    const b=f.open();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(b.value.items[0].text,'offline');
    f.disconnect(false);
    f.events.dispatchEvent(new Event('online'));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.store.items.find(t=>t.id==='a').text,'offline');
    assert.equal(f.store.items.find(t=>t.id==='remote').text,'online');
    assert.equal(f.storage.size,0);
    b.sync.close();
});

test('simultaneous note body changes keep both versions',()=>{
    const {api}=fixture();
    const data=contentHtml=>({items:[{id:'n',contentHtml}]});
    const merged=api.merge(data('old'),data('mine'),data('theirs'),n=>({...n,id:'copy'}));
    assert.equal(merged.items.length,2);
    assert.equal(merged.items[0].contentHtml,'mine');
    assert.equal(merged.items[1].contentHtml,'theirs');
});
