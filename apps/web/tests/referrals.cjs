const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'referrals.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const moduleExports = {};
new Function('exports', compiled)(moduleExports);

test('referral rewards stay locked until the referred user is Aadhaar verified', async () => {
  const statements = [];
  const tx = async (strings, ...values) => {
    const query = strings.join('?');
    statements.push({ query, values });
    if (query.includes('SELECT a.referrer_user_id')) {
      return [{ referrer_user_id: 'referrer-1', aadhaar_verified: false }];
    }
    return [];
  };

  assert.equal(await moduleExports.awardReferralRewards(tx, 'referred-1'), false);
  assert.equal(statements.some(({ query }) => query.includes('INSERT INTO reward_points_ledger')), false);
  assert.equal(statements.some(({ query }) => query.includes("SET status = 'rewarded'")), false);
});

test('verified referred user grants exactly 20 points to both users with an idempotency key', async () => {
  const statements = [];
  const tx = async (strings, ...values) => {
    const query = strings.join('?');
    statements.push({ query, values });
    if (query.includes('SELECT a.referrer_user_id')) {
      return [{ referrer_user_id: 'referrer-1', aadhaar_verified: true }];
    }
    return [];
  };

  assert.equal(await moduleExports.awardReferralRewards(tx, 'referred-1'), true);
  const ledger = statements.find(({ query }) => query.includes('INSERT INTO reward_points_ledger'));
  assert.ok(ledger);
  assert.match(ledger.query, /ON CONFLICT \(user_id, event_key\) DO NOTHING/);
  assert.deepEqual(ledger.values, ['referrer-1', 'referral:referred-1', 'referred-1', 'referral:referred-1']);
  assert.equal((ledger.query.match(/, 20,/g) || []).length, 2);
  assert.ok(statements.some(({ query }) => query.includes("SET status = 'rewarded'")));
});

test('referral schema defaults Aadhaar verification to false and makes rewards unique per user and referral', () => {
  const migration = fs.readFileSync(path.join(__dirname, '..', 'migrations', '20261218_referrals_and_aadhaar.sql'), 'utf8');
  assert.match(migration, /aadhaar_verified BOOLEAN NOT NULL DEFAULT FALSE/i);
  assert.match(migration, /referred_user_id TEXT PRIMARY KEY/i);
  assert.match(migration, /UNIQUE \(user_id, event_key\)/);
});
