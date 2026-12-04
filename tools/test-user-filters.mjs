import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const elements = new Map();
const element = id => {
  if (!elements.has(id)) elements.set(id, { value: '', handlers: {}, addEventListener(event, handler) { this.handlers[event] = handler; }, closest() { return this; }, setAttribute(key, value) { this[key] = value; } });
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
assert.deepEqual(names(), ['jane@example.org', 'amy@example.org', 'john@example.org', 'unknown@example.org'], 'Default is most recent login first');
element('#sortUsers').handlers.click();
assert.equal(names()[0], 'john@example.org', 'First user click sorts surname ascending');
element('#sortUsers').handlers.click();
assert.equal(names()[0], 'amy@example.org', 'User header reverses surname order');
assert.equal(element('#sortUsers')['aria-sort'], 'descending');
element('#sortUsers').handlers.click();
assert.equal(names()[0], 'john@example.org');
vm.runInContext("state.institutionFilter='Beta';", context);
assert.deepEqual(names(), ['jane@example.org', 'amy@example.org'], 'Existing institution filter works with header sorting');
vm.runInContext("state.institutionFilter='';", context);
element('#sortLastLogin').handlers.click();
assert.equal(names()[0], 'jane@example.org', 'Login header starts newest first');
element('#sortLastLogin').handlers.click();
assert.equal(names()[0], 'amy@example.org', 'Login header reverses');
element('#sortInstitution').handlers.click();
assert.equal(names()[0], 'john@example.org');
vm.runInContext("state.userSort='login-desc';", context);
assert.deepEqual(names().slice(0,2), ['jane@example.org', 'amy@example.org']);
vm.runInContext("state.userSort='login-asc';", context);
assert.deepEqual(names().slice(0,2), ['amy@example.org', 'jane@example.org'], 'Never logged in remains last');
vm.runInContext("state.userSort='institution-asc';", context);
assert.equal(names()[0], 'john@example.org');
assert.equal(names().at(-1), 'unknown@example.org');
assert.equal(vm.runInContext('state.users[0].email', context), 'jane@example.org', 'Sorting does not mutate stored users');
console.log('PASS: header click toggles, accessible sort state, surname fallback, existing filters, and date/institution ordering.');
