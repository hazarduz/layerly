'use strict';

// One-shot update helper. Layerly starts this in a temporary container (from its
// own image) when an admin presses "Update Now": it can't replace itself while
// running, so this helper pulls the new image, recreates the Layerly container
// and exits. Layerly reads the RESULT line from its logs afterwards and removes
// the helper.
const { recreate } = require('../lib/docker');

const target = process.env.TARGET_CONTAINER;
const auth = process.env.REGISTRY_USERNAME && process.env.REGISTRY_TOKEN
  ? { username: process.env.REGISTRY_USERNAME, password: process.env.REGISTRY_TOKEN }
  : undefined;
const result = (ok, message) => console.log(`RESULT ${JSON.stringify({ ok, message, at: new Date().toISOString() })}`);

if (!target) {
  result(false, 'No container to update was given.');
  process.exit(1);
}
recreate(target, { auth, log: (m) => console.log(`[update] ${m}`) })
  .then((r) => result(true, r.message))
  .catch((err) => { result(false, err.message); process.exitCode = 1; });
