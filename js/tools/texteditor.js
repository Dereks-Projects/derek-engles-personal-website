/**
 * File:    texteditor.js
 * Folder:  new-personal-brand-site/js/tools/
 * Route:   /tools/texteditor  (loaded as an ES module by tools/texteditor.html)
 *
 * Purpose: User interface for the Text editor tool. Wires the toolbar,
 *          keyboard shortcuts, undo history, live preview, platform ledger,
 *          house-style checks, clipboard, and draft autosave.
 *
 * Why a plain textarea: the text in the field is exactly the text that gets
 *          copied. There is no hidden rich-text layer to convert at copy
 *          time, so what is on screen is what lands in LinkedIn.
 *
 * Depends on (same folder):
 *          unicode-styles.js  text styling
 *          platforms.js       limits, counting rules, fold points
 *          style-check.js     house-style findings
 *
 * Storage: the draft is kept in this browser's localStorage under
 *          STORAGE_KEY. Nothing is sent anywhere.
 */

import { clearStyles, flagsBefore, styleState, styleText, toggleStyle, STYLE_NAMES } from './unicode-styles.js';
import { PLATFORMS, countCharacters, foldRule, getPlatform, splitAtFold } from './platforms.js';
import { applyFix, checkStyle } from './style-check.js';

/* ============================================
   CONFIGURATION
   ============================================ */

const STORAGE_KEY = 'derekengles.tools.texteditor.v1';
const SAVE_DELAY_MS = 300;
const COPY_CONFIRM_MS = 2000;
const HISTORY_LIMIT = 200;
const TYPING_PAUSE_MS = 1000;
const TYPING_BURST_MS = 4000;

const DEFAULT_PLATFORM_ID = 'linkedin';
const DEFAULT_DEVICE = 'desktop';
const DEVICES = Object.freeze(['desktop', 'mobile']);

const BULLET_PREFIX = '\u2022 ';
const ANY_LIST_PREFIX = /^\s*(?:[\u2022\u25E6\u25AA*-]|\d+[.)])\s+/;
const BULLET_LINE = /^\u2022 /;
const NUMBER_LINE = /^(\d+)\. /;

const NAVIGATION_KEYS = new Set([
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'PageUp',
    'PageDown',
]);

/** Characters offered in the Symbols panel. No em dash: house style. */
const MARK_SYMBOLS = Object.freeze([
    '\u2022', '\u25E6', '\u25AA', '\u2192', '\u21B3', '\u2713', '\u2715', '\u2605',
    '\u25C6', '\u2013', '\u00B7', '\u00B0', '\u00BD', '\u2116', '\u2122', '\u00AE',
    '\u00A9', '\u20AC', '\u00A3', '\u2026',
]);

/** Accented letters common in wine and hospitality terms. */
const ACCENT_SYMBOLS = Object.freeze([
    '\u00E9', '\u00E8', '\u00EA', '\u00EB', '\u00E0', '\u00E2', '\u00E4', '\u00E1',
    '\u00E3', '\u00E7', '\u00EE', '\u00EF', '\u00ED', '\u00F4', '\u00F6', '\u00F3',
    '\u00F5', '\u0151', '\u00F9', '\u00FB', '\u00FC', '\u00FA', '\u0171', '\u00F1',
    '\u0161', '\u010D', '\u017E', '\u0153', '\u00E6', '\u00DF', '\u00F8', '\u00E5',
    '\u00C9', '\u00C0', '\u00C7', '\u00D6', '\u00DC', '\u00D1',
]);

const numberFormat = new Intl.NumberFormat('en-US');

/* ============================================
   ELEMENTS
   ============================================ */

const elements = {
    input: document.getElementById('editor-input'),
    toolbar: document.querySelector('.editor-toolbar'),
    styleButtons: Array.from(document.querySelectorAll('.tool-button[data-style]')),
    undoButton: document.querySelector('[data-action="undo"]'),
    redoButton: document.querySelector('[data-action="redo"]'),
    symbolsToggle: document.getElementById('symbols-toggle'),
    symbolsPanel: document.getElementById('symbols-panel'),
    symbolsMarks: document.getElementById('symbols-marks'),
    symbolsAccents: document.getElementById('symbols-accents'),
    foldStatus: document.getElementById('fold-status'),
    copyButton: document.getElementById('copy-button'),
    clearAllButton: document.getElementById('clear-all-button'),
    actionStatus: document.getElementById('action-status'),
    checksEmpty: document.getElementById('checks-empty'),
    checksList: document.getElementById('checks-list'),
    preview: document.getElementById('preview'),
    previewBody: document.getElementById('preview-body'),
    previewContext: document.getElementById('preview-context'),
    deviceButtons: Array.from(document.querySelectorAll('.segmented [data-device]')),
    ledgerRows: document.getElementById('ledger-rows'),
};

