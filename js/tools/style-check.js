/**
 * File:    style-check.js
 * Folder:  new-personal-brand-site/js/tools/
 * Route:   loaded by /tools/texteditor
 *
 * Purpose: Flags house-style problems in a draft before it is copied:
 *          em dashes, British spellings, doubled spaces, and spaces left at
 *          the end of a line.
 *
 * Why:     The house style is American English with no em dashes. A flag at
 *          writing time is cheaper than a correction after posting.
 *
 * Design:  Checks run on an unstyled copy of the text so a word set in
 *          Unicode bold is still checked, then results are mapped back to
 *          offsets in the styled original. Pure functions, no DOM access.
 *          Tested in tests/tools/style-check.test.mjs.
 */

import { plainWithMap, toRawRange } from './unicode-styles.js';

/**
 * @typedef {object} Finding
 * @property {string} id
 * @property {string} title
 * @property {string} detail
 * @property {boolean} isFixable  True when applyFix can correct it safely.
 * @property {Array<{start: number, end: number}>} ranges Offsets in the original text.
 */

/** Words whose American form cannot be derived by a spelling rule. */
const WORD_REPLACEMENTS = new Map([
    ['centre', 'center'],
    ['centres', 'centers'],
    ['centred', 'centered'],
    ['theatre', 'theater'],
    ['theatres', 'theaters'],
    ['fibre', 'fiber'],
    ['fibres', 'fibers'],
    ['calibre', 'caliber'],
    ['sombre', 'somber'],
    ['lustre', 'luster'],
    ['travelled', 'traveled'],
    ['travelling', 'traveling'],
    ['traveller', 'traveler'],
    ['travellers', 'travelers'],
    ['cancelled', 'canceled'],
    ['cancelling', 'canceling'],
    ['labelled', 'labeled'],
    ['labelling', 'labeling'],
    ['modelled', 'modeled'],
    ['modelling', 'modeling'],
    ['jewellery', 'jewelry'],
    ['marvellous', 'marvelous'],
    ['cheque', 'check'],
    ['cheques', 'checks'],
    ['whilst', 'while'],
    ['amongst', 'among'],
    ['learnt', 'learned'],
    ['cosy', 'cozy'],
    ['tyre', 'tire'],
    ['tyres', 'tires'],
    ['mould', 'mold'],
    ['programme', 'program'],
    ['programmes', 'programs'],
    ['defence', 'defense'],
    ['offence', 'offense'],
    ['licence', 'license'],
    ['aluminium', 'aluminum'],
    ['ageing', 'aging'],
    ['enrol', 'enroll'],
    ['enrolment', 'enrollment'],
    ['fulfil', 'fulfill'],
    ['fulfilment', 'fulfillment'],
    ['skilful', 'skillful'],
    ['sceptic', 'skeptic'],
    ['sceptical', 'skeptical'],
    ['plough', 'plow'],
    ['kerb', 'curb'],
]);

/**
 * Spelling rules. Each pattern must be global and case-insensitive.
 * toAmerican receives the lowercase match groups and returns the lowercase
 * American spelling.
 */
const SPELLING_RULES = Object.freeze([
    {
        // colour, favourite, neighbourhood
        pattern:
            /\b(colour|flavour|favour|honour|labour|neighbour|behaviour|savour|harbour|humour|rumour|vigour|odour|endeavour)([a-z]*)/gi,
        toAmerican: (stem, rest) => `${stem.slice(0, -3)}or${rest}`,
    },
    {
        // organise, realised, specialisation
        pattern:
            /\b(organi|reali|recogni|speciali|apologi|prioriti|optimi|customi|summari|categori|standardi|maximi|minimi|utili|familiari|personali|finali|moderni|emphasi|critici|memori|populari|visuali)s(e|es|ed|ing|ation|ations)\b/gi,
        toAmerican: (stem, suffix) => `${stem}z${suffix}`,
    },
    {
        // analyse, paralysed
        pattern: /\b(analy|paraly|cataly)s(e|ed|ing)\b/gi,
        toAmerican: (stem, suffix) => `${stem}z${suffix}`,
    },
    {
        // litre, centimetres, millilitre
        pattern: /\b([a-z]*?)(met|lit)re(s?)\b/gi,
        toAmerican: (prefix, root, plural) => `${prefix}${root}er${plural}`,
    },
    {
        pattern: new RegExp(`\\b(${Array.from(WORD_REPLACEMENTS.keys()).join('|')})\\b`, 'gi'),
        toAmerican: (word) => WORD_REPLACEMENTS.get(word),
    },
]);

