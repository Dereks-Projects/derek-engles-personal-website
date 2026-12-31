# derekengles.com

Personal brand and portfolio website for Derek Engles, founder of [Informative Media](https://www.informativemedia.com).

[derekengles.com](https://www.derekengles.com)

---

## Tech Stack

- HTML5 (semantic, static, no build step)
- CSS3 (vanilla, CSS custom properties, no frameworks)
- JavaScript (vanilla; the Tools section uses native ES modules)
- Fonts via Google Fonts: Playfair Display and Open Sans on the home and about pages, Inter on the Tools section
- Deployment: Vercel
- DNS: GoDaddy
- Sitemap: manually maintained (`sitemap.xml`)

---

## Project Structure

```
derekengles.com/
├── css/
│   ├── styles.css          # Main stylesheet (variables, reset, all homepage sections, responsive)
│   ├── about.css           # About page specific styles
│   ├── tools.css           # Tools section foundation (Inter, design tokens, shared components)
│   └── texteditor.css      # Text editor tool styles
├── images/
│   ├── founder_image.png   # Founder photo (hero + about sidebar)
│   ├── beverage_website.png
│   ├── bfyi-website.png
│   ├── rs-website.png
│   ├── st-website.png
│   ├── tech-stack.png
│   ├── tbc-book.png
│   ├── rs-book.png
│   ├── wf-book.png
│   ├── new-favicon.png
│   ├── new-social-card.png
│   ├── social-icon-1-ig.svg
│   ├── social-icon-2-tt.svg
│   ├── social-icon-3-li.svg
│   └── social-icon-4-git.svg
├── js/
│   ├── main.js             # Smooth scroll, header scroll effect, utilities
│   └── tools/
│       ├── texteditor.js       # Text editor interface (toolbar, preview, undo, autosave)
│       ├── unicode-styles.js   # Unicode bold, italic, monospace, underline, strikethrough
│       ├── platforms.js        # Platform limits, counting rules, fold points
│       └── style-check.js      # House-style checks (em dashes, British spellings, spaces)
├── tests/
│   └── tools/              # Unit tests for js/tools (not deployed)
├── tools/
│   ├── index.html          # Tools index
│   └── texteditor.html     # Text editor tool
├── index.html              # Homepage
├── about.html              # About page
├── robots.txt              # Crawl rules and sitemap reference
├── sitemap.xml             # Sitemap for search engines
├── vercel.json             # Vercel deployment configuration
├── .vercelignore           # Keeps tests/ out of deployments
└── README.md
```

---

## Pages

| Route | File | Description |
|-------|------|-------------|
| `/` | `index.html` | Hero, premier project, portfolio grid, full-stack section, books, CTA |
| `/about` | `about.html` | Bio, skills, quick facts sidebar, values grid |
| `/tools` | `tools/index.html` | Index of the Tools section (unlisted) |
| `/tools/texteditor` | `tools/texteditor.html` | Post editor for LinkedIn and other platforms (unlisted) |

---

## Tools Section

A private workbench at `/tools`. Each tool runs entirely in the browser with no server and no account.

### Unlisted, not private

The section is reachable only by knowing the link:

- No link to it from the home or about pages
- Left out of `sitemap.xml`
- `noindex, nofollow` set twice: a `<meta name="robots">` tag in each page and an `X-Robots-Tag` header in `vercel.json`
- Deliberately not listed in `robots.txt`, because a `Disallow` line would publish the path and stop crawlers from seeing the noindex instruction

Anyone who has the link can open it. Do not put anything confidential on these pages.

### Text editor (`/tools/texteditor`)

- Styles text with Unicode characters (bold, italic, bold italic, monospace, underline, strikethrough) that survive pasting into LinkedIn, Instagram, X, and other plain-text fields
- Bulleted and numbered lists, with Enter continuing the list
- Symbols panel with common marks and accented letters
- Preview showing where the feed cuts the post behind "more," on desktop and mobile
- Platform ledger checking the draft's length against every platform using that platform's own counting rule
- House-style checks: em dashes, British spellings, doubled spaces, trailing spaces
- Undo and redo, copy to clipboard, and autosave to the browser's `localStorage`

Platform limits and fold points live in one place, `js/tools/platforms.js`. They were last verified on 2026-12-31. Fold points are estimates.

### Adding a tool

1. Create `tools/<name>.html`, loading `/css/tools.css` first and a tool-specific stylesheet second.
2. Put its scripts in `js/tools/`.
3. Add a list item to `tools/index.html`.
4. Keep the `noindex` meta tag. The `vercel.json` header already covers every path under `/tools/`.

### Previewing locally

Tools pages use root-relative paths (`/css/tools.css`) and ES modules, so they must be served over HTTP. Opening the HTML file directly from disk will not work. From the project root:

```powershell
npx serve
```

Then open `http://localhost:3000/tools/texteditor`.

### Tests

The three logic modules in `js/tools/` have unit tests that run on Node's built-in test runner (Node 22.7 or later, no dependencies). From the project root:

```powershell
node --test
```

---

## Design System

### Home and about pages

#### Colors

| Token | Hex | Usage |
|-------|-----|-------|
| `--color-black` | #030901 | Header, footer, primary buttons, heading text |
| `--color-white` | #FFFFFF | Text on dark backgrounds |
| `--color-bg-main` | #fafafa | Page background |
| `--color-gray-light` | #f5f5f5 | Section backgrounds, cards |
| `--color-gray-medium` | #e8e8e8 | Borders, dividers |
| `--color-blue` | #004aad | Full-stack section, accent links |

#### Typography

| Role | Font | Weights |
|------|------|---------|
| Headings | Playfair Display | 400, 700 |
| Body | Open Sans | 400, 600, 700 |

#### Breakpoints

| Label | Range | Approach |
|-------|-------|----------|
| Mobile | below 768px | Default layout for most sections |
| Tablet | 768px to 1024px | Grid adjustments, column reductions |
| Desktop | 1025px and above | Full multi-column layouts |

Note: The hero section uses mobile-first (`min-width`) media queries while the remaining sections use desktop-first (`max-width`) queries.

### Tools section

Defined in `css/tools.css`. This is the Inter-only system the rest of the site is moving to.

#### Colors

| Token | Hex | Usage |
|-------|-----|-------|
| `--color-ink` | #030901 | Text, primary buttons, the editor border |
| `--color-paper` | #fafafa | Page background |
| `--color-surface` | #ffffff | Editor pane, preview card |
| `--color-rule` | #d9d9d4 | Hairlines, dotted leaders |
| `--color-muted` | #5a5e58 | Secondary text |
| `--color-cobalt` | #004aad | Focus, hover, selected platform, links |
| `--color-cobalt-wash` | #e8eefa | Hover backgrounds |
| `--color-claret` | #8a1c2b | Limits exceeded, style flags |

#### Typography

| Role | Font | Weights |
|------|------|---------|
| Everything | Inter | 500, 600, 700, 800 |

#### Breakpoints

Mobile-first throughout, using `min-width` queries at 768px and 960px.

---

## JavaScript

`main.js` (home and about pages) initializes on `DOMContentLoaded` and runs three active modules:

1. Smooth scroll for anchor links (offset by sticky header height)
2. Header scroll effect (box shadow on scroll)
3. Dynamic copyright year update in footer

Scroll animations and lazy loading are defined but currently commented out.

The Tools section does not load `main.js`. Its scripts are ES modules in `js/tools/`, described above.

---

## Contact

Derek Engles: derek@informativemedia.com

---

All content and code copyright 2026 Derek Engles. All rights reserved.
