// @ts-nocheck
// Ported from the user's own mobile Monaco editor (keyboard, modifiers, paste and selection fixes).
import * as monaco from "monaco-editor";

let editor = null;
let actions = { apply() {} };
let globalsReady = false;
const saveCurrentFile = () => actions.apply();
const doUndo = () => editor && editor.trigger("keyboard", "undo", null);
const doRedo = () => editor && editor.trigger("keyboard", "redo", null);
function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "jf-kit-toast";
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 1800);
}
const appAlert = showToast;
function writeClipboard(e){navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(e).catch(()=>fallbackCopy(e)):fallbackCopy(e)}
function fallbackCopy(e){const t=document.createElement("textarea");t.value=e,t.style.position="fixed",t.style.opacity="0",document.body.appendChild(t),t.focus(),t.select();try{document.execCommand("copy")}catch(e){}document.body.removeChild(t)}
function bindHoldRepeat(e,t){let n=null,o=null,a=!1;function r(r){a||(a=!0,e.classList.add("pressed"),t(),n=setTimeout(()=>{o=setInterval(t,60)},400),r.preventDefault())}function i(){a&&(a=!1,e.classList.remove("pressed"),clearTimeout(n),clearInterval(o),n=null,o=null)}e.addEventListener("touchstart",r,{passive:!1}),e.addEventListener("mousedown",r),e.addEventListener("touchend",i),e.addEventListener("touchcancel",i),e.addEventListener("mouseup",i),e.addEventListener("mouseleave",i)}
function bindTap(e,t){let n=0;const o=o=>{const a=Date.now();e.classList.add("pressed"),setTimeout(()=>e.classList.remove("pressed"),120),o.preventDefault(),a-n<200||(n=a,t())};e.addEventListener("touchstart",o,{passive:!1}),e.addEventListener("mousedown",o)}
function insertRawText(text) {
	try {
		const model = editor.getModel();
		const selection = editor.getSelection();
		if (!model || !selection) return;
		text = String(text).replace(/\r\n?/g, "\n");
		const eol = model.getEOL();
		const startOffset = model.getOffsetAt(selection.getStartPosition());
		const inserted = text.replace(/\n/g, eol);
		editor.pushUndoStop();
		editor.executeEdits("paste", [{range: selection, text: inserted, forceMoveMarkers: true}]);
		editor.pushUndoStop();
		const end = model.getPositionAt(startOffset + inserted.length);
		editor.setPosition(end);
		editor.revealPositionInCenterIfOutsideViewport(end);
	} catch (error) {
		console.warn("[Paste] gagal:", error);
	}
}
function mobileSelectWordAtPosition(position) {
	try {
		const model = editor.getModel();
		if (!position || !model) return false;
		const word = model.getWordAtPosition(position);
		editor.focus();
		if (word) {
			editor.setSelection(new monaco.Selection(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn));
			return true;
		}
		const line = model.getLineContent(position.lineNumber);
		let from = position.column - 1, to = position.column - 1;
		while (from > 0 && /\S/.test(line[from - 1])) from--;
		while (to < line.length && /\S/.test(line[to])) to++;
		if (to > from) {
			editor.setSelection(new monaco.Selection(position.lineNumber, from + 1, position.lineNumber, to + 1));
			return true;
		}
	} catch (error) {
		console.warn("[Pilih kata] gagal:", error);
	}
	return false;
}
function mobileSelectWordAt(x, y) {
	try {
		const target = editor.getTargetAtClientPoint(x, y);
		return !!target && !!target.position && mobileSelectWordAtPosition(target.position);
	} catch (error) {
		return false;
	}
}
function createSelectionHandles(instance) {
	const host = document.getElementById("editor-container").parentElement;
	const startHandle = document.createElement("div");
	const endHandle = document.createElement("div");
	[startHandle, endHandle].forEach(handleElement => {
		handleElement.className = "sel-handle";
		host.appendChild(handleElement);
	});
	let isVisible = false, draggedHandle = null, dragAnchor = null, dragPosition = null;
	let grabOffsetX = 0, grabOffsetY = 0, lastPointerX = 0, lastPointerY = 0, edgeScrollTimer = null;

	const placeHandle = (handleElement, position) => {
		const visible = position ? instance.getScrolledVisiblePosition(position) : null;
		if (!visible || visible.top + visible.height < 0 || visible.top > instance.getLayoutInfo().height) {
			handleElement.style.display = "none";
			return;
		}
		handleElement.style.display = "block";
		handleElement.style.left = visible.left + "px";
		handleElement.style.top = visible.top + visible.height + "px";
	};
	const stopEdgeScroll = () => {
		if (edgeScrollTimer) clearInterval(edgeScrollTimer);
		edgeScrollTimer = null;
	};
	const hide = () => {
		isVisible = false;
		draggedHandle = null;
		stopEdgeScroll();
		startHandle.style.display = "none";
		endHandle.style.display = "none";
	};
	const render = () => {
		if (!isVisible) return;
		const selection = instance.getSelection();
		if (!draggedHandle && (!selection || selection.isEmpty())) { hide(); return; }
		if (draggedHandle) {
			placeHandle(draggedHandle, dragPosition);
			placeHandle(draggedHandle === startHandle ? endHandle : startHandle, dragAnchor);
			return;
		}
		placeHandle(startHandle, selection.getStartPosition());
		placeHandle(endHandle, selection.getEndPosition());
	};
	const updateDrag = () => {
		if (!draggedHandle) return;
		const bounds = instance.getDomNode().getBoundingClientRect();
		const textX = lastPointerX - grabOffsetX;
		const textY = Math.min(Math.max(lastPointerY - grabOffsetY, bounds.top + 4), bounds.bottom - 4);
		const target = instance.getTargetAtClientPoint(textX, textY);
		if (!target || !target.position) return;
		dragPosition = target.position;
		instance.setSelection(new monaco.Selection(dragAnchor.lineNumber, dragAnchor.column, dragPosition.lineNumber, dragPosition.column));
	};
	const startEdgeScroll = () => {
		stopEdgeScroll();
		edgeScrollTimer = setInterval(() => {
			if (!draggedHandle) return;
			const bounds = instance.getDomNode().getBoundingClientRect();
			const textY = lastPointerY - grabOffsetY;
			if (textY < bounds.top + 24) instance.setScrollTop(instance.getScrollTop() - 14);
			else if (textY > bounds.bottom - 24) instance.setScrollTop(instance.getScrollTop() + 14);
			else return;
			updateDrag();
		}, 40);
	};

	[startHandle, endHandle].forEach(handleElement => {
		handleElement.addEventListener("touchstart", event => event.preventDefault(), {passive: false});
		handleElement.addEventListener("pointerdown", event => {
			event.preventDefault();
			event.stopPropagation();
			const selection = instance.getSelection();
			if (!selection) return;
			const isStartHandle = handleElement === startHandle;
			draggedHandle = handleElement;
			dragAnchor = isStartHandle ? selection.getEndPosition() : selection.getStartPosition();
			dragPosition = isStartHandle ? selection.getStartPosition() : selection.getEndPosition();
			const bounds = handleElement.getBoundingClientRect();
			grabOffsetX = event.clientX - (bounds.left + bounds.width / 2);
			grabOffsetY = event.clientY - (bounds.top - 9);
			lastPointerX = event.clientX;
			lastPointerY = event.clientY;
			try { handleElement.setPointerCapture(event.pointerId); } catch (error) {}
			startEdgeScroll();
		});
		handleElement.addEventListener("pointermove", event => {
			if (draggedHandle !== handleElement) return;
			event.preventDefault();
			lastPointerX = event.clientX;
			lastPointerY = event.clientY;
			updateDrag();
		});
		const endDrag = () => {
			if (draggedHandle !== handleElement) return;
			draggedHandle = null;
			dragAnchor = null;
			stopEdgeScroll();
			render();
		};
		handleElement.addEventListener("pointerup", endDrag);
		handleElement.addEventListener("pointercancel", endDrag);
	});

	instance.onDidChangeCursorSelection(render);
	instance.onDidScrollChange(render);
	instance.onDidLayoutChange(render);
	instance.onDidChangeModelContent(() => { if (!draggedHandle) hide(); });
	instance.onDidChangeModel(hide);
	return {
		show() { isVisible = true; render(); },
		hide,
	};
}
function mobileSelectLineAt(x, y) {
	try {
		const target = editor.getTargetAtClientPoint(x, y);
		const model = editor.getModel();
		if (!target || !target.position || !model) return;
		const lineNumber = target.position.lineNumber;
		editor.focus();
		editor.setSelection(new monaco.Selection(lineNumber, 1, lineNumber, model.getLineMaxColumn(lineNumber)));
	} catch (error) {}
}
function setupMobileFix(instance) {
	instance = instance || editor;
	if (!instance || instance.__mobileFix) return;
	const dom = instance.getDomNode();
	if (!dom) return;
	instance.__mobileFix = true;

	dom.addEventListener("paste", event => {
		const data = event.clipboardData && event.clipboardData.getData("text/plain");
		if (typeof data !== "string") return;
		event.preventDefault();
		event.stopPropagation();
		insertRawText(data);
	}, true);
	dom.addEventListener("beforeinput", event => {
		if (event.isComposing) return;
		let text = null;
		if (event.inputType === "insertFromPaste" || event.inputType === "insertFromPasteAsQuotation") text = event.dataTransfer ? event.dataTransfer.getData("text/plain") : event.data;
		else if ((event.inputType === "insertText" || event.inputType === "insertReplacementText") && typeof event.data === "string" && event.data.length > 1 && /[\r\n]/.test(event.data)) text = event.data;
		if (typeof text !== "string" || !text) return;
		event.preventDefault();
		event.stopPropagation();
		insertRawText(text);
	}, true);

	try {
		if (typeof instance._type === "function") {
			const originalType = instance._type;
			instance._type = function (source, text) {
				if (typeof modifiersBlockTyping === "function" && modifiersBlockTyping()) return;
				if ((text === "\n" || text === "\r\n") && typeof htmlEmmetTryExpand === "function" && !instance.getDomNode().querySelector(".suggest-widget.visible") && htmlEmmetTryExpand(instance)) return;
				if (typeof text === "string" && text.length > 1 && /[\r\n]/.test(text)) { insertRawText(text); return; }
				return originalType.apply(this, arguments);
			};
		}
		if (typeof instance._compositionType === "function") {
			const originalComposition = instance._compositionType;
			instance._compositionType = function (source, text, replacePrev, replaceNext) {
				if (typeof modifiersBlockTyping === "function" && modifiersBlockTyping()) return;
				if (typeof text === "string" && text.length > 1 && /[\r\n]/.test(text) && !replacePrev && !replaceNext) { insertRawText(text); return; }
				return originalComposition.apply(this, arguments);
			};
		}
	} catch (error) {
		console.warn("[Paste] patch type gagal:", error);
	}

	let timer = null, startX = 0, startY = 0, moved = false, taps = 0, lastTap = 0, lastX = 0, lastY = 0, longDone = false, hold = null, restoring = false, lastTouch = 0, lastTapPosition = null;
	try { instance.updateOptions({contextmenu: false}); } catch (error) {}
	try { instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyL, () => showMonacoContextMenu()); } catch (error) {}
	const handles = createSelectionHandles(instance);
	const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
	const ignore = target => !!(target && target.closest && target.closest(".suggest-widget, .parameter-hints-widget, .monaco-hover, .context-view"));
	const keep = () => { hold = {selection: instance.getSelection(), until: Date.now() + 1200}; };
	instance.onDidChangeCursorSelection(event => {
		if (!hold || restoring || Date.now() > hold.until || !hold.selection) return;
		if (event.selection.equalsSelection(hold.selection)) return;
		restoring = true;
		try { instance.setSelection(hold.selection); } finally { restoring = false; }
	});
	const positionAt = (x, y) => {
		try {
			const target = instance.getTargetAtClientPoint(x, y);
			return target && target.position ? target.position : null;
		} catch (error) {
			return null;
		}
	};
	const selectWordAtPosition = position => {
		if (!position || !mobileSelectWordAtPosition(position)) return false;
		keep();
		handles.show();
		return true;
	};
	dom.addEventListener("contextmenu", event => {
		if (Date.now() - lastTouch > 2000 || ignore(event.target)) return;
		event.preventDefault();
		event.stopPropagation();
	}, true);
	dom.addEventListener("touchstart", event => {
		clear();
		lastTouch = Date.now();
		hold = null;
		longDone = false;
		if (event.touches.length !== 1 || ignore(event.target)) { taps = 0; return; }
		const touch = event.touches[0];
		startX = touch.clientX; startY = touch.clientY; moved = false;
		timer = setTimeout(() => {
			timer = null;
			if (moved) return;
			longDone = true;
			taps = 0;
			if (navigator.vibrate) navigator.vibrate(12);
			selectWordAtPosition(positionAt(startX, startY));
		}, 420);
	}, {passive: true});
	dom.addEventListener("touchmove", event => {
		const touch = event.touches[0];
		if (!touch) return;
		if (Math.abs(touch.clientX - startX) > 10 || Math.abs(touch.clientY - startY) > 10) { moved = true; clear(); }
	}, {passive: true});
	dom.addEventListener("touchcancel", () => { clear(); taps = 0; }, {passive: true});
	dom.addEventListener("touchend", event => {
		clear();
		lastTouch = Date.now();
		if (moved || ignore(event.target)) { taps = 0; return; }
		if (longDone) {
			longDone = false;
			if (hold) hold.until = Date.now() + 900;
			if (event.cancelable) event.preventDefault();
			return;
		}
		const touch = event.changedTouches[0];
		if (!touch) return;
		const now = Date.now();
		const close = Math.abs(touch.clientX - lastX) < 40 && Math.abs(touch.clientY - lastY) < 40;
		taps = now - lastTap < 400 && close ? taps + 1 : 1;
		const tapPosition = positionAt(touch.clientX, touch.clientY);
		if (taps === 1) lastTapPosition = tapPosition;
		lastTap = now; lastX = touch.clientX; lastY = touch.clientY;
		if (taps === 2) {
			if (event.cancelable) event.preventDefault();
			const targetPosition = lastTapPosition || tapPosition;
			selectWordAtPosition(targetPosition);
			[60, 160, 320].forEach(delay => setTimeout(() => { if (hold) selectWordAtPosition(targetPosition); }, delay));
		} else if (taps >= 3) {
			taps = 0;
			hold = null;
			handles.hide();
		}
	}, {passive: false});
}
const modifierState = {ctrl: false, alt: false, shift: false};
const activeTouchByModifier = {ctrl: null, alt: null, shift: null};
let releasedModifiers = null;
let releasedAt = 0;
let writableDepth = 0;
let readOnlyGateActive = false;
let lastComposedText = "";
let lastHandledKey = "";
let lastHandledAt = 0;