/* ============================================
   STATE
   ============================================ */

const state = {
    platformId: DEFAULT_PLATFORM_ID,
    device: DEFAULT_DEVICE,
    isPreviewExpanded: false,
    /** Styles applied to the next characters typed when nothing is selected. */
    sticky: emptyFlags(),
    /** Next occurrence to show for each house-style finding, keyed by id. */
    findingCursor: new Map(),
    /** Ledger row elements keyed by platform id, built once. */
    ledger: new Map(),
};

let renderHandle = 0;
let saveHandle = 0;
let copyResetHandle = 0;

function emptyFlags() {
    return { bold: false, italic: false, mono: false, underline: false, strike: false };
}

function hasActiveFlag(flags) {
    return STYLE_NAMES.some((style) => flags[style]);
}

/* ============================================
   UNDO HISTORY
   The field is changed from script, which discards the browser's own undo
   stack, so the tool keeps its own. Each entry is the state after a change.
   ============================================ */

const history = {
    entries: [],
    index: -1,

    snapshot(kind) {
        const now = Date.now();
        return {
            kind,
            value: elements.input.value,
            start: elements.input.selectionStart,
            end: elements.input.selectionEnd,
            time: now,
            burstStart: now,
        };
    },

    reset() {
        this.entries = [this.snapshot('initial')];
        this.index = 0;
    },

    record(kind) {
        const entry = this.snapshot(kind);
        const top = this.entries[this.index];
        if (top && top.value === entry.value) {
            top.start = entry.start;
            top.end = entry.end;
            return;
        }

        const isAtTop = this.index === this.entries.length - 1;
        const continuesTyping =
            kind === 'typing' &&
            isAtTop &&
            top &&
            top.kind === 'typing' &&
            entry.time - top.time < TYPING_PAUSE_MS &&
            entry.time - top.burstStart < TYPING_BURST_MS;

        if (continuesTyping) {
            entry.burstStart = top.burstStart;
            this.entries[this.index] = entry;
            return;
        }

        this.entries = this.entries.slice(0, this.index + 1);
        this.entries.push(entry);
        if (this.entries.length > HISTORY_LIMIT) this.entries.shift();
        this.index = this.entries.length - 1;
    },

    canUndo() {
        return this.index > 0;
    },

    canRedo() {
        return this.index < this.entries.length - 1;
    },

    step(direction) {
        const target = this.index + direction;
        if (target < 0 || target >= this.entries.length) return null;
        this.index = target;
        // Ends the current typing burst so the next keystroke is a new entry.
        this.entries[target].kind = 'restored';
        return this.entries[target];
    },
};

function restoreHistory(direction) {
    const entry = history.step(direction);
    if (!entry) return;
    elements.input.value = entry.value;
    elements.input.focus();
    elements.input.setSelectionRange(entry.start, entry.end);
    adoptStyleAtCaret();
    scheduleRender();
    scheduleSave();
}

/* ============================================
   CHANGE PIPELINE
   ============================================ */

/**
 * Call after every change to the field.
 * @param {'typing'|'action'} kind  'typing' entries are merged into bursts.
 */
function afterChange(kind) {
    history.record(kind);
    scheduleRender();
    scheduleSave();
}

function scheduleRender() {
    if (renderHandle) return;
    renderHandle = requestAnimationFrame(() => {
        renderHandle = 0;
        render();
    });
}

function render() {
    const text = elements.input.value;
    resizeInput();
    renderToolbar();
    renderLedger(text);
    renderPreview(text);
    renderChecks(text);
}

function resizeInput() {
    elements.input.style.height = 'auto';
    elements.input.style.height = `${elements.input.scrollHeight}px`;
}

