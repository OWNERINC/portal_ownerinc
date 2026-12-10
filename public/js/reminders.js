import { can, fetchAPI, fetchAPIPage } from './auth.js';
import { clear, closeDialog, element, openDialog, setDialogCloseGuard } from './ui.js';

const requests = { fetchAPI, fetchAPIPage };
export function mount(pageScope) {
const user = pageScope.user;
const { fetchAPI, fetchAPIPage } = pageScope.bindAPI(requests);
const showToast = pageScope.toast;
const location = pageScope.location;
pageScope.cleanup(() => { ++remindersRequest; ++deliveriesRequest; ++cronRequest; ++reminderDetailRequest; });
const canManage = can(user, 'manageReminders');
if (canManage) {
  document.getElementById('btn-new-reminder').style.display = '';
  document.getElementById('th-actions').hidden = false;
  document.getElementById('delivery-manager').hidden = false;
}

const tbody = document.getElementById('reminders-tbody');
const remindersPagination = document.getElementById('reminders-pagination');
const tableWrapper = document.getElementById('reminders-table-wrapper');
const tableStateNode = document.getElementById('reminders-table-state');
const reminderDetail = document.getElementById('reminder-detail');
const reminderDetailTitle = document.getElementById('reminder-detail-title');
const reminderDetailMeta = document.getElementById('reminder-detail-meta');
const reminderDetailContent = document.getElementById('reminder-detail-content');
const modal = document.getElementById('modal-reminder');
setDialogCloseGuard(modal, () => !pageScope.busy);
const form = document.getElementById('reminder-form');
let reminders = [];
let editingId = null;
let page = 0;
let totalReminders = 0;
let remindersRequest = 0;
const PAGE_SIZE = 50;
const DELIVERY_PAGE_SIZE = 20;
const TIME_ZONE = 'America/Sao_Paulo';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const REMINDER_HASH_PATTERN = /^#reminder-([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;
let deliveriesRequest = 0;
let cronRequest = 0;
let reminderDetailRequest = 0;

function reminderContentHref(reminder) {
  const id = typeof reminder?.id === 'string' && UUID_PATTERN.test(reminder.id)
    ? reminder.id.toLowerCase() : null;
  if (!id) return null;
  const expected = `/reminders.html#reminder-${id}`;
  return reminder.content_url === expected ? reminder.content_url : expected;
}

function reminderIdFromHash(hash = location.hash) {
  const match = REMINDER_HASH_PATTERN.exec(hash);
  return match ? match[1].toLowerCase() : null;
}

function formatCivilDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return '—';
  const date = new Date(`${value}T12:00:00.000Z`);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);
}

function formatTimestamp(value) {
  if (value === null || value === undefined) return '—';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short',
  }).format(date);
}

function tableState(message, retry) {
  if (remindersPagination) clear(remindersPagination);
  if (tableStateNode) {
    tableStateNode.hidden = false;
    tableStateNode.setAttribute('role', retry ? 'alert' : 'status');
    clear(tableStateNode).append(document.createTextNode(message));
    if (retry) tableStateNode.append(document.createElement('br'), element('button', { className: 'btn btn-ghost', type: 'button', text: 'Tentar novamente', on: { click: retry } }));
  }
  if (tableWrapper) tableWrapper.hidden = true;
  const cell = element('td', { colspan: canManage ? '6' : '5', className: 'empty-state', text: message });
  if (retry) {
    cell.append(document.createElement('br'), element('button', { className: 'btn btn-ghost', type: 'button', text: 'Tentar novamente', on: { click: retry } }));
  }
  clear(tbody).append(element('tr', {}, cell));
}

function targetLabel(target) {
  if (target === 'all') return 'Todos';
  if (target === 'pj') return 'Apenas PJ';
  if (target === 'clt') return 'Apenas CLT';
  return Array.isArray(target) ? target.length === 1 ? '1 pessoa' : `${target.length} pessoas` : 'Pessoas selecionadas';
}

function channelLabel(channel) {
  return ({ email: 'E-mail', whatsapp: 'WhatsApp' })[channel] || channel || '—';
}

function addCell(row, key, label, text, className) {
  const cell = element('td', { role: 'cell', className: `col-${key}` });
  cell.append(element('span', { className: 'compact-label', 'aria-hidden': 'true', text: label }),
    typeof text === 'string' ? element('span', { className, text }) : text);
  row.append(cell);
}

