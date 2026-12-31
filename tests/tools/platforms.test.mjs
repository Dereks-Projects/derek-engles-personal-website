/**
 * File:    platforms.test.mjs
 * Folder:  new-personal-brand-site/tests/tools/
 * Run:     node --test   (from the project root)
 *
 * Purpose: Unit tests for js/tools/platforms.js. Not deployed
 *          (see .vercelignore).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { PLATFORMS, countCharacters, foldRule, getPlatform, splitAtFold } from '../../js/tools/platforms.js';

const linkedin = getPlatform('linkedin');
const x = getPlatform('x');
const bluesky = getPlatform('bluesky');
const threads = getPlatform('threads');

test('every platform has a unique id, a positive limit, and a known counter', () => {
    const ids = new Set();
    for (const platform of PLATFORMS) {
        assert.equal(ids.has(platform.id), false, `duplicate id ${platform.id}`);
        ids.add(platform.id);
        assert.ok(platform.limit > 0);
        assert.doesNotThrow(() => countCharacters('test', platform));
    }
});

test('plain text counts the same everywhere', () => {
    for (const platform of PLATFORMS) {
        assert.equal(countCharacters('Hello, world.', platform), 13, platform.name);
    }
});

test('Unicode bold costs two on LinkedIn and X, one on Bluesky', () => {
    const bold = '𝗕𝗼𝗹𝗱';
    assert.equal(countCharacters(bold, linkedin), 8);
    assert.equal(countCharacters(bold, x), 8);
    assert.equal(countCharacters(bold, bluesky), 4);
    assert.equal(countCharacters(bold, threads), 16);
});

test('a compound emoji counts as two on X and one on Bluesky', () => {
    assert.equal(countCharacters('👩‍🍳', x), 2);
    assert.equal(countCharacters('👩‍🍳', bluesky), 1);
});

test('URLs have a fixed cost where the platform sets one', () => {
    const text = 'Read https://www.restaurantstandards.com/a/very/long/path?with=query now';
    assert.equal(countCharacters(text, x), 'Read  now'.length + 23);
    assert.equal(countCharacters(text, linkedin), 'Read  now'.length + 24);
    assert.equal(countCharacters(text, bluesky), text.length);
});

test('foldRule returns null for platforms without a fold', () => {
    assert.equal(foldRule(x, 'desktop'), null);
    assert.deepEqual(foldRule(linkedin, 'mobile'), { chars: 140, lines: 3 });
});

test('splitAtFold leaves short text whole', () => {
    const result = splitAtFold('Short hook.', { chars: 140 });
    assert.equal(result.isFolded, false);
    assert.equal(result.head, 'Short hook.');
    assert.equal(result.tail, '');
});

test('splitAtFold cuts at the character limit', () => {
    const text = 'a'.repeat(200);
    const result = splitAtFold(text, { chars: 140 });
    assert.equal(result.isFolded, true);
    assert.equal(result.head.length, 140);
    assert.equal(result.visibleCount, 140);
    assert.equal(result.head + result.tail, text);
});

test('splitAtFold cuts early when line breaks use up the visible lines', () => {
    const text = 'One\n\nThree\nFour';
    const result = splitAtFold(text, { chars: 210, lines: 3 });
    assert.equal(result.isFolded, true);
    assert.equal(result.head, 'One\n\nThree');
    assert.equal(result.tail, '\nFour');
});

test('splitAtFold does not fold when only whitespace would be hidden', () => {
    const result = splitAtFold(`${'a'.repeat(140)}  \n`, { chars: 140 });
    assert.equal(result.isFolded, false);
});

test('splitAtFold never splits an emoji', () => {
    const text = `${'a'.repeat(139)}👩‍🍳 and more`;
    const result = splitAtFold(text, { chars: 140 });
    assert.equal(result.head, `${'a'.repeat(139)}👩‍🍳`);
});
