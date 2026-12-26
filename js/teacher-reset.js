(function () {
  'use strict';
  const status = document.getElementById('status');
  const form = document.getElementById('resetForm');
  const cfg = window.SP5_SUPABASE || {};
  if (!window.supabase || !cfg.url || !cfg.anonKey) {
    status.textContent = 'Не удалось загрузить сервис входа.';
    return;
  }
  // Keep the short-lived recovery session separate from teacher and student sessions.
  const client = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { storageKey: 'sp5.teacher.recovery.v1', persistSession: false,
      autoRefreshToken: false, detectSessionInUrl: true, flowType: 'implicit' }
  });
  let ready = false;
  client.auth.onAuthStateChange(event => {
    if (event !== 'PASSWORD_RECOVERY') return;
    setTimeout(async () => {
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) { status.textContent = 'Ссылка недействительна. Запросите новую.'; return; }
      ready = true;
      status.textContent = 'Введите новый пароль.';
      form.hidden = false;
    }, 0);
  });
  setTimeout(() => {
    if (!ready) status.textContent = 'Ссылка недействительна или открыта без письма. Запросите новую ссылку на странице входа.';
  }, 4000);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!ready) return;
    const password = form.elements.password.value;
    if (password !== form.elements.confirm.value) { status.textContent = 'Пароли не совпадают.'; return; }
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) { status.textContent = 'Не удалось сохранить пароль. Проверьте требования к паролю или запросите новую ссылку.'; return; }
      ready = false;
      form.reset();
      form.hidden = true;
      status.textContent = 'Пароль изменён. Вернитесь к входу учителя.';
      await client.auth.signOut({ scope: 'local' });
    } catch (_) { status.textContent = 'Ошибка соединения. Попробуйте ещё раз.'; }
    finally { button.disabled = false; }
  });
})();