function announce(message) {
    elements.actionStatus.textContent = '';
    // Cleared first so repeating the same message is still announced.
    requestAnimationFrame(() => {
        elements.actionStatus.textContent = message;
    });
}

/* ============================================
   SELECTION HELPERS
   ============================================ */

function getSelectionRange() {
    return { start: elements.input.selectionStart, end: elements.input.selectionEnd };
}

/** Selects a range and scrolls it into view. */
function revealRange(start, end) {
    const input = elements.input;
    input.focus();
    input.setSelectionRange(start, end);
    // The field grows with its content, so the page is what scrolls. Measure
    // the text above the selection to find how far down it sits.
    const probe = input.value;
    const linesAbove = probe.slice(0, start).split('\n').length - 1;
    const totalLines = Math.max(probe.split('\n').length, 1);
    const offsetInField = (linesAbove / totalLines) * input.offsetHeight;
    const top = input.getBoundingClientRect().top + window.scrollY + offsetInField;
    const viewportTop = window.scrollY;
    const viewportBottom = viewportTop + window.innerHeight;
    if (top < viewportTop + 80 || top > viewportBottom - 120) {
        const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: Math.max(top - 160, 0), behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    }
}

/** Takes on the style of the character before the caret, as a word processor does. */
function adoptStyleAtCaret() {
    const { start, end } = getSelectionRange();
    if (start === end) {
        state.sticky = flagsBefore(elements.input.value, start);
    }
    renderToolbar();
}

/* ============================================
   STYLING
   ============================================ */

function toggleInlineStyle(style) {
    const input = elements.input;
    const { start, end } = getSelectionRange();

    if (start === end) {
        // Nothing selected: the button arms the style for what is typed next.
        const isOn = !state.sticky[style];
        state.sticky[style] = isOn;
        if (isOn && style === 'mono') {
            state.sticky.bold = false;
            state.sticky.italic = false;
        }
        if (isOn && (style === 'bold' || style === 'italic')) {
            state.sticky.mono = false;
        }
        input.focus();
        renderToolbar();
        return;
    }

    const result = toggleStyle(input.value.slice(start, end), style);
    input.focus();
    input.setRangeText(result.text, start, end, 'select');
    afterChange('action');
}

function clearFormatting() {
    const input = elements.input;
    const { start, end } = getSelectionRange();
    input.focus();

    if (start === end) {
        const cleared = clearStyles(input.value);
        if (cleared === input.value) return;
        input.value = cleared;
        const caret = Math.min(start, cleared.length);
        input.setSelectionRange(caret, caret);
        announce('Styling removed from the whole draft.');
    } else {
        input.setRangeText(clearStyles(input.value.slice(start, end)), start, end, 'select');
    }

    state.sticky = emptyFlags();
    afterChange('action');
}

/* ============================================
   LISTS
   ============================================ */

/**
 * Adds or removes a list marker on every selected line.
 * @param {'bullets'|'numbers'} kind
 */
function toggleList(kind) {
    const input = elements.input;
    const value = input.value;
    const { start, end } = getSelectionRange();
    const wasCollapsed = start === end;

    // A selection that ends just after a line break should not pull in the next line.
    const effectiveEnd = end > start && value[end - 1] === '\n' ? end - 1 : end;
    const blockStart = value.lastIndexOf('\n', start - 1) + 1;
    const nextBreak = value.indexOf('\n', effectiveEnd);
    const blockEnd = nextBreak === -1 ? value.length : nextBreak;

    const lines = value.slice(blockStart, blockEnd).split('\n');
    const contentLines = lines.filter((line) => line.trim() !== '');
    const marker = kind === 'bullets' ? BULLET_LINE : NUMBER_LINE;
    const isAlreadyList = contentLines.length > 0 && contentLines.every((line) => marker.test(line));

    let counter = 0;
    const updated = lines.map((line) => {
        if (line.trim() === '') {
            // An empty line gets a marker only when it is the sole line, so the
            // button can start a list from a blank line.
            if (lines.length === 1 && !isAlreadyList) return kind === 'bullets' ? BULLET_PREFIX : '1. ';
            return line;
        }
        const bare = line.replace(ANY_LIST_PREFIX, '');
        if (isAlreadyList) return bare;
        counter += 1;
        return kind === 'bullets' ? `${BULLET_PREFIX}${bare}` : `${counter}. ${bare}`;
    });

    const replacement = updated.join('\n');
    input.focus();
    input.setRangeText(replacement, blockStart, blockEnd, wasCollapsed ? 'end' : 'select');
    afterChange('action');
}

