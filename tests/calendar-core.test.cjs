const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../activity-core.js');
const K=require('../calendar-core.js');

test('Recurring tasks keep independent receipts and an inclusive end date',()=>{
    const rule={kind:'repeat',title:'Rent',schedule:'monthly',from:'2027-01-31',anchor:'2027-01-31',until:'2028-03-31',target:1};
    const t={id:'rent',versions:[rule]};
    for(const d of ['2027-01-31','2027-02-28','2027-03-31','2028-02-29','2028-03-31'])
        assert.ok(C.scheduled(rule,d),d);
    for(const d of ['2026-12-31','2027-03-28','2028-02-28','2028-04-30'])
        assert.ok(!C.scheduled(rule,d),d);
    const receipt=C.applyChange(null,rule,t.id,rule.from,{type:'check',checked:true,id:'first'});
    const entries=new Map([[C.key(t.id,rule.from),receipt]]);
    const original=structuredClone(entries);
    t.versions.push({...rule,from:'2027-02-01',title:'Updated'});
    assert.equal(C.state(t,entries,rule.from).rule.title,'Rent');
    assert.equal(C.state(t,entries,rule.from).done,true);
    assert.equal(C.state(t,entries,'2027-02-28').done,false);
    assert.deepEqual(entries,original);
    for(const [schedule,offsets] of [['daily',[0,1,2,3,4,5,6,7]],['weekly',[0,7]],['month',[0,1,2,3,4,5,6,7]]])
        assert.deepEqual(Array.from({length:8},(_,i)=>i).filter(i=>C.scheduled({...rule,schedule},C.shift(rule.from,i))),offsets);
});

test('Week and month boundaries, midnight, overlapping and adjoining time ranges',()=>{
    assert.deepEqual(K.period(K.day('2027-01-01'),'week').map(K.iso),['2026-12-28','2027-01-03']);
    assert.deepEqual(K.period(K.day('2025-03-01'),'month').map(K.iso),['2025-02-24','2025-04-06']);
    const d='2028-02-29', n=K.day(d);
    const task=(a,b)=>K.event({startDate:d+'T'+a,endDate:d+'T'+b});
    const events=[task('08:00','09:00'),task('08:30','09:30'),task('09:30','10:00'),
        K.event({startDate:d+'T23:45',endDate:'2028-03-01T00:00'})];
    assert.deepEqual(K.segments(events,n).map(r=>r.lanes.length),[2,2,1,1]);
    assert.deepEqual(K.segments(events,n+1),[]);
    assert.equal(K.event({endDate:d+'T23:59'}).timed,false);
    assert.equal(K.event({}),null);
});

test('Only a confirmed Google reminder for the same revision can replace local delivery',()=>{
    const startDate='2027-01-31T09:00';
    const t={startDate,reminder:{enabled:true,frequency:'once',datetime:startDate,leadMinutes:10}};
    const link={connected:true,managed:true,linked:true,confirmedMode:'google',confirmedRevision:3,revision:3,confirmedTime:startDate,confirmedLead:10};
    for(const patch of [{connected:false},{managed:false},{linked:false}])
        assert.deepEqual(K.notificationPolicy(t,{...link,...patch}),{flowhub:true,google:null});
    for(const patch of [{error:'expired'},{paused:true},{confirmedMode:'flowhub'},{revision:4},{confirmedTime:''},{confirmedLead:5}])
        assert.ok(K.notificationPolicy(t,{...link,...patch}).flowhub);
    for(const [mode,flowhub,minutes] of [['google',false,[10,0]],['both',true,[10,0]],['flowhub',true,[]],['off',false,[]]]) {
        const p=K.notificationPolicy(t,link,mode);
        assert.equal(p.flowhub,flowhub);
        assert.deepEqual(p.google,{useDefault:false,overrides:minutes.map(minutes=>({method:'popup',minutes}))});
    }
    assert.deepEqual(K.notificationPolicy({...t,completed:true},link).google.overrides,[]);
});
