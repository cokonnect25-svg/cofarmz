import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const nearby = await readFile(new URL('../app/nearby-farmers/page.tsx', import.meta.url), 'utf8');
const fpoDirectory = await readFile(new URL('../components/FarmerFpo.tsx', import.meta.url), 'utf8');

const tabs = ["key: 'farmers'", "key: 'buyers'", "key: 'supplier'", "key: 'wastage'", "key: 'fpo'"];
const tabPositions = tabs.map(tab => nearby.indexOf(tab));
assert.ok(tabPositions.every(position => position >= 0), 'all nearby tabs are present');
assert.deepEqual([...tabPositions].sort((a, b) => a - b), tabPositions, 'nearby tabs keep Farmers, Buyers, Suppliers, Wastage Buyers, FPO order');
assert.match(nearby, /role="tablist" aria-label="Nearby categories"[^\n]*overflow-x-auto/, 'nearby categories use a horizontal slider');
assert.match(nearby, /role="tab"\s+aria-selected=\{searchType === tab\.key\}/, 'category controls expose selected tab state');
assert.match(nearby, /role="region" aria-label=\{`\$\{searchType\} filters`\} tabIndex=\{0\} className="[^"]*overflow-x-auto/, 'filters for each non-FPO tab use a keyboard-accessible horizontal slider');
assert.match(nearby, /id="nearby-results-panel" role="tabpanel"/, 'tab controls have a results panel');
assert.match(fpoDirectory, /role="region" aria-label="Digital FPO filters" tabIndex=\{0\} className="[^"]*overflow-x-auto/, 'Digital FPO filters also use a keyboard-accessible horizontal slider');

console.log('Nearby slider regression checks passed');
