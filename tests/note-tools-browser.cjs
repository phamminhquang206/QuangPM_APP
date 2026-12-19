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
        ed.focus(); btn('▦ Bảng');
        document.querySelector('.nt-matrix button[aria-label="4 cột, 3 hàng"]').click();
        btn('Chèn bảng');
    `);
    assert.deepEqual(await evaluate('[tbl()?.rows.length,tbl()?.rows[0].cells.length]'),[3,4]);
    await evaluate(`lib._focusEditorNode(tbl().rows[0].cells[0]); pasteGrid('A\\tB\\tC\\tD\\n1\\t2\\t3\\t4\\n5\\t6\\t7\\t8\\n9\\t10\\t11\\t12');
        lib._flushDraft(); window.tableId=lib.editingNoteId;`);
    const original='A,B,C,D;1,2,3,4;5,6,7,8;9,10,11,12';
    assert.equal(await evaluate('gridText()'), original);
    assert.equal(await evaluate(`pick(1,1);btn('Chọn vùng');pick(1,2);btn('▦ Tùy chọn');btn('Cột');btn('Xóa cột');
        ed.querySelectorAll('[data-nt-mark=danger]').length`),8);
    assert.equal(await evaluate("btn('Xác nhận xóa');gridText()"),'A,D;1,4;5,8;9,12');
    assert.equal(await evaluate("btn('↶');gridText()"),original);
    assert.equal(await evaluate("btn('↷');gridText()"),'A,D;1,4;5,8;9,12');
    assert.equal(await evaluate(`btn('↶');pick(1,2);btn('Chọn vùng');pick(2,2);btn('▦ Tùy chọn');btn('Xóa hàng');btn('Xác nhận xóa');gridText()`),'A,B,C,D;9,10,11,12');
    assert.equal(await evaluate(`btn('↶');pick(1,1);btn('Chọn vùng');pick(2,2);btn('▦ Tùy chọn');btn('Ô');btn('Gộp ô');
        lib._flushDraft();lib._openModal(tableId);tbl().rows[1].cells[1].rowSpan`),2);
    assert.equal(await evaluate(`pick(1,1);btn('▦ Tùy chọn');btn('Ô');btn('Tách ô');tbl().rows[2].cells.length`),4);
    assert.equal(await evaluate(`lib._flushDraft();!noteWrite.items.find(n=>n.id===tableId).contentHtml.includes('data-nt-')`),true);
    await evaluate(`window.confirm=()=>true;document.getElementById('note-colors').click();btn('Lịch sử phiên bản')`);
    assert.equal(await evaluate('document.querySelector(".nt-dialog select").options.length > 0'),true);
    await evaluate(`document.querySelector('.nt-dialog select').selectedIndex=document.querySelector('.nt-dialog select').options.length-1;btn('Khôi phục')`);
    assert.equal(await evaluate('gridText()'),original);
    for(const [width,height] of [[320,568],[390,844],[1024,640],[1440,900]]) {
        await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768},sessionId);
        assert.equal(await evaluate(`(async()=>{
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            pick(1,1);btn('▦ Tùy chọn');btn('Cột');
            return ['.nt-panel','.nt-bar','.notion-modal-body'].every(s=>{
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
    assert.equal(await evaluate(`pick(1,1);btn('Chọn vùng');pick(2,2);btn('▦ Tùy chọn');btn('Ô');btn('Gộp ô');
        pick(1,0);btn('▦ Tùy chọn');btn('Xóa hàng');btn('Xác nhận xóa');
        tbl().rows[1].cells[1].textContent`),'2367','Partial row deletion keeps merged content');
    assert.equal(await evaluate(`btn('↶');btn('↶');gridText()`),original);
    assert.equal(await evaluate(`pick(1,2);btn('▦ Tùy chọn');btn('Cột');btn('← Sang trái');gridText()`),'A,C,B,D;1,3,2,4;5,7,6,8;9,11,10,12');
    assert.equal(await evaluate(`btn('↶');pick(1,1);btn('▦ Tùy chọn');btn('Cột');
        const widthControl=lib.modalContainer.querySelector('.nt-panel input');
        widthControl.value='184';widthControl.dispatchEvent(new Event('change'));
        lib._flushDraft();lib._openModal(tableId);
        tbl().querySelectorAll('col')[1].style.width`),'184px');
    assert.equal(await evaluate(`document.getElementById('note-colors').click();btn('Mã Markdown');
        btn('Xem trước'); !!document.querySelector('.nt-dialog .nt-preview table colgroup')`),true);
    await evaluate(`document.querySelector('.nt-dialog').close();lib._openModal(null);ed.focus();
        pasteGrid('a\\tb','<table><tr><td>A<br>B</td><td>C</td></tr></table>');`);
    assert.equal(await evaluate("tbl().rows[0].cells[0].innerHTML"),'A<br>B');
    assert.equal(await evaluate(`lib._flushDraft();window.limitId=lib.editingNoteId;
        for (let n=0;n<13;n++) {
            lib._openModal(limitId);lib.titleInput.value='Bản '+n;lib._flushDraft();
        }
        [...versions.keys()].filter(k=>k.startsWith(limitId+'/')).length`),10,'Version rotation keeps ten slots');
    assert.equal(await evaluate(`document.getElementById('note-colors').click();btn('Lịch sử phiên bản');
        Promise.resolve().then(()=>{btn('Tạo bản sao');return lib.editingNoteId!==limitId && !!tbl()})`),true);
    assert.equal(await evaluate(`(async()=>{
        const dt = new DataTransfer();
        dt.items.add(new File([sampleMd], 'Ethernet.md', {type:'text/markdown'}));
        const input = lib.modalContainer.querySelector('.nt-options input[type=file]');
        input.files=dt.files;
        await input.onchange();
        btn('Tạo ghi chú');
        return formatted() && lib.titleInput.value==='Ethernet' && noteWrite.items[0].originalMarkdown===sampleMd;
    })()`),true,'Import Markdown into a separate note');
    assert.equal(await evaluate(`document.getElementById('note-colors').click();btn('Mục lục');
        document.querySelectorAll('.nt-heading').length`),2);
    await evaluate("document.querySelector('.nt-dialog').close()");
    console.log('Table selection, deletion, undo, spans, paste, sizing and version rotation passed.');
};
