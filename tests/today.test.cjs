const { test } = require('node:test');
const assert = require('node:assert/strict');
const { todayRows } = require('../todo-planner.js');
const { dailyQuests, dayScore } = require('../freedom.js');

test('Today selects personal work once with no Freedom or task migration', () => {
    const tasks = [
        { id: 1, endDate:'2027-01-01' },
        { id: 2, startDate:'2027-01-02', endDate:'2027-01-04' },
        { id: 3, startDate:'2027-01-02', completed:true },
        { id: 4, endDate:'2027-01-04T09:00', completed:true },
        { id: 5, endDate:'2027-01-06', startDate:'2027-01-03' },
        { id: 6, endDate:'2027-01-06' },
        { id: 7, reminder:{ enabled:true } },
        { id: 8, completed:true, endDate:'2027-01-01' },
        { id: 9, startDate:'2027-01-04' },
        { id: 10 }
    ];
    const before = structuredClone(tasks);
    const rows = todayRows(tasks, null, '2027-01-04', task =>
        [2,7].includes(task.id) ? new Date(2027,0,4,9).getTime() : null);
    assert.deepEqual(rows.map(t=>t.id),[1,2,4,5,7,9]);
    assert.deepEqual(tasks,before);
});

test('Two weeks of projections preserve original indices, rest overrides and XP', () => {
    const daily = [['Ngủ',25],['Làm việc',30],['Học',20],['Vận động',15],['Đọc',10]];
    const plan = {daily,reference:{week:{tables:[[['Thứ 2','Tiếng Anh','SQL']]]}}};
    const tasks = [{id:'0',text:'Ngủ',startDate:'2027-01-01',subtasks:[{id:'s',completed:false}]}];
    const days = Array.from({length:14},(_,i)=>({
        done:{0:true,1:true,2:false},sleep:0,mood:null,note:'Ngày '+i,
        ...(i===0 ? {rest:true} : i===6 ? {rest:false} : {})
    }));
    const before = structuredClone({tasks,plan,days});
    days.forEach((record,i)=>{
        const date = '2027-01-' + String(i+4).padStart(2,'0');
        const rest = [0,5,12,13].includes(i);
        const quests = dailyQuests(plan,date,record).filter(q=>!q.off);
        const rows = todayRows(tasks,{tasks:quests},date);
        assert.equal(rows[0].id,'0');
        assert.deepEqual(rows.slice(1).map(t=>t.quest.index),rest?[0,2,3,4]:[0,1,2,3,4]);
        if (i%7===0) assert.equal(rows.find(t=>t.quest?.index===2).text,'Buổi sáng · Tiếng Anh');
        assert.deepEqual(dayScore(daily,record,date),rest?[25,70]:[55,100]);
    });
    assert.deepEqual({tasks,plan,days},before);
});
