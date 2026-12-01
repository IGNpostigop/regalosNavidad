(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.APP_CONFIG || {};
  const names = ['Laura', 'Fali', 'Natalia', 'Mamá', 'Papá'];
  let client, token = null, gifts = [], filter = 'all';

  const show = (id, yes = true) => $(id).classList.toggle('hidden', !yes);
  const error = (message) => {
    $('errorNotice').textContent = message;
    show('errorNotice');
  };
  const clearError = () => {
    $('errorNotice').textContent = '';
    show('errorNotice', false);
  };
  const euros = (n) => Number(n || 0).toLocaleString('es-ES', {
    style: 'currency',
    currency: 'EUR'
  });
  const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
  const routeToken = () => {
    const p = new URLSearchParams(location.hash.slice(1));
    return p.get('share');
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

    client = window.supabase.createClient(
      config.SUPABASE_URL,
      config.SUPABASE_ANON_KEY
    );

    show('loading', false);
    token = routeToken();

    if (token) {
      await openShared();
    } else {
      await openAdmin();
    }

    client.auth.onAuthStateChange(() => {
      if (!routeToken()) openAdmin();
    });
  }

  async function openShared() {
    clearError();
    show('setupNotice', false);
    show('adminApp', false);
    show('adminLogin', false);
    show('sharedApp', false);

    if (!/^[0-9a-f-]{36}$/i.test(token)) {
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

    $('pageTitle').textContent = `Regalos para ${person}`;
    $('pageSubtitle').textContent = 'Lista compartida';
    $('listTitle').textContent = `Regalos de ${person}`;
    $('modeBadge').textContent = 'Lista compartida';
    show('modeBadge');

    gifts = rows || [];
    renderGifts();
    show('sharedApp');
  }

  function renderGifts() {
    const pending = gifts
      .filter(g => !g.purchased)
      .reduce((sum, g) => sum + Number(g.price), 0);

    const bought = gifts
      .filter(g => g.purchased)
      .reduce((sum, g) => sum + Number(g.price), 0);

    $('pendingTotal').textContent = euros(pending);
    $('boughtTotal').textContent = euros(bought);
    $('grandTotal').textContent = euros(pending + bought);

    const visible = gifts.filter(g =>
      filter === 'all' ||
      (filter === 'bought' ? g.purchased : !g.purchased)
    );

    $('giftList').innerHTML = visible.length
      ? visible.map(g => `
          <div class="row">
            <input
              class="check"
              type="checkbox"
              data-toggle="${g.id}"
              aria-label="Marcar como ${g.purchased ? 'pendiente' : 'comprado'}"
              ${g.purchased ? 'checked' : ''}
            >
            <span class="gift-name ${g.purchased ? 'done' : ''}">
              ${escapeHtml(g.name)}
            </span>
            <span class="gift-price">${euros(g.price)}</span>
            <span class="gift-payer">
              ${g.paid_by ? `Pagado por ${escapeHtml(g.paid_by)}` : ''}
            </span>
            <button
              class="remove"
              type="button"
              data-remove="${g.id}"
              aria-label="Eliminar regalo"
            >×</button>
          </div>
        `).join('')
      : '<div class="empty">No hay regalos en esta lista todavía.</div>';

    document.querySelectorAll('.filter').forEach(button => {
      button.classList.toggle('active', button.dataset.filter === filter);
    });
  }

  $('giftList').addEventListener('change', async (e) => {
    const id = e.target.dataset.toggle;
    if (!id) return;

    e.target.disabled = true;

    const { error: err } = await client.rpc('set_shared_gift_status', {
      p_token: token,
      p_gift_id: id,
      p_purchased: e.target.checked
    });

    if (err) {
      error('No se pudo actualizar el regalo. Comprueba la conexión e inténtalo otra vez.');
      await openShared();
      return;
    }

    const item = gifts.find(g => g.id === id);
    if (item) item.purchased = e.target.checked;

    renderGifts();
  });

  $('giftList').addEventListener('click', async (e) => {
    const id = e.target.closest('[data-remove]')?.dataset.remove;
    if (!id) return;

    const { error: err } = await client.rpc('delete_shared_gift', {
      p_token: token,
      p_gift_id: id
    });

    if (err) {
      error('No se pudo eliminar el regalo. Inténtalo otra vez.');
      return;
    }

    gifts = gifts.filter(g => g.id !== id);
    renderGifts();
  });

  $('addForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const name = $('giftName').value.trim();
    const price = Number($('giftPrice').value);
    const paidBy = $('giftPaidBy').value.trim();

    if (!name || !Number.isFinite(price) || price < 0) return;

    const button = e.submitter;
    button.disabled = true;

    const { error: err } = await client.rpc('add_shared_gift', {
      p_token: token,
      p_name: name,
      p_price: price,
      p_paid_by: paidBy
    });

    button.disabled = false;

    if (err) {
      error('No se pudo guardar el regalo. Comprueba la conexión e inténtalo de nuevo.');
      return;
    }

    e.target.reset();
    await openShared();
    $('giftName').focus();
  });

  document.querySelector('.filters').addEventListener('click', (e) => {
    if (e.target.dataset.filter) {
      filter = e.target.dataset.filter;
      renderGifts();
    }
  });

  async function openAdmin() {
    clearError();
    token = null;
    show('setupNotice', false);
    show('sharedApp', false);
    $('modeBadge').textContent = 'Administración';
    show('modeBadge');

    $('pageTitle').textContent = 'Tus regalos, en orden.';
    $('pageSubtitle').textContent = 'Acceso privado para administrar todas las listas.';

    const { data: { session } } = await client.auth.getSession();

    if (!session) {
      show('adminApp', false);
      show('adminLogin');
      return;
    }

    show('adminLogin', false);
    show('adminApp');

    const { data: lists, error: err } = await client.rpc('get_admin_lists');

    if (err) {
      error('Esta cuenta no tiene acceso de administración o no se pudo cargar la información.');
      return;
    }

    const cards = await Promise.all((lists || []).map(async (list) => {
      const { data: rows } = await client.rpc('get_admin_gifts', {
        p_list_id: list.list_id
      });

      const items = rows || [];

      const pending = items
        .filter(g => !g.purchased)
        .reduce((sum, g) => sum + Number(g.price), 0);

      const bought = items
        .filter(g => g.purchased)
        .reduce((sum, g) => sum + Number(g.price), 0);

      const url = `${location.origin}${location.pathname}#share=${list.share_token}`;

      return `
        <article class="admin-person">
          <h3>${escapeHtml(list.person_name)}</h3>
          <p class="totals-line">
            Pendiente ${euros(pending)} ·
            Comprado ${euros(bought)} ·
            Total ${euros(pending + bought)}
          </p>
          <input
            class="input share-url"
            readonly
            value="${escapeHtml(url)}"
          >
          <div class="admin-actions">
            <button
              class="button primary"
              data-copy="${escapeHtml(url)}"
            >Copiar enlace</button>
            <a class="button" href="#share=${list.share_token}">Abrir lista</a>
          </div>
        </article>
      `;
    }));

    $('adminLists').innerHTML = cards.join('') ||
      '<div class="panel">No hay listas creadas.</div>';
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();

    const button = e.submitter;
    button.disabled = true;

    const { error: err } = await client.auth.signInWithPassword({
      email: $('email').value,
      password: $('password').value
    });

    button.disabled = false;

    if (err) {
      error('No se pudo iniciar sesión. Revisa el correo y la contraseña.');
      return;
    }

    await openAdmin();
  });

  $('logout').addEventListener('click', async () => {
    await client.auth.signOut();
    await openAdmin();
  });

  $('adminLists').addEventListener('click', async (e) => {
    const url = e.target.dataset.copy;
    if (!url) return;

    try {
      await navigator.clipboard.writeText(url);
      e.target.textContent = 'Enlace copiado';
      setTimeout(() => {
        e.target.textContent = 'Copiar enlace';
      }, 1600);
    } catch {
      const input = e.target.closest('.admin-person').querySelector('.share-url');
      input.select();
      document.execCommand('copy');
      e.target.textContent = 'Enlace copiado';
    }
  });

  window.addEventListener('hashchange', () => {
    if (client) {
      filter = 'all';
      token = routeToken();

      if (token) {
        openShared();
      } else {
        openAdmin();
      }
    }
  });

  start();
})();
