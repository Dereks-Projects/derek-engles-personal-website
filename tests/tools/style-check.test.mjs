/**
 * File:    style-check.test.mjs
 * Folder:  new-personal-brand-site/tests/tools/
 * Run:     node --test   (from the project root)
 *
 * Purpose: Unit tests for js/tools/style-check.js. Not deployed
 *          (see .vercelignore).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { applyFix, checkStyle } from '../../js/tools/style-check.js';
import { applyStyle } from '../../js/tools/unicode-styles.js';

const byId = (findings, id) => findings.find((finding) => finding.id === id);

test('clean text produces no findings', () => {
    assert.deepEqual(checkStyle('A clean, American sentence about flavor and color.'), []);
    assert.deepEqual(checkStyle(''), []);
});

test('em dashes are flagged with their positions', () => {
    const text = 'Service first \u2014 always \u2014 no exceptions.';
    const finding = byId(checkStyle(text), 'em-dash');
    assert.equal(finding.ranges.length, 2);
    assert.equal(text.slice(finding.ranges[0].start, finding.ranges[0].end), '\u2014');
    assert.equal(finding.isFixable, false);
});

test('en dashes and hyphens are not flagged', () => {
    assert.equal(byId(checkStyle('Pages 10\u201312, a well-made wine.'), 'em-dash'), undefined);
});

test('British spellings are flagged with American suggestions', () => {
    const text = 'My Favourite colour is organised around the 75 centilitre programme.';
    const finding = byId(checkStyle(text), 'british-spelling');
    assert.equal(finding.ranges.length, 5);
    assert.match(finding.detail, /Favourite to Favorite/);
    assert.match(finding.detail, /colour to color/);
    assert.match(finding.detail, /organised to organized/);
    assert.match(finding.detail, /centilitre to centiliter/);
    assert.match(finding.detail, /and 1 more/);
});

test('American look-alikes are left alone', () => {
    const text = 'The specialist gave an optimist emphasis on analyses, criticism, and the finalist meter.';
    assert.equal(byId(checkStyle(text), 'british-spelling'), undefined);
});

test('a British spelling set in Unicode bold is still found', () => {
    const text = `Great ${applyStyle('flavour', 'bold', true)} here`;
    const finding = byId(checkStyle(text), 'british-spelling');
    assert.equal(finding.ranges.length, 1);
    const { start, end } = finding.ranges[0];
    assert.equal(text.slice(start, end), applyStyle('flavour', 'bold', true));
});

test('doubled and trailing spaces are flagged and fixed', () => {
    const text = 'Two  spaces here.  \nNext line. ';
    const findings = checkStyle(text);
    assert.equal(byId(findings, 'double-space').ranges.length, 1);
    assert.equal(byId(findings, 'trailing-space').ranges.length, 2);

    const fixed = applyFix(applyFix(text, 'double-space'), 'trailing-space');
    assert.equal(fixed, 'Two spaces here.\nNext line.');
    assert.deepEqual(checkStyle(fixed), []);
});

test('applyFix ignores findings that are not fixable', () => {
    assert.equal(applyFix('A \u2014 B', 'em-dash'), 'A \u2014 B');
});