const SHIFTED_SYMBOLS = {"1": "!", "2": "@", "3": "#", "4": "$", "5": "%", "6": "^", "7": "&", "8": "*", "9": "(", "0": ")", "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": "\"", ",": "<", ".": ">", "/": "?", "`": "~"};
const SYNTHETIC_KEY_CODES = {"Enter": 13, "Backspace": 8, "Tab": 9, "Escape": 27, " ": 32, "Delete": 46, "ArrowLeft": 37, "ArrowUp": 38, "ArrowRight": 39, "ArrowDown": 40, "/": 191, "[": 219, "]": 221, "\\": 220, ";": 186, "=": 187, ",": 188, "-": 189, ".": 190, "`": 192, "'": 222};

function isAnyModifierHeld() {
	return modifierState.ctrl || modifierState.alt || modifierState.shift;
}
function hasActiveEditor() {
	return typeof editor !== "undefined" && !!editor;
}
function notifyToast(message) {
	if (typeof showToast === "function") showToast(message);
}
function getEffectiveModifiers() {
	if (isAnyModifierHeld()) return {ctrl: modifierState.ctrl, alt: modifierState.alt, shift: modifierState.shift};
	if (releasedModifiers && Date.now() - releasedAt < 250) return releasedModifiers;
	return null;
}

