// Renders index.html into index.md, the Markdown version of the page served to AI agents.
// Usage: node scripts/build-md.mjs  (needs the playwright package and a Chromium)
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
);
// Without page scripts the text is read exactly as written, with no scramble animation
const page = await browser.newPage({ javaScriptEnabled: false });
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);

const markdown = await page.evaluate(() => {
  const site = document.querySelector('link[rel="canonical"]').href;
  const skip = '[aria-hidden="true"], svg, script, .hero-actions, .md-actions, .print-only';

  // Inline content: text plus links, with relative addresses made absolute
  const inline = (node) => [...node.childNodes].map((child) => {
    if (child.nodeType === Node.TEXT_NODE) return child.textContent;
    if (child.nodeType !== Node.ELEMENT_NODE || child.matches(skip)) return '';
    const href = child.getAttribute('href');
    return href ? `[${inline(child).trim()}](${new URL(href, site).href})` : inline(child);
  }).join('').replace(/\s+/g, ' ');
  const text = (el) => (el ? inline(el).trim() : '');

  const out = [];
  const walk = (el) => {
    if (el.matches(skip)) return;
    if (el.matches('h1')) out.push(`# ${el.textContent.trim()}`);
    else if (el.matches('h2')) out.push(`## ${text(el)}`);
    else if (el.matches('h3')) out.push(`### ${text(el)}`);
    else if (el.matches('p')) out.push(text(el));
    else if (el.matches('ul')) {
      out.push([...el.children].filter((li) => !li.matches(skip)).map((li) => `- ${text(li)}`).join('\n'));
    } else if (el.matches('.metric')) {
      out.push(`- ${text(el.children[1])}: ${text(el.children[0])}`);
    } else if (el.matches('.row')) {
      const [key, value] = el.children;
      const parts = value.children.length ? [...value.children].map(text) : [text(value)];
      out.push(`- ${text(key)}: ${parts.join(', ')}`);
    } else [...el.children].forEach(walk);
  };
  walk(document.querySelector('main'));

  return out.filter(Boolean).join('\n\n')
    // Consecutive one-line list items belong to the same list
    .replace(/^(- .*)\n\n(?=- )/gm, '$1\n') + '\n';
});

// S3 serves .md without a charset: the byte-order mark tells browsers it is UTF-8
await writeFile(path.join(root, 'index.md'), '\uFEFF' + markdown);
await browser.close();
