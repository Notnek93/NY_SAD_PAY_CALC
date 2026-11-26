const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'source', '05-policy-leave-engine.js'), 'utf8'),
  context
);
// JSON round trip so results compare cleanly across the vm boundary.
const run = (code, args) => JSON.parse(vm.runInContext(`JSON.stringify((${code})(...${JSON.stringify(args)}))`, context));

const days = (n, status = 'shift') => new Array(n).fill(status);
const runsFor = (statuses, max) => run('findConsecutiveWorkRuns', [statuses, max]);
const isPass = st => st === 'rdo' || st === 'sp_holiday';
const bookends = statuses => {
  context.isPass = isPass;
  return JSON.parse(vm.runInContext(`JSON.stringify(findLeaveBookends(${JSON.stringify(statuses)}, isPass))`, context));
};

test('4/3 schedule allows 5 working days in a row but not 6', () => {
  assert.equal(runsFor([...days(5), 'rdo', 'rdo', 'rdo'], 5).length, 0);
  const found = runsFor([...days(6), 'rdo', 'rdo'], 5);
  assert.deepEqual(found, [{ start: 0, end: 5, length: 6 }]);
});

test('5/2 schedule allows 7 working days in a row but not 8', () => {
  assert.equal(runsFor([...days(7), 'rdo', 'rdo'], 7).length, 0);
  assert.equal(runsFor([...days(8), 'rdo', 'rdo'], 7).length, 1);
});

test('TDY and In-Transit count as working days, transfer and REFRAD report too', () => {
  assert.equal(runsFor(['shift', 'trv', 'drl', 'drl', 'trv', 'transfer'], 5).length, 1);
  assert.equal(runsFor(['shift', 'shift', 'refrad_rpt', 'shift', 'shift', 'shift'], 5).length, 1);
});

test('an RDO, leave, a special pass, or INCAP breaks the working run', () => {
  for (const breaker of ['rdo', 'lv', 'sp_holiday', 'incap']) {
    assert.equal(runsFor([...days(4), breaker, ...days(4)], 5).length, 0, breaker);
  }
});

test('leave, pass, leave is flagged', () => {
  assert.deepEqual(bookends(['lv', 'rdo', 'lv']), [{ lvEnd: 0, next: 2 }]);
  assert.equal(bookends(['lv', 'rdo', 'sp_holiday', 'lv']).length, 1);
});

test('pass, leave, pass is allowed', () => {
  assert.equal(bookends(['rdo', 'lv', 'lv', 'rdo']).length, 0);
  assert.equal(bookends(['sp_holiday', 'lv', 'rdo']).length, 0);
});

test('leave separated from other leave by a working day is fine', () => {
  assert.equal(bookends(['lv', 'rdo', 'shift', 'lv']).length, 0);
});

test('planned RDOs over the limit are an error, INCAP over the limit only warns', () => {
  assert.deepEqual(run('checkRdoLimit', [7, 0, 6]), { plannedOver: true, incapWarning: false });
  assert.deepEqual(run('checkRdoLimit', [7, 1, 6]), { plannedOver: false, incapWarning: true });
  assert.deepEqual(run('checkRdoLimit', [6, 1, 6]), { plannedOver: false, incapWarning: false });
});

test('INCAP plus too many planned RDOs still errors', () => {
  assert.deepEqual(run('checkRdoLimit', [8, 1, 6]), { plannedOver: true, incapWarning: true });
});

test('leave balance date defaults to 18 Nov 2026 and can be changed', () => {
  const text = () => vm.runInContext('getLeaveAnchorText()', context);
  assert.equal(text(), '18 Nov 2026');
  vm.runInContext('setLeaveAnchorDate(new Date(2026, 11, 2))', context);
  assert.equal(text(), '2 Dec 2026');
  vm.runInContext('setLeaveAnchorDate(null)', context);
  assert.equal(text(), '18 Nov 2026');
});

test('TDY of 45 or more days in a row is flagged', () => {
  const tdy = n => run('findLongTdyRuns', [[...days(n, 'drl'), 'shift'], 45]);
  assert.equal(tdy(44).length, 0);
  assert.equal(tdy(45).length, 1);
  assert.equal(run('findLongTdyRuns', [[...days(30, 'drl'), 'rdo', ...days(30, 'drl')], 45]).length, 0);
});
