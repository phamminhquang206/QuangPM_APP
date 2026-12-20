const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {service}=require('../_calendar/service');
const {fromEvent,fromTask,googleFields,reconcile,scan,policy}=require('../_calendar/sync');
const oauth=require('../_calendar/google');
const task={id:'one',text:'Work',startDate:'2028-02-29T09:00',endDate:'2028-02-29T10:00',calendarBlock:true,
    completed:false,description:'private',subtasks:[{id:'1',text:'private'}],legacy:true,
    reminder:{enabled:true,datetime:'2028-02-29T09:00',frequency:'once',leadMinutes:10,stage:1,lastTriggered:'old'}};
function fake() {
    const events=new Map();
    let rev=0;
    const put=e=>{const result={...e,etag:String(++rev)};events.set(result.id,result);return result;};
    return {events,put,get:async id=>events.get(id),insert:async e=>{assert(!events.has(e.id));return put(e);},
        list:async()=>({items:[...events.values()],nextSyncToken:String(rev)}),
        patch:async(id,etag,patch)=>{const before=events.get(id);assert.equal(before.etag,etag);return put({...before,...patch});}};
}
test('OAuth token store binds to UID and only requests a separate app calendar',()=>{
    process.env.CALENDAR_KEY=crypto.randomBytes(32).toString('base64');
    const sealed=oauth.seal('sensitive','alice');
    assert.equal(oauth.open(sealed,'alice'),'sensitive');
    assert.throws(()=>oauth.open(sealed,'bob'));
    const {pending,url,session}=oauth.begin('alice');
    const q=new URL(url).searchParams;
    assert.equal(pending.session,oauth.digest(session));
    assert.equal(q.get('code_challenge'),oauth.digest(pending.verifier));
    assert.equal(q.get('scope'),'openid email https://www.googleapis.com/auth/calendar.app.created');
});
test('Inclusive day end, time offsets, unsupported guest events and ambiguous schedules',()=>{
    const p=fromTask({...task,startDate:'2028-02-28',endDate:'2028-02-29'});
    assert.equal(googleFields(p).end.date,'2028-03-01');
    assert.deepEqual(fromEvent({...googleFields(p),etag:'1'}),p);
    const e={...googleFields(fromTask(task)),etag:'2',start:{dateTime:'2028-02-29T02:00:00Z'}};
    assert.deepEqual(fromEvent(e),fromTask(task));
    assert.throws(()=>fromEvent({...e,attendees:[{}]}));
    assert.throws(()=>fromTask({...task,startDate:''}));
    for(const mode of ['google','flowhub','both','off']) {
        const plan=policy(task,mode);
        assert.equal(plan.mute,['google','off'].includes(mode));
        assert.equal(plan.reminders.overrides.length,['google','both'].includes(mode)?2:0);
    }
});
test('Cursor expiry restarts scan and partial pages cannot advance the cursor',async()=>{
    const pages=[];
    const list=async({syncToken,pageToken})=>{
        if(syncToken)throw {status:410};
        return pageToken?{items:[2],nextSyncToken:'new'}:{items:[1],nextPageToken:'next'};
    };
    assert.equal(await scan(list,'old',(items,reset)=>pages.push([items,reset])),'new');
    assert.deepEqual(pages,[[[1],true],[[2],false]]);
    await assert.rejects(scan(list,'old',([n])=>{if(n===2)throw Error('partial');}));
});
test('Retry after lost insert response, ETag collision and snooze protection',async()=>{
    const api=fake(),link={eventId:'a',proof:'s',pending:true,base:fromTask(task)};
    await assert.rejects(reconcile({...api,insert:async e=>{await api.insert(e);throw Error('timeout');}},link,task,'google'));
    const result=await reconcile(api,link,task,'google');
    assert.equal(api.events.size,1);assert.ok(result.mute);
    await assert.rejects(reconcile({...api,patch:async()=>{throw {status:412};}},link,{...task,text:'other'},'google'));
    api.put({...api.events.get('a'),end:{dateTime:'2028-02-29T12:00:00+07:00'}});
    await assert.rejects(reconcile(api,link,{...task,reminder:{...task.reminder,datetime:'2028-02-29T09:05'}},'google'),/reminder/);
});
test('Stubbed Google HTTP honours denied consent, refresh, ETag, date range and read-only scopes',async t=>{
    const uid='alice';
    process.env.CALENDAR_KEY=crypto.randomBytes(32).toString('base64');
    const a={calendarId:'sandbox',secret:oauth.seal('refresh',uid)};
    let denied=true,tokens=0,patches=0;
    t.mock.method(globalThis,'fetch',async(url,options)=>{
        if(url==='https://oauth2.googleapis.com/token') {
            if(denied) return Response.json({error:'invalid_grant'},{status:400});
            return Response.json({access_token:'new'+(++tokens)});
        }
        if(tokens===1) return Response.json({},{status:401});
        const resource=new URL(url);
        assert.equal(resource.origin,'https://www.googleapis.com');
        if(resource.pathname.endsWith('/sandbox')) return Response.json({id:'sandbox',timeZone:'Asia/Ho_Chi_Minh'});
        if(options.method==='PATCH') {
            patches++;
            assert.equal(options.headers['If-Match'],'version');
            assert.equal(resource.searchParams.get('sendUpdates'),'none');
            return Response.json({});
        }
        assert.equal(resource.searchParams.get('singleEvents'),'true');
        return Response.json({items:[{id:'i',summary:'Repeat',recurringEventId:'r',
            start:{date:'2028-02-28'},end:{date:'2028-03-01'}},{id:'o',...googleFields(fromTask(task))}]});
    });
    await assert.rejects(oauth.provider(uid,a),/provider/);
    denied=false;
    const api=await oauth.provider(uid,a,async()=>{});
    assert.equal(tokens,2);
    await api.patch('event','version',{summary:'Title'});
    const range={first:'2028-02-28',last:'2028-03-03'};
    await assert.rejects(oauth.overlay(uid,a,{...range,source:'outside'}),/scope/);
    const result=await oauth.overlay(uid,a,range);
    assert.equal(result.events.length,1);
    assert.equal(result.events[0].range.end,'2028-02-29');
    assert.equal((await oauth.overlay(uid,{...a,readOnly:true},{...range,source:'outside'})).events.length,2);
    assert.equal(patches,1);
});
const host=process.env.FIRESTORE_EMULATOR_HOST;
test('Two-way sync preserves legacy data, conflict choices, deleted events and disconnected users',{skip:!host},async()=>{
    assert.match(host,/^(127\.0\.0\.1|localhost):\d+$/);
    const backend=require('node:module').createRequire(require.resolve('../_calendar'));
    const {initializeApp,deleteApp}=backend('firebase-admin/app');
    const {getFirestore}=backend('firebase-admin/firestore');
    const app=initializeApp({projectId:'demo-freedom'}),db=getFirestore(app);
    try {
        const api=fake(),uid='no-freedom',ref=db.doc('users/'+uid+'/data/todos');
        const {run,refFor}=service(db,async()=>api,async()=>{});
        const sync=(action='sync',fields={})=>run(uid,{action,generation:'1',...fields});
        const old={items:[task,{id:'other',text:'Other',unknown:true}],topics:[{id:'legacy'}],extra:42};
        await ref.set(old);
        await assert.rejects(sync(),/stale/);
        await refFor(uid).set({active:true,generation:'1',calendarId:'test',mode:'google',links:[],events:[]});
        await sync();
        assert.equal(api.events.size,0);
        const {links:[link]}=await sync('export',{taskId:'one',preview:fromTask(task)});
        assert.equal(link.status,'ok');
        const event=()=>api.events.get(link.eventId);
        assert.deepEqual(Object.keys(event()).sort(),['end','etag','extendedProperties','id','reminders','start','summary']);
        assert.deepEqual((await ref.get()).data(),old);
        await ref.update({items:[{...task,text:'Local change'},old.items[1]]});
        api.put({...event(),start:{dateTime:'2028-02-29T09:30:00+07:00'}});
        await sync();
        const merged=(await ref.get()).data();
        assert.equal(event().summary,'Local change');
        assert.deepEqual(merged,{...old,items:[{...task,text:'Local change',startDate:'2028-02-29T09:30',
            reminder:{...task.reminder,stage:0,datetime:'2028-02-29T09:30'}},old.items[1]]});
        const rev=event().etag;
        await sync();assert.equal(event().etag,rev);
        await ref.update({items:[{...merged.items[0],text:'A'},old.items[1]]});
        api.put({...event(),summary:'B'});
        const {links:[conflict]}=await sync();
        assert.equal(conflict.status,'conflict');
        await sync('resolve',{taskId:'one',choice:'google',etag:conflict.conflict.etag,here:conflict.conflict.here});
        assert.equal((await ref.get()).data().items[0].text,'B');
        await sync('mode',{mode:'flowhub'});
        assert.deepEqual(event().reminders.overrides,[]);
        api.put({id:'other',...googleFields(fromTask(task))});
        const {events:[entry]}=await sync();
        await sync('import',{eventId:entry.id,etag:entry.etag});
        assert.equal((await ref.get()).data().items.length,3);
        await sync('pause');
        const before=(await ref.get()).data();
        await assert.rejects(sync('auto',{generation:'old'}),/stale/);
        api.events.delete(link.eventId);
        assert.equal((await sync()).paused,true);
        assert.equal((await sync('resume')).links[0].status,'missing');
        await sync();assert.equal(api.events.size,1);
        await sync('disconnect');
        await assert.rejects(sync(),/stale/);
        assert.deepEqual((await ref.get()).data(),before);
        assert.equal((await db.doc('freedom2027/'+uid).get()).exists,false);
    } finally {await deleteApp(app);}
});