function focusRow(id, index = 0) {
  if (!pageScope.active) return;
  const locate = key => key && document.getElementById(`reminder-${key}`)?.querySelector('a, button');
  const fallback = reminders[Math.min(index, reminders.length - 1)]?.id;
  const target = tableWrapper.hidden ? tableStateNode : (locate(id) || locate(fallback) || tableWrapper);
  target?.focus();
}

function clearDetail() {
  pageScope.history.replaceState(window.history.state, '', location.pathname + location.search);
  loadReminderDetail();
}

function openTitle(event, id, href) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  if (id !== reminderIdFromHash()) pageScope.history.pushState(window.history.state, '', href);
  loadReminderDetail();
}

function renderTable() {
  if (!reminders.length) return tableState(canManage ? 'Nenhuma notificação cadastrada.' : 'Nenhuma notificação disponível para você.');
  if (tableStateNode) { tableStateNode.hidden = true; clear(tableStateNode); }
  if (tableWrapper) tableWrapper.hidden = false;
  clear(tbody);
  reminders.forEach(reminder => {
    const row = element('tr', { role: 'row' });
    const contentHref = reminder.active || reminder.once_state === 'cancelled' ? reminderContentHref(reminder) : null;
    const titleContent = element('strong', { text: reminder.title });
    const title = element('td', { role: 'cell', className: 'col-title break-text' }, [contentHref
      ? element('a', { href: contentHref, id: `title-${reminder.id}`, 'aria-label': `Abrir conteúdo: ${reminder.title}`,
        on: { click: e => openTitle(e, reminder.id, contentHref) } }, titleContent)
      : titleContent]);
    if (UUID_PATTERN.test(reminder.id)) row.id = `reminder-${reminder.id.toLowerCase()}`;
    const content = element('div', { className: 'table-detail reminder-content' });
    if (reminder.description) content.append(element('p', { text: reminder.description }));
    if (content.childNodes.length) title.append(content);
    row.append(title);
    addCell(row, 'when', 'Agendamento', reminder.scheduled_at ? `${formatTimestamp(reminder.scheduled_at)} (SP)` : `Dia ${reminder.trigger_day} de cada mês`);
    addCell(row, 'who', 'Destinatários', reminder.personal ? 'Para você' : targetLabel(reminder.target_users));
    addCell(row, 'channel', 'Canal', channelLabel(reminder.channel));
    const state = { pending: 'Na fila', processing: 'Em processamento', completed: 'Processado', cancelled: 'Cancelado' };
    addCell(row, 'state', 'Situação do aviso', state[reminder.once_state] || (reminder.active ? 'Ativo' : 'Inativo'), `badge ${!reminder.once_state && reminder.active ? 'badge-green' : 'badge-gray'}`);
    const actions = element('div', { className: 'reminder-action-group' });
    if (canManage && reminder.once_state === 'pending') actions.append(element('button', {
      type: 'button', className: 'btn btn-ghost btn-sm', text: 'Cancelar envio',
      'aria-label': `Cancelar envio: ${reminder.title}`,
      on: { click: e => changeRow(reminder, 'cancel', e.currentTarget) },
    }));
    if (canManage && !reminder.scheduled_at) actions.append(
      element('button', { className: 'btn btn-ghost btn-sm', type: 'button', text: 'Editar', 'aria-label': `Editar notificação: ${reminder.title}`, on: { click: () => editReminder(reminder) } }),
      element('button', { className: 'btn btn-danger-ghost btn-sm', type: 'button', text: 'Excluir', 'aria-label': `Excluir notificação: ${reminder.title}`, on: { click: e => changeRow(reminder, 'delete', e.currentTarget) } }),
    );
    if (canManage) row.append(element('td', { role: 'cell', className: 'col-actions' }, actions));
    tbody.append(row);
  });
  if (!remindersPagination) return;
  const pagination = clear(remindersPagination);
  const pageCount = Math.max(1, Math.ceil(totalReminders / PAGE_SIZE));
  if (pageCount > 1) {
    pagination.append(
      element('button', { className: 'btn btn-ghost', type: 'button', text: 'Anterior', ...(page === 0 ? { disabled: '' } : {}), on: { click: () => { page -= 1; loadReminders(); } } }),
      element('span', { text: `Página ${page + 1} de ${pageCount}` }),
      element('button', { className: 'btn btn-ghost', type: 'button', text: 'Próxima', ...(page >= pageCount - 1 ? { disabled: '' } : {}), on: { click: () => { page += 1; loadReminders(); } } }),
    );
  }
}

function focusReminderDetail() {
  reminderDetail?.focus({ preventScroll: false });
}

