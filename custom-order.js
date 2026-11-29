(() => {
  'use strict';
  if (window.__SKOS_CUSTOM_ORDER__) return;
  window.__SKOS_CUSTOM_ORDER__ = true;

  const esc = window.esc;
  const num = window.num;
  const fmtU = window.fmtU;

  // Проверка, является ли строка или папка услугой пошива
  const isSewingService = name => String(name || '').trim().toLowerCase().includes('пошив');

  // 1. Синхронизация: превращаем записи из вкладки "Себестоимость" в готовую техкарту для пошива
  function syncCostToBom(productName) {
    if (!productName) return;
    const store = window.ensureStore();
    const rows = (store.inventoryCosts || []).filter(r => r.product === productName);
    let card = store.bom.find(b => b.product === productName);
    if (!rows.length) {
      if (card) store.bom = store.bom.filter(b => b.product !== productName);
      return;
    }
    if (!card) {
      card = { product: productName, items: [] };
      store.bom.unshift(card);
    }
    card.arch = false;
    card.items = rows.map(r => ({
      matName: r.material,
      norm: num(r.qty),
      priceUsd: num(r.price)
    }));
  }

  // Автоподстановка цены материала из приходов
  function getLatestMaterialPrice(matName) {
    const store = window.ensureStore();
    const inc = (store.matIn || []).find(x => x.matName === matName && num(x.priceUsd) > 0);
    if (inc) return num(inc.priceUsd);
    const mat = (store.materials || []).find(x => x.name === matName && num(x.initQty) > 0 && num(x.initUsd) > 0);
    if (mat) return Number((num(mat.initUsd) / num(mat.initQty)).toFixed(4));
    return 0;
  }

  // При добавлении заказа в пошив подтягиваем актуальный состав из "Себестоимости"
  const origOrderAdd = window.p4OrderAdd;
  window.p4OrderAdd = function () {
    const pr = document.getElementById('so-p')?.value;
    if (pr) syncCostToBom(pr);
    return origOrderAdd.apply(this, arguments);
  };

  // Скрываем строки и папки "Пошив одежды" в таблицах
  function hideSewingInTable(tableEl) {
    if (!tableEl) return;
    tableEl.querySelectorAll('tbody tr').forEach(tr => {
      const firstCell = tr.cells.item(0)?.textContent || '';
      if (isSewingService(firstCell)) {
        tr.style.display = 'none';
      }
    });
  }

  // Скрываем "Пошив одежды" из выпадающих списков <select>
  function hideSewingOptions(selectEl) {
    if (!selectEl) return;
    Array.from(selectEl.options).forEach(opt => {
      if (isSewingService(opt.value) || isSewingService(opt.textContent)) {
        opt.remove();
      }
    });
  }

  // Наблюдатель за папками из journal-folders.js, чтобы папка "▸ Пошив одежды · 1" тоже скрывалась
  const observer = new MutationObserver(() => {
    const store = window.ensureStore();
    const sub = store.stkSub || 'sum';
    const target = document.getElementById('tab-stk');
    if (!target || target.classList.contains('hidden')) return;

    if (sub === 'mat' || sub === 'rawdef') {
      target.querySelectorAll('tbody tr').forEach(tr => {
        const text = tr.cells.item(0)?.textContent || '';
        if (isSewingService(text)) {
          tr.style.display = 'none';
        }
      });
    }
  });

  window.addEventListener('DOMContentLoaded', () => {
    const target = document.getElementById('tab-stk');
    if (target) observer.observe(target, { childList: true, subtree: true });
  });

  const baseRenderStkTab = window.renderStkTab;

  window.renderStkTab = function () {
    const store = window.ensureStore();
    const sub = store.stkSub || 'sum';

    if (sub === 'ord') {
      const products = [...new Set((store.inventoryCosts || []).map(r => r.product).filter(Boolean))];
      products.forEach(syncCostToBom);
    }

    baseRenderStkTab.apply(this, arguments);

    const target = document.getElementById('tab-stk');
    if (!target) return;
    const firstCard = target.firstElementChild;

    // 1. Вкладка "Свод": убираем список "Критичные (<15)" и дублирующую таблицу остатков
    if (sub === 'sum') {
      if (firstCard) {
        firstCard.querySelectorAll('table, h3, p').forEach(el => el.remove());
      }
    } 
    // 2. Вкладка "Материалы и остатки": убираем "Пошив одежды" и нижнюю дублирующую таблицу
    else if (sub === 'mat') {
      hideSewingOptions(firstCard?.querySelector('#sm-cat'));
      hideSewingInTable(firstCard?.querySelector('table'));
      const h3 = firstCard?.querySelector('h3');
      if (h3 && h3.textContent.includes('Остаток сырья')) {
        let next = h3.nextElementSibling;
        while (next) { const del = next; next = next.nextElementSibling; del.remove(); }
        h3.remove();
      }
    } 
    // 3. Вкладка "Приход материалов": убираем "Пошив одежды" из списка и нижнюю дублирующую таблицу
    else if (sub === 'inc') {
      hideSewingOptions(firstCard?.querySelector('#si-m'));
      const h3 = firstCard?.querySelector('h3');
      if (h3 && h3.textContent.includes('Остаток сырья')) {
        let next = h3.nextElementSibling;
        while (next) { const del = next; next = next.nextElementSibling; del.remove(); }
        h3.remove();
      }
    } 
    // 4. Вкладка "Брак материалов": убираем "Пошив одежды" из выбора и из таблицы остатков
    else if (sub === 'rawdef') {
      hideSewingOptions(firstCard?.querySelector('select[name="material"]'));
      const tables = firstCard?.querySelectorAll('table');
      if (tables && tables.length > 1) {
        hideSewingInTable(tables.item(tables.length - 1));
      }
    } 
    // 5. Вкладка "Пошив и техкарты": убираем лишнюю форму техкарт и тянем состав из "Себестоимости"
    else if (sub === 'ord') {
      if (firstCard) {
        const grids = firstCard.querySelectorAll('.form-grid');
        const tables = firstCard.querySelectorAll('table');
        if (grids.length > 1) grids.item(1).remove();
        if (tables.length > 1) tables.item(1).remove();

        const prodSel = firstCard.querySelector('#so-p');
        const qtyInp = firstCard.querySelector('#so-q');
        if (prodSel && qtyInp && !document.getElementById('custom-order-preview')) {
          const preview = document.createElement('div');
          preview.id = 'custom-order-preview';
          preview.style.cssText = 'margin:8px 0 12px;padding:10px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-size:12px;display:none';
          grids.item(0).insertAdjacentElement('afterend', preview);

          const updatePreview = () => {
            const model = prodSel.value;
            const qty = num(qtyInp.value);
            if (!model) { preview.style.display = 'none'; return; }
            syncCostToBom(model);
            const card = store.bom.find(b => b.product === model);
            if (!card || !card.items.length) {
              preview.style.display = 'block';
              preview.style.background = '#fef2f2';
              preview.style.borderColor = '#fecaca';
              preview.innerHTML = '⚠️ Для модели <b>' + esc(model) + '</b> ещё не заполнена калькуляция во вкладке <b>«Себестоимость»</b>.';
              return;
            }
            const unitCost = card.items.reduce((s, x) => s + num(x.norm) * num(x.priceUsd), 0);
            const mult = qty > 0 ? qty : 1;
            const linesHtml = card.items.map(x =>
              `• ${esc(x.matName)}: <b>${(num(x.norm) * mult).toLocaleString('ru-RU', { maximumFractionDigits: 3 })}</b> × ${fmtU(x.priceUsd)} = <b>${fmtU(num(x.norm) * mult * num(x.priceUsd))}</b>`
            ).join('<br>');
            preview.style.display = 'block';
            preview.style.background = '#f0fdf4';
            preview.style.borderColor = '#bbf7d0';
            preview.innerHTML = `<div style="font-weight:700;margin-bottom:4px">📋 Подтянуто из «Себестоимости» (${qty > 0 ? 'на ' + qty + ' шт.' : 'на 1 шт.'}):</div>${linesHtml}<div style="margin-top:6px;padding-top:4px;border-top:1px dashed #86efac">Себестоимость 1 шт.: <b>${fmtU(unitCost)}</b> ${qty > 0 ? '| Итого на партию: <b>' + fmtU(unitCost * qty) + '</b>' : ''}</div>`;
          };

          prodSel.addEventListener('change', updatePreview);
          qtyInp.addEventListener('input', updatePreview);
        }
      }
    } 
    // 6. Вкладка "Себестоимость": оставляем "Пошив одежды" доступным и автоподставляем цены
    else if (sub === 'cost') {
      const form = target.querySelector('#stock-cost-form');
      if (form) {
        const matSel = form.querySelector('[name="material"]');
        const priceInp = form.querySelector('[name="price"]');
        if (matSel && priceInp) {
          matSel.addEventListener('change', () => {
            if (!priceInp.value || num(priceInp.value) === 0) {
              const autoPrice = getLatestMaterialPrice(matSel.value);
              if (autoPrice > 0) priceInp.value = autoPrice;
            }
          });
        }
        const origSubmit = form.onsubmit;
        form.onsubmit = function () {
          const prod = form.querySelector('[name="product"]')?.value;
          if (origSubmit) origSubmit.apply(this, arguments);
          if (prod) {
            syncCostToBom(prod);
            window.save(true);
          }
        };
      }

      target.querySelectorAll('[data-delete-stock-cost]').forEach(btn => {
        const origClick = btn.onclick;
        btn.onclick = function () {
          const id = btn.dataset.deleteStockCost;
          const row = (store.inventoryCosts || []).find(r => r.id === id);
          const prod = row?.product;
          if (origClick) origClick.apply(this, arguments);
          if (prod) {
            syncCostToBom(prod);
            window.save(true);
          }
        };
      });
    }
  };
})();
