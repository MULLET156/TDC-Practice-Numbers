'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { shortName } = require('../lib/data');

test('patient names in lists are "J. Smith" (DESIGN.md §5)', () => {
  assert.equal(shortName({ LName: 'Smith', FName: 'Jane' }), 'J. Smith');
  assert.equal(shortName({ LName: 'Smith', FName: 'Jane', Preferred: 'Bea' }), 'B. Smith');
  assert.equal(shortName({ LName: 'Smith', FName: '' }), 'Smith');
  assert.equal(shortName({ LName: '', FName: 'jane' }), 'J.');
  assert.equal(shortName({}), '');
});
