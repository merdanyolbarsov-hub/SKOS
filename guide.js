(() => {
  const roleLabels = {
    owner: 'Владелец',
    reader: 'Читатель'
  };
  const roles = Object.keys(roleLabels);
  const preferredRole = () => window.__skosReadOnly ? 'reader' : 'owner';
  const sectionLinks = {
    rep:'К отчётам маркетплейсов', dash:'К сводке', finished:'К остаткам готовых товаров',
    dds:'К ДДС', opiu:'К ОПиУ', balance:'К балансу'
  };
  const ownerSteps = [
    ['Подключите маркетплейсы', 'rep', [
      'В «API настройки» добавьте кабинеты Wildberries, Ozon и Яндекс Маркета. Для Ozon нужны Client ID и ключ, для Яндекс Маркета — ID бизнеса, Campaign ID магазина и ключ, для Wildberries — API-токен. Ключи сохраняются в этом браузере.',
      'При первой настройке браузера укажите адрес и ключ общего Worker в блоке «Настройки Worker». Один общий Worker обслуживает все три площадки.',
      'Нажмите «Синхронизировать все кабинеты». SKOS сначала загружает заказы текущего месяца по сегодняшний день, затем догружает доступную историю. Результат виден рядом с каждым кабинетом. При включённом автообновлении SKOS обновляет данные ежедневно, пока открыт под владельцем в браузере с ключами API.'
    ]],
    ['Проверяйте показатели за период', 'dash', [
      'На «Сводке» выберите год, месяц, юрлицо и площадку. «Сводка» и «ОПиУ» используют одни и те же закрытые финансовые отчёты. Чистая выручка равна продажам до возвратов за вычетом возвратов. Доли расходов и чистая маржа считаются от чистой выручки.',
      'Нажмите на карточку в «Помесячной аналитике», чтобы отфильтровать «Сводку» по этому месяцу. Повторное нажатие возвращает данные за весь год. Итог за год сохраняется над карточками при выборе отдельного месяца.',
      'Процент выкупа в «Сводке» показывает долю чистых выкупов в штуках от заказов за вычетом отмен до отправки и открытых заказов. Для ручной загрузки откройте «Отчёты WB / Ozon / ЯМ» и разверните «История заказов API».',
      'Фильтр FBO/FBS использует финансовые отчёты с указанной схемой. Общие документы доступны при выборе «Все схемы».',
      'Если весь ручной отчёт относится к одной схеме, укажите её при редактировании итогов отчёта. Суммы в реестре при этом не меняются.',
      'Waterfall показывает путь от продаж до прибыли после расходов площадок, себестоимости чистых выкупов, налогов и расходов юрлица. Квартальный налог делится на три месяца. Для открытого месяца с нулевым начисленным налогом используется резерв 6% от чистой выручки. При фильтре по площадке или схеме общие начисления распределяются по подтверждённой доле выручки.',
      'Внизу «Сводки» сравните обороты API и финотчётов. Замечания, сверка цен и выплаты Ozon доступны в разделе «Отчёты WB / Ozon / ЯМ». Данные обновляются автоматически в браузере владельца при включённом автообновлении API. Банковские остатки смотрите в «ДДС, выписки и кассы».',
      'В «ОПиУ» смотрите выручку и прибыль после расходов и налогов. В «Юнит-экономике» смотрите маржу на чистую продажу. При сверке маржи учитывайте, какие скидки и баллы уже вычтены из выручки по финансовому отчёту, а какие площадка возместила. В «ABC-XYZ» проверяйте вклад моделей и стабильность спроса.'
    ]],
    ['Принимайте пошив и перемещайте товар', 'finished', [
      'Откройте «Запасы и производство → Заказы в пошив». Нажмите «✓ Принять партию», укажите дату и фактическое количество. Партия поступит на «Фабрику», а в заказе появится запись о приёмке.',
      'В «Остатках готовых товаров» выберите сегодняшнюю дату и нажмите «Отправить в РФ». Укажите модель, цвет, размер и количество. Когда товар приедет, откройте «Партии в пути» и нажмите «Принять в РФ» у нужной партии.',
      'Для оптовой поставки на склад маркетплейса используйте «Отгрузить на МП» (FBO). Заказы FBS загружаются по API. Списания со склада РФ проверяйте по продажам, привязанным к складским партиям.',
      'В поле «Дата остатка» можно выбрать последнее число завершённого месяца. Текущий месяц доступен по мере наступления даты.'
    ]],
    ['Сверяйте деньги, расходы и закрывайте месяц', 'dds', [
      'В «ДДС, выписки и кассы» загрузите выписки и внесите фактические движения касс в RUB и USD. Для обмена валют используйте «Перевод / Конвертация валют». Сверьте остатки на конец месяца с банками и кассами.',
      'При первичной фиксации SKOS переводит производственную себестоимость в рубли по курсу 82 ₽ за $1. Зафиксированная цена меняется только при редактировании владельцем. Текущий курс USD её не пересчитывает.',
      'Для квартального налога в «Расходах и налогах» нажмите «Разделить по кварталу». Если в квартале есть закрытые месяцы, подтвердите начисление за выбранный квартал. В «Купле-продаже» ведите долги и оплаты между своими организациями отдельно от ДДС, ОПиУ, Баланса и налогов.',
      'Чтобы загрузить исправленный отчёт маркетплейса за закрытый месяц, откройте этот месяц и запустите загрузку только за него.',
      'После сверки финансовых отчётов МП, выплат, денег, расходов, налогов и остатков выберите месяц и откройте «Проверить месяц». Проверьте замечания и подтвердите закрытие.'
    ]],
    ['Начните новый год в той же базе', 'balance', [
      'Проверьте остатки на 31 декабря, основные средства и сальдо налогов. SKOS использует историю этой базы для расчёта остатков января. Для касс и банков подтвердите входящие остатки при сверке января.',
      'Звёздочка в балансе отмечает итог по известным статьям. Под таблицей указано, какие оценки ещё нужны за выбранный месяц.'
    ]],
    ['Опубликуйте базу и дайте доступ читателю', 'dash', [
      'На «Сводке» нажмите «Облако» и дождитесь подтверждения публикации. Предыдущие версии доступны в «Управление → Версии и восстановление».',
      'Передайте читателю ссылку на SKOS Finance. Для входа нужен заранее настроенный аккаунт с ролью «Читатель». После входа сотрудник увидит последнюю опубликованную версию.'
    ]]
  ];
  const readerSteps = [
    ['Выберите период и фильтры', 'dash', [
      'На «Сводке» выберите «Год» и «Месяц». Чтобы посмотреть год целиком, выберите «Весь год». Отфильтруйте данные по юрлицу или аккаунту и площадке. Для общего итога оставьте «Все аккаунты» и «Все площадки».'
    ]],
    ['Откройте нужный отчёт', 'opiu', [
      'В «Сводке» смотрите продажи, возвраты, расходы и маржинальную прибыль. Графики используют те же фильтры. В «ОПиУ» проверяйте прибыль и её динамику. В «Юнит-экономике» сравнивайте модели, а в «ABC-XYZ» смотрите вклад моделей и стабильность спроса.',
      'В «Остатках готовых товаров» выберите дату и раскройте модель. Варианты внутри цвета идут от меньшего размера к большему. Для прошлого месяца выберите его последний день.'
    ]],
    ['Работайте в режиме просмотра', '', [
      'Входите по ссылке SKOS под аккаунтом читателя. Фильтры и раскрытие таблиц меняют только ваше представление. Доступна опубликованная владельцем база в режиме только для чтения. Загрузкой, правками и публикацией занимается владелец.'
    ]]
  ];
  const chapters = {
    owner: [
      ["Первый отчёт", 0],
      ["Справочники", 22.714],
      ["Модели и штрихкоды", 43.248],
      ["Импорт Вайлдберриз, Ozon и Маркета", 62.052],
      ["Проверка черновика", 82.003],
      ["Выписки и касса", 104.648],
      ["Расходы, налоги и зарплата", 126.192],
      ["Долги контрагентов", 145.566],
      ["Контрагенты на стыке года", 167.131],
      ["Основные средства и купля-продажа", 189.569],
      ["Сырьё и калькулятор пошива", 209.466],
      ["Заказы и частичный выпуск", 230.431],
      ["Партии, отгрузка и возвраты", 250.849],
      ["Остатки по цветам и размерам", 269.885],
      ["Проверка сводки и аналитики", 286.96],
      ["Проверка отчётов", 307.923],
      ["ОПиУ и баланс", 328.643],
      ["Закрытие месяца и курс", 347.994],
      ["Как начать январь нового года", 370.026],
      ["Публикация, история и резервная копия", 393.357],
    ],
    reader: [
      ["Что смотреть руководителю", 0],
      ["Год, месяц, аккаунт и площадка", 15.924],
      ["Выручка, выкуп и деньги в пути", 36.619],
      ["Прибыль, реклама и расходы", 57.685],
      ["Динамика и полнота", 79.971],
      ["Двойной АБЦ-анализ", 105.716],
      ["Юнит-экономика и калькулятор", 122.687],
      ["Проданные товары", 140.771],
      ["Остатки готовых товаров", 159.144],
      ["ОПиУ и баланс", 179.732],
      ["Реестр и ДДС", 198.886],
      ["Долги и новый год", 216.878],
      ["Расходы, склад и справочники", 237.029],
      ["Текущая версия и архив", 254.766],
    ],
  };

  const mediaVersion = '20261205-excel';

  function installGuide(root, prefix) {
    const panelId = prefix + '-panel';
    root.innerHTML = `
      <div class="guide-tabs" role="tablist" aria-label="Роль">
        ${roles.map(role=>`<button type="button" class="btn" role="tab" id="${prefix}-${role}"
          aria-controls="${panelId}" data-guide-role="${role}">${roleLabels[role]}</button>`).join('')}
      </div>
      <div id="${panelId}" class="guide-panel" role="tabpanel" tabindex="0"></div>`;
    const panel = root.querySelector('[role=tabpanel]');
    const tabs = [...root.querySelectorAll('[role=tab]')];

    function selectRole(role, focus = false) {
      panel.querySelector('video')?.pause();
      const owner = role==='owner';
      const steps = owner ? ownerSteps : readerSteps;
      const asset = 'assets/guide/skos-' + role;
      for (const tab of tabs) {
        const selected = tab.dataset.guideRole === role;
        tab.setAttribute('aria-selected',selected);
        tab.classList.toggle('btn-primary',selected);
        tab.tabIndex = selected ? 0 : -1;
        if (selected && focus) tab.focus();
      }
      panel.setAttribute('aria-labelledby',prefix+'-'+role);
      panel.innerHTML = `
        <ol class="guide-step-list">
          ${steps.map(([title,tab,body])=>`<li class="card guide-section">
            <h3>${title}</h3>
            ${body.map(text=>`<p>${text}</p>`).join('')}
            ${tab ? `<button type="button" class="btn" data-guide-tab="${tab}">${sectionLinks[tab]}</button>` : ''}
          </li>`).join('')}
        </ol>
        <section class="card guide-section">
          <h2>${owner ? 'Видео владельца' : 'Видео читателя'}</h2>
          <p>Видео снято на учебной базе. Названия кнопок и порядок работы смотрите в шагах выше.</p>
          <video controls preload="none" playsinline aria-label="Видеоинструкция SKOS Finance"
            poster="${asset}.jpg?v=${mediaVersion}">
            <source src="${asset}.mp4?v=${mediaVersion}" type="video/mp4">
            <track kind="captions" src="${asset}.ru.vtt?v=${mediaVersion}" srclang="ru" label="Русские субтитры">
          </video>
          <details class="guide-chapter-list journal-details">
            <summary>Главы видео</summary>
            <div class="guide-chapters">
              ${chapters[role].map(([title,second])=>`<button type="button" class="btn" data-guide-time="${second}">${title}</button>`).join('')}
            </div>
          </details>
          <p><a href="${asset}.mp4?v=${mediaVersion}">Открыть видео отдельно</a>
            · <a href="https://huggingface.co/rhasspy/piper-voices/tree/main/ru/ru_RU/dmitri/medium" target="_blank" rel="noopener">Русская озвучка Piper</a></p>
        </section>`;
      panel.scrollTop = 0;
    }
    tabs.forEach(tab => {
      tab.onclick = () => selectRole(tab.dataset.guideRole);
      tab.onkeydown = event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const move = event.key==='Home' ? 0 : event.key==='End' ? roles.length-1 :
          (tabs.indexOf(tab) + (event.key==='ArrowRight' ? 1 : -1) + roles.length) % roles.length;
        selectRole(roles[move],true);
      };
    });
    panel.onclick = event => {
      const tab = event.target.closest('[data-guide-tab]');
      if (tab) {
        root.closest('dialog')?.close();
        window.tab(tab.dataset.guideTab);
        return;
      }
      const chapter = event.target.closest('[data-guide-time]');
      if (!chapter) return;
      const video = panel.querySelector('video');
      video.currentTime = Number(chapter.dataset.guideTime);
      video.play().catch(()=>{});
      video.scrollIntoView({block:'nearest'});
    };
    selectRole(preferredRole());
  }

  window.openSkosGuide = () => {
    if (document.getElementById('skos-guide-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'skos-guide-dialog';
    dialog.className = 'card skos-guide-dialog';
    dialog.setAttribute('aria-labelledby','skos-guide-title');
    dialog.innerHTML = `<div class="card-header">
      <h2 id="skos-guide-title">Инструкция SKOS Finance</h2>
      <button type="button" class="btn" data-guide-close autofocus>Закрыть</button>
    </div><div class="guide-dialog-content"></div>`;
    installGuide(dialog.querySelector('.guide-dialog-content'),'guide-dialog');
    dialog.querySelector('[data-guide-close]').onclick = () => dialog.close();
    dialog.onclose = () => {
      dialog.querySelector('video')?.pause();
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
  };

  window.renderSkosGuide = () => {
    const root = document.getElementById('tab-help');
    if (!root || root.dataset.guideRole === preferredRole()) return;
    root.querySelector('video')?.pause();
    root.dataset.guideRole = preferredRole();
    installGuide(root,'guide-page');
  };

  document.addEventListener('skos-section-change', () => {
    if (window.db.tab !== 'help') document.querySelector('#tab-help video')?.pause();
  });
})();
