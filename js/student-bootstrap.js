/* Local account namespace. The server session and RLS remain authoritative. */
(function () {
  'use strict';
  const marker = 'sp5.student.identity.v1';
  let identity = null;
  try {
    const value = JSON.parse(localStorage.getItem(marker) || 'null');
    if (value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.user_id) &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.class_id)) identity = value;
  } catch (_) {}
  const scoped = new Set(['sp5.progress','sp5.tests','sp5.mistakes','sp5.last','sp5.writings',
    'sp5.routes','sp5.streak','sp5.flashKnown','sp5.student']);
  function localKey(key) {
    return identity && scoped.has(key) ? 'sp5.account.v1:' + identity.user_id + ':' + key : key;
  }
  function saved(key, data) {
    if (identity) document.dispatchEvent(new CustomEvent('sp5:student-save', {detail: {key, data}}));
  }
  window.SP5_STUDENT = { id: identity && identity.user_id, identity, marker, localKey, saved };
})();
