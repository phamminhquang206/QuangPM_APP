// Pure calendar and ledger functions. A saved day never changes timezone.
(function (root) {
    'use strict';
    const calendar = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short'});
    const dayKey = (time = Date.now()) => calendar.format(time);
    const date = day => new Date(day + 'T00:00:00Z');
    const shift = (day,n) => new Date(+date(day) + n * 86400000).toISOString().slice(0,10);
    const weekday = day => date(day).getUTCDay();
    const monday = day => shift(day,-((weekday(day)+6)%7));
    const month = day => day.slice(0,7) + '-01';
    const flexible = rule => ['week','month'].includes(rule?.schedule);
    const version = (template,day) => template?.versions.findLast(v => v.from <= day);
    function nextPeriod(rule,day) {
        if (rule.schedule === 'week') return shift(monday(day),7);
        if (rule.schedule === 'month') return month(shift(month(day),32));
        return shift(day,1);
    }
    function scheduled(rule,day) {
        if (!rule || rule.archived || day < rule.from || (rule.until && day>rule.until)) return false;
        if (rule.schedule === 'weekly') return weekday(day)===weekday((rule.anchor || rule.from));
        if (rule.schedule === 'monthly') {
            const last = date(month(shift(month(day),32))).getTime()-86400000;
            return Number(day.slice(8))===Math.min(Number((rule.anchor || rule.from).slice(8)),new Date(last).getUTCDate());
        }
        if (rule.schedule === 'days') return rule.days.includes(weekday(day));
        if (rule.schedule === 'interval') return ((date(day)-date(rule.anchor))/86400000) % rule.every === 0;
        return true;
    }
    const key = (id,day) => id + '_' + day;
    function value(entry) {
        return Math.round((entry?.changes || []).reduce((n,c)=>n+(c.voided ? 0 : c.amount),0)*1000)/1000;
    }
    function state(template,entries,day) {
        const rule = version(template,day);
        const entry = entries.get(key(template.id,day));
        const amount = value(entry);
        const goal = rule?.target || 1;
        const rest = !!entry?.rest;
        const failed = !!entry?.failed;
        const due = scheduled(rule,day) && !rest;
        const ratio = failed || entry?.reopened ? 0 : Math.min(1,amount/goal);
        return {rule,entry,amount,goal,rest,failed,due,ratio,done:due && ratio===1};
    }
    // Changes are appended, or explicitly reversed. Focus receipts keep their
    // stable IDs even after undo, so a retried session cannot credit twice.
    function applyChange(previous,rule,id,day,change) {
        if (!scheduled(rule,day)) throw Error('Ngoài lịch thực hiện.');
        const record = previous || {id,day,title:rule.title,target:rule.target,unit:rule.unit,changes:[],rev:0};
        if (record.changes.some(c=>c.id===change.id)) return record;
        if (change.rev != null && record.rev !== change.rev) throw Error('Tiến độ đã thay đổi. Hãy mở lại và kiểm tra.');
        const changes = record.changes.slice();
        const result = {...record,changes,rev:record.rev+1};
        if (change.type==='add') {
            if (!Number.isFinite(change.amount) || change.amount<=0) throw Error('Số lượng phải lớn hơn 0.');
            if (record.rest && change.focus) return record;
            changes.push({id:change.id,amount:change.amount,focus:!!change.focus});
            result.failed = result.rest = result.reopened = false;
        } else if (change.type==='undo') {
            const i = changes.findIndex(c=>c.id===change.source && !c.voided);
            if (i<0) return record;
            changes[i] = {...changes[i],voided:true};
        } else if (change.type==='rest') {
            result.rest = change.checked;
        } else if (change.type==='note') {
            result.note = change.text.slice(0,500);
        } else if (change.type==='fail') {
            result.failed = change.checked;
            result.rest = false;
        } else if (change.type==='check') {
            result.rest = result.failed = false;
            result.reopened = !change.checked;
            const amount = rule.target - value(record);
            if (change.checked && amount>0) changes.push({id:change.id,amount,focus:false});
        } else throw Error('Thao tác không hợp lệ.');
        return result;
    }
    function periods(template,entries,first,last) {
        const result = [];
        for(let d=first;d<=last;d=shift(d,1)) {
            const s = state(template,entries,d);
            if (!s.due) continue;
            const rule = s.rule;
            const flex = flexible(rule);
            const start = rule.schedule==='week' ? monday(d) : rule.schedule==='month' ? month(d) : d;
            let row = result.at(-1);
            if (row?.start !== start || row.from !== rule.from) {
                row = {start,from:rule.from,end:shift(nextPeriod(rule,d),-1),goal:flex?rule.every:1,count:0,ratio:0,days:[]};
                result.push(row);
            }
            row.days.push(d);
            row.count += Number(s.done);
            row.ratio = Math.min(1,row.ratio + s.ratio/row.goal);
            row.done = row.count >= row.goal;
            if (!row.done) row.ratio = Math.min(.999,row.ratio);
        }
        return result;
    }
    function stats(template,entries,last,first = template.versions[0].from) {
        const rows = periods(template,entries,first,last);
        let streak=0,best=0,weight=0,score=0,count=0;
        for (const r of rows) {
            if (r.done) {
                count++;
                best = Math.max(best,++streak);
            } else if (r.end < last) streak=0;
            const age = Math.max(0,(date(last)-date(r.end))/86400000);
            if (age<90) {
                const w = 0.5 ** (age/12);
                weight += w;
                score += r.ratio*w;
            }
        }
        return {streak,best,count,total:rows.length,rate:rows.length?Math.round(100*count/rows.length):null,
            strength:weight?Math.round(100*score/weight):null};
    }
    function quota(template,entries,day) {
        const rule=version(template,day);
        if (!flexible(rule)) return null;
        return periods(template,entries,rule.schedule==='week'?monday(day):month(day),day).at(-1);
    }
    function activeOn(template,entries,day) {
        const s = state(template,entries,day);
        if (!s.due) return false;
        return !!s.entry || !quota(template,entries,day)?.done;
    }
    function perfect(templates,entries,day) {
        const due = templates.filter(t=>activeOn(t,entries,day));
        return due.length ? due.every(t=>state(t,entries,day).done) : null;
    }
    const api={dayKey,shift,weekday,monday,month,nextPeriod,version,scheduled,flexible,key,state,applyChange,stats,quota,activeOn,perfect};
    if (typeof module==='object' && module.exports) module.exports=api;
    else root.ActivityCore=api;
})(globalThis);
