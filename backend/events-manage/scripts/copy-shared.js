// Copies backend/shared/ into this Lambda folder (./shared) so the code and the zip have it.
// Runs automatically before "npm run dev", "npm start" and "npm run zip" (see package.json).
const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', '..', 'shared');
const to = path.join(__dirname, '..', 'shared');

fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true, filter: (src) => !src.endsWith('README.md') });
console.log('Copied backend/shared into this Lambda.');
