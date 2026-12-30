// Route actual page events through the shared sanitizer into memory. No SDK or network.
'use strict';
const {create} = require('../shared/analytics.js');
const {webcrypto} = require('node:crypto');

module.exports = function analytics(win, lab, config = {}) {
  const events = [];
  win.location = new URL('https://example.invalid/labs/' + lab + '/' + (win.location?.search || ''));
  win.navigator ??= {};
  win.crypto ??= webcrypto;
  win.URLSearchParams ??= URLSearchParams;
  const a = win.Analytics = create(win, { POSTHOG_KEY: 'phc_fake', level: 'full', ...config }, false);
  a.registerAdapter('fixture', {
    enabled: () => true,
    start: (_, bridge) => bridge.ready(),
    send: (name, props) => events.push({name, props}),
    stop() {}
  });
  a.useAdapter('fixture');
  return name => events.filter(e => e.name === name).map(e => e.props);
};
