import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const elements = new Map();
const element = id => {
  if (!elements.has(id)) elements.set(id, { value: '', addEventListener() {} });
  return elements.get(id);
};
const context = vm.createContext({ document: { querySelector: element }, console });
vm.runInContext(readFileSync(new URL('../admin.js', import.meta.url), 'utf8').replace(/bootstrap\(\);\s*$/, ''), context);
vm.runInContext(`state.users = [
  {name:'Jane Maria de la Cruz', lastName:'de la Cruz', email:'jane@example.org', memberInstitution:'Beta', lastLoginAt:new Date().toISOString()},
  {name:'John Michael Adams', email:'john@example.org', memberInstitution:'Alpha', lastLoginAt:''},
  {name:'Amy Smith', lastName:'Smith', email:'amy@example.org', memberInstitution:'Beta', lastLoginAt:'2020-01-01'},
  {name:'unknown@example.org', email:'unknown@example.org', memberInstitution:'', lastLoginAt:''}
];`, context);
const names = () => Array.from(vm.runInContext('filteredUsers().map(user => user.email)', context));
assert.deepEqual(names(), ['john@example.org', 'jane@example.org', 'amy@example.org', 'unknown@example.org']);
vm.runInContext("state.lastNameFilter='la Cruz'; state.institutionFilter='Beta'; state.lastLoginFilter='7';", context);
assert.deepEqual(names(), ['jane@example.org'], 'All filters combine and compound names remain searchable');
vm.runInContext("state.lastNameFilter=''; state.institutionFilter=''; state.lastLoginFilter='never';", context);
assert.deepEqual(names(), ['john@example.org', 'unknown@example.org']);
vm.runInContext("state.lastLoginFilter=''; state.userSort='login-desc';", context);
assert.deepEqual(names().slice(0,2), ['jane@example.org', 'amy@example.org']);
vm.runInContext("state.userSort='login-asc';", context);
assert.deepEqual(names().slice(0,2), ['amy@example.org', 'jane@example.org'], 'Never logged in remains last');
vm.runInContext("state.userSort='institution-asc';", context);
assert.equal(names()[0], 'john@example.org');
assert.equal(names().at(-1), 'unknown@example.org');
assert.equal(vm.runInContext('state.users[0].email', context), 'jane@example.org', 'Sorting does not mutate stored users');
console.log('PASS: compound surnames, fallback names, combined filters, never logged in, date and institution ordering.');
