import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

/**
 * Static accessibility checks on the app shell (WCAG-oriented). These run without a
 * browser, so they guard the markup contract on every commit.
 */
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

const tags = (name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => m[0]);
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'))?.[1];
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const labelFor = new Set(
  tags('label')
    .map((t) => attr(t, 'for'))
    .filter(Boolean),
);

describe('app shell accessibility', () => {
  it('declares a language, title and responsive viewport without blocking zoom', () => {
    assert.match(html, /<html lang="en"/);
    assert.match(html, /<title>[^<]{10,}<\/title>/);
    const viewport = tags('meta').find((t) => attr(t, 'name') === 'viewport');
    assert.ok(viewport);
    assert.doesNotMatch(viewport, /user-scalable=no|maximum-scale=1/);
  });

  it('has exactly one h1 and landmark regions', () => {
    assert.equal(tags('h1').length, 1);
    for (const landmark of ['header', 'main', 'footer']) {
      assert.equal(tags(landmark).length, 1, landmark);
    }
  });

  it('provides a working skip link to the main content', () => {
    const skip = tags('a').find((t) => attr(t, 'class') === 'skip-link');
    assert.ok(skip);
    assert.ok(ids.has(attr(skip, 'href').slice(1)));
  });

  it('labels every form control', () => {
    const wrappedLabels = [...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/gi)].map(
      (m) => m[1],
    );
    for (const control of [...tags('input'), ...tags('select'), ...tags('textarea')]) {
      const id = attr(control, 'id');
      const labelled =
        (id && labelFor.has(id)) ||
        attr(control, 'aria-label') ||
        attr(control, 'aria-labelledby') ||
        wrappedLabels.some((inner) => inner.includes(control));
      assert.ok(labelled, `unlabelled control: ${control}`);
    }
  });

  it('gives every button an accessible name and explicit type', () => {
    for (const match of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
      const [, attrs, inner] = match;
      assert.ok(
        inner.replace(/<[^>]+>/g, '').trim() || /aria-label=/.test(attrs),
        `button without a name: ${match[0]}`,
      );
      assert.match(attrs, /\stype="(button|submit)"/, `button without type: ${match[0]}`);
    }
  });

  it('only references ids that exist (aria-describedby, aria-labelledby, label for)', () => {
    for (const tag of html.match(/<[^>]+>/g)) {
      for (const name of ['aria-describedby', 'aria-labelledby', 'for']) {
        const value = attr(tag, name);
        if (!value) continue;
        for (const ref of value.split(/\s+/)) {
          assert.ok(ids.has(ref), `${name}="${ref}" points nowhere`);
        }
      }
    }
  });

  it('has unique ids and no positive tabindex', () => {
    const all = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(all).size, all.length);
    assert.doesNotMatch(html, /tabindex="[1-9]/);
  });

  it('announces dynamic status, results and chat updates to assistive tech', () => {
    assert.ok((html.match(/role="status"/g) ?? []).length >= 2);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /role="log"/);
  });

  it('groups related fields with fieldset/legend', () => {
    assert.equal(tags('fieldset').length, tags('legend').length);
    assert.ok(tags('fieldset').length >= 4);
  });

  it('styles visible focus, honours reduced motion and forced colours', () => {
    assert.match(css, /:focus-visible/);
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.match(css, /forced-colors:\s*active/);
    assert.match(css, /\.visually-hidden/);
  });

  it('meets minimum touch target size for buttons and inputs', () => {
    assert.match(css, /\.btn\s*\{[^}]*min-height:\s*2\.75rem/);
    assert.match(css, /select\s*\{[^}]*min-height:\s*2\.75rem/);
  });
});
