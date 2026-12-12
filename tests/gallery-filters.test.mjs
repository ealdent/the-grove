import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;

for (const gallery of ['arcade', 'learn', 'utils']) {
  test(gallery + ' searches whole cards and clears without changing title order', () => {
    const { window } = new JSDOM(read(gallery + '/index.html'), { runScripts: 'outside-only' });
    const doc = window.document;
    window.eval(read('scripts/card-search.js'));
    const input = doc.querySelector('.card-search input');
    const cards = [...doc.querySelectorAll('#cards > *')];
    const titles = cards.map(card => card.querySelector('.card-title, .tile-title').textContent.replace(/^(The |A )/, ''));
    assert.deepEqual(titles, [...titles].sort(compare));
    const search = value => {
      input.value = value;
      input.dispatchEvent(new window.Event('input'));
      return cards.filter(card => !card.hidden);
    };
    const title = cards[0].querySelector('.card-title, .tile-title');
    const tag = cards[0].querySelector('.card-tag, .tile-tag');
    assert.deepEqual(search(tag.textContent.toUpperCase() + '  ' + title.textContent), [cards[0]]);
    assert.equal(search('nothing-matches-this').length, 0);
    assert.equal(doc.querySelector('.card-search output').value, 'No matches');
    assert.deepEqual(search(''), cards);
    window.close();
  });
}

for (const gallery of ['rail-shooter', 'svg-forest', 'time-loop', 'tower-def']) {
  test(gallery + ' presents every model in order, with accurate provider subsets and counts', () => {
    const { window } = new JSDOM(read(gallery + '/index.html'), { runScripts: 'outside-only' });
    const doc = window.document;
    const cards = [...doc.querySelectorAll('a[data-model]')];
    const models = cards.map(a => a.dataset.model);
    assert.deepEqual(models, [...models].sort(compare));
    const providers = Object.fromEntries(cards.map(a => [a.dataset.provider, { name: a.dataset.provider }]));
    window.eval(read('scripts/model-filters.js'));
    window.initModelFilters(cards[0].parentElement, providers);

    const visible = () => cards.filter(a => a.style.display !== 'none');
    const options = id => [...doc.querySelectorAll('#' + id + 'Dropdown [role="option"]')];
    const [all, ...choices] = options('provider');
    assert.equal(choices.length, Object.keys(providers).length);
    for (const choice of [all, ...choices]) {
      choice.click();
      const subset = choice === all ? cards : cards.filter(a => a.dataset.provider === choice.dataset.value);
      assert.equal(Number(choice.querySelector('.count').textContent), subset.length);
      assert.deepEqual(visible(), subset);
      const [reset, ...entries] = options('model');
      assert.deepEqual(entries.map(li => li.dataset.value), [...new Set(subset.map(a => a.dataset.model))]);
      for (const entry of entries) {
        entry.click();
        const expected = subset.filter(a => a.dataset.model === entry.dataset.value);
        assert.equal(Number(entry.querySelector('.count').textContent), expected.length);
        assert.deepEqual(visible(), expected);
      }
      reset.click();
      assert.deepEqual(visible(), subset);
    }
    all.click();
    assert.deepEqual(visible(), cards);
    window.close();
  });
}