// Dulu editor dibuat readOnly selama modifier ditahan; itu membuat keyboard Android tidak muncul / tertutup.
// Sekarang editor tetap bisa difokus. Huruf yang diketik saat modifier ditahan diblokir lewat hook _type/_compositionType
// (lihat modifiersBlockTyping di setupMobileFix) dan lewat beforeinput di bawah, jadi tidak ikut masuk ke teks.
function applyReadOnlyGate() {}
function modifiersBlockTyping() {
	return writableDepth === 0 && (isAnyModifierHeld() || Date.now() - releasedAt < 350);
}
async function runWithWritable(action) {
	writableDepth++;
	applyReadOnlyGate();
	try {
		return await action();
	} finally {
		writableDepth--;
		applyReadOnlyGate();
	}
}
function setModifier(modifierName, isHeld) {
	const wasHeld = isAnyModifierHeld();
	const previousState = {ctrl: modifierState.ctrl, alt: modifierState.alt, shift: modifierState.shift};
	modifierState[modifierName] = isHeld;
	if (wasHeld && !isAnyModifierHeld()) {
		releasedModifiers = previousState;
		releasedAt = Date.now();
		setTimeout(applyReadOnlyGate, 360);
	}
	applyReadOnlyGate();
}
function releaseAllModifiers() {
	["ctrl", "alt", "shift"].forEach(modifierName => {
		activeTouchByModifier[modifierName] = null;
		if (modifierState[modifierName]) setModifier(modifierName, false);
	});
	document.querySelectorAll(".mod-hold").forEach(button => button.classList.remove("pressed"));
}
function focusEditorForKeyboard() {
	if (!hasActiveEditor() || isMonacoOverlayOpen()) return;
	try { editor.focus(); } catch (error) {}
}
// Dipanggil saat tombol modifier dilepas (touchend = gerakan pengguna, jadi Android mau menampilkan keyboard).
function showAndroidKeyboard() {
	if (!hasActiveEditor() || isMonacoOverlayOpen()) return;
	const dom = editor.getDomNode();
	const input = dom ? dom.querySelector("textarea, .native-edit-context") : null;
	try { editor.focus(); } catch (error) {}
	if (input && document.activeElement !== input) { try { input.focus({preventScroll: true}); } catch (error) {} }
	try {
		if (navigator.virtualKeyboard && navigator.virtualKeyboard.show) navigator.virtualKeyboard.show();
		else if (input && window.visualViewport && window.visualViewport.height >= window.innerHeight - 80 && document.activeElement === input) { input.blur(); input.focus({preventScroll: true}); }
	} catch (error) {}
}
function bindHoldModifier(buttonId, modifierName) {
	const button = document.getElementById(buttonId);
	if (!button) return;
	const press = () => {
		setModifier(modifierName, true);
		button.classList.add("pressed");
		focusEditorForKeyboard();
	};
	const release = () => {
		setModifier(modifierName, false);
		button.classList.remove("pressed");
		showAndroidKeyboard();
	};
	button.addEventListener("touchstart", event => {
		event.preventDefault();
		if (activeTouchByModifier[modifierName] !== null) return;
		activeTouchByModifier[modifierName] = event.changedTouches[0].identifier;
		press();
	}, {passive: false});
	const releaseTouch = event => {
		const activeTouchId = activeTouchByModifier[modifierName];
		if (activeTouchId === null) return;
		const hasEnded = Array.from(event.changedTouches).some(touch => touch.identifier === activeTouchId);
		if (!hasEnded) return;
		activeTouchByModifier[modifierName] = null;
		release();
	};
	button.addEventListener("touchend", releaseTouch);
	button.addEventListener("touchcancel", releaseTouch);
	button.addEventListener("mousedown", event => {
		event.preventDefault();
		press();
	});
	button.addEventListener("mouseup", () => { if (modifierState[modifierName]) release(); });
	button.addEventListener("mouseleave", () => { if (modifierState[modifierName]) release(); });
}

