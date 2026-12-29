const API_URL = 'https://script.google.com/macros/s/AKfycbztUyIzJWRzbXA49szMosnX9wzR3z6tiEbQvuA_9rB-6wR2eMg3JwS51lWpbQGDWwwG/exec';

const REFRESH_MS = 300000;

let data = [];
let summaries = [];
let monthly = [];
let charts = [];
let initialLoadFinished = false;

function updateLoader(status, detail, hasError = false) {
  const loader = document.getElementById('appLoader');
  if (!loader) return;
  const statusEl = document.getElementById('loaderStatus');
  const detailEl = document.getElementById('loaderDetail');
  if (statusEl) statusEl.textContent = status;
  if (detailEl) detailEl.textContent = detail;
  loader.classList.toggle('has-error', hasError);
}

function finishInitialLoad() {
  const loader = document.getElementById('appLoader');
  if (loader) {
    loader.classList.add('is-hidden');
    window.setTimeout(() => loader.remove(), 750);
  }
  initialLoadFinished = true;
}

const fmt = n =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
    .format(Number(n) || 0) + ' ₽';

const MONTHS_RU = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];

function monthParts(value) {
  const text = String(value || '').trim().toLowerCase();
  const yearMatch = text.match(/(20\d{2})/);
  const year = yearMatch ? Number(yearMatch[1]) : 0;
  const monthIndex = MONTHS_RU.findIndex(name => text.includes(name.toLowerCase().slice(0, 4)));
  return { year, monthIndex };
}

function monthKey(value) {
  const p = monthParts(value);
  return p.year && p.monthIndex >= 0 ? `${p.year}-${String(p.monthIndex + 1).padStart(2, '0')}` : '';
}

function monthSort(a, b) {
  return monthKey(a).localeCompare(monthKey(b));
}

function updateFilters() {
  const employeeSelect = document.getElementById('emp');
  const yearSelect = document.getElementById('year');
  const monthSelect = document.getElementById('month');
  const employeeValue = employeeSelect.value;
  const yearValue = yearSelect.value;
  const monthValue = monthSelect.value;

  const employees = [...new Set(data.map(x => x.employee).filter(x => x && x !== 'Анна'))]
    .sort((a, b) => a.localeCompare(b, 'ru'));

  // Build the available calendar months from actual report data only.
  // A month is scoped by YYYY-MM, so January 2026 and January 2027 never mix.
  const monthSources = [...data, ...summaries, ...monthly];
  const availableMonths = new Map();
  monthSources.forEach(item => {
    const rawMonth = item && (item.month || item.period || item.monthName);
    if (!rawMonth) return;
    const key = monthKey(rawMonth);
    const parts = monthParts(rawMonth);
    if (key && parts.year && parts.monthIndex >= 0) {
      availableMonths.set(key, {
        value: key,
        year: parts.year,
        monthIndex: parts.monthIndex,
        label: `${MONTHS_RU[parts.monthIndex]}, ${parts.year}`
      });
    }
  });

  const dataYears = [...new Set([...availableMonths.values()].map(m => m.year))];
  const currentYear = new Date().getFullYear();
  const minYear = Math.min(currentYear, ...(dataYears.length ? dataYears : [currentYear]));
  // Keep the next year selectable in advance; its month list stays empty until data arrives.
  const maxYear = Math.max(currentYear + 1, ...(dataYears.length ? dataYears : [currentYear]));
  const years = [];
  for (let y = maxYear; y >= minYear; y--) years.push(y);

  employeeSelect.innerHTML = '<option value="all">Все сотрудники</option>' +
    employees.map(x => `<option value="${x}">${x}</option>`).join('');
  yearSelect.innerHTML = '<option value="all">Все годы</option>' +
    years.map(y => `<option value="${y}">${y} год${y === currentYear ? ' · текущий' : ''}</option>`).join('');

  const defaultYear = dataYears.includes(currentYear)
    ? currentYear
    : (dataYears.length ? Math.max(...dataYears) : currentYear);
  const normalizedYearValue = yearValue === 'current' ? String(defaultYear) : yearValue;
  const selectedYear = normalizedYearValue === 'all' ? 'all' : Number(normalizedYearValue);

  const monthOptions = [...availableMonths.values()]
    .filter(m => selectedYear === 'all' || m.year === selectedYear)
    .sort((a, b) => a.year - b.year || a.monthIndex - b.monthIndex);

  monthSelect.innerHTML = '<option value="all">Все существующие месяцы</option>' +
    monthOptions.map(m => `<option value="${m.value}">${m.label}</option>`).join('');

  if (employees.includes(employeeValue)) employeeSelect.value = employeeValue;
  if (normalizedYearValue === 'all') yearSelect.value = 'all';
  else if (years.includes(Number(normalizedYearValue))) yearSelect.value = normalizedYearValue;
  else yearSelect.value = String(defaultYear);

  // If the selected month does not exist in the chosen year, return to all available months.
  monthSelect.value = monthOptions.some(m => m.value === monthValue) ? monthValue : 'all';
}
function current() {
  const e = document.getElementById('emp').value;
  const y = document.getElementById('year').value;
  const m = document.getElementById('month').value;
  const q = document.getElementById('search').value.toLowerCase();

  return data.filter(x =>
    (e === 'all' || x.employee === e) &&
    (y === 'all' || monthParts(x.month).year === Number(y)) &&
    (m === 'all' || monthKey(x.month) === m) &&
    (!q || [x.id, x.type, x.status, x.category]
      .some(v => String(v || '').toLowerCase().includes(q)))
  );
}

