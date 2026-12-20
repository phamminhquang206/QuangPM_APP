(function(root) {
    'use strict';
    const {iso,day,period,monday,month,event,segments,textTime}=root.FlowCalendar;
    const $=id=>document.getElementById(id);
    const now=()=>{
        const d=new Date();
        return day(new Date(+d-d.getTimezoneOffset()*60000).toISOString());
    };
    const dateLabel=n=>iso(n).slice(5).split('-').reverse().join('/');
    const names=['T2','T3','T4','T5','T6','T7','CN'];
    function el(tag,cls,...children) {
        const n=document.createElement(tag);
        n.className=cls;
        n.append(...children);
        return n;
    }
    const box=(cls,...children)=>el('div',cls,...children);
    function button(label,click,cls='') {
        const b=el('button',cls,label);
        b.type='button';
        b.onclick=click;
        return b;
    }
    class CalendarViews {
        constructor(planner) { this.p=planner; }
        reset() {
            this.mode='gantt';
            this.anchor=now();
            this.showActivities=true;
            this.showFreedom=false;
            this.scroll=null;
            this.key=null;
            this.rows=new Map();
            $('tp-calendar').hidden=true;
            this.drag=null;
            $('cal-detail').close();
            $('cal-detail').replaceChildren();
            $('tp-calendar').replaceChildren();
        }
        load(uid) {
            this.key='flowhub_calendar:'+uid;
            if(!this.p.app.tasks.length) this.mode='month';
            try {
                const prefs=JSON.parse(localStorage.getItem(this.key));
                if (['week','month','gantt'].includes(prefs?.mode)) this.mode=prefs.mode;
                this.showActivities=prefs?.activities!==false;
                this.showFreedom=prefs?.freedom===true;
            } catch {}
        }
        update() {
            try {
                localStorage.setItem(this.key,JSON.stringify({mode:this.mode,activities:this.showActivities,freedom:this.showFreedom}));
            } catch {}
            this.p.render();
        }
        create(node,n,range=null) {
            this.anchor=n;
            this.p.quickAdd(node.getBoundingClientRect(),{},range,iso(n));
        }
        projected(first,last,freedom,query,filter,events) {
            const result=[], activities=root.__activities, C=root.ActivityCore;
            const s=activities?.store;
            for(let n=first;n<=last;n++) {
                const date=iso(n), represented=new Set();
                const add=(row,time,finish)=>{
                    if (!row.text.toLocaleLowerCase().includes(query)) return;
                    if (filter==='done' && !row.completed || filter==='open' && row.completed ||
                        filter==='today' && (n!==now() || row.completed) || !['all','done','open','today'].includes(filter)) return;
                    const start=time?Number(time.slice(0,2))*60+Number(time.slice(3)):0;
                    const end=finish?Number(finish.slice(0,2))*60+Number(finish.slice(3)):Math.min(start+30,1440);
                    result.push({...row,first:n,last:n,timed:!!time,start,end});
                };
                if(this.showActivities && s?.ready && s.uid===this.p.uid && C) {
                    for(const t of s.templates.values()) {
                        if(!C.activeOn(t,s.entries,date)) continue;
                        const state=C.state(t,s.entries,date);
                        const rule=state.rule;
                        const target=s.link('habit_'+t.id,date)?.target;
                        if(target) represented.add(target);
                        add({activity:t.id,text:rule.title,completed:state.done},rule.time||rule.reminder,rule.finish);
                    }
                }
                if(this.showFreedom && freedom) {
                    if(s?.linksReady && s.uid===this.p.uid) {
                        for(const e of events) {
                            if(e.first<=n && n<=e.last) {
                                const target=s.link('task_'+e.task.id,date)?.target;
                                if(target) represented.add(target);
                            }
                        }
                    }
                    for(const q of freedom(date)) {
                        if(!represented.has('quest_'+q.index)) add({quest:q,text:q.title,completed:q.done});
                    }
                }
            }
            return result;
        }
        render(tasks,query,filter) {
            const p=this.p, bar=$('tp-calendar');
            this.drag=null;
            const modes=box('cal-modes');
            for(const [id,title] of [['week','Tuần'],['month','Tháng'],['gantt','Gantt']]) {
                const b=button(title,()=>{
                    if(this.mode===id) return;
                    if(id==='gantt') p.origin=p.monthly?this.anchor:monday(this.anchor);
                    this.mode=id;
                    this.update();
                });
                b.dataset.calendar=id;
                b.setAttribute('aria-pressed',String(this.mode===id));
                modes.append(b);
            }
            bar.replaceChildren(modes);
            if(this.mode==='gantt') return;
            const weekly=this.mode==='week';
            const [first,last]=period(this.anchor,this.mode);
            const jump=delta=>{
                this.anchor=!delta?now():weekly?this.anchor+delta*7:month(this.anchor,delta);
                this.update();
            };
            const picker=el('input','cal-date');
            picker.type='date';
            picker.value=iso(this.anchor);
            picker.setAttribute('aria-label','Chọn ngày');
            picker.onchange=()=>{ if(picker.value) { this.anchor=day(picker.value);this.update(); } };
            const label=weekly?dateLabel(first)+' – '+dateLabel(last)+'/'+iso(last).slice(0,4):
                'Tháng '+Number(iso(this.anchor).slice(5,7))+' · '+iso(this.anchor).slice(0,4);
            const nav=box('cal-nav');
            for(const [delta,text,title] of [[-1,'‹','Kỳ trước'],[0,'Hôm nay','Về hôm nay'],[1,'›','Kỳ sau']]) {
                const b=button(text,()=>jump(delta));
                b.setAttribute('aria-label',title);
                nav.append(b);
            }
            bar.append(nav,el('strong','',label),picker);
            const toggle=(name,key)=>{
                const b=button(name,()=>{this[key]=!this[key];this.update();},'cal-source');
                b.setAttribute('aria-pressed',String(this[key]));
                bar.append(b);
            };
            if(root.__activities?.store.ready) toggle('Thói quen & việc lặp','showActivities');
            const freedom=p.getFreedomCalendar?.();
            if(freedom) toggle('Freedom','showFreedom');
            else if($('cal-detail').querySelector('[data-freedom]')) {
                $('cal-detail').close();
                $('cal-detail').replaceChildren();
            }
            const events=tasks.map(event).filter(Boolean);
            events.push(...this.projected(first,last,freedom,query,filter,events));
            if(filter==='all' || filter==='today') {
                for(const e of root.__calendar?.events(iso(first),iso(last))||[]) {
                    if(!e.text.toLocaleLowerCase().includes(query)) continue;
                    const item=event({text:e.text,startDate:e.range.start,endDate:e.range.end,calendarBlock:true});
                    if(!item) continue;
                    if(filter==='today' && (item.first>now() || item.last<now())) continue;
                    events.push({...item,task:null,google:e.id});
                }
            }
            const rows=new Map();
            for(let n=first;n<=last;n++) rows.set(n,segments(events,n));
            this.rows=rows;
            const surface=box('cal-surface');
            p.list.append(surface);
            if(weekly) this.week(surface,rows,first);
            else this.monthGrid(surface,rows,first,last);
            const loose=tasks.filter(t=>!t.startDate && !t.endDate);
            if(loose.length) {
                const tray=el('details','cal-loose',el('summary','','Chưa có lịch · '+loose.length));
                for(const t of loose) tray.append(button(t.text,()=>p.app.openDateModal(t.id)));
                p.list.append(tray);
            }
        }
        detail(n) {
            const d=$('cal-detail'), p=this.p;
            const close=button('Đóng',()=>d.close());
            const add=button('＋ Thêm việc',()=>{d.close();this.create($('tp-calendar'),n);},'tp-link');
            d.replaceChildren(box('tp-between',el('strong','',dateLabel(n)+'/'+iso(n).slice(0,4)),close));
            for (const row of this.rows.get(n)) {
                const item=this.chip(row,n,false);
                if(row.task && !row.completed && root.__activities)
                    d.append(box('tp-between',item,button('Focus',()=>{d.close();root.__activities.begin('task_'+row.task.id);},'tp-focus')));
                else d.append(item);
            }
            d.append(add);
            d.showModal();
        }
        chip(row,n,editable=true) {
            const source=row.google?'Google Calendar':row.quest?'Freedom · +'+row.quest.xp+' XP':row.activity?'Hoạt động':'To-do';
            const title=(row.google?'G · ':'')+(row.completed?'✓ ':'')+(row.timed?textTime(row.start)+' ':'')+row.text;
            const b=button(title,()=>{
                $('cal-detail').close();
                if(row.google) root.__calendar.show();
                else if(row.task) this.p.app.openDateModal(row.task.id);
                else if(row.activity) {
                    if(iso(n)<=root.ActivityCore.dayKey()) root.__activities.detail(row.activity,iso(n));
                    else this.detail(n);
                }
                else if(row.quest) $('tab-freedom').click();
            },'cal-chip');
            if(row.quest) b.dataset.freedom='';
            b.dataset.tint=row.google?1:row.quest?3:row.activity?2:this.p.topic(row.task).color;
            b.title=source+' · '+title+(row.timed?' – '+textTime(row.end):'');
            const status=root.__calendar?.badge(row.task);
            if(status) {
                b.title+=' · '+status;
                b.classList.add('cal-linked');
                if(!status.startsWith('Đã')) b.classList.add('cal-wait');
            }
            b.setAttribute('aria-label',b.title);
            if(row.completed) b.classList.add('cal-done');
            if(!editable && row.activity && iso(n)>root.ActivityCore.dayKey()) {
                b.disabled=true;
                b.append(' · Sắp tới');
            }
            if(!editable) b.prepend(el('small','',source+' · '));
            if(editable && row.task) {
                b.draggable=true;
                b.ondragstart=e=>{
                    this.drag={row,n,edge:this.edge};
                    e.dataTransfer.setData('text/plain',row.task.id);
                };
                b.ondragend=()=>{this.drag=null;};
                b.onpointerdown=e=>{this.edge=e.target.dataset.edge;};
                const grip=side=>{
                    const span=el('span','cal-grip');
                    span.dataset.edge=side;
                    span.title=side==='start'?'Đổi ngày bắt đầu':'Đổi ngày kết thúc';
                    b.append(span);
                };
                if(this.mode==='month' && n===row.first) grip('start');
                if(n===row.last) grip('end');
            }
            return b;
        }
        drop(node,n,minuteAt) {
            node.ondragover=e=>{if(this.drag) e.preventDefault();};
            node.ondrop=e=>{
                if(!this.drag) return;
                e.preventDefault();
                const {row,n:origin,edge}=this.drag, t=row.task;
                this.drag=null;
                if(!this.p.app.tasks.includes(t)) return;
                const timed=minuteAt && row.timed;
                const delta=n-origin;
                const offset=timed ? minuteAt(e)-(edge==='end'?row.end:row.start) : 0;
                if(!delta && !offset) return;
                const shift=(v,last)=>{
                    const value=this.p.dateInput(v,last);
                    if(!value) return '';
                    const m=Number(value.slice(11,13))*60+Number(value.slice(14))+offset;
                    return iso(day(value)+delta+Math.floor(m/1440))+'T'+textTime((m+1440)%1440);
                };
                const start=t.startDate || (edge && t.endDate ? t.endDate.slice(0,10) : '');
                const end=t.endDate || (edge && t.startDate ? t.startDate.slice(0,10) : '');
                const a=edge==='end'?this.p.dateInput(start,false):shift(start,false);
                const b=edge==='start'?this.p.dateInput(end,true):shift(end,true);
                this.p.app.openDateModal(t.id);
                this.p.app.modalStartDate.value=a;
                this.p.app.modalEndDate.value=b;
                if(a && b && a>b) this.p.validateEditor();
            };
        }
        monthGrid(surface,rows,first,last) {
            const grid=box('cal-month');
            const today=now();
            for(const name of names) grid.append(el('strong','cal-weekday',name));
            const limit=innerHeight>1100?5:innerHeight>800?3:2;
            for(let n=first;n<=last;n++) {
                const items=rows.get(n);
                const num=button(String(Number(iso(n).slice(-2))),()=>this.detail(n),'cal-num');
                num.setAttribute('aria-label','Xem ngày '+dateLabel(n));
                const cell=box('cal-cell',num);
                cell.dataset.date=iso(n);
                if(n===today) cell.classList.add('cal-today');
                if(month(n)!==month(this.anchor)) cell.classList.add('cal-muted');
                if(n===this.anchor) cell.classList.add('cal-current');
                const add=button('＋',()=>this.create(cell,n),'cal-plus');
                add.setAttribute('aria-label','Thêm việc '+dateLabel(n));
                cell.append(add);
                cell.onclick=e=>{ if(e.target===cell) this.create(cell,n); };
                this.drop(cell,n);
                for(const row of items.slice(0,limit)) {
                    const b=this.chip(row,n);
                    if(n>row.first) b.classList.add('cal-cont');
                    if(n<row.last) b.classList.add('cal-next');
                    cell.append(b);
                }
                if(items.length>limit) cell.append(button('+'+(items.length-limit)+' việc khác',()=>this.detail(n),'cal-more'));
                if(items.length) cell.append(button(String(items.length),()=>this.detail(n),'cal-badge'));
                grid.append(cell);
            }
            surface.append(grid);
        }
        week(surface,rows,first) {
            const scroll=box('cal-scroll'), grid=box('cal-week');
            const today=now();
            grid.append(box('cal-day','Cả ngày'));
            for(let n=first;n<first+7;n++) {
                const items=rows.get(n).filter(r=>!r.timed);
                const cell=box('cal-day'+(n===today?' cal-today':''),
                    button(names[n-first]+' '+dateLabel(n),()=>this.detail(n),'cal-num'));
                this.drop(cell,n);
                for(const r of items.slice(0,2)) cell.append(this.chip(r,n));
                if(items.length>2) cell.append(button('+'+(items.length-2)+' việc',()=>this.detail(n),'cal-more'));
                cell.append(button('＋',()=>this.create(cell,n),'cal-add'));
                grid.append(cell);
            }
            const axis=box('cal-axis');
            for(let h=0;h<24;h++) axis.append(el('span','',textTime(h*60)));
            grid.append(axis);
            for(let n=first;n<first+7;n++) {
                const col=box('cal-column'+(n===today?' cal-today':''));
                col.dataset.date=iso(n);
                const at=e=>Math.max(0,Math.min(1425,Math.round((e.clientY-col.getBoundingClientRect().top)/col.clientHeight*96)*15));
                this.drop(col,n,at);
                col.onpointerdown=e=>{
                    if(e.target!==col || e.button!==0 || !e.isPrimary) return;
                    const origin=at(e), draft=box('cal-draft');
                    col.setPointerCapture(e.pointerId);
                    col.append(draft);
                    let start,end;
                    const paint=m=>{
                        start=Math.min(m,origin);
                        end=Math.min(1439,m===origin?origin+30:Math.max(origin,m));
                        draft.style.top=start/14.4+'%';
                        draft.style.height=(end-start)/14.4+'%';
                        draft.textContent=textTime(start)+'–'+textTime(end);
                    };
                    paint(origin);
                    col.onpointermove=v=>paint(at(v));
                    col.onpointerup=col.onpointercancel=col.onlostpointercapture=v=>{
                        col.onpointermove=col.onpointerup=col.onpointercancel=col.onlostpointercapture=null;
                        if(v.type==='pointerup' && col.isConnected) this.create(draft,n,{start,end});
                        draft.remove();
                    };
                };
                for(const r of rows.get(n).filter(t=>t.timed)) {
                    const b=this.chip(r,n);
                    b.style.top=r.start/14.4+'%';
                    b.style.height=(r.end-r.start)/14.4+'%';
                    b.style.left=r.col*100/r.lanes.length+'%';
                    b.style.width='calc('+100/r.lanes.length+'% - 2px)';
                    col.append(b);
                }
                if(n===today) {
                    const stamp=new Date();
                    const mark=box('cal-now');
                    mark.style.top=(stamp.getHours()*60+stamp.getMinutes())/14.4+'%';
                    col.append(mark);
                }
                grid.append(col);
            }
            scroll.append(grid);
            surface.append(scroll);
            scroll.scrollTop=this.scroll?.first===first?this.scroll.top:axis.offsetTop+7*axis.clientHeight/24;
            scroll.scrollLeft=this.scroll?.first===first?this.scroll.left:Math.max(0,grid.children[1+this.anchor-first].offsetLeft-axis.offsetWidth);
            scroll.onscroll=()=>{ if(scroll.isConnected) this.scroll={first,top:scroll.scrollTop,left:scroll.scrollLeft}; };
        }
    }
    root.CalendarViews=CalendarViews;
})(globalThis);