function triggerEditorCommand(commandId) {
	return runWithWritable(() => editor.trigger("keyboard", commandId, null));
}
function copySelectionOrLine() {
	const model = editor.getModel();
	const selection = editor.getSelection();
	if (!model || !selection) return;
	const copiedText = selection.isEmpty() ? model.getLineContent(selection.positionLineNumber) + model.getEOL() : model.getValueInRange(selection);
	writeClipboard(copiedText);
	editor.focus();
	notifyToast("Tersalin");
}
async function cutSelectionOrLine() {
	const model = editor.getModel();
	const selection = editor.getSelection();
	if (!model || !selection) return;
	if (selection.isEmpty()) {
		writeClipboard(model.getLineContent(selection.positionLineNumber) + model.getEOL());
		await triggerEditorCommand("editor.action.deleteLines");
	} else {
		writeClipboard(model.getValueInRange(selection));
		await runWithWritable(() => editor.executeEdits("cut", [{range: selection, text: ""}]));
	}
	editor.focus();
	notifyToast("Dipotong");
}
async function pasteFromClipboard() {
	if (!(navigator.clipboard && navigator.clipboard.readText)) {
		appAlert("Browser tidak mendukung baca clipboard otomatis. Coba tempel manual lewat tombol paste keyboard.");
		return;
	}
	try {
		const clipboardText = await navigator.clipboard.readText();
		await runWithWritable(() => insertRawText(clipboardText));
		editor.focus();
	} catch (error) {
		appAlert("Gagal ambil clipboard otomatis. Coba tempel manual lewat tombol paste keyboard.");
	}
}
function openSearchPanel() {
	const searchButton = document.getElementById("btn-open-search");
	if (searchButton) searchButton.click();
}
function formatCurrentDocument() {
	const formatAction = editor.getAction("editor.action.formatDocument");
	if (!formatAction || !formatAction.isSupported()) {
		notifyToast("Formatter belum siap untuk file ini");
		return;
	}
	runWithWritable(() => formatAction.run());
}

const MODIFIED_KEY_ACTIONS = [
	{ctrl: true, alt: false, shift: false, key: "s", run: () => saveCurrentFile()},
	{ctrl: true, alt: false, shift: false, key: "a", run: () => triggerEditorCommand("editor.action.selectAll")},
	{ctrl: true, alt: false, shift: false, key: "c", run: () => copySelectionOrLine()},
	{ctrl: true, alt: false, shift: false, key: "x", run: () => cutSelectionOrLine()},
	{ctrl: true, alt: false, shift: false, key: "v", run: () => pasteFromClipboard()},
	{ctrl: true, alt: false, shift: false, key: "z", run: () => doUndo()},
	{ctrl: true, alt: false, shift: false, key: "y", run: () => doRedo()},
	{ctrl: true, alt: false, shift: true, key: "z", run: () => doRedo()},
	{ctrl: true, alt: false, shift: false, key: "f", run: () => openSearchPanel()},
	{ctrl: true, alt: false, shift: false, key: "h", run: () => openSearchPanel()},
	{ctrl: true, alt: false, shift: false, key: "/", run: () => triggerEditorCommand("editor.action.commentLine")},
	{ctrl: true, alt: false, shift: false, key: "d", run: () => triggerEditorCommand("editor.action.addSelectionToNextFindMatch")},
	{ctrl: true, alt: false, shift: false, key: "l", run: () => triggerEditorCommand("expandLineSelection")},
	{ctrl: true, alt: true, shift: false, key: "l", run: () => { showMonacoContextMenu(); return true; }},
	{ctrl: true, alt: false, shift: true, key: "k", run: () => triggerEditorCommand("editor.action.deleteLines")},
	{ctrl: true, alt: false, shift: true, key: "l", run: () => triggerEditorCommand("editor.action.selectHighlights")},
	{ctrl: true, alt: false, shift: false, key: "]", run: () => triggerEditorCommand("editor.action.indentLines")},
	{ctrl: true, alt: false, shift: false, key: "[", run: () => triggerEditorCommand("editor.action.outdentLines")},
	{ctrl: true, alt: false, shift: false, key: "Enter", run: () => triggerEditorCommand("editor.action.insertLineAfter")},
	{ctrl: true, alt: false, shift: true, key: "Enter", run: () => triggerEditorCommand("editor.action.insertLineBefore")},
	{ctrl: true, alt: false, shift: false, key: " ", run: () => triggerEditorCommand("editor.action.triggerSuggest")},
	{ctrl: true, alt: false, shift: false, key: ".", run: () => triggerEditorCommand("editor.action.quickFix")},
	{ctrl: true, alt: false, shift: false, key: "Backspace", run: () => triggerEditorCommand("deleteWordLeft")},
	{ctrl: true, alt: false, shift: false, key: "Delete", run: () => triggerEditorCommand("deleteWordRight")},
	{ctrl: false, alt: true, shift: true, key: "f", run: () => formatCurrentDocument()},
];

