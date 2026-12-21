// Each existing course CTA is bound to its own stage, including the map and help
// variants. Never infer a destination from progress, a hash or a URL parameter.
const schoolCourses = new Map([
  ['L19', 'primeira-lideranca'],
  ['L03', 'lideranca-situacional'],
  ['L20', 'feedback-construtivo'],
  ['L21', 'pdi-na-pratica'],
]);
const courseAliases = new Map([
  ['L02', 'L19'], ['L01', 'L03'], ['L10', 'L03'], ['L15', 'L20'], ['L22', 'L21'],
]);

export function schoolCourseDestination(screenId, links) {
  const id = courseAliases.get(screenId) ?? screenId;
  const slug = schoolCourses.get(id);
  if (!slug || !links || typeof links !== 'object') return null;
  const expected = `https://escoladepessoas.com.br/curso/${slug}/`;
  // Match the exact approved URL before constructing anything navigable.
  return Object.hasOwn(links, id) && links[id] === expected ? expected : null;
}

// The API supplies the screens and approved destinations after authorization.
// Opening a course does not record progress or complete a stage.
export function mountPreview({ markup, styles, courseLinks }, logout) {
  const template = document.createElement('template');
  template.innerHTML = markup; // Reviewed, versioned, same-origin API template; never user/editor content.
  const root = document.createElement('div');
  const sheet = document.createElement('style');
  sheet.textContent = styles;
  root.append(template.content);
  const $ = (selector, context = root) => context.querySelector(selector);
  const all = (selector, context = root) => [...context.querySelectorAll(selector)];
  const views = new Map(all('.screen').map(node => [node.id, node]));
  for (const button of all('button[data-action="school"]')) {
    const href = schoolCourseDestination(button.closest('.screen')?.id, courseLinks);
    if (!href) {
      button.disabled = true;
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = 'Link do curso indisponível. Informe o DHO.';
      button.parentElement.after(note);
      continue;
    }
    const link = document.createElement('a');
    link.className = button.className;
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-description', 'Abre em uma nova aba.');
    link.append(...button.childNodes);
    button.replaceWith(link);
  }
  const maps = ['L02', 'L01', 'L15', 'L22', 'L14'];
  const lessons = ['L19', 'L03', 'L20', 'L21'];
  const getLabel = id => views.get(id).getAttribute('aria-label');
  const main = $('#main');
  const modal = $('#dialog');
  const compact = matchMedia('(max-width:1100px)');
  const reduce = matchMedia('(prefers-reduced-motion:reduce)');
  const scope = new AbortController();
  const on = (target, event, listener) => target.addEventListener(event, listener, { signal: scope.signal });
  const dropZones = all('.dropzone');
  const files = all('[data-filename]').reduce((examples, node) => {
    examples[node.closest('.screen').id] = node.textContent;
    return examples;
  }, {});
  const initialReceipt = ['strong', 'span'].map(tag => $(`#L08 .result-note ${tag}`).textContent);
  let screen, resend = false, delivery, stage = 0, menuOpen = false, preserveStage = false;
  let confirmed = false;

  function setMenu(open, restoreFocus = false) {
    menuOpen = open && compact.matches;
    document.body.classList.toggle('menu-open', menuOpen);
    $('.scrim').hidden = !menuOpen;
    $('.workspace').inert = menuOpen;
    $('.open-menu').setAttribute('aria-expanded', String(menuOpen));
    if (menuOpen) $('.close-menu').focus();
    else if (restoreFocus) $('.open-menu').focus();
  }

  function showDialog(title, message, actions = []) {
    $('#dialog-title').textContent = title;
    const body = $('#dialog-body');
    if (typeof message === 'string') {
      const p = document.createElement('p');
      p.textContent = message;
      body.replaceChildren(p);
    } else body.replaceChildren(message);
    $('#options').replaceChildren(...actions.map(([label, handle]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button primary';
      button.textContent = label;
      on(button, 'click', () => { modal.close(); handle(); });
      return button;
    }));
    if (!modal.open) modal.showModal();
  }

  function openIndex() {
    const label = document.createElement('label');
    label.className = 'preview-index';
    label.textContent = 'Escolher estado';
    const select = document.createElement('select');
    for (const [id] of views) select.append(new Option(`${id} · ${getLabel(id)}`, id));
    select.value = screen.id;
    label.append(select);
    showDialog('Prévia com dados fictícios', label, [
      ['Abrir estado', () => go(select.value)],
      ['Reiniciar exemplo', () => { resend = false; delivery = null; go('L02'); }],
    ]);
  }

  function go(id, keepStage = false) {
    if (!views.has(id)) return;
    preserveStage = keepStage;
    if (location.hash === `#${id}`) render();
    else location.hash = id;
  }

  function home() {
    go(maps[stage]);
  }

  function celebrate() {
    if (reduce.matches) return;
    const badge = $('.badge', screen);
    if (!badge) return;
    const colors = ['#e84f1c', '#595795', '#f3985d', '#9089c8'];
    for (let i = 0; i < 12; i++) {
      const spark = document.createElement('i');
      const side = i % 2 ? -1 : 1;
      spark.className = 'spark';
      Object.assign(spark.style, { left: '50%', top: '45%', width: '6px', height: '9px', background: colors[i % 4] });
      badge.append(spark);
      const anim = spark.animate([
        { transform: 'translate(0,0)', opacity: 0 },
        { transform: `translate(${side * (38 + i * 7)}px,${-40 - (i % 4) * 14}px)`, opacity: 1 },
        { transform: `translate(${side * (56 + i * 10)}px,35px) rotate(${side * 250}deg)`, opacity: 0 },
      ], { duration: 800, delay: 100 + (i % 4) * 30 });
      anim.onfinish = anim.oncancel = () => spark.remove();
    }
  }

  function render() {
    const previous = screen;
    screen = views.get(location.hash.slice(1)) ?? views.get('L02');
    if (modal.open) modal.close();
    setMenu(false);
    if (!preserveStage && screen.id !== 'L18') stage = Number(screen.dataset.step);
    preserveStage = false;
    if (screen.id === 'L04') resend = false;
    if (screen.id === 'L07') resend = true;
    if (screen.id === 'DHO07') confirmed = false;
    if (screen.id === 'L08') {
      $('.result-note strong', screen).textContent = delivery?.resend ? 'Recebido em 11 dez, às 15h42' : initialReceipt[0];
      $('.result-note span', screen).textContent = delivery?.resend ? `${files.L07} · 428 KB` : initialReceipt[1];
    }
    const dho = screen.id.startsWith('DHO');
    document.body.dataset.role = dho ? 'dho' : 'lider';
    for (const item of views.values()) item.hidden = screen !== item;
    document.title = `${getLabel(screen.id)} · Conecta`;
    if (!previous?.matches('.screen-upload') || !screen.matches('.screen-upload')) window.scrollTo(0, 0);
    if (previous) main.focus({ preventScroll: true });
    if (['L14', 'DHO08', 'DHO10'].includes(screen.id)) celebrate();
  }

  function simulateCertificate(index) {
    if (index < stage) {
      return showDialog('Certificado aprovado', 'Esta etapa já está concluída no exemplo.', [['Voltar ao mapa', home]]);
    }
    if (index === 1) return go('L04');
    showDialog('Documento de exemplo', getLabel(lessons[index]), [
      ['Simular envio', () => {
        showDialog('Em análise', 'O envio fictício não libera a próxima etapa.', [
          ['Demonstrar revisão', () => showDialog('Conferir certificado fictício', getLabel(lessons[index]), [
            ['Confirmar aprovação de exemplo', () => go(index === 3 ? 'DHO10' : maps[index + 1])],
            ['Cancelar', home],
          ])],
          ['Voltar ao mapa', home],
        ]);
      }],
    ]);
  }

  function chooseFixture() {
    showDialog('Documento de exemplo', 'Use apenas os exemplos. Nenhum arquivo será selecionado ou enviado.', [
      ['Anexar PDF fictício', () => go(resend ? 'L07' : 'L05')],
      ['Testar formato inválido', () => go('L06')],
    ]);
  }

  function dispatch(button) {
    const index = Number(button.dataset.index);
    if (button.dataset.action !== 'menu' && menuOpen) setMenu(false, true);
    switch (button.dataset.action) {
      case 'account': return openIndex();
      case 'logout': return void logout();
      case 'menu': return setMenu(!menuOpen, menuOpen);
      case 'collapse': {
        const collapsed = document.body.classList.toggle('collapsed');
        button.setAttribute('aria-expanded', String(!collapsed));
        button.setAttribute('aria-label', collapsed ? 'Expandir menu' : 'Recolher menu');
        return;
      }
      case 'home': return home();
      case 'history':
        if (stage === 4 || stage === 1) return go(stage === 4 ? 'L17' : 'L16');
        return showDialog('Meu histórico', stage ? lessons.slice(0, stage).map(getLabel).join(' · ') : 'Nenhum certificado aprovado.');
      case 'locked':
        if (index === 2 && stage === 1) return go('L11');
        return showDialog(getLabel(lessons[index]), 'Esta etapa fica bloqueada até a aprovação da etapa atual.', [
          ['Ver etapa atual', () => go(lessons[stage])],
        ]);
      case 'revisit': return showDialog(getLabel(lessons[index]), 'Etapa aprovada no exemplo.', [
        ['Ver o curso', () => go(lessons[index], true)], ['Voltar ao mapa', home],
      ]);
      case 'submit-file': return simulateCertificate(lessons.includes(screen.id) ? lessons.indexOf(screen.id) : Math.min(3, stage));
      case 'no-certificate':
        if (stage === 1) return go('L10');
        return showDialog('Sem certificado?', 'Este cenário fictício está disponível no índice de estados.', [['Ver cenário', () => go('L10')]]);
      case 'pick': return chooseFixture();
      case 'send':
        delivery = { resend: screen.id === 'L07' };
        go('L08'); return;
      case 'cancel': return go(screen.id.startsWith('DHO') ? 'DHO05' : 'L01');
      case 'review':
        if (button.dataset.person === '0') return go('DHO05');
        return showDialog('Certificado fictício', 'A demonstração detalhada está disponível no caso de exemplo.', [
          ['Abrir caso de exemplo', () => go('DHO05')],
        ]);
      case 'sort': {
        const tbody = $('tbody', screen);
        tbody.append(...all('tr', tbody).reverse());
        const reversed = button.classList.toggle('reversed');
        $('span', button).textContent = (screen.id === 'DHO01') !== reversed ? 'Mais antigos primeiro' : 'Mais recentes primeiro';
        return;
      }
      case 'expand': return showDialog('Documento fictício', $('.certificate', screen).cloneNode(true));
      case 'pdf': return showDialog(button.dataset.course, 'Exemplo sem arquivo real ou download.');
      default: return;
    }
  }

  on(window, 'hashchange', render);
  on(compact, 'change', () => setMenu(false));
  on($('.scrim'), 'click', () => setMenu(false, true));
  on($('#adjust-form'), 'submit', event => { event.preventDefault(); go('DHO09'); });
  for (const zone of dropZones) {
    // Do not let dropped files navigate the document or read their metadata.
    on(zone, 'drop', event => { event.preventDefault(); chooseFixture(); });
  }
  for (const event of ['drop', 'dragover']) on(document, event, input => input.preventDefault());
  on(root, 'click', event => {
    const action = event.target.closest('button[data-action]');
    if (action) return dispatch(action);
    const anchor = event.target.closest('a');
    if (!anchor || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (anchor.matches('.skip')) { event.preventDefault(); main.focus(); }
    if (anchor.matches('[data-home]')) { event.preventDefault(); home(); }
    if (anchor.matches('[data-confirm]')) {
      event.preventDefault();
      if (confirmed) return;
      confirmed = true;
      delivery = null;
      go('DHO08');
    }
  });
  on(root, 'keydown', event => {
    if (modal.open) return;
    if (menuOpen) {
      if (event.key === 'Escape') { event.preventDefault(); setMenu(false, true); }
      const items = all('button,a', $('#sidebar')).filter(node => node.getClientRects().length);
      if (event.key === 'Tab' && event.shiftKey && event.target === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
      else if (event.key === 'Tab' && !event.shiftKey && event.target === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
      return;
    }
    if (!event.target.matches('.lesson')) return;
    const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (delta) {
      event.preventDefault();
      const items = all('.lesson', screen);
      items[Math.max(0, Math.min(items.length - 1, items.indexOf(event.target) + delta))]?.focus();
    } else if (event.key === ' ' && event.target.matches('a')) { event.preventDefault(); event.target.click(); }
  });

  document.head.append(sheet);
  document.body.append(root);
  render();
  return {
    show() { root.hidden = false; },
    hide() { if (modal.open) modal.close(); setMenu(false); root.hidden = true; },
    dispose() {
      scope.abort();
      root.remove();
      sheet.remove();
      document.body.classList.remove('collapsed', 'menu-open');
      delete document.body.dataset.role;
    },
  };
}