function renderReminderDetailState(message, retry) {
  if (!reminderDetail) return;
  reminderDetail.hidden = false;
  reminderDetailTitle.textContent = 'Detalhe da notificação';
  reminderDetailMeta.textContent = '';
  clear(reminderDetailContent).append(element('p', { text: message }));
  if (retry) reminderDetailContent.append(element('button', {
    className: 'btn btn-ghost', type: 'button', text: 'Tentar novamente', on: { click: retry },
  }));
  focusReminderDetail();
}

function renderReminderDetail(reminder) {
  if (!reminderDetail) return;
  reminderDetail.hidden = false;
  reminderDetailTitle.textContent = reminder.title || 'Notificação';
  reminderDetailMeta.textContent = reminder.scheduled_at
    ? `Envio único · ${formatTimestamp(reminder.scheduled_at)} (São Paulo)`
    : `Dia ${reminder.trigger_day || '-'} · ${targetLabel(reminder.target_users)}`;
  clear(reminderDetailContent);
  if (reminder.description) reminderDetailContent.append(element('p', { text: reminder.description }));
  if (!reminderDetailContent.childNodes.length) {
    reminderDetailContent.append(element('p', { text: 'Esta notificação não possui conteúdo publicado.' }));
  }
  focusReminderDetail();
}

async function loadReminderDetail() {
  if (!reminderDetail) return;
  const id = reminderIdFromHash();
  const requestToken = ++reminderDetailRequest;
  if (!id) {
    reminderDetail.hidden = true;
    reminderDetailTitle.textContent = 'Detalhe da notificação';
    reminderDetailMeta.textContent = '';
    clear(reminderDetailContent);
    return;
  }
  reminderDetail.hidden = false;
  reminderDetailTitle.textContent = 'Carregando notificação…';
  reminderDetailMeta.textContent = '';
  clear(reminderDetailContent).append(element('p', { className: 'loading-state', text: 'Carregando conteúdo…' }));
  try {
    const detail = await fetchAPI(`/api/reminders/${encodeURIComponent(id)}`);
    if (requestToken !== reminderDetailRequest || reminderIdFromHash() !== id) return;
    renderReminderDetail(detail);
  } catch (error) {
    if (requestToken !== reminderDetailRequest || reminderIdFromHash() !== id) return;
    renderReminderDetailState(
      error.status === 404
        ? 'Esta notificação não está disponível para sua conta.'
        : 'Não foi possível carregar esta notificação.',
      () => loadReminderDetail(),
    );
  }
}

async function loadReminders(reset = false) {
  if (reset) page = 0;
  const requestToken = ++remindersRequest;
  const requestPage = page;
  const requestPath = `${canManage ? '/api/reminders?all=true' : '/api/reminders'}${canManage ? '&' : '?'}limit=${PAGE_SIZE}&offset=${requestPage * PAGE_SIZE}`;
  tableState('Carregando notificações…');
  try {
    const result = await fetchAPIPage(requestPath);
    if (requestToken !== remindersRequest) return;
    const loaded = result.data || [];
    const loadedTotal = result.total ?? loaded.length;
    if (!loaded.length && requestPage > 0) {
      const lastPage = Math.max(0, Math.ceil(loadedTotal / PAGE_SIZE) - 1);
      const fallbackPage = Math.min(requestPage - 1, lastPage);
      if (fallbackPage !== requestPage) {
        page = fallbackPage;
        return loadReminders();
      }
    }
    if (requestToken !== remindersRequest) return;
    page = requestPage;
    reminders = loaded;
    totalReminders = loadedTotal;
    renderTable();
  } catch {
    if (requestToken === remindersRequest) tableState('Não foi possível carregar as notificações.', () => loadReminders());
  }
}

