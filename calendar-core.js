// Use civil-day numbers for date arithmetic, including DST boundaries.
(function(root) {
    'use strict';
    const day = s => Date.parse(s.slice(0,10))/86400000;
    const iso = n => new Date(n*86400000).toISOString().slice(0,10);
    const monday = n => n-((n+3)%7+7)%7;
    function month(n,delta=0) {
        const d = new Date(n*86400000);
        return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+delta,1)/86400000;
    }
    function period(n,mode) {
        if (mode==='week') return [monday(n),monday(n)+6];
        return [monday(month(n)),monday(month(n,1)-1)+6];
    }
    const minute = s => Number(s.slice(11,13))*60+Number(s.slice(14,16));
    const textTime = m => String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    function event(t) {
        const a = t.startDate || t.endDate, b = t.endDate || a;
        if (!a || !Number.isInteger(day(a)) || !Number.isInteger(day(b)) || day(a)>day(b)) return null;
        const timed = a.includes('T') && b.includes('T') &&
            ((t.calendarBlock && t.startDate && t.endDate) || !((!t.startDate || a.endsWith('T00:00')) && (!t.endDate || b.endsWith('T23:59'))));
        let first=day(a), last=day(b);
        const start = timed ? minute(a) : 0;
        let end = timed ? minute(b) : 1440;
        if (last>first && end===0) { last--; end=1440; }
        if (first===last && end<=start) end=Math.min(1440,start+30);
        return {task:t,text:t.text,first,last,start,end,timed,completed:!!t.completed};
    }
    function segments(events,n) {
        const rows=events.filter(e=>e.first<=n && e.last>=n).map(e=>({...e,
            start:n===e.first?e.start:0,end:n===e.last?e.end:1440}))
            .sort((a,b)=>Number(a.timed)-Number(b.timed)||a.start-b.start||b.end-a.end);
        let lanes, until=-1;
        for (const row of rows.filter(e=>e.timed)) {
            if (row.start>=until) lanes=[];
            let col=lanes.findIndex(end=>end<=row.start);
            if (col<0) col=lanes.length;
            lanes[col]=row.end;
            row.col=col;
            row.lanes=lanes;
            until=Math.max(until,row.end);
        }
        return rows;
    }
    // A linked event can only replace FlowHub notifications once its exact schedule is acknowledged.
    function notificationPolicy(task,link,mode='google') {
        const r=task.reminder;
        const active=!!(r?.enabled && !r.completed && !task.completed && !r.dismissed);
        if (!link?.connected || !link.managed || !link.linked) return {flowhub:active,google:null};
        const lead=r?.leadMinutes ?? 5;
        const supported=active && !link.error && !link.paused && r.frequency==='once' && task.startDate?.includes('T') &&
            task.startDate===r.datetime && [5,10,15,30].includes(lead);
        const sendGoogle=supported && ['google','both'].includes(mode);
        const google={useDefault:false,overrides:sendGoogle?[lead,0].map(minutes=>({method:'popup',minutes})):[]};
        const confirmed=link.confirmedMode===mode && link.confirmedRevision && link.confirmedRevision===link.revision &&
            link.confirmedTime===task.startDate && link.confirmedLead===lead;
        return {flowhub:active && mode!=='off' && !(mode==='google' && sendGoogle && confirmed),google};
    }
    const api={day,iso,monday,month,period,event,segments,textTime,notificationPolicy};
    if (typeof module==='object' && module.exports) module.exports=api;
    else root.FlowCalendar=api;
})(globalThis);
