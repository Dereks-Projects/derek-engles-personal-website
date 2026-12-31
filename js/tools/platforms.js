/**
 * File:    platforms.js
 * Folder:  new-personal-brand-site/js/tools/
 * Route:   loaded by /tools/texteditor
 *
 * Purpose: Single source of truth for each social platform's post length
 *          limit, how that platform counts characters, and roughly where it
 *          cuts a post off behind "more" in the feed.
 *
 * Why:     Platforms do not count the same way. Most count UTF-16 units, so
 *          one Unicode bold letter or one emoji costs two. X uses its own
 *          weighted count. Bluesky counts what a reader sees. Keeping the
 *          rules here means a limit change is a one-line edit.
 *
 * Verify:  Limits and fold points were checked on 2026-12-31. Fold points are
 *          estimates that platforms adjust without notice. Where sources
 *          disagreed, the lower (safer) figure is used.
 *
 * Design:  Pure functions only. No DOM access. Tested in
 *          tests/tools/platforms.test.mjs.
 */

/**
 * @typedef {object} FoldRule
 * @property {number} chars  Approximate characters shown before "more".
 * @property {number} [lines] Lines shown before "more", when line breaks
 *                            pull the cut earlier.
 *
 * @typedef {object} Platform
 * @property {string} id
 * @property {string} name
 * @property {number} limit        Maximum post length in that platform's units.
 * @property {'utf16'|'utf8'|'graphemes'|'weighted'} counting
 * @property {number} [urlLength]  Fixed cost of any URL, when the platform has one.
 * @property {{desktop: FoldRule, mobile: FoldRule}|null} fold
 */

/** @type {ReadonlyArray<Platform>} */
export const PLATFORMS = Object.freeze([
    {
        id: 'linkedin',
        name: 'LinkedIn',
        limit: 3000,
        counting: 'utf16',
        urlLength: 24,
        fold: { desktop: { chars: 210, lines: 3 }, mobile: { chars: 140, lines: 3 } },
    },
    {
        id: 'x',
        name: 'X',
        limit: 280,
        counting: 'weighted',
        urlLength: 23,
        fold: null,
    },
    {
        id: 'instagram',
        name: 'Instagram',
        limit: 2200,
        counting: 'utf16',
        fold: { desktop: { chars: 125 }, mobile: { chars: 125 } },
    },
    {
        id: 'facebook',
        name: 'Facebook',
        limit: 63206,
        counting: 'utf16',
        fold: { desktop: { chars: 280 }, mobile: { chars: 280 } },
    },
    {
        id: 'threads',
        name: 'Threads',
        limit: 500,
        counting: 'utf8',
        fold: null,
    },
    {
        id: 'tiktok',
        name: 'TikTok',
        limit: 2200,
        counting: 'utf16',
        fold: null,
    },
    {
        id: 'bluesky',
        name: 'Bluesky',
        limit: 300,
        counting: 'graphemes',
        fold: null,
    },
    {
        id: 'youtube',
        name: 'YouTube',
        limit: 5000,
        counting: 'utf16',
        fold: { desktop: { chars: 100 }, mobile: { chars: 100 } },
    },
    {
        id: 'pinterest',
        name: 'Pinterest',
        limit: 500,
        counting: 'utf16',
        fold: null,
    },
]);

const URL_PATTERN = /https?:\/\/[^\s]+/g;
const PICTOGRAPH = /\p{Extended_Pictographic}/u;

/**
 * Code point ranges X counts as one character. Everything else counts as two.
 * Source: the twitter-text v3 configuration.
 */
const X_SINGLE_WEIGHT_RANGES = Object.freeze([
    [0, 4351],
    [8192, 8205],
    [8208, 8223],
    [8242, 8247],
]);

const graphemeSegmenter =
    typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter('en', { granularity: 'grapheme' })
        : null;

const utf8Encoder = new TextEncoder();

/**
 * Splits text into the units a reader perceives as single characters, so an
 * emoji built from several code points stays whole.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function splitGraphemes(text) {
    if (graphemeSegmenter) {
        return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
    }
    return Array.from(text);
}

function countWeighted(text) {
    let total = 0;
    for (const grapheme of splitGraphemes(text.normalize('NFC'))) {
        if (PICTOGRAPH.test(grapheme)) {
            total += 2;
            continue;
        }
        for (const character of grapheme) {
            const codePoint = character.codePointAt(0);
            const isSingle = X_SINGLE_WEIGHT_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);
            total += isSingle ? 1 : 2;
        }
    }
    return total;
}

const COUNTERS = Object.freeze({
    utf16: (text) => text.length,
    utf8: (text) => utf8Encoder.encode(text).length,
    graphemes: (text) => splitGraphemes(text).length,
    weighted: countWeighted,
});

/**
 * Looks a platform up by id.
 *
 * @param {string} id
 * @returns {Platform|undefined}
 */
export function getPlatform(id) {
    return PLATFORMS.find((platform) => platform.id === id);
}

/**
 * Length of the text in the platform's own units.
 *
 * @param {string} text
 * @param {Platform} platform
 * @returns {number}
 */
export function countCharacters(text, platform) {
    const counter = COUNTERS[platform.counting];
    if (!counter) throw new RangeError(`Unknown counting method: ${platform.counting}`);

    if (!platform.urlLength) return counter(text);

    let urlCost = 0;
    const withoutUrls = text.replace(URL_PATTERN, () => {
        urlCost += platform.urlLength;
        return '';
    });
    return urlCost + counter(withoutUrls);
}

/**
 * The fold rule for a platform on a device, or null when the platform shows
 * short posts whole or no reliable estimate exists.
 *
 * @param {Platform} platform
 * @param {'desktop'|'mobile'} device
 * @returns {FoldRule|null}
 */
export function foldRule(platform, device) {
    return platform.fold ? platform.fold[device] || null : null;
}

/**
 * Splits text where the feed would cut it.
 *
 * @param {string} text
 * @param {FoldRule} rule
 * @returns {{head: string, tail: string, isFolded: boolean, visibleCount: number}}
 */
export function splitAtFold(text, rule) {
    const graphemes = splitGraphemes(text);
    let cut = graphemes.length;
    let lineBreaks = 0;

    for (let i = 0; i < graphemes.length; i += 1) {
        if (i >= rule.chars) {
            cut = i;
            break;
        }
        if (graphemes[i] === '\n' || graphemes[i] === '\r\n') {
            lineBreaks += 1;
            if (rule.lines && lineBreaks >= rule.lines) {
                cut = i;
                break;
            }
        }
    }

    const tail = graphemes.slice(cut).join('');
    if (tail.trim() === '') {
        return { head: text, tail: '', isFolded: false, visibleCount: graphemes.length };
    }
    return { head: graphemes.slice(0, cut).join(''), tail, isFolded: true, visibleCount: cut };
}