async function loadDeliveryManager(filters = readDeliveryFilters(), requestPage = 0) {
  if (!canManage || !pageScope.active) return;
  const requestToken = ++deliveriesRequest;
  const currentRequest = () => pageScope.active && requestToken === deliveriesRequest;
  const deliveriesBody = document.getElementById('deliveries-tbody');
  const deliveryPagination = document.getElementById('deliveries-pagination');
  const state = (message, retry) => {
    if (deliveryPagination) clear(deliveryPagination);
    const cell = element('td', { colspan: '7', className: 'empty-state', role: retry ? 'alert' : 'status', text: message });
    if (retry) cell.append(element('button', { className: 'btn btn-ghost', type: 'button', text: 'Tentar novamente', on: { click: retry } }));
    clear(deliveriesBody).append(element('tr', {}, cell));
  };
  // Invalidate the old query and its controls even when the new filters are invalid.
  if (!validateDeliveryFilters(filters)) {
    state('Revise os filtros indicados para consultar o histórico.');
    return;
  }
  state('Carregando histórico…');
  try {
    const params = new URLSearchParams({ limit: String(DELIVERY_PAGE_SIZE), offset: String(requestPage * DELIVERY_PAGE_SIZE) });
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    const { data: deliveries, total } = await fetchAPIPage(`/api/reminders/deliveries?${params}`);
    if (!currentRequest()) return;
    const loaded = deliveries || [];
    const loadedTotal = total ?? loaded.length;
    if (!loaded.length && requestPage > 0) {
      const lastPage = Math.max(0, Math.ceil(loadedTotal / DELIVERY_PAGE_SIZE) - 1);
      const fallbackPage = Math.min(requestPage - 1, lastPage);
      if (fallbackPage !== requestPage) {
        return loadDeliveryManager(filters, fallbackPage);
      }
    }
    clear(deliveriesBody);
    if (!loaded.length) {
      const filtered = Object.values(filters).some(Boolean);
      deliveriesBody.append(element('tr', {}, element('td', { colspan: '7', className: 'empty-state',
        text: filtered ? 'Nenhuma entrega para estes filtros. Altere os critérios ou use Limpar.' : 'Nenhuma entrega registrada.' })));
    } else {
      loaded.forEach(delivery => {
        const contentHref = reminderContentHref({ id: delivery.reminder_id, content_url: delivery.content_url });
        const reminderLabel = delivery.reminder_title || delivery.reminder_id || 'Notificação removida';
        const recipient = [delivery.recipient_name, delivery.recipient_email].filter(Boolean).join(' · ')
          || delivery.user_uid || 'Usuário removido';
        const row = element('tr', { role: 'row' });
        addCell(row, 'date', 'Data', formatCivilDate(delivery.scheduled_date));
        addCell(row, 'notice', 'Notificação', contentHref
          ? element('a', { href: contentHref, text: reminderLabel, on: { click: e => openTitle(e, delivery.reminder_id, contentHref) } }) : reminderLabel);
        addCell(row, 'recipient', 'Destinatário', recipient);
        addCell(row, 'channel', 'Canal', channelLabel(delivery.channel));
        const deliveryStatus = { sent: 'Enviado', failed: 'Falhou', skipped: 'Ignorado', pending: 'Pendente', sending: 'Enviando' };
        addCell(row, 'result', 'Resultado', deliveryStatus[delivery.status] || delivery.status || '—',
          `badge ${delivery.status === 'sent' ? 'badge-green' : delivery.status === 'failed' ? 'badge-red' : 'badge-gray'}`);
        addCell(row, 'reason', 'Motivo', delivery.reason || delivery.last_error || '—');
        addCell(row, 'attempts', 'Tentativas', String(delivery.attempt_count || 0));
        deliveriesBody.append(row);
      });
    }
    const pageCount = Math.max(1, Math.ceil(loadedTotal / DELIVERY_PAGE_SIZE));
    const changePage = nextPage => {
      if (!currentRequest() || nextPage < 0 || nextPage >= pageCount) return;
      loadDeliveryManager(filters, nextPage);
    };
    if (deliveryPagination && pageCount > 1) {
      deliveryPagination.append(
        element('button', { className: 'btn btn-ghost', type: 'button', text: 'Anterior', disabled: requestPage === 0, on: { click: () => changePage(requestPage - 1) } }),
        element('span', { text: `Página ${requestPage + 1} de ${pageCount}` }),
        element('button', { className: 'btn btn-ghost', type: 'button', text: 'Próxima', disabled: requestPage >= pageCount - 1, on: { click: () => changePage(requestPage + 1) } }),
      );
    }
  } catch {
    if (!currentRequest()) return;
    state('Não foi possível carregar o histórico. ', () => {
      if (currentRequest()) loadDeliveryManager(filters, requestPage);
    });
  }
}

function readDeliveryFilters() {
  const dateValue = id => {
    const input = document.getElementById(id);
    return input.validity?.badInput ? 'invalid' : input.value;
  };
  return {
    status: document.getElementById('delivery-status').value,
    channel: document.getElementById('delivery-channel').value,
    reminder_id: document.getElementById('delivery-reminder').value.trim(),
    user_uid: document.getElementById('delivery-user').value.trim(),
    scheduled_from: dateValue('delivery-from'),
    scheduled_to: dateValue('delivery-to'),
  };
}

