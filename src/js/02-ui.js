  // Скопировать текст в буфер (в WebView navigator.clipboard может быть недоступен — запасной способ)
  async function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); return true; } } catch (e) {}
    try {
      const a = document.createElement('textarea'); a.value = t;
      a.style.cssText = 'position:fixed;top:0;left:0;opacity:0;-webkit-user-select:text;user-select:text';
      document.body.appendChild(a); a.focus(); a.select(); a.setSelectionRange(0, t.length);
      const ok = document.execCommand('copy'); a.remove(); return ok;
    } catch (e) { return false; }
  }
  // Вход ВК/Telegram не работает внутри встроенного окна приложения (WebView), поэтому там просим открыть ссылку во внешнем браузере.
  const inWebView = () => /; wv\)/.test(navigator.userAgent) || /Version\/[\d.]+ Chrome\/[\d.]+ Mobile/.test(navigator.userAgent) && /Android/.test(navigator.userAgent) && /wv/.test(navigator.userAgent);
  function launchAuth(p, link, lid, v) {
    pend = { lid, v, t: Date.now(), p, link: !!link }; savePend();
    const url = API_URL + '/auth/' + p + '/start?lid=' + lid + '&v=' + v + (link ? '&l=1' : '');
    accLink = url;
    const what = link ? 'Привязка' : 'Вход';
    if (inWebView()) {
      accMsg = what + ' проходит во внешнем браузере: нажми «Скопировать ссылку», открой Chrome (или любой браузер), вставь ссылку и подтверди. Потом просто вернись в игру — всё произойдёт само.';
    } else {
      let w = null; try { w = window.open(url, '_blank'); } catch (e) {}
      accMsg = w ? 'Открываю браузер… После подтверждения вернись в игру — всё произойдёт само.' : 'Не удалось открыть браузер автоматически — скопируй ссылку и открой вручную.';
    }
    startPoll(); renderAccount();
  }
  // Перед входом и привязкой через ВК/Telegram показываем предупреждение про VPN
  function vpnWarn(p, link) {
    return new Promise(res => {
      const name = p === 'tg' ? 'Telegram' : 'ВКонтакте';
      $('vpnWhat').textContent = (link ? 'Привязка аккаунта ' : 'Вход через ') + name + '.';
      $('vpn').classList.add('on');
      const done = v => { $('vpn').classList.remove('on'); res(v); };
      $('vpnGo').onclick = () => done(true); $('vpnNo').onclick = () => done(false);
    });
  }
  async function openLogin(p) { if (!(await vpnWarn(p, false))) return; launchAuth(p, false, newLid(), newV()); }
  async function linkProvider(p) {
    if (!(await vpnWarn(p, true))) return;
    const lid = newLid(), v = newV();
    accMsg = 'Готовлю привязку…'; renderAccount();
    const r = await api('/api/link/begin', { method: 'POST', body: { lid, provider: p } });
    if (!r.ok) { accMsg = errText(r); renderAccount(); return; }
    launchAuth(p, true, lid, v);
  }
  async function redeemCode(code) {
    if (!/^\d{6}$/.test(code || '')) { accMsg = 'Введи 6 цифр кода'; renderAccount(); return; }
    accMsg = 'Проверяю…'; renderAccount();
    const r = await api('/auth/code/redeem', { method: 'POST', body: { code }, noAuth: true });
    if (r.ok && r.data && r.data.token) {
      auth = { token: r.data.token, user: r.data.user }; saveAuth(); accMsg = ''; accLink = ''; pend = null; savePend(); stopPoll(); editing = false;
      refreshAccChip(); renderAccount(); toast('Добро пожаловать, ' + auth.user.nickname + '!');
    } else { accMsg = errText(r); renderAccount(); }
  }
  // кнопка с подтверждением вторым нажатием (confirm() в WebView может не работать)
  function twoTap(btn, label, fn) {
    let armed = false, t = null; const orig = btn.textContent;
    btn.onclick = () => { if (!armed) { armed = true; btn.textContent = label; t = setTimeout(() => { armed = false; btn.textContent = orig; }, 3000); } else { clearTimeout(t); fn(); } };
  }
  function renderPend(pb) {
    if (!pend) return;
    pb.innerHTML = '<div class="pcard" style="text-align:center"><div class="note">⏳ ' + (pend.link ? 'Жду подтверждения привязки' : 'Жду вход') + '… Код проверки:</div>' +
      '<div style="font-size:30px;letter-spacing:6px;color:#8bff7a;font-family:monospace;font-weight:bold">' + esc(pend.v) + '</div>' +
      '<div class="note">На странице в браузере будет такой же код. Сверь, нажми «Подтвердить» и вернись в игру.</div>' +
      '<div id="pendBtns" style="margin-top:8px"></div></div>';
    const row = $('pendBtns');
    const mk = (t, cls, fn) => { const x = document.createElement('button'); x.className = 'mbtn small ' + cls; x.textContent = t; x.style.margin = '3px'; x.onclick = fn; row.appendChild(x); };
    if (accLink) {
      mk('📋 Скопировать ссылку', 'gold', async () => { accMsg = (await copyText(accLink)) ? 'Ссылка скопирована. Открой браузер и вставь её в адресную строку.' : 'Не удалось скопировать — выдели ссылку пальцем и скопируй вручную.'; $('accMsg').textContent = accMsg; });
      if (inWebView()) mk('🌐 Открыть браузер', '', () => {
        const a = document.createElement('a'); a.rel = 'noopener'; a.target = '_blank';
        a.href = 'intent://' + accLink.replace(/^https:\/\//, '') + '#Intent;scheme=https;action=android.intent.action.VIEW;S.browser_fallback_url=' + encodeURIComponent(accLink) + ';end';
        document.body.appendChild(a); a.click(); a.remove();
      });
    }
    mk('Отмена', '', () => cancelLogin(''));
    if (accLink) { const l = document.createElement('div'); l.className = 'link sel'; l.textContent = accLink; pb.firstChild.appendChild(l); }
  }

  /* ---- Пароль ---- */
  async function setPassword() {
    const u = auth.user; let cur = '';
    if (u.providers && u.providers.password) {
      cur = await editText({ title: 'Текущий пароль', max: 72, min: 1, secret: true, lang: 'en', sym: '_-.!?@#$%&*+=', allow: ch => /[\x21-\x7e\u0400-\u04ff]/.test(ch) });
      if (cur === null) return;
    }
    const np = await editText({ title: 'Новый пароль (от 6 символов)', max: 72, min: 6, secret: true, lang: 'en', sym: '_-.!?@#$%&*+=', allow: ch => /[\x21-\x7e\u0400-\u04ff]/.test(ch), hint: 'Запомни его: восстановить пароль без почты нельзя.' });
    if (np === null) return;
    const np2 = await editText({ title: 'Повтори новый пароль', max: 72, min: 6, secret: true, lang: 'en', sym: '_-.!?@#$%&*+=', allow: ch => /[\x21-\x7e\u0400-\u04ff]/.test(ch) });
    if (np2 === null) return;
    if (np !== np2) { accMsg = 'Пароли не совпали — попробуй ещё раз'; renderAccount(); return; }
    accMsg = 'Сохраняю…'; renderAccount();
    const r = await api('/api/password', { method: 'POST', body: { password: np, current: cur } });
    if (r.ok && r.data && r.data.user) { auth.user = r.data.user; saveAuth(); accMsg = 'Пароль сохранён ✔'; toast('Пароль сохранён'); }
    else accMsg = errText(r);
    renderAccount();
  }
  async function unlinkMethod(provider) {
    const r = await api('/api/unlink', { method: 'POST', body: { provider } });
    if (r.ok && r.data && r.data.user) { auth.user = r.data.user; saveAuth(); accMsg = 'Готово'; } else accMsg = errText(r);
    renderAccount();
  }

  /* ---- Экран аккаунта ---- */
  function renderAccount() {
    const b = $('accBody'), u = auth.user;
    if (u && (!u.profile_done || editing)) { renderProfileForm(!u.profile_done); return; }
    if (u) {
      b.innerHTML = '<div class="pcard"><div style="font-size:18px;color:#8bff7a;font-weight:bold" id="pNick"></div>' +
        '<div style="font-size:14px;color:#9fd" id="pUser"></div><div class="note" style="margin-top:6px;white-space:pre-wrap;color:#fff" id="pBio"></div></div>' +
        '<div class="link sel" id="pLink"></div>' +
        '<div class="grid2" style="margin-top:8px"><button class="mbtn small gold" id="pCopy" style="width:100%">📋 Ссылка</button><button class="mbtn small" id="pEdit" style="width:100%">✏ Изменить</button></div>' +
        '<p class="note" id="pNote" style="margin-top:8px"></p>' +
        '<div class="sub">Способы входа</div><div id="mRows"></div><div id="pendBox"></div>' +
        '<p class="note" id="mNote" style="margin-top:8px"></p>' +
        '<button class="mbtn" id="accOut" style="margin-top:8px">Выйти из аккаунта</button><div class="msg" id="accMsg"></div>';
      $('pNick').textContent = u.nickname + (u.is_owner ? ' 👑' : '');
      $('pUser').textContent = '@' + u.username;
      $('pBio').textContent = u.bio || 'Описание не заполнено';
      $('pLink').textContent = profUrl(u.username);
      $('pNote').textContent = u.blocked ? '⚠ Твой профиль скрыт после жалоб и ждёт проверки.' : (u.is_public ? 'Страница профиля открыта для всех по этой ссылке.' : 'Страница профиля скрыта — её видишь только ты.');
      $('pCopy').onclick = async () => { accMsg = (await copyText(profUrl(u.username))) ? 'Ссылка скопирована' : 'Не удалось скопировать — выдели ссылку пальцем'; $('accMsg').textContent = accMsg; };
      $('pEdit').onclick = () => { editing = true; accMsg = ''; renderAccount(); };
      $('accOut').onclick = async () => { await api('/api/logout', { method: 'POST' }); auth = { token: null, user: null }; saveAuth(); cancelLogin(''); refreshAccChip(); accMsg = ''; editing = false; renderAccount(); };
      const pr = u.providers || {};
      const rows = [{ k: 'tg', icon: '✈', name: 'Telegram', on: !!pr.tg }, { k: 'vk', icon: 'В', name: 'ВКонтакте', on: !!pr.vk }, { k: 'password', icon: '🔑', name: 'Пароль', on: !!pr.password }];
      const count = rows.filter(r => r.on).length, box = $('mRows');
      rows.forEach(m => {
        const d = document.createElement('div'); d.className = 'mrow';
        const l = document.createElement('span'); l.textContent = m.icon + ' ' + m.name; l.style.minWidth = '110px'; d.appendChild(l);
        const s = document.createElement('span'); s.className = 'st'; s.textContent = m.on ? '✔ подключён' : 'не подключён'; d.appendChild(s);
        const add = (t, cls, fn) => { const x = document.createElement('button'); x.className = 'mbtn small ' + cls; x.textContent = t; x.onclick = fn; d.appendChild(x); return x; };
        if (m.k === 'password') {
          add(m.on ? 'Изменить' : 'Задать пароль', m.on ? '' : 'gold', setPassword);
          if (m.on && count > 1) twoTap(add('Удалить', '', null), 'Точно удалить?', () => unlinkMethod('password'));
        } else if (m.on) { if (count > 1) twoTap(add('Отвязать', '', null), 'Точно отвязать?', () => unlinkMethod(m.k)); }
        else add('Привязать', 'gold', () => linkProvider(m.k));
        box.appendChild(d);
      });
      $('mNote').textContent = count <= 1 ? 'Это единственный способ входа. Добавь второй (Telegram, ВК или пароль) — тогда аккаунт не потеряется, если пропадёт доступ к одному из них.'
        : 'Любым из подключённых способов можно войти в этот же аккаунт. Пароль восстановить нельзя — если забудешь, входи через Telegram или ВК и задай новый.';
      if (pend && pend.link) renderPend($('pendBox'));
    } else {
      b.innerHTML = '<p class="note">Войди, чтобы сохранить профиль на сервере и получить страницу игрока. Игра без входа работает как раньше.</p>' +
        '<div class="grid2"><button class="mbtn" id="loginTg" style="background:#2a8fcf">✈ Telegram</button><button class="mbtn" id="loginVk" style="background:#2a62c9">ВКонтакте</button></div>' +
        '<div id="pendBox"></div>' +
        '<details class="fb"><summary>Вход и регистрация по паролю</summary><div class="grid2"><div class="field txt tap" id="plUser"></div><div class="field txt tap" id="plPass"></div></div>' +
        '<div class="grid2" style="margin-top:8px"><button class="mbtn primary" id="plGo">Войти</button><button class="mbtn gold" id="plReg">Создать аккаунт</button></div>' +
        '<p class="note">Новый аккаунт: username (латиница, цифры, _) и пароль от 6 символов. Пароль восстановить нельзя — потом можно привязать Telegram или ВК.</p></details>' +
        '<details class="fb"><summary>Вход не произошёл сам? Ввести код</summary><div class="field tap" id="codeTap"></div></details><div class="msg" id="accMsg"></div>';
      $('loginTg').onclick = () => openLogin('tg'); $('loginVk').onclick = () => openLogin('vk');
      if (pend && !pend.link) renderPend($('pendBox'));
      let lu = pwLogin.user, lp = pwLogin.pass;
      const paintL = () => { setTap($('plUser'), lu, 'Username'); setTap($('plPass'), lp, 'Пароль', true); };
      $('plUser').onclick = async () => { const v = await editText({ title: 'Username (или ник)', value: lu, max: 20, min: 1, sym: '_-. ', allow: ch => /[\p{L}\p{N}_\-. ]/u.test(ch), lang: 'en' }); if (v !== null) { lu = pwLogin.user = v; paintL(); } };
      $('plPass').onclick = async () => { const v = await editText({ title: 'Пароль', value: lp, max: 72, min: 1, secret: true, sym: '_-.!?@#$%&*+=', allow: ch => /[\x21-\x7e\u0400-\u04ff]/.test(ch), lang: 'en' }); if (v !== null) { lp = pwLogin.pass = v; paintL(); } };
      $('plGo').onclick = async () => {
        if (!lu || !lp) { $('accMsg').textContent = 'Введи username и пароль'; return; }
        $('accMsg').textContent = 'Проверяю…'; $('plGo').disabled = true;
        const r = await api('/auth/login', { method: 'POST', body: { nickname: lu, password: lp }, noAuth: true });
        if (r.ok && r.data && r.data.token) {
          auth = { token: r.data.token, user: r.data.user }; saveAuth(); pwLogin = { user: '', pass: '' }; accMsg = ''; editing = false;
          refreshAccChip(); renderAccount(); toast('Добро пожаловать, ' + auth.user.nickname + '!');
        } else { $('plGo').disabled = false; $('accMsg').textContent = errText(r); }
      };
      $('plReg').onclick = async () => {
        const u = (lu || '').trim().toLowerCase();
        if (!/^[a-z][a-z0-9_]{2,19}$/.test(u)) { $('accMsg').textContent = 'Username: 3–20 символов, латиница, цифры и _, первая — буква'; return; }
        if (!lp || lp.length < 6) { $('accMsg').textContent = 'Пароль — от 6 символов'; return; }
        const again = await editText({ title: 'Повтори пароль', max: 72, min: 1, secret: true, lang: 'en', sym: '_-.!?@#$%&*+=', allow: ch => /[\x21-\x7e\u0400-\u04ff]/.test(ch) });
        if (again === null) return;
        if (again !== lp) { $('accMsg').textContent = 'Пароли не совпали'; return; }
        $('accMsg').textContent = 'Создаю аккаунт…'; $('plReg').disabled = true;
        const r = await api('/auth/register', { method: 'POST', body: { username: u, password: lp }, noAuth: true });
        if (r.ok && r.data && r.data.token) {
          auth = { token: r.data.token, user: r.data.user }; saveAuth(); pwLogin = { user: '', pass: '' }; accMsg = ''; editing = false;
          refreshAccChip(); renderAccount(); toast('Аккаунт создан!');
        } else { $('plReg').disabled = false; $('accMsg').textContent = errText(r); }
      };
      paintL();
      setTap($('codeTap'), '', 'Нажми и введи 6 цифр');
      $('codeTap').onclick = async () => { const v = await editText({ title: 'Код со страницы входа (6 цифр)', kind: 'num', max: 6, min: 6 }); if (v !== null) redeemCode(v); };
    }
    $('accMsg').textContent = accMsg;
  }
  let pwLogin = { user: '', pass: '' };

  /* ---- Профиль: ник, username (адрес страницы), описание ---- */
  const BIO_BAD = /(https?:\/\/|www\.|t\.me|vk\.com|@\w|\.(ru|com|net|org|me|su|xyz|ly)\b)/i;
  function renderProfileForm(onboard) {
    const b = $('accBody'), u = auth.user;
    b.innerHTML = '<p class="note">' + (onboard ? '🎉 Ты вошёл! Придумай профиль — у каждого игрока будет своя страница со ссылкой.' : 'Изменение профиля. Нажми на поле, чтобы ввести текст.') + '</p>' +
      '<div class="grid2"><div><label class="lbl">Ник</label><div class="field txt tap" id="pfNick"></div></div>' +
      '<div><label class="lbl">Username (адрес страницы)</label><div class="field txt tap" id="pfUser"></div></div></div>' +
      '<div class="note" id="pfUserHint"></div>' +
      '<label class="lbl">О себе (до 160 символов, без ссылок)</label><div class="field txt tap bio" id="pfBio"></div>' +
      '<label class="chk"><input type="checkbox" id="pfPub"> Показывать страницу профиля всем</label>' +
      '<div class="grid2" style="margin-top:10px"><button class="mbtn primary" id="pfSave">Сохранить</button>' +
      (onboard ? '<button class="mbtn" id="pfSkip">Заполню позже</button>' : '<button class="mbtn" id="pfCancel">Отмена</button>') + '</div>' +
      '<div class="msg" id="accMsg"></div>';
    let nick = (u.nickname || '').replace(/[^\p{L}\p{N}_\-. ]/gu, '').trim().slice(0, 20); if (nick.length < 2) nick = '';
    const f = { nick, user: u.username || '', bio: u.bio || '' };
    $('pfPub').checked = u.is_public !== false;
    const paint = () => {
      setTap($('pfNick'), f.nick, 'Нажми, чтобы ввести'); setTap($('pfUser'), f.user, 'например, steve_01'); setTap($('pfBio'), f.bio, 'Нажми, чтобы написать о себе (можно пропустить)');
      $('pfUserHint').textContent = f.user ? 'Страница: ' + profUrl(f.user) : 'Латиница, цифры и _, от 3 до 20, первая — буква.';
    };
    paint();
    $('pfNick').onclick = async () => {
      const v = await editText({ title: 'Ник — как тебя видят другие', value: f.nick, max: 20, min: 2, sym: '_-. ', capRe: /^$/, allow: ch => /[\p{L}\p{N}_\-. ]/u.test(ch),
        validate: v => /^[\p{L}\p{N}_\-. ]{2,20}$/u.test(v.trim()) ? null : 'От 2 до 20 символов: буквы, цифры, пробел, _ - .' });
      if (v !== null) { f.nick = v.trim().replace(/\s+/g, ' '); paint(); }
    };
    $('pfUser').onclick = async () => {
      const v = await editText({ title: 'Username — адрес твоей страницы', value: f.user, max: 20, min: 3, lang: 'en', langs: ['en'], lower: true, sym: '_', allow: ch => /[a-z0-9_]/.test(ch),
        hint: 'Латиница, цифры и _, первая — буква.',
        validate: v => /^[a-z][a-z0-9_]{2,19}$/.test(v) ? null : 'От 3 до 20 символов, первая — буква',
        check: async v => { const r = await api('/api/username/check?u=' + encodeURIComponent(v)); return r.ok && r.data ? { ok: !!r.data.available, msg: r.data.available ? '✔ Свободно' : (r.data.reason || 'Занято') } : { ok: false, msg: errText(r) }; } });
      if (v !== null) { f.user = v; paint(); }
    };
    $('pfBio').onclick = async () => {
      const v = await editText({ title: 'О себе — до 160 символов, без ссылок', value: f.bio, max: 160, min: 0, multiline: true, sym: '.,!?-:;() ', capRe: /(^|[.!?]\s+)$/,
        allow: ch => /[\p{L}\p{N} .,!?\-:;()'"]/u.test(ch), validate: v => BIO_BAD.test(v) ? 'Ссылки и @упоминания в описании пока нельзя' : null });
      if (v !== null) { f.bio = v.trim().replace(/\s+/g, ' '); paint(); }
    };
    $('pfSave').onclick = async () => {
      if (!/^[\p{L}\p{N}_\-. ]{2,20}$/u.test(f.nick)) { $('accMsg').textContent = 'Введи ник (2–20 символов)'; return; }
      if (!/^[a-z][a-z0-9_]{2,19}$/.test(f.user)) { $('accMsg').textContent = 'Придумай username (3–20 символов, латиница)'; return; }
      $('accMsg').textContent = 'Сохраняю…'; $('pfSave').disabled = true;
      const r = await api('/api/profile', { method: 'POST', body: { nickname: f.nick, username: f.user, bio: f.bio, is_public: $('pfPub').checked } });
      if (r.ok && r.data && r.data.user) {
        auth.user = r.data.user; saveAuth(); editing = false; accMsg = 'Профиль сохранён ✔';
        refreshAccChip(); renderAccount(); toast('Профиль сохранён');
      } else { $('pfSave').disabled = false; $('accMsg').textContent = errText(r); }
    };
    if ($('pfSkip')) $('pfSkip').onclick = () => { accMsg = ''; show('sMain'); };
    if ($('pfCancel')) $('pfCancel').onclick = () => { editing = false; accMsg = ''; renderAccount(); };
    $('accMsg').textContent = accMsg;
  }
  if (pend) startPoll();

  /* ======================= Магазин и квесты ======================= */
  function renderShop() {
    const g = $('skinGrid'); g.innerHTML = '';
    SKIN_ORDER.forEach(id => {
      const s = SKINS[id], owned = profile.owned.includes(id), eq = profile.skin === id;
      const el = document.createElement('div'); el.className = 'card' + (eq ? ' eq' : '');
      const cv = document.createElement('canvas'); cv.width = 56; cv.height = 112;
      drawSkin(cv.getContext('2d'), id, 7, 16, 3, { face: 1 });
      el.appendChild(cv);
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = s.name; el.appendChild(nm);
      const pr = document.createElement('div'); pr.className = 'pr';
      pr.textContent = owned ? (eq ? 'Надето' : 'Куплено') : (s.exclusive ? '🔒 ' + s.exclusive : '🪙 ' + s.price); el.appendChild(pr);
      if (!(s.exclusive && !owned)) {
        const b = document.createElement('button'); b.className = 'mbtn';
        if (eq) { b.textContent = '✔ Надето'; b.disabled = true; }
        else if (owned) { b.textContent = 'Надеть'; b.onclick = () => { profile.skin = id; saveProfile(); renderShop(); }; }
        else { b.textContent = 'Купить'; b.classList.add('gold'); b.onclick = () => buySkin(id); }
        el.appendChild(b);
      }
      g.appendChild(el);
    });
    refreshCoins();
  }
  function buySkin(id) {
    const s = SKINS[id];
    if (profile.coins < s.price) { toast('Не хватает монет: нужно ' + s.price); shopMsg('Не хватает монет. Собирай 🪙 в мире и выполняй квесты.'); return; }
    profile.coins -= s.price; profile.owned.push(id); profile.skin = id; saveProfile(); refreshCoins(); renderShop();
  }
  function shopMsg(t) { const n = document.querySelector('#sShop .note'); if (n) n.textContent = t; }

  function renderQuests() {
    const box = $('questList'); box.innerHTML = '';
    if (!eventActive()) { box.innerHTML = '<p class="note">Новогоднее событие закончилось. Награды, которые ты получил, остаются у тебя. Следи за новостями!</p>'; return; }
    QUESTS.forEach(q => {
      const have = Math.min(profile.q[q.key] || 0, q.goal), done = have >= q.goal, claimed = !!profile.claimed[q.id];
      const el = document.createElement('div'); el.className = 'quest' + (claimed ? ' done' : '');
      el.innerHTML = '<div class="t"><span></span><span>🪙 ' + q.reward + '</span></div><div class="bar"><i style="width:' + (have / q.goal * 100) + '%"></i></div><div class="row"><span>' + have + ' / ' + q.goal + '</span><span class="act"></span></div>';
      el.querySelector('.t span').textContent = q.title;
      const act = el.querySelector('.act');
      if (claimed) act.textContent = '✔ Получено';
      else if (done) { const b = document.createElement('button'); b.className = 'mbtn small gold'; b.textContent = 'Забрать'; b.onclick = () => { profile.claimed[q.id] = 1; addCoins(q.reward); sfx('reward'); renderQuests(); toast('+' + q.reward + ' монет'); }; act.appendChild(b); }
      else act.textContent = 'В процессе';
      box.appendChild(el);
    });
    const all = QUESTS.every(q => profile.claimed[q.id]), has = profile.owned.includes('santa');
    const fin = document.createElement('div'); fin.className = 'quest' + (has ? ' done' : '');
    fin.innerHTML = '<div class="t"><span>🎅 Главная награда: скин «Дед Мороз»</span></div><div class="row"><span>Выполни и забери все квесты выше</span><span class="act"></span></div>';
    const fa = fin.querySelector('.act');
    if (has) fa.textContent = '✔ Получено';
    else if (all) { const b = document.createElement('button'); b.className = 'mbtn small gold'; b.textContent = 'Забрать скин'; b.onclick = () => { profile.owned.push('santa'); profile.skin = 'santa'; addCoins(100); saveProfile(); sfx('reward'); renderQuests(); toast('Скин «Дед Мороз» + 100 монет!'); }; fa.appendChild(b); }
    else fa.textContent = '🔒 ' + QUESTS.filter(q => profile.claimed[q.id]).length + ' / ' + QUESTS.length;
    box.appendChild(fin);
    const n = document.createElement('p'); n.className = 'note'; n.textContent = 'Подарки 🎁 лежат на земле по всему миру. Событие идёт до 14 января 2027.'; box.appendChild(n);
  }

  /* ======================= Меню и экраны ======================= */
  let screen = 'sMain';
  function show(id) {
    screen = id;
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));
    if (id === 'sShop') renderShop();
    if (id === 'sQuests') renderQuests();
    if (id === 'sAcc') renderAccount();
    if (id === 'sMain') updateMainButtons();
  }
  function updateMainButtons() {
    $('mPlay').textContent = (inGame || hasSave()) ? '▶ Продолжить' : '▶ Играть';
    $('mExit').hidden = !inGame;
    $('mQuests').hidden = !eventActive();
    $('evBadge').classList.toggle('on', eventActive());
  }
  function showMenu() {
    playing = false;
    $('menu').classList.remove('hidden'); $('hud').classList.remove('on');
    show('sMain'); maybeNewYear();
  }
  function hideMenu() {
    $('menu').classList.add('hidden'); $('hud').classList.add('on');
    playing = true; last = performance.now(); refreshCoins(); startMusic();
  }
  function toggleMenu() { if (playing) { save(); showMenu(); } else if (inGame && screen === 'sMain') hideMenu(); }

  $('mPlay').onclick = () => {
    if (!inGame) { if (!load()) generate(); inGame = true; }
    buildHotbar(); hideMenu();
  };
  let newArmed = false;
  $('mNew').onclick = () => {
    if ((hasSave() || inGame) && !newArmed) {
      newArmed = true; $('mNew').textContent = '⚠ Мир удалится. Ещё раз';
      setTimeout(() => { newArmed = false; $('mNew').textContent = '🌍 Новый мир'; }, 3000);
      return;
    }
    newArmed = false; $('mNew').textContent = '🌍 Новый мир';
    generate(); selected = 0; save(); inGame = true; buildHotbar(); hideMenu();
  };
  $('mExit').onclick = () => { save(); inGame = false; showMenu(); };
  $('mShop').onclick = () => show('sShop');
  $('mQuests').onclick = () => show('sQuests');
  $('mAcc').onclick = () => show('sAcc');
  $('accChip').onclick = () => show('sAcc');
  $('mAbout').onclick = () => show('sAbout');
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => show('sMain'));
  $('menuBtn').addEventListener('pointerdown', e => { e.preventDefault(); toggleMenu(); });
  addEventListener('pagehide', () => { if (inGame) save(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && inGame) save(); });
  $('ver').textContent = 'Версия ' + VERSION + ' · сборка ' + BUILD + ' · Roment01';
  $('aboutVer').textContent = 'ModernCraft ' + VERSION + ' · сборка ' + BUILD + '. Автор: Roment01.';

  /* ======================= Фон меню (пиксель-арт) ======================= */
  const bg = $('bg'), bgc = bg.getContext('2d'), PX = 4;
  const stage = $('stage'), stc = stage.getContext('2d');
  function bgResize() { bg.width = Math.ceil(innerWidth / PX); bg.height = Math.ceil(innerHeight / PX); }
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  function drawBg(t) {
    const w = bg.width, h = bg.height, ev = eventActive();
    const g = bgc.createLinearGradient(0, 0, 0, h);
    if (ev) { g.addColorStop(0, '#0f1b4d'); g.addColorStop(0.65, '#5b79c9'); g.addColorStop(1, '#a9bdf0'); }
    else { g.addColorStop(0, '#4a90d9'); g.addColorStop(0.7, '#bfe6ff'); g.addColorStop(1, '#e6f6ff'); }
    bgc.fillStyle = g; bgc.fillRect(0, 0, w, h);
    if (ev) { bgc.fillStyle = '#fff'; for (let i = 0; i < 40; i++) { if (hash(i, 1) > 0.5 + 0.4 * Math.sin(t + i)) continue; bgc.fillRect(Math.floor(hash(i, 2) * w), Math.floor(hash(i, 3) * h * 0.45), 1, 1); } }
    bgc.fillStyle = ev ? '#f3f0c8' : '#fff3a0'; bgc.fillRect(Math.floor(w * 0.82), Math.floor(h * 0.12), 8, 8);
    bgc.fillStyle = ev ? 'rgba(220,230,255,.55)' : 'rgba(255,255,255,.9)';
    for (let i = 0; i < 5; i++) {
      const cx = Math.floor(((t * 4 + i * (w / 4.5)) % (w + 50)) - 25), cy = Math.floor(h * (0.1 + 0.07 * i % 0.3) + 4);
      bgc.fillRect(cx, cy, 20, 4); bgc.fillRect(cx + 4, cy - 3, 12, 3); bgc.fillRect(cx + 6, cy + 4, 10, 2);
    }
    const base = Math.floor(h * 0.66);
    bgc.fillStyle = ev ? '#dce6f5' : '#3a7d44';
    for (let x = 0; x < w; x++) { const y = base - 10 + Math.floor(Math.sin(x * 0.045) * 5 + Math.sin(x * 0.11) * 2); bgc.fillRect(x, y, 1, h - y); }
    for (let i = 0; i < 9; i++) {
      const tx = Math.floor(hash(i, 9) * w), ty = base - 8 + Math.floor(Math.sin(tx * 0.045) * 5 + Math.sin(tx * 0.11) * 2);
      bgc.fillStyle = '#5a3a1e'; bgc.fillRect(tx, ty - 6, 2, 6);
      bgc.fillStyle = ev ? '#e9f1ff' : '#2e8b3a'; bgc.fillRect(tx - 3, ty - 11, 8, 5); bgc.fillRect(tx - 2, ty - 14, 6, 3);
    }
    const gy = Math.floor(h * 0.8);
    for (let x = 0; x < w; x += 2) for (let y = gy; y < h; y += 2) {
      const n = hash(x, y);
      bgc.fillStyle = y === gy ? (ev ? '#f4f8ff' : '#4CAF50') : y < gy + 4 ? (n > 0.5 ? '#6b4f2a' : '#5e4524') : (n > 0.6 ? '#8a8a8a' : n > 0.3 ? '#7a7a7a' : '#6f6f6f');
      bgc.fillRect(x, y, 2, 2);
    }
    if (ev) { bgc.fillStyle = '#fff'; for (const f of snow) bgc.fillRect(Math.floor(f.x * w + Math.sin(f.d) * 3), Math.floor(f.y * h), f.r > 2 ? 2 : 1, f.r > 2 ? 2 : 1); }
  }
  function drawStage(t) {
    stc.clearRect(0, 0, stage.width, stage.height);
    const u = 5, bob = Math.sin(t * 2) * 1.2;
    stc.fillStyle = 'rgba(0,0,0,.28)'; stc.beginPath(); stc.ellipse(56, 192, 24, 5, 0, 0, 7); stc.fill();
    drawSkin(stc, profile.skin, 56 - 7 * u, 30 + bob, u, { face: 1, walk: 0 });
  }

  /* ======================= Отрисовка игры ======================= */
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(innerWidth * dpr);
    canvas.height = Math.floor(innerHeight * dpr);
    bs = Math.max(24, Math.floor(canvas.height / 13));
    bgResize();
  }
  addEventListener('resize', resize); resize();

  function draw(t) {
    const ev = eventActive();
    const vw = canvas.width / bs, vh = canvas.height / bs;
    cam.x = Math.max(0, Math.min(W - vw, player.x + player.w / 2 - vw / 2));
    cam.y = Math.max(0, Math.min(H - vh, player.y + player.h / 2 - vh / 2));
    const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
    if (ev) { sky.addColorStop(0, '#3b5fae'); sky.addColorStop(1, '#c4d6f5'); } else { sky.addColorStop(0, '#5aa8e8'); sky.addColorStop(1, '#bfe6ff'); }
    ctx.fillStyle = sky; ctx.fillRect(0, 0, canvas.width, canvas.height);

    const x0 = Math.max(0, Math.floor(cam.x)), x1 = Math.min(W - 1, Math.ceil(cam.x + vw));
    const y0 = Math.max(0, Math.floor(cam.y)), y1 = Math.min(H - 1, Math.ceil(cam.y + vh));
    const ox = Math.round(cam.x * bs), oy = Math.round(cam.y * bs);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const b = world[y * W + x]; if (!b) continue;
      const px = x * bs - ox, py = y * bs - oy;
      ctx.fillStyle = BLOCKS[b].color; ctx.fillRect(px, py, bs, bs);
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(px, py + bs - 2, bs, 2); ctx.fillRect(px + bs - 2, py, 2, bs);
      if (b === 1 && !get(x, y - 1)) { ctx.fillStyle = ev ? '#f4f8ff' : '#4CAF50'; ctx.fillRect(px, py, bs, Math.max(4, bs * 0.18)); }
      if (ev && b === 5) { ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(px, py, bs, Math.max(3, bs * 0.16)); }
    }
    // монеты и подарки
    for (const p of pickups) {
      if (p.got || p.x < x0 - 1 || p.x > x1 + 1) continue;
      const cx = (p.x + 0.5) * bs - ox, cy = (p.y + 0.5 + Math.sin(t * 3 + p.x) * 0.08) * bs - oy;
      if (p.t === 'c') {
        const sx = Math.max(0.15, Math.abs(Math.cos(t * 3 + p.x)));
        ctx.fillStyle = '#c78a14'; ctx.beginPath(); ctx.ellipse(cx, cy, bs * 0.3 * sx, bs * 0.3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.ellipse(cx, cy, bs * 0.23 * sx, bs * 0.23, 0, 0, 7); ctx.fill();
      } else {
        const s = bs * 0.62, gx = cx - s / 2, gy = cy - s / 2 + bs * 0.08, col = p.x % 2 ? '#c62828' : '#2e7d32';
        ctx.fillStyle = col; ctx.fillRect(gx, gy, s, s);
        ctx.fillStyle = '#ffd54f'; ctx.fillRect(gx + s * 0.42, gy, s * 0.16, s); ctx.fillRect(gx, gy + s * 0.42, s, s * 0.16);
        ctx.fillRect(gx + s * 0.25, gy - s * 0.16, s * 0.5, s * 0.16);
      }
    }
    // герой
    const u = player.h * bs / 32, sx = (player.x + player.w / 2) * bs - ox - 7 * u, sy = player.y * bs - oy;
    drawSkin(ctx, profile.skin, sx, sy, u, { face: player.face, walk: player.walk, air: !player.onGround });
    // всплывающие надписи
    ctx.font = 'bold ' + Math.floor(bs * 0.4) + 'px Arial'; ctx.textAlign = 'center';
    for (const f of floaters) {
      ctx.globalAlpha = Math.max(0, 1 - f.t); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
      const fx = f.x * bs - ox, fy = (f.y - f.t * 1.2) * bs - oy; ctx.strokeText(f.s, fx, fy); ctx.fillText(f.s, fx, fy);
    }
    ctx.globalAlpha = 1;
    if (ev) { ctx.fillStyle = 'rgba(255,255,255,.9)'; for (const f of snow) { const r = f.r * dpr; ctx.fillRect(f.x * canvas.width + Math.sin(f.d) * 6 * dpr, f.y * canvas.height, r, r); } }
  }

  /* ======================= Главный цикл ======================= */
  let last = performance.now(), footstepClock = 0;
  function loop(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    const t = now / 1000;
    if (eventActive()) updateSnow(dt);
    if (playing) {
      step(dt / 2); step(dt / 2);
      if (player.onGround && player.vx) { player.walk += Math.abs(player.vx) * dt * 2.3; footstepClock += dt; if (footstepClock > 0.38) { sfx('step'); footstepClock = 0; } }
      else { footstepClock = 0; if (!player.vx) player.walk *= 0.8; }
      collectPickups();
      for (const f of floaters) f.t += dt; floaters = floaters.filter(f => f.t < 1);
      draw(t);
    } else {
      drawBg(t);
      if (screen === 'sMain') drawStage(t);
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  setInterval(() => { if (playing) save(); }, 15000);

  try { localStorage.removeItem(OLD_KEY); } catch (e) {}
  loadProfile(); refreshCoins(); refreshAccChip();
  showMenu();
  setTimeout(maybeNewYear, 1200);
  checkSession();   // если сервера нет или токен устарел — просто остаёмся без входа
