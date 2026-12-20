// Additional tools for the existing Notes editor. Persistent formatting lives in
// the table itself. Temporary data-nt-* marks are stripped by sanitizeNoteHtml.
(function () {
    'use strict';

    const blank = () => {
        const cell = document.createElement('td');
        cell.append(document.createElement('br'));
        return cell;
    };
    const clamp = (n, max) => Math.max(0, Math.min(max, n));
    const MAX_CELLS = 20000;

    // Each entry points to the owning cell, including covered positions. This
    // keeps the content of a merged cell if its first row or column is deleted.
    function readGrid(table) {
        const rows = Array.from(table.rows);
        const grid = rows.map(() => []);
        let width = 0;
        rows.forEach((row, r) => {
            let c = 0;
            for (const cell of row.cells) {
                while (grid[r][c]) c++;
                const end = Math.min(rows.length, r + (cell.rowSpan || row.parentElement.rows.length));
                width = Math.max(width, c + cell.colSpan);
                if (width * rows.length > MAX_CELLS) throw Error('Bảng quá lớn để chỉnh sửa.');
                for (let i = r; i < end; i++) {
                    for (let j = c; j < c + cell.colSpan; j++) {
                        if (grid[i][j]) throw Error('Các ô trong bảng bị chồng lên nhau.');
                        grid[i][j] = cell;
                    }
                }
                c += cell.colSpan;
            }
        });
        for (const row of grid) for (let i = 0; i < width; i++) row[i] ||= blank();
        return {
            grid, header: table.tHead?.rows.length || 0,
            widths: Array.from(table.querySelectorAll(':scope > colgroup > col'), col => parseInt(col.style.width, 10) || 120)
        };
    }

    function bounds(grid) {
        const map = new Map();
        grid.forEach((row, r) => row.forEach((cell, c) => {
            if (!map.has(cell)) map.set(cell, {top:r, left:c});
            Object.assign(map.get(cell), {bottom:r, right:c});
        }));
        return map;
    }

    function writeGrid(table, model) {
        const { grid, header, widths } = model;
        const spans = bounds(grid);
        const head = document.createElement('thead'), body = document.createElement('tbody');
        const group = document.createElement('colgroup');
        if (widths.length) {
            grid[0].forEach((_, c) => {
                const col = document.createElement('col');
                col.style.width = (widths[c] || 120) + 'px';
                group.append(col);
            });
        }
        grid.forEach((row, r) => {
            const tr = (r < header ? head : body).insertRow();
            row.forEach((cell, c) => {
                const b = spans.get(cell);
                if (b.top !== r || b.left !== c) return;
                const tag = r < header ? 'TH' : 'TD';
                if (cell.tagName !== tag) {
                    const next = document.createElement(tag);
                    for (const attr of cell.attributes) next.setAttribute(attr.name, attr.value);
                    next.append(...cell.childNodes);
                    cell = next;
                }
                cell.removeAttribute('rowspan');
                cell.removeAttribute('colspan');
                if (b.bottom > r) cell.rowSpan = b.bottom - r + 1;
                if (b.right > c) cell.colSpan = b.right - c + 1;
                tr.append(cell);
            });
        });
        table.replaceChildren(...[group, head, body].filter(n => n.childElementCount));
        table.classList.add('notion-table');
    }

    function insertAxis(model, rowAxis, index) {
        const {grid, widths} = model;
        const height = grid.length, width = grid[0].length;
        if ((height + Number(rowAxis)) * (width + Number(!rowAxis)) > MAX_CELLS) throw Error('Bảng quá lớn.');
        const between = (a, b) => a && a === b ? a : blank();
        if (rowAxis) {
            grid.splice(index, 0, grid[0].map((_, c) => between(grid[index-1]?.[c], grid[index]?.[c])));
            if (index < model.header) model.header++;
        } else {
            for (const row of grid) row.splice(index, 0, between(row[index-1], row[index]));
            if (widths.length) widths.splice(index, 0, 120);
        }
    }

    function splitCells(grid, cells) {
        const seen = new Set();
        grid.forEach(row => row.forEach((cell, i) => {
            if (!cells.has(cell)) return;
            if (seen.has(cell)) row[i] = blank();
            seen.add(cell);
        }));
    }

    function createTable(grid, header = 1, first = false) {
        const wrap = document.createElement('div');
        wrap.className = 'notion-table-container table-responsive';
        const table = document.createElement('table');
        table.toggleAttribute('data-first-column', first);
        writeGrid(table, {grid, header, widths:[]});
        wrap.append(table);
        return wrap;
    }

    // Spreadsheet clipboard text may contain quoted tabs, newlines and quotes.
    function tsv(text) {
        const rows = [[]];
        let value = '', quoted = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (ch === '"' && quoted && text[i+1] === '"') { value += '"'; i++; }
            else if (ch === '"' && (quoted || !value)) quoted = !quoted;
            else if (!quoted && (ch === '\t' || ch === '\n')) {
                rows.at(-1).push(value);
                value = '';
                if (ch === '\n') rows.push([]);
            } else value += ch;
        }
        rows.at(-1).push(value);
        const width = Math.max(...rows.map(row => row.length));
        if (width * rows.length > MAX_CELLS) throw Error('Bảng quá lớn.');
        return rows.map(row => Array.from({length:width}, (_, c) => {
            const cell = blank();
            if (row[c]) {
                cell.replaceChildren();
                row[c].split('\n').forEach((line,i) => {
                    if (i) cell.append(document.createElement('br'));
                    cell.append(line);
                });
            }
            return cell;
        }));
    }

    function mount(app, {clean, markdown, versions}) {
        const editor = app.contentEditor, container = app.modalContainer, title = app.titleInput;
        const $ = selector => container.querySelector(selector);
        const el = (tag, text, cls) => {
            const node = document.createElement(tag);
            if (text) node.textContent = text;
            if (cls) node.className = cls;
            return node;
        };
        function button(label, action, cls) {
            const b = el('button', label, cls);
            b.type = 'button';
            b.addEventListener('mousedown', e => e.preventDefault());
            b.onclick = action;
            return b;
        }
        const dialog = el('dialog', '', 'nt-dialog');
        const bar = el('div', '', 'nt-bar');
        const panel = el('div', '', 'nt-panel');
        const options = el('div', '', 'nt-options');
        const status = el('div', '', 'nt-status');
        status.setAttribute('role','status');
        container.append(dialog, status);
        app.toolbar.prepend(bar);
        app.toolbar.before(panel);
        $('.note-color-picker').before(options);
        let timer, session = 0, current, edge, extending = false, zoomed, drag;
        let lastSave = 0, forceVersion = false, expandedForTable = false;
        let past = [], future = [], baseline, typing = 0;

        function message(text) {
            clearTimeout(timer);
            status.textContent = text;
            timer = setTimeout(() => { status.textContent = ''; }, 3400);
        }
        function closeOptions() {
            container.classList.remove('show-colors');
            $('#note-colors').setAttribute('aria-expanded','false');
        }
        function showDialog(label) {
            closeOptions();
            panel.replaceChildren();
            const head = el('header');
            head.append(el('strong', label), button('Đóng', () => dialog.close()));
            const body = el('div', '', 'nt-sheet');
            dialog.setAttribute('aria-label', label);
            dialog.replaceChildren(head,body);
            if (!dialog.open) dialog.showModal();
            return body;
        }
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

        // Group continuous typing, but always keep table operations independent.
        function state() {
            // Avoid reparsing a large rich document on every keystroke.
            // Only these transient attributes are added by our selection UI.
            const html = editor.innerHTML.replace(/ data-nt-(?:mark|zoom)="(?:active|danger)?"/g,'');
            return { html, title:title.value, source:app.importedMarkdown };
        }
        function record(continuous = false) {
            if (!baseline || !app.isEditing) return;
            const next = state();
            if (baseline.html === next.html && baseline.title === next.title) return;
            const now = Date.now();
            if (!continuous || now - typing > 750) past.push(baseline);
            if (past.length > 50) past.shift();
            typing = continuous ? now : 0;
            baseline = next;
            future = [];
            updateUndo();
        }
        function replay(redo) {
            record();
            const from = redo ? future : past;
            if (!from.length || app.pendingImageUploads) return;
            (redo ? past : future).push(baseline);
            baseline = from.pop();
            typing = 0;
            leaveTable();
            editor.innerHTML = clean(baseline.html);
            title.value = baseline.title;
            app.importedMarkdown = baseline.source;
            changed();
            updateUndo();
        }
        const undo = button('↶', () => replay(false)), redo = button('↷', () => replay(true));
        undo.title = 'Hoàn tác'; redo.title = 'Làm lại';
        undo.setAttribute('aria-label',undo.title);
        redo.setAttribute('aria-label',redo.title);
        function updateUndo() {
            undo.disabled = !past.length;
            redo.disabled = !future.length;
        }
        function changed() {
            app.editorDirty = true;
            app._protectEditorChrome();
            app._rememberEditorSelection();
            app.scheduleSave();
            record();
        }
        function reset(open) {
            session++;
            lastSave = 0;
            forceVersion = false;
            leaveTable();
            closeOptions();
            if (dialog.open) dialog.close();
            dialog.replaceChildren();
            status.textContent = '';
            past = []; future = []; typing = 0;
            baseline = open ? state() : null;
            updateUndo();
        }
        container.addEventListener('input', e => {
            if (e.target === title || editor.contains(e.target)) record(['insertText','deleteContentBackward','insertCompositionText'].includes(e.inputType));
        });
        new MutationObserver(() => {
            if (current && !editor.contains(current)) leaveTable();
            record();
        }).observe(editor, {subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['checked','data-level']});
        container.addEventListener('keydown', e => {
            if (dialog.open || !app.isEditing) return;
            const key = e.key.toLowerCase();
            if ((e.ctrlKey || e.metaKey) && ['y','z'].includes(key)) {
                e.preventDefault();
                replay(key === 'y' || e.shiftKey);
            }
        }, true);
        function checkpoint(note, nextTitle, html) {
            const now = Date.now();
            if (!forceVersion && now - lastSave < 300000) return;
            if (!note.title && !note.content && !note.contentHtml) return;
            if (!forceVersion && nextTitle === note.title && html === app.savedDraft?.html) return;
            const history = versions(note.id);
            if (!history) return;
            const slot = (note.versionCount || 0) % 10;
            note.versionCount = (note.versionCount || 0) + 1;
            forceVersion = false;
            lastSave = now;
            return {ref:history.doc(String(slot)), data:{
                title:note.title || '', content:note.content || '', contentHtml:note.contentHtml || '',
                originalMarkdown:note.originalMarkdown || null, savedAt:now
            }};
        }

        function replaceContent(html, source, name) {
            if (!app._flushDraft()) return;
            record();
            forceVersion = true;
            dialog.close();
            leaveTable();
            app._setNoteModalMode(true);
            if (name !== undefined) title.value = name;
            editor.innerHTML = clean(html);
            app.importedMarkdown = source;
            container.querySelector('.notion-modal-body').scrollTop = 0;
            changed();
            app._flushDraft();
        }
        async function history() {
            if (!app._flushDraft()) return;
            const id = app.editingNoteId, ticket = session;
            const body = showDialog('Lịch sử phiên bản');
            const info = el('p','Đang tải…');
            body.append(info);
            const ref = id && versions(id);
            if (!ref) { info.textContent = 'Chưa có phiên bản trước.'; return; }
            try {
                const docs = await ref.get();
                if (ticket !== session || !body.isConnected || !dialog.open) return;
                const entries = docs.docs.map(d => d.data()).sort((a,b) => b.savedAt - a.savedAt);
                if (!entries.length) { info.textContent = 'Chưa có phiên bản trước.'; return; }
                info.textContent = 'Chọn bản để xem trước. Khôi phục sẽ lưu lại nội dung hiện tại.';
                const select = el('select'), preview = el('div','','nt-preview notion-editor');
                select.setAttribute('aria-label','Phiên bản');
                entries.forEach((v,i) => select.add(new Option(new Date(v.savedAt).toLocaleString('vi-VN') + ' · ' + (v.title || 'Không tiêu đề'),i)));
                const html = v => v.contentHtml ? clean(v.contentHtml) : app._renderNoteMarkdown(v.content);
                select.onchange = () => { preview.innerHTML = html(entries[select.selectedIndex]); preview.scrollTop = 0; };
                select.onchange();
                const actions = el('div','','nt-actions');
                actions.append(button('Tạo bản sao', () => {
                    const v = entries[select.selectedIndex];
                    if (ticket !== session || app._openModal(null) === false) return;
                    replaceContent(html(v), v.originalMarkdown, (v.title || 'Ghi chú') + ' (bản sao)');
                }),button('Khôi phục', () => {
                    if (ticket !== session || id !== app.editingNoteId || !confirm('Khôi phục tiêu đề và nội dung phiên bản này?')) return;
                    const v = entries[select.selectedIndex];
                    replaceContent(html(v), v.originalMarkdown, v.title);
                },'nt-primary'));
                body.append(select,preview,actions);
            } catch (e) { info.textContent = 'Không tải được lịch sử. Hãy kiểm tra kết nối rồi thử lại.'; }
        }
        function sourceText() {
            const note = app.notes.find(n => n.id === app.editingNoteId);
            const original = app.importedMarkdown || note?.originalMarkdown || (!note?.contentHtml && note?.content);
            const html = clean(editor.innerHTML);
            if (original && app._renderNoteMarkdown(original) === html) return original;
            return markdown(html);
        }
        function openSource(source, filename) {
            const body = showDialog(filename ? 'Nhập Markdown' : 'Mã Markdown');
            const area = el('textarea');
            area.value = source;
            area.setAttribute('aria-label','Mã Markdown');
            area.spellcheck = false;
            const preview = el('div','','nt-preview notion-editor');
            preview.hidden = true;
            const actions = el('div','','nt-actions');
            const toggle = button('Xem trước', () => {
                preview.hidden = !preview.hidden;
                area.hidden = !preview.hidden;
                if (!preview.hidden) preview.innerHTML = app._renderNoteMarkdown(area.value);
                toggle.textContent = preview.hidden ? 'Xem trước' : 'Sửa mã';
            });
            actions.append(toggle,button(filename ? 'Tạo ghi chú' : 'Áp dụng', () => {
                if (!filename && source === area.value) return dialog.close();
                const value = area.value;
                if (filename && app._openModal(null) === false) return;
                replaceContent(app._renderNoteMarkdown(value),value,filename);
            },'nt-primary'));
            if (!filename) body.append(el('p','Áp dụng sẽ dựng lại nội dung từ Markdown. Hãy xem trước nếu có định dạng tùy chỉnh.'));
            body.append(area,preview,actions);
        }
        const file = el('input');
        file.type = 'file'; file.accept = '.md,.markdown,text/markdown'; file.hidden = true;
        file.onchange = async () => {
            const item = file.files[0], ticket = session;
            file.value = '';
            if (!item) return;
            if (item.size > 500000) return message('Tệp quá lớn. Hãy chia nhỏ tài liệu.');
            try {
                const text = await item.text();
                if (ticket === session) openSource(text,item.name.replace(/\.(md|markdown)$/i,'') || 'Ghi chú');
            } catch { message('Không đọc được tệp.'); }
        };
        function download(text) {
            const link = el('a');
            link.href = URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
            link.download = (title.value.trim() || 'Ghi chú').replace(/[\\/:*?"<>|]/g,'-') + '.md';
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href),30000);
            closeOptions();
        }
        function outline() {
            const body = showDialog('Mục lục');
            const headings = editor.querySelectorAll('h1,h2,h3,h4,h5,h6');
            if (!headings.length) body.append(el('p','Thêm tiêu đề bằng Aa để tạo mục lục.'));
            for (const h of headings) {
                const b = button(h.textContent || 'Không tiêu đề', () => {
                    dialog.close();
                    leaveTable();
                    h.scrollIntoView({block:'start'});
                },'nt-heading');
                b.style.paddingLeft = (Number(h.tagName[1])-1)*12+10+'px';
                body.append(b);
            }
        }
        options.append(button('Mục lục',outline),button('Lịch sử phiên bản',history),
            button('Mã Markdown',() => openSource(sourceText())),button('Nhập .md',() => file.click()),
            button('Xuất .md',() => download(sourceText())),file);
        options.append($('.note-color-picker'));
        $('#note-colors').title = 'Tùy chọn ghi chú';
        $('#note-colors').addEventListener('click',() => panel.replaceChildren());
        // Reuse the existing table command so there is only one entry point.
        const tableButton = app.toolbar.querySelector('[data-command="table"]');
        const tableLabel = el('span', '', 'nt-table-label');
        tableButton.innerHTML = '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="2" width="16" height="16" rx="3"/><path d="M2 8h16M2 13h16M8 2v16"/></svg>';
        tableButton.append(tableLabel);
        function tableMode(active) {
            tableLabel.textContent = active ? 'Tùy chọn' : 'Bảng';
            tableButton.title = active ? 'Tùy chọn bảng' : 'Chèn bảng';
            tableButton.setAttribute('aria-label',tableButton.title);
        }
        tableMode(false);
        const selectButton = button('Chọn vùng', () => {
            if (scope) dismissQuick();
            extending = !extending;
            selectButton.setAttribute('aria-pressed', String(extending));
            if (extending) message('Chạm ô cuối để chọn vùng liên tiếp.');
        });
        const zoom = button('Mở rộng', toggleZoom);
        const exit = button('Thoát bảng', () => {
            const table = current?.closest('table');
            leaveTable();
            if (!table) return;
            const block = table.closest('.notion-table-container') || table;
            let next = block.nextElementSibling;
            if (!next || next.matches('table,.notion-table-container')) {
                next = el('p'); next.append(el('br')); block.after(next);
            }
            app._focusEditorNode(next);
        });
        exit.title = 'Thoát bảng';
        const lineBreak = named('Xuống dòng trong ô','Xuống dòng',()=>insertCellBreak(anchorCell()),'nt-break');
        // Keep the caret and the software keyboard in the editor when tapping the toolbar.
        lineBreak.onpointerdown = e => e.preventDefault();
        bar.append(undo,redo,tableButton,lineBreak,selectButton,zoom,exit);
        bar.addEventListener('click', () => app.toolbar.removeAttribute('data-panel'));
        function markSelection(cells, danger = false) {
            editor.querySelectorAll('[data-nt-mark]').forEach(n => n.removeAttribute('data-nt-mark'));
            for (const cell of cells) cell.dataset.ntMark = danger ? 'danger' : 'active';
        }
        function leaveTable() {
            if (gesture) stopGesture();
            clearQuick();
            panel.replaceChildren();
            markSelection([]);
            if (expandedForTable) app._expand(false);
            expandedForTable = false;
            handles.hidden = true;
            current = edge = zoomed = drag = null;
            extending = false;
            selectButton.setAttribute('aria-pressed','false');
            container.classList.remove('nt-in-table','nt-zoom');
            editor.querySelectorAll('[data-nt-zoom]').forEach(n => n.removeAttribute('data-nt-zoom'));
            zoom.textContent = 'Mở rộng';
            tableMode(false);
            app.activeTable = app.activeTableCell = null;
        }
        function toggleZoom() {
            if (!editor.contains(current)) return leaveTable();
            if (zoomed) {
                const cell = current;
                leaveTable();
                choose(cell);
            } else {
                expandedForTable = app.section.classList.contains('notes-split') && !app.section.classList.contains('notes-expanded');
                if (expandedForTable) app._expand(true);
                zoomed = current.closest('table');
                let block = zoomed;
                while (block.parentElement !== editor) block = block.parentElement;
                block.dataset.ntZoom = '';
                container.classList.add('nt-zoom');
                zoom.textContent = 'Thu nhỏ';
                panel.replaceChildren();
            }
            current.scrollIntoView({block:'nearest',inline:'nearest'});
            queueHandles();
        }
        function selection() {
            if (!current || !editor.contains(current)) throw Error('Hãy chọn lại ô trong bảng.');
            const table = current.closest('table'), model = readGrid(table);
            const map = bounds(model.grid), a = map.get(current), b = map.get(edge) || a;
            const allRows = scope === 'column' || scope === 'table';
            const allCols = scope === 'row' || scope === 'table';
            const top = allRows ? 0 : Math.min(a.top,b.top);
            const bottom = allRows ? model.grid.length-1 : Math.max(a.bottom,b.bottom);
            const left = allCols ? 0 : Math.min(a.left,b.left);
            const right = allCols ? model.grid[0].length-1 : Math.max(a.right,b.right);
            const cells = new Set(model.grid.slice(top,bottom+1).flatMap(row => row.slice(left,right+1)));
            return {table,model,map,top,bottom,left,right,cells};
        }
        function choose(cell, extend = false) {
            clearQuick();
            if (!cell || !editor.contains(cell)) return leaveTable();
            const table = cell.closest('table');
            if (!extend || current?.closest('table') !== table) current = cell;
            edge = cell;
            if (extending) { clearTimeout(timer); status.textContent = ''; }
            extending = false;
            selectButton.setAttribute('aria-pressed','false');
            container.classList.add('nt-in-table');
            panel.replaceChildren();
            tableMode(true);
            queueHandles();
            try { markSelection(selection().cells); } catch (error) { leaveTable(); message(error.message); }
        }
        function focusCell(table, r, c) {
            const model = readGrid(table);
            const cell = model.grid[clamp(r,model.grid.length-1)][clamp(c,model.grid[0].length-1)];
            choose(cell);
            app._focusEditorNode(cell);
            cell.scrollIntoView({block:'nearest',inline:'nearest'});
        }
        function insert(grid, header, first) {
            const wrap = createTable(grid, header, first);
            // Find this table even when inserting before an existing one.
            const existing = new Set(editor.querySelectorAll('table'));
            app._insertHtml(wrap.outerHTML + '<p><br></p>');
            const table = Array.from(editor.querySelectorAll('table')).find(t => !existing.has(t));
            if (table) focusCell(table,0,0);
            changed();
        }
        function picker() {
            if (current) return menu();
            app._rememberEditorSelection();
            const body = showDialog('Chèn bảng');
            const matrix = el('div','','nt-matrix');
            const hint = el('small','Nhấn vào ô để giữ kích thước bảng.');
            let locked = false;
            function lockSize() {
                locked = true;
                hint.textContent = 'Nhấn ô khác để đổi kích thước.';
                draw();
            }
            const fields = el('div','','nt-actions');
            const input = (label, value, max) => {
                const n = el('input'), l = el('label',label);
                n.type = 'number'; n.min = 1; n.max = max; n.value = value;
                n.oninput = lockSize; l.append(n); fields.append(l);
                return n;
            };
            const cols = input('Cột',3,100), rows = input('Hàng',3,200);
            function draw() {
                Array.from(matrix.children).forEach((b,i) => b.classList.toggle('on', i%8 < +cols.value && Math.floor(i/8) < +rows.value));
            }
            for (let i=0;i<48;i++) {
                const x = i%8+1, y = Math.floor(i/8)+1;
                const pick = () => { cols.value=x; rows.value=y; };
                const b = button('',() => { pick(); lockSize(); });
                b.setAttribute('aria-label',x+' cột, '+y+' hàng');
                b.onpointerenter = e => {
                    if (!locked && e.pointerType === 'mouse') { pick(); draw(); }
                };
                matrix.append(b);
            }
            draw();
            const header = el('input'), first = el('input');
            header.type = first.type = 'checkbox'; header.checked = true;
            body.append(hint, matrix, fields);
            for (const [box,label] of [[header,'Hàng đầu là tiêu đề'],[first,'Cột đầu là tiêu đề']]) {
                const l = el('label'); l.append(box, label); body.append(l);
            }
            body.append(button('Chèn bảng', () => {
                if (!rows.value || !cols.value || !rows.reportValidity() || !cols.reportValidity()) return;
                dialog.close();
                app._restoreEditorSelection();
                insert(Array.from({length:+rows.value},()=>Array.from({length:+cols.value},blank)),Number(header.checked),first.checked);
            },'nt-primary'));
        }

        function commit(s, r = s.top, c = s.left) {
            writeGrid(s.table,s.model);
            focusCell(s.table,r,c);
            changed();
        }
        function guard(fn) {
            return () => {
                try { record(); fn(selection()); }
                catch (err) { message(err.message); }
            };
        }
        function deleteRange(s, axis, controls = panel) {
            const {model, top, bottom, left, right} = s;
            const {grid,widths} = model;
            const byRow = axis === 'row';
            const start = byRow ? top : left, end = byRow ? bottom : right;
            const count = end - start + 1;
            const all = axis === 'table' || count === (byRow ? grid.length : grid[0].length);
            const targets = all ? grid.flat() : byRow ? grid.slice(top,bottom+1).flat() : grid.flatMap(row => row.slice(left,right+1));
            const label = all ? 'toàn bộ bảng' : (byRow ? 'hàng ' : 'cột ') + (start+1) + (count>1 ? '–'+(end+1) : '');
            markSelection(targets,true);
            controls.replaceChildren(el('strong','Xóa '+label+'?'),button('Hủy',() => {
                if (controls===quick) return selectAxis(axis);
                markSelection(s.cells); panel.replaceChildren();
            }),button('Xác nhận xóa',() => {
                if (!editor.contains(current) || !app._flushDraft()) return;
                record();
                forceVersion = true;
                if (all) {
                    leaveTable();
                    (s.table.closest('.notion-table-container') || s.table).remove();
                    changed();
                } else {
                    if (byRow) {
                        grid.splice(start,count);
                        model.header -= clamp(model.header-start,count);
                    } else {
                        for (const row of grid) row.splice(start,count);
                        widths.splice(start,count);
                    }
                    commit(s);
                }
                app._flushDraft();
                message('Đã xóa '+label+'. Nhấn ↶ để hoàn tác.');
            },'nt-danger'));
        }
        function move(s, rowAxis, amount) {
            const {grid,widths,header} = s.model;
            const first = rowAxis ? s.top : s.left;
            const last = rowAxis ? s.bottom : s.right;
            const start = first+amount, end = last+amount;
            if (start < 0 || end >= (rowAxis ? grid.length : grid[0].length)) return;
            if (rowAxis && Math.min(first,start) < header && Math.max(last,end) >= header) throw Error('Không thể chuyển qua hàng tiêu đề.');
            const shift = array => array.splice(start,0,...array.splice(first,last-first+1));
            const copy = grid.map(row => row.slice());
            if (rowAxis) shift(copy); else copy.forEach(shift);
            for (const [cell,span] of bounds(copy)) {
                if (span.bottom-span.top+1 !== cell.rowSpan || span.right-span.left+1 !== cell.colSpan) throw Error('Hãy tách ô gộp trước khi di chuyển.');
            }
            if (!rowAxis && widths.length) shift(widths);
            const local = scope === (rowAxis ? 'row' : 'column');
            const anchor = s.map.get(current);
            s.model.grid = copy;
            if (!local) return commit(s,rowAxis ? start : s.top,rowAxis ? s.left : start);
            const r = rowAxis ? start : anchor.top, c = rowAxis ? anchor.left : start;
            writeGrid(s.table,s.model);
            const gridAfter = readGrid(s.table).grid;
            choose(gridAfter[r][c]);
            edge = rowAxis ? gridAfter[end][c] : gridAfter[r][end];
            current.scrollIntoView({block:'nearest',inline:'nearest'});
            selectAxis(rowAxis?'row':'column');
            changed();
        }
        function duplicate(s, rowAxis) {
            const {grid,widths} = s.model;
            const selected = rowAxis ? grid.slice(s.top,s.bottom+1) : grid.map(row=>row.slice(s.left,s.right+1));
            if (selected.flat().some(c=>c.colSpan>1 || c.rowSpan>1)) throw Error('Hãy tách ô gộp trước khi nhân bản.');
            if (grid.length*grid[0].length + selected.length*selected[0].length > MAX_CELLS) throw Error('Bảng quá lớn.');
            const clone = selected.map(row=>row.map(c=>c.cloneNode(true)));
            if (rowAxis) grid.splice(s.bottom+1,0,...clone);
            else {
                grid.forEach((row,r)=>row.splice(s.right+1,0,...clone[r]));
                if (widths.length) widths.splice(s.right+1,0,...widths.slice(s.left,s.right+1));
            }
            commit(s);
        }
        function merge(s) {
            if (s.cells.size < 2) throw Error('Bấm Chọn vùng rồi chạm ô cuối trước khi gộp.');
            if (s.top < s.model.header && s.bottom >= s.model.header) throw Error('Tách riêng vùng tiêu đề và nội dung.');
            for (const cell of s.cells) {
                const box = s.map.get(cell);
                if (box.top<s.top || box.bottom>s.bottom || box.left<s.left || box.right>s.right) throw Error('Vùng chọn cắt qua ô đã gộp.');
            }
            const grid = s.model.grid, dest = grid[s.top][s.left];
            const parts = [...s.cells].filter(c=>c.textContent.trim() || c.querySelector('img')).map(c=>c.innerHTML);
            dest.innerHTML = parts.join('<br>') || '<br>';
            for (let i=s.top;i<=s.bottom;i++) grid[i].fill(dest,s.left,s.right+1);
            commit(s);
        }
        function resize(s, width) {
            const {grid,widths} = s.model;
            if (!widths.length) grid[0].forEach(cell=>widths.push(Math.max(72,Math.round(cell.getBoundingClientRect().width/cell.colSpan))));
            widths[s.right] = Math.max(64,Math.min(800,Math.round(width)));
            commit(s);
        }
        function menu() {
            if (!editor.contains(current)) return leaveTable();
            if (scope) dismissQuick();
            if (panel.childElementCount) { panel.replaceChildren(); markSelection(selection().cells); return; }
            const s = selection();
            const tabs = el('div','','nt-actions'), list = el('div','','nt-buttons');
            function tab(label, build) {
                const b = button(label, () => {
                    for (const child of tabs.children) child.setAttribute('aria-pressed',String(child===b));
                    list.replaceChildren();
                    build();
                });
                tabs.append(b);
                return b;
            }
            function add(text, fn, cls) { list.append(button(text,guard(fn),cls)); }
            function axis(row) {
                const name = row ? 'hàng' : 'cột';
                for (const after of [false,true]) {
                    add('＋ '+name+(row ? after?' dưới':' trên' : after?' phải':' trái'), v => {
                        const at = row ? after?v.bottom+1:v.top : after?v.right+1:v.left;
                        insertAxis(v.model,row,at);
                        commit(v,row ? at : v.top,row ? v.left : at);
                    });
                }
                add(row?'↑ Lên':'← Sang trái',v=>move(v,row,-1));
                add(row?'↓ Xuống':'→ Sang phải',v=>move(v,row,1));
                add('Nhân bản',v=>duplicate(v,row));
                add('Xóa '+name,v=>deleteRange(v,row?'row':'column'),'nt-danger');
                if (!row) {
                    const slider = el('input');
                    slider.type='range'; slider.min=64; slider.max=500;
                    slider.value=s.model.widths[s.right] || current.getBoundingClientRect().width/current.colSpan;
                    const label = el('label','Độ rộng cột');
                    slider.onchange=guard(v=>resize(v,+slider.value));
                    label.append(slider);
                    list.append(label);
                }
            }
            const first = tab('Hàng',()=>axis(true));
            tab('Cột',()=>axis(false));
            tab('Ô',()=>{
                add('Gộp ô',merge);
                add('Tách ô',v=>{ splitCells(v.model.grid,v.cells); commit(v); });
                for (const [label,align] of [['Trái','left'],['Giữa','center'],['Phải','right']]) add(label,v=>{
                    v.cells.forEach(c=>c.dataset.align=align); commit(v);
                });
                add('Xóa nội dung',v=>{ v.cells.forEach(c=>c.innerHTML='<br>'); commit(v); },'nt-danger');
                const colors = el('div','','nt-actions');
                for (const [label,color] of [['Không màu',''],['Tím','violet'],['Xanh','mint'],['Vàng','gold'],['Đỏ','rose']]) {
                    const b=button(color?'':'×',guard(v=>{
                        v.cells.forEach(c=>{ if(color) c.dataset.fill=color; else delete c.dataset.fill; }); commit(v);
                    }));
                    b.dataset.fill=color; b.title=label; b.setAttribute('aria-label',label);
                    colors.append(b);
                }
                list.append(colors);
            });
            tab('Bảng',()=>{
                add('Cột tiêu đề',v=>{ v.table.toggleAttribute('data-first-column'); commit(v); });
                add('Ghim tiêu đề',v=>{ v.table.toggleAttribute('data-sticky'); commit(v); });
                add('Tự chia rộng',v=>{ v.model.widths=[]; commit(v); });
                add('Chọn toàn bảng',()=>selectAxis('table'));
                add('Sao chép',v=>copyCells({...v,top:0,left:0,bottom:v.model.grid.length-1,right:v.model.grid[0].length-1}));
                add('Xuất .md',v=>download(markdown(clean(v.table.outerHTML))));
                add('Xóa bảng',v=>deleteRange(v,'table'),'nt-danger');
            });
            tabs.append(button('×',()=>panel.replaceChildren()));
            panel.replaceChildren(tabs,list);
            first.click();
            current.scrollIntoView({block:'nearest',inline:'nearest'});
        }
        function paste(event, data) {
            const text = data.getData('text/plain').replace(/\r\n?/g,'\n').replace(/\n$/,'');
            const html = data.getData('text/html');
            const md = data.getData('text/markdown') || text;
            const cell = anchorCell();
            const pipe = /^\s*\|?.+\|.+\n[ \t]*\|?[ \t]*:?-{2,}/m.test(md);
            if (pipe && !cell) return false;
            if (!/<table[\s>]/i.test(html) && !text.includes('\t') && !(cell && pipe)) return false;
            if (!pipe && !html && /^\s*(?:[-*+] |[0-9]+\. |#|```)/m.test(text)) return false;
            const temp = el('template');
            temp.innerHTML = pipe ? app._renderNoteMarkdown(md) : html;
            const table = temp.content.querySelector('table');
            if (table) {
                // Skip mixed documents, so surrounding paragraphs are still pasted.
                const rest = temp.content.cloneNode(true);
                rest.querySelectorAll('table,style,script,head,title').forEach(n=>n.remove());
                if (rest.textContent.trim()) return false;
            }
            if (table && temp.content.querySelectorAll('table').length !== 1) return false;
            if (!table && (!text.includes('\t') || /^#{1,6} /m.test(text))) return false;
            event.preventDefault();
            try {
                let grid;
                if (table) {
                    // Import only text, line breaks and spans. Never insert external styles or scripts.
                    table.querySelectorAll('script,style').forEach(n=>n.remove());
                    table.querySelectorAll('br').forEach(n=>n.replaceWith('\n'));
                    const safe = new Map();
                    grid = readGrid(table).grid.map(row=>row.map(c=>{
                        if (!safe.has(c)) {
                            const next = blank();
                            const lines = c.textContent.trim().split('\n');
                            if (lines[0] || lines.length>1) {
                                next.replaceChildren();
                                lines.forEach((line,i)=>{ if (i) next.append(el('br')); next.append(line); });
                            }
                            safe.set(c,next);
                        }
                        return safe.get(c);
                    }));
                } else grid = tsv(text);
                if (!grid.length || !grid[0].length) return true;
                record();
                if (!cell) {
                    insert(grid,table ? table.tHead?.rows.length || Number(!!table.rows[0].querySelector('th')) : 0,false);
                } else {
                    choose(cell);
                    const s = selection(), target = s.model.grid;
                    const bottom = s.top+grid.length, right = s.left+grid[0].length;
                    if (Math.max(bottom,target.length)*Math.max(right,target[0].length)>MAX_CELLS) throw Error('Bảng quá lớn.');
                    while (target.length<bottom) insertAxis(s.model,true,target.length);
                    while (target[0].length<right) insertAxis(s.model,false,target[0].length);
                    for (const [owner,box] of s.map) {
                        if (box.bottom<s.top || box.right<s.left || box.top>=bottom || box.left>=right) continue;
                        if (box.top<s.top || box.left<s.left || box.bottom>=bottom || box.right>=right) throw Error('Hãy tách ô gộp trước khi dán.');
                    }
                    if (s.top<s.model.header && bottom>s.model.header && grid.flat().length!==new Set(grid.flat()).size)
                        throw Error('Hãy dán vùng gộp bên dưới tiêu đề.');
                    grid.forEach((row,r)=>row.forEach((value,c)=>{ target[s.top+r][s.left+c]=value; }));
                    commit(s);
                }
            } catch (err) { message(err.message); }
            return true;
        }

        // Anchor the controls to the visible part of the table. None of these
        // nodes belong to contenteditable or to the stored note.
        const handles = el('div','','nt-handles');
        const quick = el('div','','nt-quick');
        const line = el('div','','nt-drop');
        const body = $('.notion-modal-body');
        handles.hidden = quick.hidden = line.hidden = true;
        container.append(handles);
        let frame = 0, scope = '', gesture = null, dragFrame = 0;
        const grips = {};
        function named(label, glyph, action, cls) {
            const b = button(glyph,action,cls);
            b.title = label;
            b.setAttribute('aria-label',label);
            return b;
        }
        function clearQuick() {
            scope = '';
            quick.hidden = true;
            quick.replaceChildren();
            for (const grip of Object.values(grips)) grip.setAttribute('aria-pressed','false');
        }
        function dismissQuick() {
            clearQuick();
            if (editor.contains(current)) markSelection(selection().cells);
        }
        function copyCells(s) {
            const rows = s.model.grid.slice(s.top,s.bottom+1);
            const text = rows.map(row => row.slice(s.left,s.right+1).map(cell =>
                cell.innerText.replace(/[\t\n]/g,' ')).join('\t')).join('\n');
            if (!navigator.clipboard) return message('Không thể truy cập bộ nhớ tạm.');
            navigator.clipboard.writeText(text).then(()=>message('Đã sao chép'),()=>message('Không thể truy cập bộ nhớ tạm.'));
        }
        function selectAxis(axis) {
            if (!editor.contains(current)) return;
            clearQuick();
            panel.replaceChildren();
            scope = axis;
            const s = selection();
            markSelection(s.cells);
            grips[axis].setAttribute('aria-pressed','true');
            const row = axis === 'row', whole = axis === 'table';
            const from = row ? s.top : s.left, to = row ? s.bottom : s.right;
            quick.append(el('strong',whole ? 'Cả bảng' : (row?'Hàng ':'Cột ')+(from+1)+(to>from?'–'+(to+1):'')));
            if (!whole) {
                for (const step of [-1,1]) {
                    const arrow = named(row ? step<0?'Lên':'Xuống' : step<0?'Sang trái':'Sang phải',
                        row ? step<0?'↑':'↓' : step<0?'←':'→',guard(v=>move(v,row,step)));
                    const length = row ? s.model.grid.length : s.model.grid[0].length;
                    const header = row ? s.model.header : 0;
                    arrow.disabled = from+step<header || to+step>=length || from<header;
                    quick.append(arrow);
                }
            } else {
                quick.append(button('Sao chép',guard(copyCells)));
            }
            quick.append(button('Xóa',guard(v=>deleteRange(v,axis,quick)),'nt-remove'),
                named('Bỏ chọn','×',dismissQuick));
            quick.hidden = false;
            queueHandles();
        }
        function visibleArea(table) {
            const area = body.getBoundingClientRect();
            const wrap = (table.closest('.notion-table-container') || table).getBoundingClientRect();
            return {area, left:Math.max(area.left,wrap.left), right:Math.min(area.right,wrap.right),
                top:Math.max(area.top,wrap.top), bottom:Math.min(area.bottom,wrap.bottom)};
        }
        function queueHandles() {
            if (!frame) frame=requestAnimationFrame(positionHandles);
        }
        function positionHandles() {
            frame = 0;
            if (!current || !editor.contains(current) || !app.isEditing || app.section.hidden) {
                handles.hidden = true;
                return;
            }
            const rect = current.getBoundingClientRect();
            const {area,left,right,top,bottom} = visibleArea(current.closest('table'));
            const box = container.getBoundingClientRect();
            handles.hidden = right<=left || bottom<=top || !rect.width;
            if (handles.hidden) return;
            const x = (Math.max(rect.left,left)+Math.min(rect.right,right))/2;
            const y = (Math.max(rect.top,top)+Math.min(rect.bottom,bottom))/2;
            const fit = (n,min,max) => Math.max(min,Math.min(max,n));
            const place = (node,cx,cy) => {
                node.style.left = fit(cx-box.left,area.left-box.left+18,area.right-box.left-18)+'px';
                node.style.top = fit(cy-box.top,area.top-box.top+18,area.bottom-box.top-18)+'px';
            };
            const rowVisible = rect.bottom>top && rect.top<bottom;
            const colVisible = rect.right>left && rect.left<right;
            grips.row.hidden = !rowVisible && gesture?.axis!=='row';
            grips.column.hidden = !colVisible && gesture?.axis!=='column';
            plusRow.hidden = !colVisible || !!scope;
            plusCol.hidden = !rowVisible || !!scope;
            const gx = Math.max(area.left+18,left-18), gy = Math.max(area.top+18,top-18);
            place(grips.table,gx,gy);
            place(grips.row,gx,Math.max(gy+36,y));
            place(grips.column,Math.max(gx+36,x),gy);
            place(plusRow,x,bottom+18);
            place(plusCol,right+18,y);
            if (!scope) return;
            quick.hidden = !!gesture || (scope==='row' && !rowVisible) || (scope==='column' && !colVisible);
            if (quick.hidden) return;
            const w=quick.offsetWidth, h=quick.offsetHeight;
            const qx=scope==='column'? x-w/2 : left+4;
            let qy=scope==='row'? rect.top-h-6 : gy-h-22;
            if (qy<area.top+3) qy=scope==='row'?rect.bottom+6:gy+20;
            quick.style.left=fit(qx,area.left+4,area.right-w-4)-box.left+'px';
            quick.style.top=fit(qy,area.top+3,area.bottom-h-3)-box.top+'px';
        }
        container.addEventListener('scroll',queueHandles,true);
        const observer = new ResizeObserver(queueHandles);
        observer.observe(body);
        observer.observe(editor);
        observer.observe(quick);

        function stopGesture() {
            cancelAnimationFrame(dragFrame);
            gesture?.listeners.abort();
            gesture = null;
            line.hidden = true;
            handles.classList.remove('nt-dragging');
            queueHandles();
        }
        // Measure the logical lanes once. During scrolling only the table origin moves.
        function lanes(s,row) {
            const rect = s.table.getBoundingClientRect();
            if (row) return Array.from(s.table.rows,tr=>{
                const r=tr.getBoundingClientRect();
                return [r.top-rect.top,r.bottom-rect.top];
            });
            return s.model.grid[0].map((cell,c)=>{
                const owner = s.model.grid.find(r=>r[c].colSpan===1)?.[c] || cell;
                const r = owner.getBoundingClientRect();
                const a = r.left-rect.left+(c-s.map.get(owner).left)*r.width/owner.colSpan;
                return [a,a+r.width/owner.colSpan];
            });
        }
        function previewDrop() {
            const g=gesture;
            if (!g?.moving || !editor.contains(g.s.table)) return;
            const {s,row,positions}=g;
            const {area,top,bottom,left,right}=visibleArea(s.table);
            const pos=row?g.y:g.x;
            const min=row?top:left, max=row?bottom:right;
            const bounds=s.table.getBoundingClientRect();
            const origin=row?bounds.top:bounds.left;
            const first=row?s.top:s.left, last=row?s.bottom:s.right;
            const low=row?s.model.header:0;
            const idx=positions.findIndex(pair=>pos-origin<pair[1]);
            const hit=Math.max(low,idx<0?positions.length-1:idx);
            g.amount=hit<first?hit-first:hit>last?hit-last:0;
            const outside=g.x<area.left-30 || g.x>area.right+30 || g.y<area.top-30 || g.y>area.bottom+30;
            if (outside) g.amount=0;
            line.hidden=!g.amount;
            if (g.amount) {
                const b=container.getBoundingClientRect();
                const at=origin+positions[hit][g.amount<0?0:1];
                Object.assign(line.style,{
                    top: (row?at:top)-b.top+'px', left:(row?left:at)-b.left+'px',
                    height:(row?3:bottom-top)+'px', width:(row?right-left:3)+'px'
                });
            }
            const delta=pos<min+18?-9:pos>max-18?9:0;
            if (delta && !outside) {
                const wrap=s.table.closest('.notion-table-container');
                const prop=row?'scrollTop':'scrollLeft';
                const before=wrap?.[prop];
                if (wrap) wrap[prop]+=delta;
                if (row && before===wrap?.[prop] && (delta<0 ? top<=area.top+1 : bottom>=area.bottom-1)) body.scrollTop+=delta;
            }
            dragFrame=requestAnimationFrame(previewDrop);
        }
        for (const axis of ['row','column']) {
            const row=axis==='row';
            let suppress=false;
            const label=row?'Chọn hoặc kéo hàng':'Chọn hoặc kéo cột';
            const handle=named(label,'',e=>{
                if (!suppress || !e.detail) selectAxis(axis);
                suppress=false;
            },'nt-grip');
            handle.innerHTML='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor" style="transform:rotate('+(row?0:90)+'deg)">'+
                [4,10,16].map(y=>'<circle cx="7" cy="'+y+'" r="1.6"/><circle cx="13" cy="'+y+'" r="1.6"/>').join('')+'</svg>';
            grips[axis]=handle;
            handle.oncontextmenu=e=>e.preventDefault();
            handle.onpointerdown=e=>{
                if (e.button!==0 || !e.isPrimary || gesture) return;
                suppress=false;
                const listeners = new AbortController();
                gesture={axis,row,id:e.pointerId,x:e.clientX,y:e.clientY,listeners};
                const opts={capture:true,signal:listeners.signal};
                document.addEventListener('pointermove',track,opts);
                document.addEventListener('pointerup',finish,opts);
                document.addEventListener('pointercancel',stopGesture,opts);
                window.addEventListener('blur',stopGesture,opts);
                // Continue tracking on document if capture is unavailable in a WebView.
                try { handle.setPointerCapture(e.pointerId); } catch {}
            };
            function track(e) {
                const g=gesture;
                if (!g || g.id!==e.pointerId) return;
                if (!g.moving) {
                    if (Math.abs(row?e.clientY-g.y:e.clientX-g.x)<6) return;
                    suppress=true;
                    selectAxis(axis);
                    g.s=selection();
                    if (row && g.s.top<g.s.model.header) {
                        message('Hàng tiêu đề được giữ ở đầu bảng.');
                        return stopGesture();
                    }
                    g.moving=true;
                    g.positions=lanes(g.s,row);
                    handles.classList.add('nt-dragging');
                }
                g.x=e.clientX; g.y=e.clientY;
                cancelAnimationFrame(dragFrame);
                previewDrop();
            }
            function finish(e) {
                const g=gesture;
                if (!g || g.id!==e.pointerId) return;
                stopGesture();
                if (g.moving && g.amount) guard(s=>move(s,row,g.amount))();
            }
            handle.onlostpointercapture=e=>{
                if (gesture?.id===e.pointerId) stopGesture();
            };
        }
        grips.table=named('Chọn toàn bảng','',()=>selectAxis('table'),'nt-all');
        // A tap after dragging a row/column may not produce a compatibility click.
        grips.table.addEventListener('touchend', e => {
            if (!e.cancelable || e.touches.length || e.changedTouches.length !== 1) return;
            const point = e.changedTouches[0];
            if (!grips.table.contains(document.elementFromPoint(point.clientX,point.clientY))) return;
            e.preventDefault();
            grips.table.click();
        }, {passive:false});
        grips.table.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="2" width="16" height="16" rx="3"/><path d="M2 8h16M2 13h16M8 2v16"/></svg>';
        function plus(row) {
            return named(row?'Thêm hàng bên dưới':'Thêm cột bên phải','＋',guard(s=>{
                const at=(row?s.bottom:s.right)+1;
                insertAxis(s.model,row,at);
                commit(s,row?at:s.top,row?s.left:at);
            }),'nt-plus');
        }
        const plusRow=plus(true), plusCol=plus(false);
        handles.append(grips.table,grips.row,grips.column,plusRow,plusCol,quick,line);
        function anchorCell() {
            const anchor = window.getSelection()?.anchorNode;
            if (!anchor || !editor.contains(anchor)) return null;
            return (anchor.nodeType === 1 ? anchor : anchor.parentElement)?.closest('td,th');
        }
        function insertCellBreak(cell) {
            const sel = getSelection();
            if (!app.isEditing || !cell || !sel.rangeCount || !cell.contains(sel.focusNode)) {
                message('Đặt con trỏ trong ô cần xuống dòng.');
                return;
            }
            if (!document.execCommand?.('insertLineBreak',false)) {
                const range = sel.getRangeAt(0);
                range.deleteContents();
                const br = document.createElement('br');
                range.insertNode(br);
                if (!br.nextSibling?.textContent && !br.nextElementSibling) br.after(document.createElement('br'));
                range.setStartAfter(br);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
                editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertLineBreak'}));
            }
            queueHandles();
        }
        title.addEventListener('focus', leaveTable);
        editor.addEventListener('click', e => {
            if (!app.isEditing) return;
            const cell = e.target.closest('td,th');
            if (!cell && zoomed) return;
            choose(cell,extending || e.shiftKey);
        });
        editor.addEventListener('contextmenu', e => {
            const cell = e.target.closest('td,th');
            if (!app.isEditing || !cell) return;
            e.preventDefault();
            if (!cell.dataset.ntMark) choose(cell);
            panel.replaceChildren();
            menu();
        });
        editor.addEventListener('pointerdown', e => {
            const cell = e.target.closest('td,th');
            if (!cell || !app.isEditing || e.button !== 0) return;
            const box = cell.getBoundingClientRect();
            if (e.pointerType === 'mouse' && box.right-e.clientX<7) {
                e.preventDefault();
                choose(cell);
                drag = {x:e.clientX,width:box.width/cell.colSpan};
                editor.setPointerCapture(e.pointerId);
            } else if (current && (e.shiftKey || extending)) {
                e.preventDefault();
            }
        });
        editor.addEventListener('pointermove', e => {
            const cell = e.target.closest('td,th');
            if (drag) {
                message(Math.round(Math.max(64,Math.min(800,drag.width+e.clientX-drag.x)))+' px');
            } else {
                editor.style.cursor = cell && cell.getBoundingClientRect().right-e.clientX<7 ? 'col-resize' : '';
            }
        });
        editor.addEventListener('pointerup',e=>{
            if (!drag) return;
            const width = drag.width+e.clientX-drag.x;
            drag=null;
            guard(s=>resize(s,width))();
        });
        editor.addEventListener('pointercancel',()=>{ drag=null; });
        editor.addEventListener('keyup',e=>{
            if (app.isEditing && e.key.startsWith('Arrow')) choose(anchorCell(),e.shiftKey);
        });
        editor.addEventListener('keydown',e=>{
            const cell=anchorCell();
            if (!app.isEditing || !cell || e.isComposing || e.ctrlKey || e.metaKey) return;
            if (e.key==='Enter' && e.altKey) {
                e.preventDefault();
                e.stopImmediatePropagation();
                insertCellBreak(cell);
                return;
            }
            if (e.altKey || (e.key!=='Tab' && (e.key!=='Enter'||e.shiftKey))) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            choose(cell);
            guard(s=>{
                const {grid}=s.model, width=grid[0].length;
                let r=s.top, c=s.left;
                if (e.key==='Enter') r=s.bottom+1;
                else {
                    const step = e.shiftKey ? -1 : 1;
                    do {
                        c+=step;
                        if (c>=width) { r++; c=0; }
                        if (c<0) { r--; c=width-1; }
                    } while (grid[r]?.[c]===cell);
                }
                if (r>=grid.length) {
                    insertAxis(s.model,true,r);
                    commit(s,r,c);
                } else focusCell(s.table,r,c);
            })();
        },true);
        document.addEventListener('keydown',e=>{
            if (e.key!=='Escape' || app.section.hidden || !app.overlay.classList.contains('active') || dialog.open) return;
            if (gesture) { stopGesture(); dismissQuick(); }
            else if (scope) dismissQuick();
            else if (panel.childElementCount) {
                panel.replaceChildren();
                if (current) choose(current);
            } else if (zoomed) toggleZoom();
            else if (container.classList.contains('show-colors')) closeOptions();
            else return;
            e.preventDefault();
            e.stopPropagation();
        },true);
        return {reset,checkpoint,paste,picker,leaveTable,dialogOpen:()=>dialog.open};
    }
    window.NoteTools = { mount };
})();