function validateDeliveryFilters(filters) {
  const validDate = value => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.valueOf())
      && parsed.toISOString().slice(0, 10) === value;
  };
  const errors = {
    'delivery-reminder': filters.reminder_id && !UUID_PATTERN.test(filters.reminder_id) ? 'Informe um UUID válido de notificação (versões 1 a 5).' : '',
    'delivery-user': filters.user_uid && !UID_PATTERN.test(filters.user_uid) ? 'Use um UID de até 128 letras, números ou os caracteres . _ : -.' : '',
    'delivery-from': filters.scheduled_from && !validDate(filters.scheduled_from) ? 'Informe uma data inicial válida (AAAA-MM-DD).' : '',
    'delivery-to': filters.scheduled_to && !validDate(filters.scheduled_to) ? 'Informe uma data final válida (AAAA-MM-DD).' : '',
  };
  if (!errors['delivery-from'] && !errors['delivery-to'] && filters.scheduled_from && filters.scheduled_to
    && filters.scheduled_from > filters.scheduled_to) {
    errors['delivery-from'] = 'A data inicial deve ser anterior ou igual à data final.';
    errors['delivery-to'] = 'A data final deve ser posterior ou igual à data inicial.';
  }
  let firstInvalid;
  Object.entries(errors).forEach(([id, message]) => {
    const input = document.getElementById(id);
    const error = document.getElementById(`${id}-error`);
    input.setAttribute('aria-invalid', String(!!message));
    if (error) { error.textContent = message; error.hidden = !message; }
    if (message && !firstInvalid) firstInvalid = input;
  });
  firstInvalid?.focus();
  return !firstInvalid;
}

async function loadCronHealth() {
  if (!canManage || !pageScope.active) return;
  const requestToken = ++cronRequest;
  const currentRequest = () => pageScope.active && requestToken === cronRequest;
  const health = document.getElementById('cron-health');
  const actions = document.getElementById('cron-health-actions');
  if (!health) return;
  if (actions) clear(actions);
  health.textContent = 'Consultando saúde do cron…';
  health.className = 'badge badge-gray';
  health.title = '';
  try {
    const cron = await fetchAPI('/api/reminders/cron-status');
    if (!currentRequest()) return;
    if (!cron) {
      health.textContent = 'Cron sem heartbeat';
      health.className = 'badge badge-gray';
      health.title = '';
    } else {
      const heartbeat = new Date(cron.heartbeat_at);
      const stale = Number.isNaN(heartbeat.valueOf()) || Date.now() - heartbeat.valueOf() > 26 * 60 * 60 * 1000;
      const executionFailed = cron.execution_status === 'failed' || (!cron.execution_status && !!cron.last_error);
      const deliveryFailed = Number(cron.failed_count) > 0;
      const unhealthy = executionFailed || stale;
      const timestamp = formatTimestamp(cron.heartbeat_at);
      health.textContent = unhealthy
        ? (stale ? 'Cron atrasado' : 'Cron com falha')
        : deliveryFailed
          ? `Cron ativo · ${timestamp} · ${cron.failed_count} ${Number(cron.failed_count) === 1 ? 'falha' : 'falhas'} de entrega`
          : `Cron ativo · ${timestamp}`;
      health.className = `badge ${unhealthy ? 'badge-gray' : deliveryFailed ? 'badge-red' : 'badge-green'}`;
      health.title = cron.execution_error || cron.last_error
        || `Execução: ${cron.execution_status || 'concluída'} · Entrega: ${cron.delivery_status || 'sem dados'} · Último sucesso: ${formatTimestamp(cron.last_success_at)}`;
    }
  } catch {
    if (!currentRequest()) return;
    health.textContent = 'Não foi possível consultar a saúde do cron.';
    health.className = 'badge badge-gray';
    health.title = 'Falha na consulta; o estado da execução não foi confirmado.';
    if (actions) actions.append(element('button', {
      className: 'btn btn-ghost btn-sm', type: 'button', text: 'Consultar cron novamente',
      on: { click: () => { if (currentRequest()) loadCronHealth(); } },
    }));
  }
}

function newReminder() {
  if (!canManage || pageScope.busy) return;
  resetMonthlyError();
  editingId = null;
  form.reset();
  document.getElementById('r-target').value = 'all';
  document.getElementById('r-uids').value = '';
  syncTargetFields();
  document.getElementById('r-channel').value = 'email';
  document.getElementById('r-active').checked = true;
  document.getElementById('modal-reminder-title').textContent = 'Criar notificação mensal';
  openDialog(modal, document.getElementById('r-title'));
}

