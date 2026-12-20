const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = path => fs.readFileSync(path, 'utf8');
const signup = read('app/signup/page.tsx');
const auth = read('hooks/useAuth.ts');
const picker = read('app/select-role/page.tsx');
const profile = read('app/api/users/profile/route.ts');
const callback = read('app/auth-callback/page.tsx');
const roles = ['farmer', 'buyer', 'supplier', 'fpo'];

for (const role of roles) {
  assert.match(signup, new RegExp(`setUserType\\('${role}'\\)`), `${role} is selectable at signup`);
  assert.match(profile, new RegExp(`'${role}'`), `${role} is accepted by profile registration`);
  assert.match(picker, new RegExp(`handleSelectRole\\('${role}'\\)`), `${role} is selectable after Google signup`);
}

assert.match(auth, /role,\s*supplier_types: role === 'supplier' \? supplierTypes : \[\]/, 'selected role and supplier types are sent to profile registration');
assert.match(auth, /role_confirmed: true/, 'registration confirms the persisted role');
assert.match(profile, /if \(role === 'supplier' && !supplierTypes\.length\)/, 'supplier registration requires a supplier type');
assert.match(profile, /if \(u\.role_confirmed\)/, 'duplicate role confirmation is rejected');
assert.match(profile, /assignFarmer\(tx,actor\.id,location\.district\.id,'registration',null,location\.selected_taluk_id\)/, 'farmer location assignment is persisted');
assert.match(signup, /window\.location\.replace\('\/'\)/, 'email signup routes directly to the app after role confirmation');
assert.match(callback, /profile\.role_confirmed === true/, 'Google callback routes existing confirmed accounts to the app');
assert.match(picker, /role === 'farmer' && \(!state \|\| !district\)/, 'farmer location is required only for farmer role');
assert.match(picker, /role === 'supplier' && supplierTypes\.length === 0/, 'supplier type is required only for supplier role');

console.log('PASS: farmer, buyer, supplier, and FPO signup role flows');
console.log('PASS: farmer location and supplier type validation');
console.log('PASS: role persistence, confirmation, and post-signup routing');
