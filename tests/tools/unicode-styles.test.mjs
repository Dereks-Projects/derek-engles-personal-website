/**
 * File:    unicode-styles.test.mjs
 * Folder:  new-personal-brand-site/tests/tools/
 * Run:     node --test   (from the project root)
 *
 * Purpose: Unit tests for js/tools/unicode-styles.js. Not deployed
 *          (see .vercelignore).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    applyStyle,
    clearStyles,
    decode,
    encode,
    flagsBefore,
    plainWithMap,
    styleState,
    styleText,
    toRawRange,
    toggleStyle,
} from '../../js/tools/unicode-styles.js';

test('bold converts letters and digits to sans-serif bold', () => {
    assert.equal(applyStyle('Abc 123', 'bold', true), '𝗔𝗯𝗰 𝟭𝟮𝟯');
});

test('italic converts letters and leaves digits alone', () => {
    assert.equal(applyStyle('Abc 123', 'italic', true), '𝘈𝘣𝘤 123');
});

test('bold plus italic produces bold italic', () => {
    const bold = applyStyle('Wine', 'bold', true);
    assert.equal(applyStyle(bold, 'italic', true), '𝙒𝙞𝙣𝙚');
});

test('monospace replaces bold and italic', () => {
    const boldItalic = applyStyle(applyStyle('Code 7', 'bold', true), 'italic', true);
    assert.equal(applyStyle(boldItalic, 'mono', true), '𝙲𝚘𝚍𝚎 𝟽');
});

test('bold replaces monospace', () => {
    const mono = applyStyle('Code', 'mono', true);
    assert.equal(applyStyle(mono, 'bold', true), '𝗖𝗼𝗱𝗲');
});

test('clearStyles restores the original text exactly', () => {
    const original = 'Château Margaux 2015, Grüner Veltliner & Rosé.';
    let styled = applyStyle(original, 'bold', true);
    styled = applyStyle(styled, 'italic', true);
    styled = applyStyle(styled, 'underline', true);
    styled = applyStyle(styled, 'strike', true);
    assert.notEqual(styled, original);
    assert.equal(clearStyles(styled), original);
});

test('accented letters are styled and keep their accents', () => {
    const styled = applyStyle('Rosé', 'bold', true);
    assert.equal(styled, '𝗥𝗼𝘀𝗲\u0301');
    assert.equal(clearStyles(styled), 'Rosé');
});

test('toggle turns a style on, then off', () => {
    const on = toggleStyle('Hook', 'bold');
    assert.equal(on.isOn, true);
    const off = toggleStyle(on.text, 'bold');
    assert.equal(off.isOn, false);
    assert.equal(off.text, 'Hook');
});

test('toggle on partly styled text styles all of it', () => {
    const mixed = `${applyStyle('Half', 'bold', true)} plain`;
    const result = toggleStyle(mixed, 'bold');
    assert.equal(result.isOn, true);
    assert.equal(result.text, applyStyle('Half plain', 'bold', true));
});

test('underline and strikethrough add combining marks and can be removed', () => {
    const underlined = applyStyle('ab c', 'underline', true);
    assert.equal(underlined, 'a\u0332b\u0332 \u0332c\u0332');
    assert.equal(applyStyle(underlined, 'underline', false), 'ab c');

    const struck = applyStyle('ab', 'strike', true);
    assert.equal(struck, 'a\u0336b\u0336');
    assert.equal(styleState(struck).strike, true);
});

test('line breaks and emoji never receive underline marks', () => {
    const underlined = applyStyle('a\n🍷b', 'underline', true);
    assert.equal(underlined, 'a\u0332\n🍷b\u0332');
});

test('styleState ignores characters that cannot carry a style', () => {
    const state = styleState(`${applyStyle('Top 5', 'bold', true)} 🍷!`);
    assert.equal(state.bold, true);
    assert.equal(state.italic, false);
});

test('styleState reports nothing for text with no letters', () => {
    const state = styleState('🍷 !!');
    assert.equal(state.bold, false);
    assert.equal(state.mono, false);
});

test('serif bold pasted from another tool is recognized and cleared', () => {
    assert.equal(clearStyles('𝐁𝐨𝐥𝐝 𝟏'), 'Bold 1');
    assert.equal(styleState('𝐁𝐨𝐥𝐝').bold, true);
    assert.equal(clearStyles('𝑡ℎ𝑒'), 'the');
});

test('styleText applies several flags to typed characters', () => {
    assert.equal(styleText('a', { bold: true, underline: true }), '𝗮\u0332');
    assert.equal(styleText('a', { bold: true, mono: true }), '𝚊');
    assert.equal(styleText(' ', { bold: true }), ' ');
});

test('decode then encode leaves ordinary and styled text unchanged', () => {
    const samples = ['Plain text.', '𝗕𝗼𝗹𝗱 and 𝘪𝘵𝘢𝘭𝘪𝘤', 'Emoji 👩‍🍳 stay whole', 'Line one\nLine two', ''];
    for (const sample of samples) {
        assert.equal(encode(decode(sample)), sample);
    }
});

test('flagsBefore reads the style behind the caret and resets on a new line', () => {
    const text = `${applyStyle('Bold', 'bold', true)}\nplain`;
    const boldLength = applyStyle('Bold', 'bold', true).length;
    assert.equal(flagsBefore(text, boldLength).bold, true);
    assert.equal(flagsBefore(text, boldLength + 1).bold, false);
    assert.equal(flagsBefore(text, text.length).bold, false);
});

test('plainWithMap maps plain offsets back to the styled original', () => {
    const styled = `Say ${applyStyle('colour', 'bold', true)} now`;
    const mapping = plainWithMap(styled);
    assert.equal(mapping.plain, 'Say colour now');
    const start = mapping.plain.indexOf('colour');
    const range = toRawRange(mapping, start, start + 'colour'.length);
    assert.equal(styled.slice(range.start, range.end), applyStyle('colour', 'bold', true));
});

test('unknown style names are rejected', () => {
    assert.throws(() => applyStyle('abc', 'wavy', true), RangeError);
});