function editReminder(reminder) {
  if (!canManage || pageScope.busy) return;
  resetMonthlyError();
  editingId = reminder.id;
  document.getElementById('modal-reminder-title').textContent = 'Editar notificação';
  document.getElementById('r-title').value = reminder.title || '';
  document.getElementById('r-desc').value = reminder.description || '';
  document.getElementById('r-day').value = reminder.trigger_day;
  const target = typeof reminder.target_users === 'string' ? reminder.target_users : 'uids';
  document.getElementById('r-target').value = target;
  document.getElementById('r-uids').value = Array.isArray(reminder.target_users) ? reminder.target_users.join('\n') : '';
  syncTargetFields();
  document.getElementById('r-channel').value = 'email';
  document.getElementById('r-active').checked = !!reminder.active;
  openDialog(modal, document.getElementById('r-title'));
}

function syncTargetFields() {
  const isIndividual = document.getElementById('r-target').value === 'uids';
  document.getElementById('individual-target-group').hidden = !isIndividual;
  document.getElementById('r-uids').required = isIndividual;
}

function readTargetUsers() {
  const target = document.getElementById('r-target').value;
  if (target !== 'uids') return target;
  const values = document.getElementById('r-uids').value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  if (!values.length || values.length > 500 || new Set(values).size !== values.length || values.some(value => !UID_PATTERN.test(value))) {
    throw new Error('Informe UIDs válidos, únicos e um por linha.');
  }
  return values;
}

async function changeRow(reminder, kind, button) {
  if (!canManage || button.disabled || pageScope.busy) return;
  const cancel = kind === 'cancel';
  const question = cancel ? `Cancelar o envio de “${reminder.title}”? Ele deixará a fila.`
    : `Excluir a notificação mensal “${reminder.title}”? Os próximos envios desse agendamento serão interrompidos.`;
  if (!window.confirm(question)) return;
  const id = reminder.id;
  const index = reminders.findIndex(r => r.id === id);
  button.disabled = true;
  try {
    await fetchAPI(`/api/reminders/${encodeURIComponent(id)}${cancel ? '/cancel' : ''}`, { method: cancel ? 'POST' : 'DELETE' });
    if (!pageScope.active) return;
    if (!cancel && reminderIdFromHash() === id) clearDetail();
    showToast(cancel ? 'Envio cancelado.' : 'Notificação excluída.');
    await loadReminders();
    if (pageScope.active && cancel && reminderIdFromHash() === id) await loadReminderDetail();
    else focusRow(cancel ? id : null, index);
  } catch (error) {
    if (!pageScope.active) return;
    showToast(`Não foi possível ${cancel ? 'cancelar o envio' : 'excluir'}: ${error.message}`);
    if (cancel && error.status === 409) {
      await loadReminders();
      focusRow(id, index);
    } else {
      button.disabled = false;
      button.focus();
    }
  }
}

const monthlyError = document.getElementById('monthly-error');
function resetMonthlyError() {
  monthlyError.hidden = true;
  monthlyError.textContent = '';
  const uids = document.getElementById('r-uids');
  uids.removeAttribute('aria-invalid');
  uids.removeAttribute('aria-errormessage');
}

function monthlyFailure(message, field) {
  monthlyError.hidden = false;
  monthlyError.textContent = message;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-errormessage', 'monthly-error');
  }
  (field || monthlyError).focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!canManage || pageScope.busy) return;
  resetMonthlyError();
  if (!form.reportValidity()) return;
  let targetUsers;
  try { targetUsers = readTargetUsers(); } catch (error) { monthlyFailure(error.message, document.getElementById('r-uids')); return; }
  const data = {
    title: document.getElementById('r-title').value.trim(),
    description: document.getElementById('r-desc').value.trim(),
    trigger_day: Number(document.getElementById('r-day').value),
    target_users: targetUsers,
    channel: document.getElementById('r-channel').value,
    active: document.getElementById('r-active').checked,
  };
  const save = document.getElementById('modal-reminder-save');
  save.disabled = true;
  save.textContent = 'Salvando…';
  try {
    await fetchAPI(editingId ? `/api/reminders/${encodeURIComponent(editingId)}` : '/api/reminders', {
      method: editingId ? 'PUT' : 'POST', body: JSON.stringify(data),
    });
    if (!pageScope.active) return;
    const id = editingId;
    closeDialog(modal, true);
    showToast(id ? 'Notificação atualizada.' : 'Notificação criada.');
    if (id && id === reminderIdFromHash() && !data.active) clearDetail();
    await loadReminders(!id);
    if (pageScope.active && id && id === reminderIdFromHash()) await loadReminderDetail();
    else if (id) focusRow(id);
  } catch (error) {
    if (pageScope.active) monthlyFailure(`Não foi possível salvar: ${error.message}`);
  } finally {
    save.disabled = false;
    save.textContent = 'Salvar';
  }
});