const MAX_EXAMPLES = 4;

function matchCase(original, replacement) {
    if (original.length > 1 && original === original.toUpperCase()) return replacement.toUpperCase();
    if (original[0] === original[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
    return replacement;
}

function collect(plain, mapping, pattern) {
    const ranges = [];
    for (const match of plain.matchAll(pattern)) {
        ranges.push(toRawRange(mapping, match.index, match.index + match[0].length));
    }
    return ranges;
}

function pluralize(count, singular, plural) {
    return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

function findBritishSpellings(plain, mapping) {
    const hits = [];
    for (const rule of SPELLING_RULES) {
        for (const match of plain.matchAll(rule.pattern)) {
            const groups = match.slice(1).map((group) => (group || '').toLowerCase());
            const american = rule.toAmerican(...groups);
            if (!american || american === match[0].toLowerCase()) continue;
            hits.push({
                index: match.index,
                found: match[0],
                suggestion: matchCase(match[0], american),
                range: toRawRange(mapping, match.index, match.index + match[0].length),
            });
        }
    }
    hits.sort((a, b) => a.index - b.index);
    return hits;
}

/**
 * Runs every house-style check.
 *
 * @param {string} text the draft, styled or not
 * @returns {Finding[]} empty when there is nothing to flag
 */
export function checkStyle(text) {
    if (!text) return [];

    const mapping = plainWithMap(text);
    const { plain } = mapping;
    const findings = [];

    const emDashes = collect(plain, mapping, /\u2014/g);
    if (emDashes.length > 0) {
        findings.push({
            id: 'em-dash',
            title: pluralize(emDashes.length, 'em dash', 'em dashes'),
            detail: 'Rewrite with a comma, a colon, or a new sentence.',
            isFixable: false,
            ranges: emDashes,
        });
    }

    const spellings = findBritishSpellings(plain, mapping);
    if (spellings.length > 0) {
        const examples = spellings
            .slice(0, MAX_EXAMPLES)
            .map((hit) => `${hit.found} to ${hit.suggestion}`)
            .join(', ');
        const more = spellings.length > MAX_EXAMPLES ? `, and ${spellings.length - MAX_EXAMPLES} more` : '';
        findings.push({
            id: 'british-spelling',
            title: pluralize(spellings.length, 'British spelling', 'British spellings'),
            detail: `Change ${examples}${more}.`,
            isFixable: false,
            ranges: spellings.map((hit) => hit.range),
        });
    }

    const doubleSpaces = collect(plain, mapping, /(?<=\S) {2,}(?=\S)/g);
    if (doubleSpaces.length > 0) {
        findings.push({
            id: 'double-space',
            title: pluralize(doubleSpaces.length, 'doubled space', 'doubled spaces'),
            detail: 'Two or more spaces in a row between words.',
            isFixable: true,
            ranges: doubleSpaces,
        });
    }

    const trailingSpaces = collect(plain, mapping, /[ \t]+$/gm);
    if (trailingSpaces.length > 0) {
        findings.push({
            id: 'trailing-space',
            title: pluralize(trailingSpaces.length, 'line ends in a space', 'lines end in a space'),
            detail: 'Invisible, but some platforms keep them.',
            isFixable: true,
            ranges: trailingSpaces,
        });
    }

    return findings;
}

/**
 * Corrects a fixable finding across the whole text.
 *
 * @param {string} text
 * @param {string} findingId 'double-space' or 'trailing-space'
 * @returns {string} corrected text, or the original when the id is not fixable
 */
export function applyFix(text, findingId) {
    switch (findingId) {
        case 'double-space':
            return text.replace(/(?<=\S) {2,}(?=\S)/g, ' ');
        case 'trailing-space':
            return text.replace(/[ \t]+$/gm, '');
        default:
            return text;
    }
}