function total(arr) {
  return arr.reduce((a, x) => a + (Number(x.amount) || 0), 0);
}

function by(arr, key) {
  let o = {};
  arr.forEach(x => o[x[key]] = (o[x[key]] || 0) + (Number(x.amount) || 0));
  return o;
}

function periodSummary(employee, month, category) {
  return summaries.filter(s =>
    s.employee === employee &&
    s.category === category &&
    (!month || month === 'all' || monthKey(s.month) === month)
  );
}

function sumSummaryForEmployee(emp, selectedMonth, cat) {
  const selectedYear = document.getElementById('year')?.value || 'all';
  if (selectedMonth === 'all') {
    return total(data.filter(x =>
      x.employee === emp &&
      x.category === cat &&
      (selectedYear === 'all' || monthParts(x.month).year === Number(selectedYear))
    ));
  }

  let ss = periodSummary(emp, selectedMonth, cat);

  if (ss.length) return total(ss);

  return total(data.filter(x =>
    x.employee === emp &&
    monthKey(x.month) === selectedMonth &&
    x.category === cat
  ));
}

function sumCategory(arr, category) {
  const e = document.getElementById('emp').value;
  const m = document.getElementById('month').value;

  if (m !== 'all') {
    const selectedYear = document.getElementById('year').value;
    const scopedData = selectedYear === 'all'
      ? data
      : data.filter(x => monthParts(x.month).year === Number(selectedYear));
    const employees = e === 'all'
      ? [...new Set(scopedData.map(x => x.employee).filter(Boolean))]
      : [e];

    let result = 0;

    employees.forEach(emp => {
      const ss = periodSummary(emp, m, category);

      if (ss.length) {
        result += total(ss);
      } else {
        result += total(data.filter(x =>
          x.employee === emp &&
          monthKey(x.month) === m &&
          x.category === category
        ));
      }
    });

    return result;
  }

  return total(arr.filter(x => x.category === category));
}

function destroyCharts() {
  charts.forEach(c => c.destroy());
  charts = [];
}

