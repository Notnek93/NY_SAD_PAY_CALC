const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'source', '04-schedule-wizard-grid.js'), 'utf8');
const start = source.indexOf('function pickStatusFromInlinePicker');
const fnSource = source.slice(start, source.indexOf('\nfunction renderTransferDestination', start));

function pick(statusId, currentStatus) {
  const calls = [];
  const base = new Date(2026, 10, 18);
  const context = vm.createContext({
    userSelections: [new Array(14).fill(currentStatus)],
    payPeriods: [{ start: base }],
    document: { getElementById: () => ({ value: '0' }) },
    addDays: (date, days) => new Date(date.getTime() + days * 86400000),
    toIsoDate: date => date.toISOString().slice(0, 10),
    closeInlineStatusPicker: () => calls.push(['close']),
    renderTransferDestination: (...args) => calls.push(['destination', ...args]),
    renderInTransitConfirmation: () => calls.push(['transit']),
    setDayStatusDirect: (...args) => calls.push(['set', ...args]),
    offerLeaveFormDownload: () => calls.push(['leaveForm']),
  });
  vm.runInContext(fnSource + `\npickStatusFromInlinePicker(0, 3, ${JSON.stringify(statusId)});`, context);
  return calls;
}

test('picking Transfer Day asks where the member is going instead of setting it directly', () => {
  const calls = pick('transfer', 'shift');
  assert.deepEqual(calls.find(call => call[0] === 'destination').slice(1), [0, 3]);
  assert.equal(calls.some(call => call[0] === 'set'), false);
});

test('picking Transfer Day on a date that is already a transfer does nothing', () => {
  const calls = pick('transfer', 'transfer');
  assert.equal(calls.some(call => call[0] === 'destination' || call[0] === 'set'), false);
});

test('picking In-Transit asks for confirmation first, other statuses are set directly', () => {
  assert.equal(pick('trv', 'shift').some(call => call[0] === 'transit'), true);
  assert.equal(pick('rdo', 'shift').some(call => call[0] === 'set'), true);
});

test('choosing a destination sets the transfer day and records the new assignment', () => {
  const fn = source.slice(source.indexOf('function recordTransferEvent'), source.indexOf('\nfunction pickStatusFromInlinePicker'))
    + source.slice(source.indexOf('function confirmTransferSelection'), source.indexOf('\nfunction renderInTransitConfirmation'));
  const roleInput = { value: 'General Purpose' };
  const context = vm.createContext({
    userSelections: [new Array(14).fill('shift')],
    payPeriods: [{ start: new Date(2026, 10, 18) }],
    transferEvents: [],
    transferRoleBase: '',
    ROLE_PP_INCENTIVE_BONUS: { C2: 1000, 'General Purpose': 2000 },
    document: { getElementById: id => (id === 'smRoleInput' ? roleInput : { value: '0' }) },
    addDays: (date, days) => new Date(date.getTime() + days * 86400000),
    toIsoDate: date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
    normalizeRoleName: role => role,
    getPayProfile: () => ({ roleName: 'General Purpose' }),
    captureLastDayStatusUndo() {}, onPaySettingsChange() {}, calculateAllPayPeriods() {},
    saveStateToLocalStorage() {}, closeInlineStatusPicker() {},
  });
  vm.runInContext(fn + "\nconfirmTransferSelection(0, 3, 'C2'); confirmTransferSelection(0, 5, 'Bogus');", context);
  assert.equal(vm.runInContext('userSelections[0][3]', context), 'transfer');
  assert.equal(vm.runInContext('userSelections[0][5]', context), 'shift');
  assert.equal(vm.runInContext('JSON.stringify(transferEvents)', context), '[{"date":"2026-11-21","roleName":"C2"}]');
  assert.equal(roleInput.value, 'C2');
});