/**
 * On Enter inside a list item, starts the next item. On Enter in an empty
 * item, ends the list.
 * @returns {boolean} true when the key press was handled
 */
function continueList(event) {
    const input = elements.input;
    const { start, end } = getSelectionRange();
    if (start !== end) return false;

    const value = input.value;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineBeforeCaret = value.slice(lineStart, start);
    const bullet = BULLET_LINE.exec(lineBeforeCaret);
    const number = NUMBER_LINE.exec(lineBeforeCaret);
    if (!bullet && !number) return false;

    event.preventDefault();
    const prefixLength = (bullet || number)[0].length;
    const content = lineBeforeCaret.slice(prefixLength);

    if (content.trim() === '') {
        input.setRangeText('', lineStart, start, 'end');
    } else {
        const nextPrefix = bullet ? BULLET_PREFIX : `${Number(number[1]) + 1}. `;
        input.setRangeText(`\n${nextPrefix}`, start, start, 'end');
    }
    afterChange('action');
    return true;
}

/* ============================================
   SYMBOLS PANEL
   ============================================ */

function buildSymbolButtons(container, symbols) {
    const fragment = document.createDocumentFragment();
    for (const symbol of symbols) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'symbol-button';
        button.textContent = symbol;
        button.dataset.symbol = symbol;
        button.setAttribute('aria-label', `Insert ${symbol}`);
        fragment.append(button);
    }
    container.append(fragment);
}

function setSymbolsOpen(isOpen) {
    elements.symbolsPanel.hidden = !isOpen;
    elements.symbolsToggle.setAttribute('aria-expanded', String(isOpen));
}

function isSymbolsOpen() {
    return !elements.symbolsPanel.hidden;
}

function insertSymbol(symbol) {
    const input = elements.input;
    const { start, end } = getSelectionRange();
    input.focus();
    input.setRangeText(symbol, start, end, 'end');
    afterChange('action');
}

/* ============================================
   CLIPBOARD
   ============================================ */

async function copyDraft() {
    const text = elements.input.value;
    if (!text) {
        announce('Nothing to copy yet.');
        return;
    }

    let wasCopied = false;
    try {
        await navigator.clipboard.writeText(text);
        wasCopied = true;
    } catch (error) {
        // Clipboard API is unavailable outside a secure context or without
        // permission. Fall back to the selection-based command.
        const { start, end } = getSelectionRange();
        elements.input.focus();
        elements.input.select();
        wasCopied = document.execCommand('copy');
        elements.input.setSelectionRange(start, end);
    }

    if (!wasCopied) {
        announce('Copy failed. Select the text and press Ctrl+C.');
        elements.copyButton.textContent = 'Copy failed';
    } else {
        announce('Copied to the clipboard.');
        elements.copyButton.textContent = 'Copied';
    }

    window.clearTimeout(copyResetHandle);
    copyResetHandle = window.setTimeout(() => {
        elements.copyButton.textContent = 'Copy text';
    }, COPY_CONFIRM_MS);
}

function clearAll() {
    if (!elements.input.value) return;
    elements.input.value = '';
    elements.input.focus();
    state.sticky = emptyFlags();
    state.isPreviewExpanded = false;
    afterChange('action');
    announce('Draft cleared. Press Ctrl+Z to bring it back.');
}

/* ============================================
   AUTOSAVE
   ============================================ */

function scheduleSave() {
    window.clearTimeout(saveHandle);
    saveHandle = window.setTimeout(saveDraft, SAVE_DELAY_MS);
}

function saveDraft() {
    try {
        const payload = { text: elements.input.value, platformId: state.platformId, device: state.device };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (error) {
        // Storage can be full, blocked, or unavailable in private windows.
        // The editor keeps working without it.
    }
}

function loadDraft() {
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (!stored) return;
        const payload = JSON.parse(stored);
        if (typeof payload.text === 'string') elements.input.value = payload.text;
        if (getPlatform(payload.platformId)) state.platformId = payload.platformId;
        if (DEVICES.includes(payload.device)) state.device = payload.device;
    } catch (error) {
        // Unreadable or malformed saved data is ignored and the editor starts empty.
    }
}

