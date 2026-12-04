#!/usr/bin/env node
'use strict';
// Reset a user's password from the command line (e.g. when the admin forgot theirs).
//   node scripts/reset-password.js <username> <new-password> [--admin]
//   docker exec layerly node scripts/reset-password.js <username> <new-password> [--admin]
// --admin also makes the user an admin. Restart Layerly afterwards.

const path = require('path');
const crypto = require('crypto');
const { readJSON, writeJSON } = require('../lib/store');

const makeAdmin = process.argv.includes('--admin');
const [username, password] = process.argv.slice(2).filter((a) => a !== '--admin');
if (!username || !password) {
  console.error('Usage: node scripts/reset-password.js <username> <new-password> [--admin]');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(1);
}

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const usersFile = path.join(dataDir, 'users.json');
const users = readJSON(usersFile, []);
const user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
if (!user) {
  console.error(`No user called "${username}". Users: ${users.map((u) => u.username).join(', ') || '(none)'}`);
  process.exit(1);
}
const salt = crypto.randomBytes(16);
user.passwordHash = `scrypt$${salt.toString('base64')}$${crypto.scryptSync(password, salt, 64).toString('base64')}`;
if (makeAdmin) user.role = 'admin';
writeJSON(usersFile, users);
console.log(`Password for ${user.username} changed${makeAdmin ? ' and made admin' : ''}. Restart Layerly for it to take effect.`);