function chartOptions() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 1100, easing: 'easeOutQuart' },
    plugins: {
      legend: {
        labels: { color: '#d6e5ff', usePointStyle: true, pointStyle: 'circle', boxWidth: 7, padding: 13, font: { family: 'Inter', size: 10, weight: '600' } }
      },
      tooltip: {
        backgroundColor: 'rgba(5, 12, 31, .96)',
        titleColor: '#f4f8ff',
        bodyColor: '#dceaff',
        borderColor: 'rgba(83, 206, 255, .42)',
        borderWidth: 1,
        padding: 11,
        displayColors: true
      }
    },
    scales: {
      x: {
        ticks: { color: '#aebbd4', font: { family: 'Inter', size: 9 } },
        grid: { display: false }
      },
      y: {
        ticks: { color: '#aebbd4', font: { family: 'Inter', size: 9 } },
        grid: { color: '#263247' }
      }
    }
  };
}

function draw() {
  const arr = current();

  const categories = [
    'Новые проекты',
    'Закрытые проекты',
    'Кросс-продажи',
    'Оценка',
    'Наполнение'
  ];

  const totals = categories.map(c => sumCategory(arr, c));
  const counts = categories.map(c =>
    arr.filter(x => x.category === c).length
  );

  const categoryIcons = [
    '<svg viewBox="0 0 24 24"><path d="M3 8 12 3l9 5-9 5-9-5Z M3 12l9 5 9-5 M3 16l9 5 9-5"/></svg>',
    '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/></svg>',
    '<svg viewBox="0 0 24 24"><path d="M4 20V13h4v7M10 20V8h4v12M16 20V3h4v17"/></svg>',
    '<svg viewBox="0 0 24 24"><path d="m12 2 3 6 7 1-5 5 1 8-6-3-6 3 1-8-5-5 7-1 3-6Z"/></svg>',
    '<svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5Z M3 12l9 5 9-5 M3 16l9 5 9-5"/></svg>'
  ];
  const categoryClasses = ['cyan','violet','purple','gold','teal'];
  document.getElementById('kpis').innerHTML = categories.map((c, i) => `
    <div class="card kpi-card ${categoryClasses[i]}">
      <div class="kpi-icon">${categoryIcons[i]}</div>
      <div class="kpi-copy"><div class="muted">${c}</div>
      <div class="metric">${fmt(totals[i])}</div>
      <div class="small">${counts[i]} записей · сумма категории</div></div>
    </div>
  `).join('');

  const employeeNames = [...new Set(
    arr.map(x => x.employee).filter(x => x && x !== 'Анна')
  )].sort((a, b) => a.localeCompare(b, 'ru'));

  document.getElementById('people').innerHTML = employeeNames.map(emp => {
    const items = arr.filter(x => x.employee === emp);

    const sum = categories.reduce((s, c) =>
      s + sumSummaryForEmployee(
        emp,
        document.getElementById('month').value,
        c
      ), 0);

    const employeeIndex = employeeNames.indexOf(emp) % 3;
    const employeeIcons = [
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.2 3.5-6.3 8-6.3s7.2 2.1 8 6.3"/></svg>',
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M5 8c0-2.2 2.2-4 7-4s7 1.8 7 4-2.2 4-7 4-7 1.8-7 4 2.2 4 7 4 7-1.8 7-4"/></svg>',
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19V5m0 14h18M7 15l4-5 3 3 6-8"/></svg>'
    ];
    return `
      <div class="emp emp-tone-${employeeIndex}">
        <div class="emp-icon">${employeeIcons[employeeIndex]}</div>
        <div class="emp-copy"><b>${emp}</b>
        <div class="metric">${fmt(sum)}</div>
        <div class="small">
          ${items.length} строк · новые: ${items.filter(x => x.category === 'Новые проекты').length}
          · закрытые: ${items.filter(x => x.category === 'Закрытые проекты').length}
        </div></div>
        <svg class="emp-spark" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true"><path d="M1 25 C12 25 14 9 26 17 S42 29 53 15 S72 8 80 15 S91 18 99 5"/></svg>
      </div>
    `;
  }).join('') || '<div class="empty">Нет записей</div>';

  document.getElementById('rows').innerHTML = arr.slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .map(x => `
      <tr>
        <td>${x.employee}</td>
        <td>${x.month || '—'}</td>
        <td><span class="pill">${x.category}</span></td>
        <td>${x.type || x.status || '—'}</td>
        <td>
          ${x.id
            ? (/https?:\/\//.test(x.id)
              ? `<a href="${x.id}" target="_blank" rel="noopener">Открыть</a>`
              : x.id)
            : '—'}
        </td>
        <td>${x.date || '—'}</td>
        <td>${fmt(x.amount)}</td>
      </tr>
    `).join('') ||
    '<tr><td colspan="7" class="empty">Нет записей</td></tr>';

  const selectedYearForReport = document.getElementById('year').value;
  const reportSource = selectedYearForReport === 'all' ? data : data.filter(x => monthParts(x.month).year === Number(selectedYearForReport));
  const months = [...new Set(reportSource.map(x => x.month).filter(Boolean))].sort(monthSort);

  const monthlyData = months.map(m => {
    const items = reportSource.filter(x => x.month === m);

    return {
      month: m,
      total: total(items),
      breakdown: categories.map(c => ({
        category: c,
        amount: total(items.filter(x => x.category === c))
      })).filter(x => x.amount > 0),
      items
    };
  });

  const grandMonthlyTotal = monthlyData.reduce((s, m) => s + m.total, 0);

  document.getElementById('monthlyGrandTotal').textContent =
    fmt(grandMonthlyTotal);

  document.getElementById('monthlyMonthCount').textContent =
    `${monthlyData.length} ${
      monthlyData.length === 1 ? 'месяц' :
      monthlyData.length < 5 ? 'месяца' : 'месяцев'
    } в отчете`;

  document.getElementById('monthlyRows').innerHTML = monthlyData.map(m => `
    <tr>
      <td><b>${m.month}</b></td>
      <td>${fmt(m.total)}</td>
      <td>
        <div class="month-breakdown">
          ${m.breakdown.map(b => `
            <span class="category-chip">
              ${b.category} <b>${fmt(b.amount)}</b>
            </span>
          `).join('') || '<span class="monthly-empty">Нет категорий</span>'}
        </div>
      </td>
    </tr>
  `).join('') ||
  '<tr><td colspan="3" class="empty">Нет данных</td></tr>';

  document.getElementById('registerCount').textContent =
    `${arr.length} записей`;

  destroyCharts();

  if (typeof Chart !== 'undefined') {
    charts.push(new Chart(document.getElementById('categoryChart'), {
      type: 'bar',
      data: {
        labels: categories,
        datasets: [{
          label: 'Сумма по категориям',
          data: totals,
          backgroundColor: '#6388f5',
          borderRadius: 5
        }]
      },
      options: chartOptions()
    }));

    const eTotals = employeeNames.map(e =>
      categories.reduce((s, c) =>
        s + sumSummaryForEmployee(
          e,
          document.getElementById('month').value,
          c
        ), 0)
    );

    charts.push(new Chart(document.getElementById('employeeChart'), {
      type: 'bar',
      data: {
        labels: employeeNames,
        datasets: [{
          label: 'Общая сумма работ',
          data: eTotals,
          backgroundColor: [
            '#42b89a', '#8a79e6', '#e2a44c', '#6388f5'
          ],
          borderRadius: 5
        }]
      },
      options: chartOptions()
    }));

    // График загруженности: только новые проекты,
    // один столбец на сотрудника.
    const selectedMonth = document.getElementById('month').value;

    const selectedYearForWorkload = document.getElementById('year').value;
    const yearScopedData = selectedYearForWorkload === 'all'
      ? data
      : data.filter(x => monthParts(x.month).year === Number(selectedYearForWorkload));
    const yearScopedSummaries = selectedYearForWorkload === 'all'
      ? summaries
      : summaries.filter(x => monthParts(x.month).year === Number(selectedYearForWorkload));
    const workloadEmployees = [...new Set([
      ...yearScopedData.map(x => x.employee),
      ...yearScopedSummaries.map(x => x.employee)
    ].filter(name => name && name !== 'Анна'))];

    const workload = workloadEmployees.map(emp => ({
      employee: emp,
      amount: sumSummaryForEmployee(
        emp,
        selectedMonth,
        'Новые проекты'
      )
    })).sort((a, b) => b.amount - a.amount);

    charts.push(new Chart(document.getElementById('workloadChart'), {
      type: 'bar',
      data: {
        labels: workload.map(x => x.employee),
        datasets: [{
          label: 'Новые проекты',
          data: workload.map(x => x.amount),
          backgroundColor: workload.map((_, i) => [
            '#49c5ff',
            '#b27cff',
            '#46e2d1',
            '#ffbf70',
            '#6fe0a8'
          ][i % 5]),
          borderRadius: 8,
          borderSkipped: false
        }]
      },
      options: {
        ...chartOptions(),
        plugins: {
          legend: { labels: { color: '#c4d2eb' } },
          tooltip: {
            callbacks: {
              label: c => ' ' + fmt(c.raw)
            }
          }
        },
        scales: {
          x: {
            ticks: { color: '#c0cde5' },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: '#aebbd4',
              callback: value =>
                new Intl.NumberFormat('ru-RU').format(value)
            },
            grid: { color: 'rgba(123,153,194,0.16)' }
          }
        }
      }
    }));

          charts.push(new Chart(document.getElementById('monthlyChart'), {
      type: 'bar',
      data: {
        labels: monthlyData.map(x => x.month),
        datasets: categories.map((c, i) => ({
          label: c,
          data: monthlyData.map(x =>
            x.breakdown.find(b => b.category === c)?.amount || 0
          ),
          backgroundColor: [
            '#6388f5',
            '#42b89a',
            '#8a79e6',
            '#e2a44c',
            '#55b5cf'
          ][i],
          borderRadius: 4
        }))
      },
      options: {
        ...chartOptions(),
        scales: {
          x: {
            stacked: true,
            ticks: { color: '#aebbd4', font: { family: 'Inter', size: 9 } },
            grid: { display: false }
          },
          y: {
            stacked: true,
            ticks: { color: '#aebbd4', font: { family: 'Inter', size: 9 } },
            grid: { color: '#263247' }
          }
        }
      }
    }));
  }
}