/* ============================================
   RENDER: TOOLBAR
   ============================================ */

function renderToolbar() {
    const { start, end } = getSelectionRange();
    const flags = start === end ? state.sticky : styleState(elements.input.value.slice(start, end));
    for (const button of elements.styleButtons) {
        button.setAttribute('aria-pressed', String(Boolean(flags[button.dataset.style])));
    }
    elements.undoButton.disabled = !history.canUndo();
    elements.redoButton.disabled = !history.canRedo();
}

/* ============================================
   RENDER: PLATFORM LEDGER
   ============================================ */

function buildLedger() {
    const fragment = document.createDocumentFragment();

    for (const platform of PLATFORMS) {
        const row = document.createElement('label');
        row.className = 'ledger-row';

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'platform';
        radio.value = platform.id;
        radio.className = 'visually-hidden';
        radio.checked = platform.id === state.platformId;

        const marker = document.createElement('span');
        marker.className = 'ledger-marker';
        marker.setAttribute('aria-hidden', 'true');

        const name = document.createElement('span');
        name.className = 'ledger-name';
        name.textContent = platform.name;

        const leader = document.createElement('span');
        leader.className = 'ledger-leader';
        leader.setAttribute('aria-hidden', 'true');

        const count = document.createElement('span');
        count.className = 'ledger-count';
        const used = document.createElement('span');
        const limit = document.createElement('span');
        limit.className = 'ledger-limit';
        limit.textContent = ` / ${numberFormat.format(platform.limit)}`;
        const overNote = document.createElement('span');
        overNote.className = 'visually-hidden';
        count.append(used, limit, overNote);

        row.append(radio, marker, name, leader, count);
        fragment.append(row);
        state.ledger.set(platform.id, { row, used, overNote });
    }

    elements.ledgerRows.append(fragment);
}

function renderLedger(text) {
    for (const platform of PLATFORMS) {
        const parts = state.ledger.get(platform.id);
        const used = countCharacters(text, platform);
        const isOver = used > platform.limit;
        parts.used.textContent = numberFormat.format(used);
        parts.row.dataset.over = String(isOver);
        parts.overNote.textContent = isOver ? `, over the limit by ${numberFormat.format(used - platform.limit)}` : '';
        parts.row.title = isOver ? `Over by ${numberFormat.format(used - platform.limit)}` : '';
    }
}

/* ============================================
   RENDER: PREVIEW
   ============================================ */

