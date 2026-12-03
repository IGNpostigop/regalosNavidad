(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.APP_CONFIG || {};
  let client;
  let token = null;
  let gifts = [];
  let filter = 'all';
  let authMode = 'login';

  const show = (id, yes = true) => $(id).classList.toggle('hidden', !yes);
  const clearError = () => {
    $('errorNotice').textContent = '';
    show('errorNotice', false);
  };
  const error = (message) => {
    $('errorNotice').textContent = message;
    show('errorNotice');
  };
  const euros = (n) => Number(n || 0).toLocaleString('es-ES', {
    style: 'currency',
    currency: 'EUR'
  });
  const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
  const routeToken = () => new URLSearchParams(location.hash.slice(1)).get('share');
  const setTitle = (title, subtitle) => {
    $('pageTitle').textContent = title;
    $('pageSubtitle').textContent = subtitle;
  };
  const hideMainSections = () => {
    show('authPanel', false);
    show('myApp', false);
    show('sharedApp', false);
  };

  async function start() {
    if (
      !config.SUPABASE_URL ||
      config.SUPABASE_URL.startsWith('PEGA_') ||
      !config.SUPABASE_ANON_KEY ||
      config.SUPABASE_ANON_KEY.startsWith('PEGA_') ||
      !window.supabase
    ) {
      show('loading', false);
      show('setupNotice');
      return;
    }

    client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY);
    show('loading', false);

    if (routeToken()) {
      token = routeToken();
      await openShared();
    } else {
      await openHome();
    }

    client.auth.onAuthStateChange((_event, session) => {
      if (routeToken()) return;
      window.setTimeout(() => {
        if (session) openDashboard();
        else openAuth();
      }, 0);
    });
  }

  async function openHome() {
    const { data: { session } } = await client.auth.getSession();
    if (session) await openDashboard();
    else openAuth();
  }

  function openAuth() {
    clearError();
    hideMainSections();
    show('setupNotice', false);
    $('modeBadge').textContent = 'Acceso';
    show('modeBadge');
    setTitle('Tus regalos, en orden.', 'Crea una cuenta o inicia sesión para gestionar tus listas.');
    show('authPanel');
    setAuthMode(authMode);
  }

  function setAuthMode(mode) {
    authMode = mode;
    $('loginForm').classList.toggle('hidden', mode !== 'login');
    $('registerForm').classList.toggle('hidden', mode !== 'register');
    document.querySelectorAll('[data-auth-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.authMode === mode);
    });
    $('authNotice').textContent = '';
    show('authNotice', false);
  }

  async function openDashboard() {
    clearError();
    token = null;
    hideMainSections();
    show('setupNotice', false);
    $('modeBadge').textContent = 'Mi cuenta';
    show('modeBadge');
    setTitle('Mis listas de regalos', 'Añade una persona para empezar. Tus listas son privadas.');
    show('myApp');

    const { data: lists, error: listError } = await client.rpc('get_my_lists');
    if (listError) {
      error('No se pudieron cargar tus listas. Recarga la página e inténtalo de nuevo.');
      return;
    }

    const cards = await Promise.all((lists || []).map(async (list) => {
      const { data: rows, error: giftsError } = await client.rpc('get_my_gifts', {
        p_list_id: list.list_id
      });
      if (giftsError) {
        return '<article class="admin-person"><h3>' + escapeHtml(list.person_name) +
          '</h3><p>No se pudieron cargar los regalos.</p></article>';
      }

      const items = rows || [];
      const pending = items.filter((g) => !g.purchased)
        .reduce((sum, g) => sum + Number(g.price), 0);
      const bought = items.filter((g) => g.purchased)
        .reduce((sum, g) => sum + Number(g.price), 0);
      const url = location.origin + location.pathname + '#share=' + list.share_token;

      return '<article class="admin-person">' +
        '<h3>' + escapeHtml(list.person_name) + '</h3>' +
        '<p class="totals-line">Pendiente ' + euros(pending) +
        ' · Comprado ' + euros(bought) + ' · Total ' + euros(pending + bought) + '</p>' +
        '<input class="input share-url" readonly value="' + escapeHtml(url) + '">' +
        '<div class="admin-actions">' +
        '<button class="button primary" type="button" data-copy="' + escapeHtml(url) + '">Copiar enlace</button>' +
        '<a class="button" href="#share=' + encodeURIComponent(list.share_token) + '">Abrir lista</a>' +
        '<button class="button danger-button" type="button" data-delete-list="' + list.list_id + '">Eliminar</button>' +
        '</div></article>';
    }));

    $('myLists').innerHTML = cards.join('') ||
      '<div class="panel empty">Todavía no tienes personas. Añade la primera con el formulario.</div>';
  }

  async function openShared() {
    clearError();
    hideMainSections();
    show('setupNotice', false);

    if (!token || !/^[0-9a-f-]{36}$/i.test(token)) {
      error('El enlace no parece válido. Pide que te envíen el enlace correcto.');
      return;
    }

    const [
      { data: person, error: personError },
      { data: rows, error: rowsError }
    ] = await Promise.all([
      client.rpc('get_shared_person', { p_token: token }),
      client.rpc('get_shared_gifts', { p_token: token })
    ]);

    if (personError || rowsError || !person) {
      error('No se pudo abrir esta lista. Comprueba el enlace e inténtalo de nuevo.');
      return;
    }

    $('modeBadge').textContent = 'Lista compartida';
    show('modeBadge');
    setTitle('Regalos para ' + person, 'Lista compartida');
    $('listTitle').textContent = 'Regalos de ' + person;
    gifts = rows || [];
    filter = 'all';
    renderGifts();
    show('sharedApp');
  }

  function renderGifts() {
    const pending = gifts.filter((g) => !g.purchased)
      .reduce((sum, g) => sum + Number(g.price), 0);
    const bought = gifts.filter((g) => g.purchased)
      .reduce((sum, g) => sum + Number(g.price), 0);
    $('pendingTotal').textContent = euros(pending);
    $('boughtTotal').textContent = euros(bought);
    $('grandTotal').textContent = euros(pending + bought);

    const visible = gifts.filter((g) =>
      filter === 'all' || (filter === 'bought' ? g.purchased : !g.purchased)
    );
    $('giftList').innerHTML = visible.length
      ? visible.map((g) =>
        '<div class="row">' +
        '<input class="check" type="checkbox" data-toggle="' + g.id + '" ' +
        'aria-label="Marcar como ' + (g.purchased ? 'pendiente' : 'comprado') + '" ' +
        (g.purchased ? 'checked' : '') + '>' +
        '<span class="gift-name ' + (g.purchased ? 'done' : '') + '">' + escapeHtml(g.name) + '</span>' +
        '<span class="gift-price">' + euros(g.price) + '</span>' +
        '<span class="gift-payer">' +
        (g.paid_by ? 'Pagado por ' + escapeHtml(g.paid_by) : '') + '</span>' +
        '<button class="remove" type="button" data-remove="' + g.id + '" aria-label="Eliminar regalo">×</button>' +
        '</div>'
      ).join('')
      : '<div class="empty">No hay regalos en esta lista todavía.</div>';

    document.querySelectorAll('.filter').forEach((button) => {
      button.classList.toggle('active', button.dataset.filter === filter);
    });
  }

  $('loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const button = event.submitter;
    button.disabled = true;
    const { error: authError } = await client.auth.signInWithPassword({
      email: $('loginEmail').value.trim(),
      password: $('loginPassword').value
    });
    button.disabled = false;
    if (authError) {
      error('No se pudo iniciar sesión. Revisa el correo y la contraseña.');
      return;
    }
    await openDashboard();
  });

  $('registerForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const email = $('registerEmail').value.trim();
    const password = $('registerPassword').value;
    if (password.length < 6) {
      error('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    const button = event.submitter;
    button.disabled = true;
    const { data, error: authError } = await client.auth.signUp({ email, password });
    button.disabled = false;
    if (authError) {
      console.error('Error al registrar usuario:', authError);
      error('Error de registro: ' + authError.message);
      return;
    }
    if (data.session) {
      await openDashboard();
    } else {
      setAuthMode('login');
      $('authNotice').textContent =
        'Cuenta creada. Revisa tu correo y confirma la dirección antes de iniciar sesión.';
      show('authNotice');
      $('loginEmail').value = email;
    }
  });

  $('addPersonForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const name = $('personName').value.trim();
    if (!name) return;
    const button = event.submitter;
    button.disabled = true;
    const { error: createError } = await client.rpc('create_gift_list', {
      p_person_name: name
    });
    button.disabled = false;
    if (createError) {
      error('No se pudo añadir esa persona. Puede que ya tengas una lista con ese nombre.');
      return;
    }
    event.target.reset();
    await openDashboard();
    $('personName').focus();
  });

  $('myLists').addEventListener('click', async (event) => {
    const copyUrl = event.target.dataset.copy;
    if (copyUrl) {
      try {
        await navigator.clipboard.writeText(copyUrl);
        event.target.textContent = 'Enlace copiado';
        window.setTimeout(() => { event.target.textContent = 'Copiar enlace'; }, 1600);
      } catch {
        const input = event.target.closest('.admin-person').querySelector('.share-url');
        input.focus();
        input.select();
        document.execCommand('copy');
        event.target.textContent = 'Enlace copiado';
      }
      return;
    }

    const listId = event.target.dataset.deleteList;
    if (!listId) return;
    if (!window.confirm('¿Eliminar esta persona y todos sus regalos?')) return;
    const { data: removed, error: deleteError } = await client.rpc('delete_gift_list', {
      p_list_id: listId
    });
    if (deleteError || !removed) {
      error('No se pudo eliminar la lista.');
      return;
    }
    await openDashboard();
  });

  $('logout').addEventListener('click', async () => {
    await client.auth.signOut();
    token = null;
    openAuth();
  });

  $('giftList').addEventListener('change', async (event) => {
    const id = event.target.dataset.toggle;
    if (!id) return;
    event.target.disabled = true;
    const { error: updateError } = await client.rpc('set_shared_gift_status', {
      p_token: token,
      p_gift_id: id,
      p_purchased: event.target.checked
    });
    if (updateError) {
      error('No se pudo actualizar el regalo. Comprueba la conexión e inténtalo otra vez.');
      await openShared();
      return;
    }
    const item = gifts.find((gift) => gift.id === id);
    if (item) item.purchased = event.target.checked;
    renderGifts();
  });

  $('giftList').addEventListener('click', async (event) => {
    const id = event.target.closest('[data-remove]')?.dataset.remove;
    if (!id) return;
    const { error: deleteError } = await client.rpc('delete_shared_gift', {
      p_token: token,
      p_gift_id: id
    });
    if (deleteError) {
      error('No se pudo eliminar el regalo. Inténtalo otra vez.');
      return;
    }
    gifts = gifts.filter((gift) => gift.id !== id);
    renderGifts();
  });

  $('addForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = $('giftName').value.trim();
    const price = Number($('giftPrice').value);
    const paidBy = $('giftPaidBy').value.trim();
    if (!name || !Number.isFinite(price) || price < 0) return;

    const button = event.submitter;
    button.disabled = true;
    const { error: addError } = await client.rpc('add_shared_gift', {
      p_token: token,
      p_name: name,
      p_price: price,
      p_paid_by: paidBy
    });
    button.disabled = false;
    if (addError) {
      error('No se pudo guardar el regalo. Comprueba que Supabase está actualizado e inténtalo de nuevo.');
      return;
    }
    event.target.reset();
    await openShared();
    $('giftName').focus();
  });

  document.querySelectorAll('[data-auth-mode]').forEach((button) => {
    button.addEventListener('click', () => setAuthMode(button.dataset.authMode));
  });

  document.querySelector('.filters').addEventListener('click', (event) => {
    if (!event.target.dataset.filter) return;
    filter = event.target.dataset.filter;
    renderGifts();
  });

  window.addEventListener('hashchange', () => {
    if (!client) return;
    token = routeToken();
    if (token) openShared();
    else openHome();
  });

  start();
})();