if (canManage) document.getElementById('btn-new-reminder').addEventListener('click', newReminder);
pageScope.listen(document.getElementById('detail-back'), 'click', () => {
  const id = reminderIdFromHash();
  clearDetail();
  focusRow(id);
});
document.getElementById('modal-reminder-close').addEventListener('click', () => closeDialog(modal));
document.getElementById('modal-reminder-cancel').addEventListener('click', () => closeDialog(modal));
document.getElementById('r-target').addEventListener('change', syncTargetFields);
if (canManage) setupOneTime();

function setupOneTime() {
  const node = key => document.getElementById(`once-${key}`);
  if (!node('panel')) return;
  let presets = false, previewUrl;
  const releasePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  };
  pageScope.cleanup(releasePreview);
  const checkStatus = async () => {
    const retry = node('status-retry');
    const restoring = !node('unavailable').hidden;
    retry.disabled = true;
    try {
      const status = await fetchAPI('/api/reminders/once/status');
      if (!pageScope.active) return;
      node('unavailable').hidden = true;
      if (status?.enabled === true) {
        presets = status.presets === true && !!node('model-group');
        if (presets) node('model-group').hidden = false;
        node('panel').hidden = false;
      }
      if (restoring) (node('panel').hidden ? document.getElementById('btn-new-reminder') : node('panel').querySelector('summary')).focus();
    } catch {
      if (pageScope.active) node('unavailable').hidden = false;
    } finally {
      retry.disabled = false;
    }
  };
  pageScope.listen(node('status-retry'), 'click', checkStatus);
  checkStatus();
  const selected = new Map();
  const defaults = {
    plain:['',''],
    announcement:['Guia de integração','O guia reúne os primeiros passos para quem está chegando: onde encontrar os materiais de trabalho e com quem falar quando surgir uma dúvida.'],
    opportunities:['Vagas na Ownerinc','Quer conhecer as oportunidades abertas? Veja os requisitos e as atividades de cada vaga na nossa página de carreiras.'],
    deadline:['Atenção ao prazo','Consulte o aviso e veja o que precisa ser feito antes do prazo.'],
  };
  let previousModel = 'plain';
  const syncModel = () => {
    if (!presets) return;
    const model = node('model').value;
    ['title','body'].forEach((key,i) => {
      if (!node(key).value || node(key).value === defaults[previousModel][i]) node(key).value = defaults[model][i];
    });
    previousModel = model;
    node('action-group').hidden = model !== 'deadline';
    node('action').disabled = model !== 'deadline';
    node('action').required = model === 'deadline';
  };
  if (node('model')) pageScope.listen(node('model'), 'change', syncModel);
  let review = null, seq = 0;
  const notice = text => { if (pageScope.active) node('status').textContent = text; };
  const label = obj => obj.uid ? `${obj.name || 'Sem nome'} · ${obj.email}` : `Cargo: ${obj.name}`;
  const button = (text, click) => element('button', { type: 'button', className: 'btn btn-ghost btn-sm', text, on: { click } });
  const renderSelection = () => {
    const list = clear(node('selection'));
    for (const [key,obj] of selected) list.append(button(`Remover ${label(obj)}`, () => {
      selected.delete(key); renderSelection();
    }));
    if (!selected.size) list.textContent = 'Nenhuma pessoa ou cargo selecionado.';
    node('preview').disabled = !selected.size;
  };
  const syncTime = () => {
    const scheduled = node('when').value === 'scheduled';
    node('time-group').hidden = !scheduled;
    node('time').required = scheduled;
    node('time').disabled = !scheduled;
  };
  const post = (path, body) => fetchAPI(`/api/reminders/once${path}`, { method: 'POST', body: JSON.stringify(body) });
  const search = async () => {
    const token = ++seq, q = node('query').value.trim();
    clear(node('options'));
    if (!q) return notice('Digite parte do nome ou do cargo.');
    notice('Buscando…');
    try {
      const {users,jobs} = await fetchAPI(`/api/reminders/once/options?q=${encodeURIComponent(q)}`);
      if (!pageScope.active || token !== seq) return;
      for (const obj of [...users,...jobs]) node('options').append(button(`Adicionar ${label(obj)}`, () => {
        selected.set(obj.uid ? `u:${obj.uid}` : `j:${obj.id}`, obj); renderSelection();
      }));
      notice(users.length || jobs.length ? 'Escolha os resultados desejados. Refine a busca se necessário.' : 'Nenhum resultado.');
    } catch (e) { if (token === seq) notice(e.message); }
  };
  pageScope.listen(node('search'), 'click', search);
  pageScope.listen(node('query'), 'input', () => { ++seq; clear(node('options')); });
  pageScope.listen(node('query'), 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  pageScope.listen(node('when'), 'change', syncTime);
  pageScope.listen(node('form'), 'submit', async e => {
    e.preventDefault();
    if (review || node('fields').disabled || pageScope.busy || !selected.size || !node('form').reportValidity()) return;
    const choices = [...selected.values()];
    const request_key = crypto.randomUUID();
    const body = { title: node('title').value.trim(), description: node('body').value.trim(),
      ...(presets && {template:node('model').value, request_key}),
      ...(presets && node('model').value === 'deadline' && {action_time:node('action').value}),
      when: node('when').value, ...(node('when').value === 'scheduled' ? { local_time: node('time').value } : {}),
      user_uids: choices.filter(v => v.uid).map(v => v.uid), job_title_ids: choices.filter(v => !v.uid).map(v => v.id) };
    node('fields').disabled = true; ++seq;
    notice('Conferindo destinatários…');
    try {
      const data = await post('/preview', body);
      if (!pageScope.active) return;
      if (presets && (!data.content?.text || (body.template !== 'plain' && !data.content?.html))) {
        throw new Error('Não foi possível carregar o conteúdo para revisão.');
      }
      if (node('plain')) {
        node('plain').textContent = data.content?.text || `${body.description || body.title}\n\nO e-mail incluirá o link do aviso no Conecta.`;
        node('plain').hidden = !!data.content?.html;
        node('destination').hidden = !data.destination;
        node('destination').textContent = data.destination ? `Destino do botão: ${data.destination}` : '';
        node('frame').hidden = !data.content?.html;
        if (data.content?.html) {
          releasePreview();
          previewUrl = URL.createObjectURL(new Blob([data.content.html], {type:'text/html;charset=utf-8'}));
          node('frame').src = previewUrl;
        }
      }
      review = { ...body, confirmation: data.confirmation, request_key };
      const count = data.recipients.length;
      node('schedule').textContent = `${body.title} · ${data.scheduled_at ? formatTimestamp(data.scheduled_at) + ' (São Paulo)' : 'Agora, no próximo ciclo'} · ${count} ${count === 1 ? 'destinatário' : 'destinatários'}`;
      clear(node('recipients')).append(...data.recipients.map(v => element('li', { text: label(v) })));
      node('review').hidden = false; node('summary').focus();
      notice('Confira a mensagem e os destinatários. Nenhum e-mail foi enfileirado.');
    } catch (e) { if (pageScope.active) node('fields').disabled = false; notice(e.message); }
  });
  const edit = () => {
    node('frame')?.removeAttribute('src'); releasePreview();
    review = null; node('review').hidden = true; node('fields').disabled = false;
    node('back').disabled = false; node('confirm').disabled = false;
    clear(node('recipients')); notice(''); node('title').focus();
  };
  pageScope.listen(node('back'), 'click', edit);
  pageScope.listen(node('confirm'), 'click', async () => {
    if (!review || pageScope.busy) return;
    node('confirm').disabled = true; node('back').disabled = true; notice('Enfileirando…');
    try {
      await post('', review);
    } catch (e) {
      if (!pageScope.active) return;
      if ([400,409].includes(e.status)) { edit(); notice(e.message); }
      else {
        node('confirm').disabled = false;
        notice('Confirmação não verificada. Tente confirmar novamente com o mesmo pedido, sem criar outro.');
      }
      return;
    }
    if (!pageScope.active) return;
    edit(); selected.clear(); renderSelection(); node('form').reset(); syncTime(); syncModel(); clear(node('options'));
    notice('Envio enfileirado. Consulte o status na lista abaixo.');
    await loadReminders(true);
  });
  renderSelection(); syncTime();
}
pageScope.listen(document.getElementById('delivery-filters'), 'submit', event => {
  event.preventDefault();
  loadDeliveryManager();
  loadCronHealth();
});
pageScope.listen(document.getElementById('delivery-clear'), 'click', () => {
  document.getElementById('delivery-filters').reset();
  loadDeliveryManager();
  loadCronHealth();
});
syncTargetFields();
pageScope.listen(window, 'hashchange', loadReminderDetail);
loadReminders(true);
loadDeliveryManager();
loadCronHealth();
loadReminderDetail();
}