async function refresh() {
  if (!initialLoadFinished) updateLoader('Загружаем данные отчёта…', 'Получаем показатели сотрудников и категории работ');
  try {
    const r = await fetch(API_URL + '?t=' + Date.now(), {
      cache: 'no-store'
    });

    if (!r.ok) throw new Error('HTTP ' + r.status);

    const p = await r.json();

    data = (p.data || []).filter(x => x.employee !== 'Анна');
    summaries = (p.summaries || []).filter(x => x.employee !== 'Анна');
    monthly = p.monthly || [];

    updateFilters();
    draw();
    if (!initialLoadFinished) finishInitialLoad();

    document.getElementById('footer').textContent =
      'Онлайн-синхронизация активна · обновлено: ' +
      new Date(p.updatedAt || Date.now()).toLocaleString('ru-RU') +
      ' · обновление каждые 5 минут';

  } catch (e) {
    document.getElementById('footer').textContent =
      'Не удалось загрузить Google Sheets. Проверьте публикацию Apps Script ' +
      'и доступ Web App. ' + e.message;
    if (!initialLoadFinished) updateLoader('Не удалось загрузить отчёт', 'Проверьте подключение к интернету и попробуйте ещё раз.', true);
  }
}

document.getElementById('emp').addEventListener('change', draw);
document.getElementById('year').addEventListener('change', () => {
  document.getElementById('month').value = 'all';
  updateFilters();
  draw();
});
document.getElementById('month').addEventListener('change', draw);
document.getElementById('search').addEventListener('input', draw);

document.getElementById('reset').onclick = () => {
  document.getElementById('emp').value = 'all';
  document.getElementById('year').value = 'current';
  updateFilters();
  document.getElementById('month').value = 'all';
  document.getElementById('search').value = '';
  draw();
};

const loaderRetry = document.getElementById('loaderRetry');
if (loaderRetry) loaderRetry.addEventListener('click', refresh);

refresh();
setInterval(refresh, REFRESH_MS);