const LINKABLE = /(https?:\/\/[^\s]+)|([#@][\p{L}\p{N}_]+)/gu;

/** Appends text to a node, wrapping links, hashtags, and mentions. */
function appendLinkified(node, text) {
    let cursor = 0;
    for (const match of text.matchAll(LINKABLE)) {
        if (match.index > cursor) node.append(text.slice(cursor, match.index));
        const link = document.createElement('span');
        link.className = 'post-link';
        link.textContent = match[0];
        node.append(link);
        cursor = match.index + match[0].length;
    }
    if (cursor < text.length) node.append(text.slice(cursor));
}

function createMoreButton(label, isExpanding) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'post-more';
    button.textContent = label;
    button.addEventListener('click', () => {
        state.isPreviewExpanded = isExpanding;
        renderPreview(elements.input.value);
    });
    return button;
}

function renderPreview(text) {
    const platform = getPlatform(state.platformId);
    const rule = foldRule(platform, state.device);
    const body = elements.previewBody;

    elements.preview.dataset.device = state.device;
    for (const button of elements.deviceButtons) {
        button.setAttribute('aria-pressed', String(button.dataset.device === state.device));
    }

    body.replaceChildren();
    body.classList.toggle('is-empty', text.trim() === '');

    if (text.trim() === '') {
        body.textContent = 'Your post shows up here as you write.';
        elements.foldStatus.textContent = '';
        elements.previewContext.textContent = describePreview(platform, rule);
        return;
    }

    const fold = rule ? splitAtFold(text, rule) : null;

    if (fold && fold.isFolded && !state.isPreviewExpanded) {
        appendLinkified(body, fold.head.trimEnd());
        body.append(' \u2026 ', createMoreButton('more', true));
    } else {
        appendLinkified(body, text);
        if (fold && fold.isFolded) {
            body.append('\n', createMoreButton('Show less', false));
        }
    }

    elements.foldStatus.textContent = describeFold(platform, fold);
    elements.previewContext.textContent = describePreview(platform, rule);
}

function describeFold(platform, fold) {
    if (!fold) return '';
    const where = `${platform.name} ${state.device}`;
    if (!fold.isFolded) return `The whole post shows before the fold on ${where}.`;
    return `Readers see about the first ${numberFormat.format(fold.visibleCount)} characters on ${where}, then "more."`;
}

function describePreview(platform, rule) {
    if (!rule) return `${platform.name} has no fold to preview here.`;
    return `${platform.name}, ${state.device}. Fold points are estimates, and platforms move them.`;
}

/* ============================================
   RENDER: HOUSE STYLE CHECKS
   ============================================ */

function renderChecks(text) {
    const findings = checkStyle(text);
    const list = elements.checksList;
    list.replaceChildren();

    if (findings.length === 0) {
        list.hidden = true;
        elements.checksEmpty.hidden = false;
        elements.checksEmpty.textContent =
            text.trim() === ''
                ? 'Em dashes, British spellings, and stray spaces show up here as you write.'
                : 'Nothing to flag.';
        return;
    }

    list.hidden = false;
    elements.checksEmpty.hidden = true;

    for (const finding of findings) {
        const item = document.createElement('li');
        item.className = 'check';

        const textBlock = document.createElement('div');
        textBlock.className = 'check-text';
        const title = document.createElement('p');
        title.className = 'check-title';
        title.textContent = finding.title;
        const detail = document.createElement('p');
        detail.className = 'check-detail';
        detail.textContent = finding.detail;
        textBlock.append(title, detail);

        const actions = document.createElement('div');
        actions.className = 'check-actions';

        const showButton = document.createElement('button');
        showButton.type = 'button';
        showButton.className = 'button button-small';
        showButton.textContent = finding.ranges.length > 1 ? 'Show next' : 'Show';
        showButton.addEventListener('click', () => showFinding(finding));
        actions.append(showButton);

        if (finding.isFixable) {
            const fixButton = document.createElement('button');
            fixButton.type = 'button';
            fixButton.className = 'button button-small';
            fixButton.textContent = 'Fix all';
            fixButton.addEventListener('click', () => fixFinding(finding));
            actions.append(fixButton);
        }

        item.append(textBlock, actions);
        list.append(item);
    }
}

function showFinding(finding) {
    const position = (state.findingCursor.get(finding.id) || 0) % finding.ranges.length;
    const range = finding.ranges[position];
    state.findingCursor.set(finding.id, position + 1);
    revealRange(range.start, range.end);
}

function fixFinding(finding) {
    const input = elements.input;
    const fixed = applyFix(input.value, finding.id);
    if (fixed === input.value) return;
    const caret = Math.min(input.selectionStart, fixed.length);
    input.value = fixed;
    input.setSelectionRange(caret, caret);
    state.findingCursor.delete(finding.id);
    afterChange('action');
    announce('Fixed.');
}

/* ============================================
   EVENT HANDLERS
   ============================================ */

function onBeforeInput(event) {
    if (event.inputType === 'historyUndo') {
        event.preventDefault();
        restoreHistory(-1);
        return;
    }
    if (event.inputType === 'historyRedo') {
        event.preventDefault();
        restoreHistory(1);
        return;
    }

    // Style characters as they are typed while a style is armed. Composition
    // input (IME, some mobile keyboards) is left to the browser.
    if (event.inputType !== 'insertText' || event.isComposing || !event.data) return;
    if (!hasActiveFlag(state.sticky)) return;

    event.preventDefault();
    const input = elements.input;
    input.setRangeText(styleText(event.data, state.sticky), input.selectionStart, input.selectionEnd, 'end');
    afterChange('typing');
}

function onInput(event) {
    afterChange('typing');
    if (typeof event.inputType === 'string' && event.inputType.startsWith('delete')) {
        adoptStyleAtCaret();
    }
}

function onKeydown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (!event.isComposing) continueList(event);
        return;
    }

    const hasModifier = event.ctrlKey || event.metaKey;
    if (!hasModifier || event.altKey) return;

    const key = event.key.toLowerCase();
    let handler = null;

    if (!event.shiftKey) {
        if (key === 'b') handler = () => toggleInlineStyle('bold');
        else if (key === 'i') handler = () => toggleInlineStyle('italic');
        else if (key === 'u') handler = () => toggleInlineStyle('underline');
        else if (key === 'z') handler = () => restoreHistory(-1);
        else if (key === 'y') handler = () => restoreHistory(1);
    } else if (key === 'x') handler = () => toggleInlineStyle('strike');
    else if (key === 'z') handler = () => restoreHistory(1);
    else if (event.code === 'Digit8') handler = () => toggleList('bullets');
    else if (event.code === 'Digit7') handler = () => toggleList('numbers');

    if (handler) {
        event.preventDefault();
        handler();
    }
}

