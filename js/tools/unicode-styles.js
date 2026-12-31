/**
 * File:    unicode-styles.js
 * Folder:  new-personal-brand-site/js/tools/
 * Route:   loaded by /tools/texteditor
 *
 * Purpose: Converts plain text to and from Unicode "styled" text (bold,
 *          italic, monospace, underline, strikethrough) that survives being
 *          pasted into LinkedIn, Instagram, X, and other plain-text fields.
 *
 * Why:     Social platforms strip real formatting. The Mathematical
 *          Alphanumeric Symbols block (U+1D400 to U+1D7FF) holds letterforms
 *          that look bold or italic but are ordinary characters, so they
 *          paste anywhere. Underline and strikethrough are combining marks
 *          placed after each character.
 *
 * Design:  Pure functions only. No DOM access, so this module can be unit
 *          tested in Node (see tests/tools/unicode-styles.test.mjs).
 *
 * Model:   Text is decoded into "cells". A cell is one base character plus
 *          its style flags and any accents attached to it. Styles are changed
 *          on cells, then cells are encoded back to a string. Accented
 *          letters are decomposed first (NFD) so the base letter can be
 *          styled while its accent is kept, which matters for terms such as
 *          Château or Grüner Veltliner.
 */

const UNDERLINE_MARK = '\u0332';
const STRIKE_MARK = '\u0336';

const CODE_UPPER_A = 0x41;
const CODE_LOWER_A = 0x61;
const CODE_ZERO = 0x30;
const LETTER_COUNT = 26;
const DIGIT_COUNT = 10;

/** Style names accepted by every public function in this module. */
export const STYLE_NAMES = Object.freeze(['bold', 'italic', 'mono', 'underline', 'strike']);

/**
 * Alphabets this tool writes. Sans-serif forms are used because they match
 * the typefaces social platforms render body text in.
 * Unicode has no italic digits, so bold italic digits reuse the bold set.
 */
const OUTPUT_ALPHABETS = Object.freeze({
    bold: { upper: 0x1d5d4, lower: 0x1d5ee, digit: 0x1d7ec },
    italic: { upper: 0x1d608, lower: 0x1d622, digit: null },
    boldItalic: { upper: 0x1d63c, lower: 0x1d656, digit: 0x1d7ec },
    mono: { upper: 0x1d670, lower: 0x1d68a, digit: 0x1d7f6 },
});

/**
 * Alphabets recognized on input only. Text pasted from other formatters often
 * uses the serif forms. They are understood here and rewritten as sans-serif
 * the next time that text is restyled.
 */
const INPUT_ONLY_ALPHABETS = Object.freeze([
    { flags: { bold: true }, upper: 0x1d400, lower: 0x1d41a, digit: 0x1d7ce },
    { flags: { italic: true }, upper: 0x1d434, lower: 0x1d44e, digit: null },
    { flags: { bold: true, italic: true }, upper: 0x1d468, lower: 0x1d482, digit: null },
    { flags: {}, upper: 0x1d5a0, lower: 0x1d5ba, digit: 0x1d7e2 },
]);

/** Serif italic "h" sits outside its block for historical reasons. */
const SERIF_ITALIC_SMALL_H = 0x210e;

const COMBINING_MARK = /^\p{M}$/u;
const LINE_BREAK = /^[\n\r\u2028\u2029]$/;
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const MARKABLE = /^[\p{L}\p{N}\p{P}\p{S}\p{Zs}]$/u;
const WHITESPACE = /^\s$/u;

/** Reverse lookup: styled code point -> { base, kind, bold, italic, mono }. */
const STYLED_LOOKUP = buildStyledLookup();

function buildStyledLookup() {
    const lookup = new Map();

    const register = (alphabet, flags) => {
        const entry = (base, kind) => ({
            base,
            kind,
            bold: Boolean(flags.bold),
            italic: Boolean(flags.italic),
            mono: Boolean(flags.mono),
        });
        for (let i = 0; i < LETTER_COUNT; i += 1) {
            lookup.set(alphabet.upper + i, entry(String.fromCodePoint(CODE_UPPER_A + i), 'upper'));
            lookup.set(alphabet.lower + i, entry(String.fromCodePoint(CODE_LOWER_A + i), 'lower'));
        }
        if (alphabet.digit !== null && alphabet.digit !== undefined) {
            for (let i = 0; i < DIGIT_COUNT; i += 1) {
                lookup.set(alphabet.digit + i, entry(String.fromCodePoint(CODE_ZERO + i), 'digit'));
            }
        }
    };

    INPUT_ONLY_ALPHABETS.forEach((alphabet) => register(alphabet, alphabet.flags));
    lookup.set(SERIF_ITALIC_SMALL_H, { base: 'h', kind: 'lower', bold: false, italic: true, mono: false });

    // Bold italic is registered before bold so the shared digit range resolves
    // to plain bold, which is what those digits actually are.
    register(OUTPUT_ALPHABETS.boldItalic, { bold: true, italic: true });
    register(OUTPUT_ALPHABETS.bold, { bold: true });
    register(OUTPUT_ALPHABETS.italic, { italic: true });
    register(OUTPUT_ALPHABETS.mono, { mono: true });

    return lookup;
}