function typeShiftedKey(rawKey) {
	if (rawKey.length !== 1) return;
	const shiftedText = /[a-z]/i.test(rawKey) ? rawKey.toUpperCase() : (SHIFTED_SYMBOLS[rawKey] || rawKey);
	runWithWritable(() => editor.trigger("keyboard", "type", {text: shiftedText}));
}
function dispatchSyntheticKey(key, modifiers) {
	if (!hasActiveEditor()) return;
	const editorDom = editor.getDomNode();
	const textarea = editorDom ? editorDom.querySelector("textarea") : null;
	if (!textarea) return;
	let keyCode = SYNTHETIC_KEY_CODES[key];
	if (keyCode === undefined && /^[a-z0-9]$/.test(key)) keyCode = key.toUpperCase().charCodeAt(0);
	if (keyCode === undefined) return;
	const syntheticEvent = new KeyboardEvent("keydown", {key, ctrlKey: modifiers.ctrl, altKey: modifiers.alt, shiftKey: modifiers.shift, bubbles: true, cancelable: true});
	Object.defineProperty(syntheticEvent, "keyCode", {get: () => keyCode});
	Object.defineProperty(syntheticEvent, "which", {get: () => keyCode});
	runWithWritable(() => textarea.dispatchEvent(syntheticEvent));
}
function handleModifiedKey(rawKey, modifiers) {
	if (!hasActiveEditor() || !rawKey) return;
	const now = Date.now();
	if (rawKey === lastHandledKey && now - lastHandledAt < 60) return;
	lastHandledKey = rawKey;
	lastHandledAt = now;
	const key = rawKey.length === 1 ? rawKey.toLowerCase() : rawKey;
	if (!modifiers.ctrl && !modifiers.alt) {
		if (modifiers.shift) typeShiftedKey(rawKey);
		return;
	}
	const matchedAction = MODIFIED_KEY_ACTIONS.find(action => action.key === key && action.ctrl === modifiers.ctrl && action.alt === modifiers.alt && action.shift === modifiers.shift);
	if (!matchedAction) {
		dispatchSyntheticKey(key, modifiers);
		return;
	}
	Promise.resolve(matchedAction.run()).catch(error => console.warn("[Modifier] gagal:", error));
}

// Dipakai tombol panah: Shift = pilih teks, Ctrl = loncat per kata, Alt = pindah baris (Alt+Shift = salin baris).
function moveCursorWithModifiers(direction) {
	if (!hasActiveEditor()) return;
	const modifiers = getEffectiveModifiers() || {ctrl: false, alt: false, shift: false};
	const isVertical = direction === "Up" || direction === "Down";
	if (modifiers.alt && isVertical) {
		const lineCommand = (modifiers.shift ? "editor.action.copyLines" : "editor.action.moveLines") + direction + "Action";
		runWithWritable(() => editor.trigger("toolbar", lineCommand, null));
		return;
	}
	let commandName = "cursor" + direction;
	if (modifiers.ctrl && !isVertical) commandName = "cursorWord" + direction;
	if (modifiers.shift) commandName += "Select";
	editor.trigger("toolbar", commandName, null);
}

function isEditorEventTarget(target) {
	if (!hasActiveEditor() || !target) return false;
	const editorDom = editor.getDomNode();
	return !!editorDom && editorDom.contains(target);
}
function onModifiedKeydown(event) {
	if (!event.isTrusted || !isEditorEventTarget(event.target)) return;
	const modifiers = getEffectiveModifiers();
	if (!modifiers) return;
	if (event.keyCode === 229 || event.key === "Process" || event.key === "Unidentified") return;
	if (["Control", "Shift", "Alt", "Meta", "CapsLock"].includes(event.key)) return;
	if (event.ctrlKey || event.altKey || event.metaKey) return;
	event.preventDefault();
	event.stopPropagation();
	handleModifiedKey(event.key, modifiers);
}
function onModifiedBeforeInput(event) {
	if (!isEditorEventTarget(event.target)) return;
	const modifiers = getEffectiveModifiers();
	if (!modifiers) return;
	if (event.inputType !== "insertText" && event.inputType !== "insertReplacementText") return;
	const typedText = event.data || "";
	if (!typedText) return;
	event.preventDefault();
	event.stopPropagation();
	handleModifiedKey(typedText.slice(-1), modifiers);
}
function onModifiedCompositionUpdate(event) {
	if (!isEditorEventTarget(event.target)) return;
	const composedText = event.data || "";
	const previousText = lastComposedText;
	lastComposedText = composedText;
	const modifiers = getEffectiveModifiers();
	if (!modifiers) return;
	const addedText = composedText.startsWith(previousText) ? composedText.slice(previousText.length) : composedText.slice(-1);
	if (!addedText) return;
	handleModifiedKey(addedText.slice(-1), modifiers);
}

function setupModifierKeys() {
	document.addEventListener("keydown", onModifiedKeydown, true);
	document.addEventListener("beforeinput", onModifiedBeforeInput, true);
	document.addEventListener("compositionstart", () => { lastComposedText = ""; }, true);
	document.addEventListener("compositionupdate", onModifiedCompositionUpdate, true);
	document.addEventListener("compositionend", () => { lastComposedText = ""; }, true);
	window.addEventListener("blur", releaseAllModifiers);
	document.addEventListener("visibilitychange", () => { if (document.hidden) releaseAllModifiers(); });
}
// ================= Keyboard custom (hanya ASCII) =================
// Semua tombol adalah elemen web, jadi menahan Ctrl/Alt/Shift sambil menyentuh tombol lain (multi-touch) bekerja
// tanpa bergantung pada keyboard bawaan Android. Saat aktif, keyboard bawaan disembunyikan (inputmode="none").
const CKB_STORE = "mc-editor-ckb";
const CKB_SCALE_STORE = "mc-editor-ckb-scale";
const CKB_AUTOCLOSE_KEY = "mc-editor-ckb-autoclose";
const CKB_ROWS = {
	abc: [
		"1 2 3 4 5 6 7 8 9 0",
		"q w e r t y u i o p",
		"_:0.5 a s d f g h j k l _:0.5",
		"_:1 z x c v b n m _:1",
		"SYM:2 SPACE:6 _:2",
	],
	sym: [
		"@ # $ UNDERSCORE & - + ( ) /",
		'_:0.5 ~ * " \' : ; ! ? ` _:0.5',
		"_:3 UP DOWN LEFT RIGHT _:3",
		"ABC:2 , SPACE:4 . _:2",
	],
};
const CKB_NAMED = {
	SHIFT: {label: "Shift", mod: "shift"}, CTRL: {label: "Ctrl", mod: "ctrl"}, ALT: {label: "Alt", mod: "alt"},
	BKSP: {label: "⌫", name: "Backspace", repeat: true}, TAB: {label: "Tab", name: "Tab"}, ENTER: {label: "Enter", name: "Enter"},
	SPACE: {label: "Space", name: " ", repeat: true}, UNDERSCORE: {label: "_", ch: "_", layer: "sym"},
	HIDE: {label: "Tutup", hide: true}, SYM: {label: "?123", layer: "sym"}, ABC: {label: "abc", layer: "abc"},
	LEFT: {label: "←", name: "ArrowLeft", repeat: true}, RIGHT: {label: "→", name: "ArrowRight", repeat: true},
	UP: {label: "↑", name: "ArrowUp", repeat: true}, DOWN: {label: "↓", name: "ArrowDown", repeat: true},
	HOME: {label: "Home", name: "Home"}, END: {label: "End", name: "End"},
};
const ckb = {
	open: false, layer: "abc", root: null, held: {ctrl: null, alt: null, shift: null}, latch: {ctrl: false, alt: false, shift: false},
	lock: false, used: {ctrl: false, alt: false, shift: false}, downAt: {ctrl: 0, alt: 0, shift: 0}, lastShiftTap: 0,
	pointers: new Map(), repeatTimer: null, repeatInterval: null, focused: false, wasActive: false,
};

