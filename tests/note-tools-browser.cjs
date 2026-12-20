const assert = require('node:assert/strict');
module.exports = async function ({evaluate,send,sessionId}) {
    await evaluate(`
        window.btn = (text, root=lib.modalContainer) => {
            const b = [...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text && b.offsetWidth);
            if(!b) throw Error('Missing button '+text);
            b.click();
        };
        window.ed=lib.contentEditor;
        window.tbl=()=>ed.querySelector('table');
        window.pick=(r,c)=>tbl().rows[r].cells[c].click();
        window.pasteGrid=(text,html='')=>{
            let data=new DataTransfer();
            data.setData('text/plain',text);
            if(html) data.setData('text/html',html);
            ed.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
        };
        window.gridText=()=>[...tbl().rows].map(row=>[...row.cells].map(c=>c.textContent).join(',')).join(';');
        lib._openModal(null);
        ed.focus(); btn('Bảng');
    `);
    const settle = () => evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const pos = selector => evaluate(`(() => {
        const n = ${selector}, rect=n.getBoundingClientRect();
        const x=rect.left+rect.width/2, y=rect.top+rect.height/2;
        return {x,y,hit:n.contains(document.elementFromPoint(x,y))};
    })()`);
    const pointer = async (touch, phase, x, y) => {
        if (touch) await send('Input.dispatchTouchEvent',{
            type:['touchStart','touchMove','touchEnd'][phase],touchPoints:phase===2?[]:[{x,y}]
        },sessionId);
        else await send('Input.dispatchMouseEvent',{
            type:['mousePressed','mouseMoved','mouseReleased'][phase],x,y,button:phase===1?'none':'left',buttons:phase===2?0:1,clickCount:phase===1?0:1
        },sessionId);
    };
    await send('Emulation.setTouchEmulationEnabled',{enabled:true},sessionId);
    for (const [width,height] of [[390,844],[1024,640]]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true},sessionId);
        await settle();
        const cell = i => pos("document.querySelector('.nt-matrix').children[" + i + "]");
        const start = await cell(10), end = await cell(42);
        assert.ok(start.hit && end.hit);
        await pointer(true,0,start.x,start.y);
        await pointer(true,2,start.x,start.y);
        await settle();
        const size = () => evaluate("[...document.querySelectorAll('.nt-dialog input[type=number]')].map(n=>+n.value)");
        assert.deepEqual(await size(),[3,2]);
        await pointer(true,0,start.x,start.y);
        await pointer(true,1,end.x,end.y);
        await pointer(true,2,end.x,end.y);
        await settle();
        assert.deepEqual(await size(),[3,2],'Swiping across the grid preserves tapped dimensions');
        await evaluate("document.querySelector('.nt-dialog').close(); btn('Bảng')");
    }
    await send('Emulation.setTouchEmulationEnabled',{enabled:false},sessionId);
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false},sessionId);
    await settle();
    assert.deepEqual(await evaluate(`(() => {
        const grid = document.querySelector('.nt-matrix');
        const hover = i => grid.children[i].dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));
        const count = () => grid.querySelectorAll('.on').length;
        hover(9);
        const preview = count();
        const cols = document.querySelector('.nt-dialog input[type=number]');
        cols.value = 5;
        cols.dispatchEvent(new Event('input'));
        hover(47);
        const typed = count();
        grid.children[0].click();
        hover(47);
        const locked = count();
        grid.querySelector('[aria-label="4 cột, 3 hàng"]').click();
        [27,35,43].forEach(hover);
        return [preview,typed,locked,count()];
    })()`),[4,10,1,12], 'Mouse movement preserves typed and clicked sizes, including reselection');
    await evaluate("btn('Chèn bảng')");
    assert.deepEqual(await evaluate('[tbl()?.rows.length,tbl()?.rows[0].cells.length]'),[3,4]);
    await evaluate(`lib._focusEditorNode(tbl().rows[0].cells[0]); pasteGrid('A\\tB\\tC\\tD\\n1\\t2\\t3\\t4\\n5\\t6\\t7\\t8\\n9\\t10\\t11\\t12');
        lib._flushDraft(); window.tableId=lib.editingNoteId;`);
    const original='A,B,C,D;1,2,3,4;5,6,7,8;9,10,11,12';
    assert.equal(await evaluate('gridText()'), original);
    assert.equal(await evaluate(`pick(1,1);btn('Chọn vùng');pick(1,2);btn('Tùy chọn');btn('Cột');btn('Xóa cột');
        ed.querySelectorAll('[data-nt-mark=danger]').length`),8);
    assert.equal(await evaluate("btn('Xác nhận xóa');gridText()"),'A,D;1,4;5,8;9,12');
    assert.equal(await evaluate("btn('↶');gridText()"),original);
    assert.equal(await evaluate("btn('↷');gridText()"),'A,D;1,4;5,8;9,12');
    assert.equal(await evaluate(`btn('↶');pick(1,2);btn('Chọn vùng');pick(2,2);btn('Tùy chọn');btn('Xóa hàng');btn('Xác nhận xóa');gridText()`),'A,B,C,D;9,10,11,12');
    assert.equal(await evaluate(`btn('↶');pick(1,1);btn('Chọn vùng');pick(2,2);btn('Tùy chọn');btn('Ô');btn('Gộp ô');
        lib._flushDraft();lib._openModal(tableId);tbl().rows[1].cells[1].rowSpan`),2);
    assert.equal(await evaluate(`pick(1,1);btn('Tùy chọn');btn('Ô');btn('Tách ô');tbl().rows[2].cells.length`),4);
    assert.equal(await evaluate(`lib._flushDraft();!noteWrite.items.find(n=>n.id===tableId).contentHtml.includes('data-nt-')`),true);
    await evaluate(`window.confirm=()=>true;document.getElementById('note-colors').click();btn('Lịch sử phiên bản')`);
    assert.equal(await evaluate('document.querySelector(".nt-dialog select").options.length > 0'),true);
    await evaluate(`document.querySelector('.nt-dialog select').selectedIndex=document.querySelector('.nt-dialog select').options.length-1;btn('Khôi phục')`);
    assert.equal(await evaluate('gridText()'),original);
    // Direct table controls must work without opening the top panel or editing the note.
    for (const touch of [false,true]) {
        if (touch) {
            await send('Emulation.setTouchEmulationEnabled',{enabled:true},sessionId);
            await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true},sessionId);
        }
        for (const row of [true,false]) {
            await evaluate("pick(1,1);tbl().rows[1].cells[1].scrollIntoView({block:'center'})");
            await settle();
            const grip=await pos("document.querySelectorAll('.nt-grip')["+(row?0:1)+"]");
            assert.equal(grip.hit,true,'Grip is reachable');
            const dest=await pos(row?'tbl().rows[3].cells[1]':'tbl().rows[1].cells[2]');
            const x=row?grip.x:dest.x, y=row?dest.y:grip.y;
            if(!touch)await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:grip.x,y:grip.y},sessionId);
            await pointer(touch,0,grip.x,grip.y);
            await pointer(touch,1,(x+grip.x)/2,(y+grip.y)/2);
            await pointer(touch,1,x,y);
            await settle();
            assert.equal(await evaluate("!document.querySelector('.nt-drop').hidden"),true,'Show drop position');
            await pointer(touch,2,x,y);
            await settle();
            assert.equal(await evaluate('gridText()'),row?'A,B,C,D;5,6,7,8;9,10,11,12;1,2,3,4':'A,C,B,D;1,3,2,4;5,7,6,8;9,11,10,12');
            assert.equal(await evaluate("!document.querySelector('.nt-quick').hidden && !document.querySelector('.nt-panel').childElementCount"),true);
            assert.equal(await evaluate("btn('↶');gridText()"),original);
        }
        await evaluate("pick(1,1)");
        await settle();
        const corner=await pos("document.querySelector('.nt-all')");
        assert.equal(corner.hit,true);
        await pointer(touch,0,corner.x,corner.y);
        await pointer(touch,2,corner.x,corner.y);
        await settle();
        assert.equal(await evaluate("ed.querySelectorAll('[data-nt-mark]').length"),16,'Select all cells');
        assert.equal(await evaluate("btn('Xóa');ed.querySelectorAll('[data-nt-mark=danger]').length"),16);
        assert.equal(await evaluate("btn('Hủy');gridText()"),original);
        assert.equal(await evaluate("btn('Xóa');btn('Xác nhận xóa');tbl()"),null);
        assert.equal(await evaluate("btn('↶');gridText()"),original);
        await evaluate("pick(1,1);document.querySelector('.nt-grip').click()");
        await settle();
        await evaluate("btn('Xóa');btn('Xác nhận xóa')");
        assert.equal(await evaluate('gridText()'),'A,B,C,D;5,6,7,8;9,10,11,12');
        assert.equal(await evaluate("btn('↶');gridText()"),original);
    }
    await send('Emulation.setTouchEmulationEnabled',{enabled:false},sessionId);
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false},sessionId);
    await settle();
    for(const [width,height] of [[320,568],[390,844],[1024,640],[1440,900]]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768},sessionId);
        assert.equal(await evaluate(`(async()=>{
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            pick(1,1);btn('Tùy chọn');btn('Cột');
            const toolbar = lib.toolbar.getBoundingClientRect();
            const doc = lib.modalContainer.querySelector('.notion-modal-body').getBoundingClientRect();
            return toolbar.top >= doc.bottom - 1 && toolbar.height > 0 && toolbar.height < 70 &&
                ['.nt-panel','.nt-bar','.notion-modal-body','#notion-toolbar'].every(s=>{
                const n=lib.modalContainer.querySelector(s);
                return n.clientWidth>0 && n.scrollWidth<=n.clientWidth+1;
            });
        })()`), true, 'Table controls fit '+width);
    }

    assert.equal(await evaluate(`btn('Mở rộng');lib.modalContainer.classList.contains('nt-zoom') &&
        lib.section.classList.contains('notes-expanded')`),true);
    assert.equal(await evaluate(`btn('Thu nhỏ');!lib.section.classList.contains('notes-expanded')`),true);
    assert.equal(await evaluate(`lib._focusEditorNode(tbl().rows[3].cells[3]);
        ed.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',cancelable:true,bubbles:true}));
        tbl().rows.length`),5,'Tab creates a final row');
    assert.equal(await evaluate(`btn('↶');gridText()`),original);
    assert.equal(await evaluate(`pick(1,1);btn('Chọn vùng');pick(2,2);btn('Tùy chọn');btn('Ô');btn('Gộp ô');
        pick(1,0);btn('Tùy chọn');btn('Xóa hàng');btn('Xác nhận xóa');
        tbl().rows[1].cells[1].textContent`),'2367','Partial row deletion keeps merged content');
    assert.equal(await evaluate(`btn('↶');btn('↶');gridText()`),original);
    assert.equal(await evaluate(`pick(1,2);btn('Tùy chọn');btn('Cột');btn('← Sang trái');gridText()`),'A,C,B,D;1,3,2,4;5,7,6,8;9,11,10,12');
    assert.equal(await evaluate(`btn('↶');pick(1,1);btn('Tùy chọn');btn('Cột');
        const widthControl=lib.modalContainer.querySelector('.nt-panel input');
        widthControl.value='184';widthControl.dispatchEvent(new Event('change'));
        lib._flushDraft();lib._openModal(tableId);
        tbl().querySelectorAll('col')[1].style.width`),'184px');
    assert.equal(await evaluate(`document.getElementById('note-colors').click();btn('Mã Markdown');
        btn('Xem trước'); !!document.querySelector('.nt-dialog .nt-preview table colgroup')`),true);
    await evaluate(`document.querySelector('.nt-dialog').close();lib._openModal(null);ed.focus();
        pasteGrid('a\\tb','<table><tr><td>A<br>B</td><td>C</td></tr></table>');`);
    assert.equal(await evaluate("tbl().rows[0].cells[0].innerHTML"),'A<br>B');
    await evaluate(`ed.focus(); getSelection().collapse(tbl().rows[0].cells[1].firstChild,1);`);
    for (const type of ['rawKeyDown','keyUp']) {
        await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:1},sessionId);
    }
    await send('Input.insertText',{text:'D'},sessionId);
    assert.equal(await evaluate(`(async()=>{
        if (!tbl().rows[0].cells[1].contains(getSelection().anchorNode)) return false;
        lib._flushDraft();
        await afterSync();
        lib._openModal(lib.editingNoteId);
        return tbl().rows.length===1 && tbl().rows[0].cells[1].innerText==='C\\nD';
    })()`),true,'Alt+Enter preserves a line break inside one cell after reopening');
    await send('Emulation.setTouchEmulationEnabled',{enabled:true},sessionId);
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true},sessionId);
    await evaluate("pick(0,1);ed.focus();getSelection().collapse(tbl().rows[0].cells[1].lastChild,1)");
    await settle();
    const key = await pos("document.querySelector('.nt-break')");
    assert.equal(key.hit,true);
    await pointer(true,0,key.x,key.y);
    await pointer(true,2,key.x,key.y);
    await settle();
    await send('Input.insertText',{text:'E'},sessionId);
    assert.equal(await evaluate(`(async()=>{
        lib._flushDraft();
        await afterSync();
        lib._openModal(lib.editingNoteId);
        return tbl().rows.length===1 && tbl().rows[0].cells[1].innerText==='C\\nD\\nE';
    })()`),true,'Touch toolbar inserts a new line in the same cell');
    await send('Emulation.setTouchEmulationEnabled',{enabled:false},sessionId);
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false},sessionId);
    await settle();
    assert.equal(await evaluate(`lib._flushDraft();window.limitId=lib.editingNoteId;
        for (let n=0;n<13;n++) {
            lib._openModal(limitId);lib.titleInput.value='Bản '+n;lib._flushDraft();
        }
        afterSync().then(()=>[...versions.keys()].filter(k=>k.startsWith(limitId+'/')).length)`),10,'Version rotation keeps ten slots');
    assert.equal(await evaluate(`document.getElementById('note-colors').click();btn('Lịch sử phiên bản');
        Promise.resolve().then(()=>{btn('Tạo bản sao');return lib.editingNoteId!==limitId && !!tbl()})`),true);
    assert.equal(await evaluate(`(async()=>{
        const dt = new DataTransfer();
        dt.items.add(new File([sampleMd], 'Ethernet.md', {type:'text/markdown'}));
        const input = lib.modalContainer.querySelector('.nt-options input[type=file]');
        input.files=dt.files;
        await input.onchange();
        btn('Tạo ghi chú');await afterSync();
        return formatted() && lib.titleInput.value==='Ethernet' && noteWrite.items[0].originalMarkdown===sampleMd;
    })()`),true,'Import Markdown into a separate note');
    assert.equal(await evaluate(`document.getElementById('note-colors').click();btn('Mục lục');
        document.querySelectorAll('.nt-heading').length`),2);
    await evaluate("document.querySelector('.nt-dialog').close()");
    console.log('Table selection, deletion, undo, spans, paste, sizing and version rotation passed.');
};