function classifyPlain(character) {
    if (character >= 'A' && character <= 'Z') return 'upper';
    if (character >= 'a' && character <= 'z') return 'lower';
    if (character >= '0' && character <= '9') return 'digit';
    return 'other';
}

function createCell(character, rawStart, rawEnd) {
    const styled = STYLED_LOOKUP.get(character.codePointAt(0));
    const source = styled || { base: character, kind: classifyPlain(character), bold: false, italic: false, mono: false };
    return {
        base: source.base,
        kind: source.kind,
        bold: source.bold,
        italic: source.italic,
        mono: source.mono,
        underline: false,
        strike: false,
        marks: '',
        rawStart,
        rawEnd,
    };
}

/**
 * Splits text into cells without changing it.
 * rawStart and rawEnd are UTF-16 offsets into the original string.
 *
 * @param {string} text
 * @returns {Array<object>} cells
 */
export function decode(text) {
    const cells = [];
    let offset = 0;

    for (const character of text) {
        const start = offset;
        offset += character.length;
        const previous = cells[cells.length - 1];

        if (previous && COMBINING_MARK.test(character) && !LINE_BREAK.test(previous.base)) {
            if (character === UNDERLINE_MARK) {
                previous.underline = true;
            } else if (character === STRIKE_MARK) {
                previous.strike = true;
            } else {
                previous.marks += character;
            }
            previous.rawEnd = offset;
        } else {
            cells.push(createCell(character, start, offset));
        }
    }

    return cells;
}

function encodeBase(cell) {
    if (cell.kind === 'other') return cell.base;

    let alphabet = null;
    if (cell.mono) alphabet = OUTPUT_ALPHABETS.mono;
    else if (cell.bold && cell.italic) alphabet = OUTPUT_ALPHABETS.boldItalic;
    else if (cell.bold) alphabet = OUTPUT_ALPHABETS.bold;
    else if (cell.italic) alphabet = OUTPUT_ALPHABETS.italic;
    if (!alphabet) return cell.base;

    const blockStart = alphabet[cell.kind];
    if (blockStart === null || blockStart === undefined) return cell.base;

    const plainStart = cell.kind === 'upper' ? CODE_UPPER_A : cell.kind === 'lower' ? CODE_LOWER_A : CODE_ZERO;
    return String.fromCodePoint(blockStart + (cell.base.codePointAt(0) - plainStart));
}

/**
 * Turns cells back into a string.
 *
 * @param {Array<object>} cells
 * @returns {string}
 */
export function encode(cells) {
    let output = '';
    for (const cell of cells) {
        output += encodeBase(cell) + cell.marks;
        if (cell.underline) output += UNDERLINE_MARK;
        if (cell.strike) output += STRIKE_MARK;
    }
    return output;
}

/** True when a combining underline or strikethrough can sit on this cell. */
function canCarryLine(cell) {
    if (cell.kind !== 'other') return true;
    if (LINE_BREAK.test(cell.base)) return false;
    if (cell.base.codePointAt(0) > 0xffff) return false;
    if (PICTOGRAPH.test(cell.base)) return false;
    return MARKABLE.test(cell.base);
}

function supportsStyle(cell, style) {
    switch (style) {
        case 'bold':
        case 'mono':
            return cell.kind !== 'other';
        case 'italic':
            return cell.kind === 'upper' || cell.kind === 'lower';
        case 'underline':
        case 'strike':
            return canCarryLine(cell);
        default:
            throw new RangeError(`Unknown style: ${style}`);
    }
}

function setStyleOnCells(cells, style, isOn) {
    for (const cell of cells) {
        if (!supportsStyle(cell, style)) continue;
        cell[style] = isOn;
        // Unicode has no bold or italic monospace, so the two are exclusive.
        if (isOn && style === 'mono') {
            cell.bold = false;
            cell.italic = false;
        }
        if (isOn && (style === 'bold' || style === 'italic')) {
            cell.mono = false;
        }
    }
}