function getCkbAutoClose() {
	try { return localStorage.getItem(CKB_AUTOCLOSE_KEY) !== "off"; } catch (error) { return true; }
}
function ckbEditorInput() {
	if (!hasActiveEditor()) return null;
	const dom = editor.getDomNode();
	return dom ? dom.querySelector("textarea, .native-edit-context") : null;
}
function ckbApplyInputMode() {
	const input = ckbEditorInput();
	if (!input) return;
	input.removeAttribute("inputmode");
}
function ckbPaint() {
	if (!ckb.root) return;
	const shiftOn = modifierState.shift;
	document.querySelectorAll("#ckb .ckb-k, #actionbar [data-mod]").forEach(key => {
		const mod = key.dataset.mod;
		if (mod) {
			key.classList.toggle("held", ckb.held[mod] !== null);
			key.classList.toggle("latched", ckb.latch[mod] && ckb.held[mod] === null);
			key.classList.toggle("locked", mod === "shift" && ckb.lock);
		}
		if (key.dataset.letter) key.textContent = shiftOn ? key.dataset.upper : key.dataset.ch;
	});
}
function ckbSync() {
	["ctrl", "alt", "shift"].forEach(name => {
		const on = ckb.held[name] !== null || ckb.latch[name] || (name === "shift" && ckb.lock);
		if (modifierState[name] !== on) setModifier(name, on);
	});
	ckbPaint();
	const anyActive = ckb.held.ctrl !== null || ckb.held.alt !== null || ckb.held.shift !== null || ckb.latch.ctrl || ckb.latch.alt || ckb.latch.shift || ckb.lock;
	const wasActive = ckb.wasActive;
	ckb.wasActive = anyActive;
	if (wasActive && !anyActive && ckb.open && getCkbAutoClose()) ckbSetOpen(false);
}
function ckbClearOneShot() {
	let changed = false;
	["ctrl", "alt", "shift"].forEach(name => { if (ckb.latch[name]) { ckb.latch[name] = false; changed = true; } });
	if (changed) ckbSync();
}
function ckbSetLayer(layer) {
	ckb.layer = layer;
	ckb.root.querySelectorAll(".ckb-layer").forEach(element => { element.style.display = element.dataset.layer === layer ? "" : "none"; });
}

