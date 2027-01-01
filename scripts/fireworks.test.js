// The New Year fireworks (public/js/fireworks.js) only run from 31 December to 7 January
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../public/js/fireworks.js'), 'utf8');

// True when picking a profile on Home on that day starts the show
function starts(...when) {
  let drew = false;
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : when)); } }
  const window = { matchMedia: () => ({ matches: false }), addEventListener() {} };
  vm.runInNewContext(code, {
    window, location: { pathname: '/' }, Date: FakeDate,
    sessionStorage: { getItem: () => '1', removeItem() {} },
    document: {
      documentElement: { dataset: {}, hasAttribute: () => false }, body: { classList: { contains: () => false } },
      createElement: () => { drew = true; return { setAttribute() {}, getContext: () => null }; } // no context: stop here
    }
  });
  return drew;
}

test('fireworks run from 31 December to the end of 7 January', () => {
  assert.equal(starts(2026, 11, 31, 0, 0), true);
  assert.equal(starts(2027, 0, 1, 12, 0), true);
  assert.equal(starts(2027, 0, 7, 23, 59), true);
});

test('fireworks are off the rest of the year', () => {
  assert.equal(starts(2027, 0, 8, 0, 0), false);
  assert.equal(starts(2027, 5, 7), false);
  assert.equal(starts(2027, 11, 30, 23, 59), false);
});