/**
 * Reports which styles cover the whole of the given text.
 * A style counts as on only when every character able to carry it has it.
 * Spaces are ignored for underline and strikethrough so text styled by other
 * tools, which often skip spaces, still reads as underlined.
 *
 * @param {string} text
 * @returns {{bold: boolean, italic: boolean, mono: boolean, underline: boolean, strike: boolean}}
 */
export function styleState(text) {
    const cells = decode(text.normalize('NFD'));
    const state = {};
    for (const style of STYLE_NAMES) {
        const isLineStyle = style === 'underline' || style === 'strike';
        const eligible = cells.filter(
            (cell) => supportsStyle(cell, style) && !(isLineStyle && WHITESPACE.test(cell.base))
        );
        state[style] = eligible.length > 0 && eligible.every((cell) => cell[style]);
    }
    return state;
}

/**
 * Turns one style on or off across the text.
 *
 * @param {string} text
 * @param {string} style one of STYLE_NAMES
 * @param {boolean} isOn
 * @returns {string}
 */
export function applyStyle(text, style, isOn) {
    const cells = decode(text.normalize('NFD'));
    setStyleOnCells(cells, style, isOn);
    return encode(cells).normalize('NFC');
}

/**
 * Flips one style: removes it when the whole text already has it, adds it
 * otherwise.
 *
 * @param {string} text
 * @param {string} style one of STYLE_NAMES
 * @returns {{text: string, isOn: boolean}}
 */
export function toggleStyle(text, style) {
    const isOn = !styleState(text)[style];
    return { text: applyStyle(text, style, isOn), isOn };
}

/**
 * Applies a set of style flags to text. Used for characters typed while a
 * style button is held on.
 *
 * @param {string} text
 * @param {object} flags e.g. { bold: true, underline: true }
 * @returns {string}
 */
export function styleText(text, flags) {
    const cells = decode(text.normalize('NFD'));
    // Monospace is applied last because it replaces bold and italic.
    for (const style of ['bold', 'italic', 'underline', 'strike', 'mono']) {
        if (flags[style]) setStyleOnCells(cells, style, true);
    }
    return encode(cells).normalize('NFC');
}

/**
 * Removes every style and returns ordinary text.
 *
 * @param {string} text
 * @returns {string}
 */
export function clearStyles(text) {
    const cells = decode(text.normalize('NFD'));
    for (const cell of cells) {
        cell.bold = false;
        cell.italic = false;
        cell.mono = false;
        cell.underline = false;
        cell.strike = false;
    }
    return encode(cells).normalize('NFC');
}

/**
 * Style flags of the character just before the caret, so typing continues in
 * the style of the text it follows. Returns all false at the start of a line.
 *
 * @param {string} text
 * @param {number} caret UTF-16 offset
 * @returns {{bold: boolean, italic: boolean, mono: boolean, underline: boolean, strike: boolean}}
 */
export function flagsBefore(text, caret) {
    const empty = { bold: false, italic: false, mono: false, underline: false, strike: false };
    const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
    const cells = decode(text.slice(lineStart, caret));
    const last = cells[cells.length - 1];
    if (!last) return empty;
    return {
        bold: last.bold,
        italic: last.italic,
        mono: last.mono,
        underline: last.underline,
        strike: last.strike,
    };
}

/**
 * Builds an unstyled copy of the text plus an index map back to the original.
 * Lets checks (for example spelling) run on readable text and still point at
 * the right place in the styled original.
 *
 * @param {string} text
 * @returns {{plain: string, starts: number[], ends: number[]}}
 *          starts[i] and ends[i] are the raw offsets of the cell that
 *          produced UTF-16 unit i of plain.
 */
export function plainWithMap(text) {
    const cells = decode(text);
    const starts = [];
    const ends = [];
    let plain = '';

    for (const cell of cells) {
        const piece = cell.base + cell.marks;
        for (let i = 0; i < piece.length; i += 1) {
            starts.push(cell.rawStart);
            ends.push(cell.rawEnd);
        }
        plain += piece;
    }

    return { plain, starts, ends };
}

/**
 * Converts a range in plain text (from plainWithMap) to a range in the
 * original styled text.
 *
 * @param {{starts: number[], ends: number[]}} mapping
 * @param {number} plainStart inclusive
 * @param {number} plainEnd exclusive, must be greater than plainStart
 * @returns {{start: number, end: number}}
 */
export function toRawRange(mapping, plainStart, plainEnd) {
    return { start: mapping.starts[plainStart], end: mapping.ends[plainEnd - 1] };
}