function onKeyup(event) {
    if (NAVIGATION_KEYS.has(event.key)) adoptStyleAtCaret();
}

function onToolbarClick(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;

    if (button.dataset.style) {
        toggleInlineStyle(button.dataset.style);
        return;
    }
    if (button.dataset.symbol) {
        insertSymbol(button.dataset.symbol);
        return;
    }
    if (button === elements.symbolsToggle) {
        setSymbolsOpen(!isSymbolsOpen());
        return;
    }

    switch (button.dataset.action) {
        case 'bullets':
        case 'numbers':
            toggleList(button.dataset.action);
            break;
        case 'undo':
            restoreHistory(-1);
            break;
        case 'redo':
            restoreHistory(1);
            break;
        case 'clear-format':
            clearFormatting();
            break;
        default:
            break;
    }
}

function onDocumentPointerDown(event) {
    if (!isSymbolsOpen()) return;
    const isInside = elements.symbolsPanel.contains(event.target) || elements.symbolsToggle.contains(event.target);
    if (!isInside) setSymbolsOpen(false);
}

function onDocumentKeydown(event) {
    if (event.key === 'Escape' && isSymbolsOpen()) {
        setSymbolsOpen(false);
        elements.symbolsToggle.focus();
    }
}

function onPlatformChange(event) {
    if (event.target.name !== 'platform' || !getPlatform(event.target.value)) return;
    state.platformId = event.target.value;
    state.isPreviewExpanded = false;
    renderPreview(elements.input.value);
    scheduleSave();
}

function onDeviceClick(event) {
    const button = event.target.closest('[data-device]');
    if (!button || !DEVICES.includes(button.dataset.device)) return;
    state.device = button.dataset.device;
    state.isPreviewExpanded = false;
    renderPreview(elements.input.value);
    scheduleSave();
}

/* ============================================
   START
   ============================================ */

function init() {
    loadDraft();
    buildSymbolButtons(elements.symbolsMarks, MARK_SYMBOLS);
    buildSymbolButtons(elements.symbolsAccents, ACCENT_SYMBOLS);
    buildLedger();
    history.reset();

    const input = elements.input;
    input.addEventListener('beforeinput', onBeforeInput);
    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onKeydown);
    input.addEventListener('keyup', onKeyup);
    input.addEventListener('mouseup', () => window.setTimeout(adoptStyleAtCaret, 0));
    input.addEventListener('select', renderToolbar);
    document.addEventListener('selectionchange', () => {
        if (document.activeElement === input) renderToolbar();
    });

    // Keeps the caret and selection in the draft when a toolbar button is
    // clicked with the mouse. Keyboard use of the toolbar is unaffected.
    elements.toolbar.addEventListener('mousedown', (event) => {
        if (event.target.closest('button')) event.preventDefault();
    });
    elements.toolbar.addEventListener('click', onToolbarClick);

    elements.copyButton.addEventListener('click', copyDraft);
    elements.clearAllButton.addEventListener('click', clearAll);
    elements.ledgerRows.addEventListener('change', onPlatformChange);
    elements.preview.addEventListener('click', onDeviceClick);

    document.addEventListener('pointerdown', onDocumentPointerDown);
    document.addEventListener('keydown', onDocumentKeydown);
    window.addEventListener('resize', scheduleRender);
    window.addEventListener('pagehide', saveDraft);

    render();
}

init();