const CKB_MOVE = {ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down"};
// Overlay (menu konteks) Monaco dianggap terbuka kalau ada .context-view yang berisi menu dan sedang tampil.
// Selama terbuka, tombol keyboard/modifier tidak boleh memindahkan fokus karena itu menutup overlay-nya.
function isMonacoOverlayOpen() {
	const contextView = document.querySelector(".context-view");
	if (!contextView || !contextView.querySelector(".monaco-menu")) return false;
	return contextView.getClientRects().length > 0;
}
function ckbSuggestOpen() {
	const dom = hasActiveEditor() ? editor.getDomNode() : null;
	return !!(dom && dom.querySelector(".suggest-widget.visible"));
}
function ckbRun(command) {
	return runWithWritable(() => editor.trigger("keyboard", command, null));
}
function ckbPressKey(def) {
	if (!hasActiveEditor()) return;
	try { if (!isMonacoOverlayOpen() && !editor.hasTextFocus()) editor.focus(); } catch (error) {}
	const mods = {ctrl: modifierState.ctrl, alt: modifierState.alt, shift: modifierState.shift};
	["ctrl", "alt", "shift"].forEach(name => { if (ckb.held[name] !== null) ckb.used[name] = true; });
	const suggest = ckbSuggestOpen();
	const name = def.name;
	if (name === "Backspace") ckbRun(mods.ctrl ? "deleteWordLeft" : "deleteLeft");
	else if (name === "Enter") {
		if (suggest) ckbRun("acceptSelectedSuggestion");
		else if (mods.ctrl) ckbRun(mods.shift ? "editor.action.insertLineBefore" : "editor.action.insertLineAfter");
		else runWithWritable(() => editor.trigger("keyboard", "type", {text: "\n"}));
	} else if (name === "Tab") {
		if (suggest) ckbRun("acceptSelectedSuggestion");
		else ckbRun(mods.shift ? "outdent" : "tab");
	} else if (name === " ") {
		if (mods.ctrl || mods.alt) handleModifiedKey(" ", mods);
		else runWithWritable(() => editor.trigger("keyboard", "type", {text: " "}));
	} else if (CKB_MOVE[name]) {
		if (suggest && (name === "ArrowUp" || name === "ArrowDown")) ckbRun(name === "ArrowUp" ? "selectPrevSuggestion" : "selectNextSuggestion");
		else moveCursorWithModifiers(CKB_MOVE[name]);
	} else if (name === "Home" || name === "End") {
		let command = mods.ctrl ? (name === "Home" ? "cursorTop" : "cursorBottom") : (name === "Home" ? "cursorHome" : "cursorEnd");
		if (mods.shift) command += "Select";
		editor.trigger("keyboard", command, null);
	} else if (typeof def.ch === "string") {
		if (mods.ctrl || mods.alt) handleModifiedKey(def.ch, mods);
		else {
			const text = def.layer === "sym" ? def.ch : (mods.shift ? (/[a-z]/.test(def.ch) ? def.ch.toUpperCase() : (SHIFTED_SYMBOLS[def.ch] || def.ch)) : def.ch);
			runWithWritable(() => editor.trigger("keyboard", "type", {text}));
		}
	}
}
function ckbStopRepeat() {
	clearTimeout(ckb.repeatTimer);
	clearInterval(ckb.repeatInterval);
	ckb.repeatTimer = ckb.repeatInterval = null;
}
function ckbBuild() {
	const root = document.getElementById("ckb");
	if (!root || root.dataset.built) return;
	root.dataset.built = "1";
	ckb.root = root;
	Object.keys(CKB_ROWS).forEach(layerName => {
		const layer = document.createElement("div");
		layer.className = "ckb-layer";
		layer.dataset.layer = layerName;
		if (layerName !== ckb.layer) layer.style.display = "none";
		CKB_ROWS[layerName].forEach(rowText => {
			const row = document.createElement("div");
			row.className = "ckb-row";
			rowText.match(/[^ ]+/g).forEach(token => {
				const parts = /^(.+?)(?::([\d.]+))?$/.exec(token);
				let id = parts[1];
				const width = parts[2] ? Number(parts[2]) : 1;
				const key = document.createElement("button");
				key.type = "button";
				key.className = "ckb-k";
				key.style.flexGrow = String(width);
				if (id === "_") { const sp = document.createElement("span"); sp.style.flex = (width) + " 1 0"; row.appendChild(sp); return; }
				const named = CKB_NAMED[id];
				let def;
				if (named) {
					def = Object.assign({}, named);
					key.textContent = named.label;
					if (named.mod) { key.dataset.mod = named.mod; key.classList.add("ckb-mod"); }
					else if (!named.ch) key.classList.add("ckb-fn");
				} else {
					def = {ch: id, layer: layerName};
					key.textContent = id;
					if (layerName === "abc" && /^[a-z]$/.test(id)) { key.dataset.letter = "1"; key.dataset.ch = id; key.dataset.upper = id.toUpperCase(); }
				}
				bindCkbKey(key, def);
				row.appendChild(key);
			});
			layer.appendChild(row);
		});
		root.appendChild(layer);
	});
	const handle = document.createElement("div");
	handle.className = "ckb-handle";
	handle.innerHTML = '<span class="ckb-grip">Geser</span><button type="button" class="ckb-x">x</button>';
	root.insertBefore(handle, root.firstChild);
	handle.querySelector(".ckb-x").addEventListener("click", () => ckbSetOpen(false));
	let drag = null;
	handle.addEventListener("pointerdown", event => {
		if (event.target.closest(".ckb-x")) return;
		const r = root.getBoundingClientRect();
		drag = {id: event.pointerId, dx: event.clientX - r.left, dy: event.clientY - r.top};
		try { handle.setPointerCapture(event.pointerId); } catch (error) {}
		event.preventDefault();
	});
	handle.addEventListener("pointermove", event => {
		if (!drag || drag.id !== event.pointerId) return;
		const w = root.offsetWidth, h = root.offsetHeight;
		const x = Math.max(0, Math.min(innerWidth - w, event.clientX - drag.dx));
		const y = Math.max(0, Math.min(innerHeight - h, event.clientY - drag.dy));
		root.style.left = x + "px"; root.style.top = y + "px"; root.style.bottom = "auto";
	});
	const endDrag = () => { drag = null; };
	handle.addEventListener("pointerup", endDrag);
	handle.addEventListener("pointercancel", endDrag);
	const resizeGrip = document.createElement("div");
	resizeGrip.className = "ckb-resize";
	root.appendChild(resizeGrip);
	try {
		const savedScale = parseFloat(localStorage.getItem(CKB_SCALE_STORE));
		if (savedScale >= 0.8 && savedScale <= 3) root.style.setProperty("--ckb-scale", String(savedScale));
	} catch (error) {}
	let resize = null;
	resizeGrip.addEventListener("touchstart", event => event.preventDefault(), {passive: false});
	resizeGrip.addEventListener("pointerdown", event => {
		const startScale = parseFloat(getComputedStyle(root).getPropertyValue("--ckb-scale")) || 1.2;
		resize = {id: event.pointerId, startX: event.clientX, startWidth: root.getBoundingClientRect().width, startScale};
		try { resizeGrip.setPointerCapture(event.pointerId); } catch (error) {}
		event.preventDefault();
		event.stopPropagation();
	});
	resizeGrip.addEventListener("pointermove", event => {
		if (!resize || resize.id !== event.pointerId) return;
		const baseWidth = resize.startWidth / resize.startScale;
		const maxScale = (innerWidth - 16) / baseWidth;
		const wantedScale = resize.startScale * (resize.startWidth + event.clientX - resize.startX) / resize.startWidth;
		root.style.setProperty("--ckb-scale", Math.min(maxScale, Math.max(0.8, wantedScale)).toFixed(3));
		const bounds = root.getBoundingClientRect();
		if (bounds.right > innerWidth) root.style.left = Math.max(0, innerWidth - bounds.width) + "px";
		if (root.style.top && bounds.bottom > innerHeight) root.style.top = Math.max(0, innerHeight - bounds.height) + "px";
	});
	const endResize = () => {
		if (!resize) return;
		resize = null;
		try { localStorage.setItem(CKB_SCALE_STORE, root.style.getPropertyValue("--ckb-scale")); } catch (error) {}
	};
	resizeGrip.addEventListener("pointerup", endResize);
	resizeGrip.addEventListener("pointercancel", endResize);
	window.addEventListener("pointerup", ckbPointerEnd, true);
	window.addEventListener("pointercancel", ckbPointerEnd, true);
	window.addEventListener("blur", () => {
		ckb.held = {ctrl: null, alt: null, shift: null};
		ckb.latch = {ctrl: false, alt: false, shift: false};
		ckb.lock = false;
		ckbStopRepeat();
		ckbSync();
	});
}
function ckbPointerEnd(event) {
	const entry = ckb.pointers.get(event.pointerId);
	if (!entry) return;
	ckb.pointers.delete(event.pointerId);
	entry.key.classList.remove("down");
	if (entry.repeat) ckbStopRepeat();
	if (entry.mod) {
		const name = entry.mod;
		if (ckb.held[name] !== event.pointerId) return;
		ckb.held[name] = null;
		const quick = Date.now() - ckb.downAt[name] < 350 && !ckb.used[name];
		if (quick) {
			if (name === "shift") {
				const now = Date.now();
				if (ckb.lock) { ckb.lock = false; ckb.latch.shift = false; }
				else if (ckb.latch.shift && now - ckb.lastShiftTap < 450) { ckb.lock = true; ckb.latch.shift = false; }
				else ckb.latch.shift = !ckb.latch.shift;
				ckb.lastShiftTap = now;
			} else {
				ckb.latch[name] = !ckb.latch[name];
			}
		}
		ckbSync();
	}
}
function bindCkbKey(key, def) {
	key.addEventListener("mousedown", event => event.preventDefault());
	key.addEventListener("touchstart", event => event.preventDefault(), {passive: false});
	key.addEventListener("contextmenu", event => event.preventDefault());
	key.addEventListener("pointerdown", event => {
		event.preventDefault();
		event.stopPropagation();
		key.classList.add("down");
		if (def.hide) { ckbSetOpen(false); return; }
		if (def.layer && !def.ch) { Object.keys(ckb.held).forEach(m => { if (ckb.held[m] !== null) ckb.used[m] = true; }); ckbSetLayer(def.layer); ckb.pointers.set(event.pointerId, {key}); return; }
		if (def.mod) {
			ckb.pointers.set(event.pointerId, {key, mod: def.mod});
			ckb.held[def.mod] = event.pointerId;
			ckb.used[def.mod] = false;
			ckb.downAt[def.mod] = Date.now();
			ckbSync();
			return;
		}
		ckb.pointers.set(event.pointerId, {key, repeat: !!def.repeat});
		ckbPressKey(def);
		ckbClearOneShot();
		if (def.repeat) {
			ckbStopRepeat();
			ckb.repeatTimer = setTimeout(() => {
				ckb.repeatInterval = setInterval(() => ckbPressKey(def), 55);
			}, 380);
		}
	});
}
function ckbSetOpen(open) {
	ckb.open = !!open;
	try { localStorage.setItem(CKB_STORE, ckb.open ? "on" : "off"); } catch (error) {}
	ckbBuild();
	if (ckb.root) ckb.root.classList.toggle("show", ckb.open);
	const toggle = document.getElementById("btn-ckb");
	if (toggle) toggle.classList.toggle("primary", ckb.open);
	if (toggle) toggle.setAttribute("aria-pressed", ckb.open ? "true" : "false");
	if (!ckb.open) {
		ckb.held = {ctrl: null, alt: null, shift: null};
		ckb.latch = {ctrl: false, alt: false, shift: false};
		ckb.lock = false;
		ckbStopRepeat();
		if (ckb.root) ckbSetLayer("abc");
		ckbSync();
	}
	ckbApplyInputMode();
	if (ckb.open && hasActiveEditor() && !isMonacoOverlayOpen()) { try { editor.focus(); } catch (error) {} }
}
function setupCustomKeyboard() {
	ckbBuild();
	const autoCloseButton = document.getElementById("btn-ckb-autoclose");
	if (autoCloseButton) {
		const paintAutoClose = () => {
			const isOn = getCkbAutoClose();
			autoCloseButton.classList.toggle("primary", isOn);
			autoCloseButton.textContent = isOn ? "On" : "Off";
		};
		autoCloseButton.addEventListener("click", () => {
			try { localStorage.setItem(CKB_AUTOCLOSE_KEY, getCkbAutoClose() ? "off" : "on"); } catch (error) {}
			paintAutoClose();
		});
		paintAutoClose();
	}
	[["btn-mod-ctrl", "CTRL"], ["btn-mod-alt", "ALT"], ["btn-mod-shift", "SHIFT"]].forEach(([id, name]) => {
		const button = document.getElementById(id);
		if (!button) return;
		button.dataset.mod = CKB_NAMED[name].mod;
		bindCkbKey(button, CKB_NAMED[name]);
		button.addEventListener("pointerdown", () => { if (!ckb.open) ckbSetOpen(true); });
	});
	document.addEventListener("focusin", event => {
		if (ckb.open && hasActiveEditor() && editor.getDomNode() && editor.getDomNode().contains(event.target)) ckbApplyInputMode();
	}, true);
	let saved = "off";
	try { saved = localStorage.getItem(CKB_STORE) || "off"; } catch (error) {}
}
// Overlay Monaco hanya dibuka lewat Ctrl+Alt+L; sentuh-tahan tidak membukanya.
function showMonacoContextMenu() {
	if (!hasActiveEditor()) return;
	try {
		editor.updateOptions({contextmenu: true});
		editor.focus();
		editor.trigger("keyboard", "editor.action.showContextMenu", null);
	} catch (error) {}
	setTimeout(() => { try { editor.updateOptions({contextmenu: false}); } catch (error) {} }, 400);
}

export function attachEditorKit(instance, handlers) {
  editor = instance;
  actions = handlers;
  if (!globalsReady) {
    globalsReady = true;
    setupModifierKeys();
  }
  setupMobileFix(instance);
  setupCustomKeyboard();
  const byId = id => document.getElementById(id);
  const hold = (id, run) => bindHoldRepeat(byId(id), () => editor && run());
  for (const dir of ["Left", "Right", "Up", "Down"]) hold("btn-" + dir.toLowerCase(), () => moveCursorWithModifiers(dir));
  hold("btn-del-char", () => editor.trigger("toolbar", "deleteLeft", null));
  hold("btn-del-word", () => editor.trigger("toolbar", "deleteWordLeft", null));
  bindTap(byId("btn-undo"), doUndo);
  bindTap(byId("btn-redo"), doRedo);
  byId("btn-show-suggestion").addEventListener("click", () => {
    const open = editor.getDomNode().querySelector(".suggest-widget.visible");
    editor.focus();
    editor.trigger("keyboard", open ? "hideSuggestWidget" : "editor.action.triggerSuggest", {});
  });
  byId("btn-ckb").addEventListener("click", () => ckbSetOpen(!ckb.open));
  instance.onDidDispose(() => {
    ckbSetOpen(false);
    editor = null;
  });
}
