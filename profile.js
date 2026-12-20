// Раздел «Игроки»: личный профиль посетителя сайта по FACEIT-нику.
// Статистика и последние матчи берутся из официального открытого API FACEIT
// (https://developers.faceit.com). Ключ хранится только в браузере посетителя.
// Пока ключ не задан или сеть недоступна — показываются демо-профили (заглушки).
(function () {
  const API = "https://open.faceit.com/data/v4";
  const CS2_GAME = "5b93849d-93f5-4594-9f8e-f1594c7a53a2"; // CS2 на FACEIT
  const LS_KEY = "fusion.faceitKey";
  const LS_PRO = "fusion.profiles";
  const TTL = 10 * 60 * 1000; // кэш профиля — 10 минут

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  const ls = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    raw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setRaw(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  const MAPS_RU = {
    mirage: "Mirage", dust2: "Dust II", inferno: "Inferno", nuke: "Nuke",
    ancient: "Ancient", anubis: "Anubis", overpass: "Overpass", cache: "Cache",
    vertigo: "Vertigo", train: "Train"
  };
  const LEVEL_COLORS = ["", "#9e9e9e", "#9e9e9e", "#4caf50", "#4caf50", "#03a9f4", "#03a9f4", "#ff9800", "#ff9800", "#e91e63", "#f44336"];

  // ───────── Демо-профили (плейсхолдеры). Замени данные на реальные или просто
  // удали запись — после добавления API-ключа подтянется живая статистика FACEIT.
  const DEMO = window.PLAYER_DEMO || [
    {
      nick: "F1UZZIX", level: 7, elo: 1450,
      stats: { kd: "1,18", hs: "48%", wr: "55%", games: 214, kpr: "0,74", mvp: "1,9" },
      matches: [
        { map: "Mirage", score: "13:7", win: true, when: "пример: вчера 21:40" },
        { map: "Inferno", score: "10:13", win: false, when: "пример: вчера 20:10" },
        { map: "Ancient", score: "13:11", win: true, when: "пример: 2 дня назад" }
      ],
      note: "Здесь будет твоя статистика с FACEIT — добавь API-ключ в настройках раздела."
    },
    {
      nick: "Kirill", level: 8, elo: 1780,
      stats: { kd: "1,31", hs: "41%", wr: "58%", games: 187, kpr: "0,81", mvp: "2,3" },
      matches: [
        { map: "Nuke", score: "13:5", win: true, when: "пример: сегодня 19:00" },
        { map: "Anubis", score: "8:13", win: false, when: "пример: сегодня 17:30" }
      ],
      note: "Демо-данные. Замени на реальные или дождись подключения FACEIT API."
    }
  ];
  if (!window.PLAYER_DEMO) window.PLAYER_DEMO = DEMO;

  const saved = () => ls.get(LS_PRO) || [];
  const save = list => ls.set(LS_PRO, list);
  const getKey = () => (window.FACEIT_API_KEY || ls.raw(LS_KEY) || "").trim();

  let busy = false, lastError = "";

  async function api(path) {
    const key = getKey();
    if (!key) { const e = new Error("nokey"); e.code = "nokey"; throw e; }
    const r = await fetch(API + path, { headers: { Authorization: "Bearer " + key } });
    if (r.status === 401 || r.status === 403) { const e = new Error("badkey"); e.code = "badkey"; throw e; }
    if (r.status === 404) { const e = new Error("notfound"); e.code = "notfound"; throw e; }
    if (r.status === 429) { const e = new Error("rate"); e.code = "rate"; throw e; }
    if (!r.ok) { const e = new Error("http" + r.status); e.code = "http"; throw e; }
    return r.json();
  }

  const num = v => (v === undefined || v === null || isNaN(+v)) ? null : +v;
  const fmt = (v, d = 2) => v === null ? "—" : (+v).toFixed(d).replace(".", ",");

  // Живые данные FACEIT для ника; результат нормализуем в формат демо-карточки.
  async function faceitProfile(nick) {
    const found = await api("/players?nickname=" + encodeURIComponent(nick));
    const p = (found && found.payload && found.payload[0]) || null;
    if (!p) { const e = new Error("notfound"); e.code = "notfound"; throw e; }
    const guid = p.player_id;
    let skill = {}, hist = [], statsArr = [];
    try { skill = (await api("/skill-level/v2/players/" + guid + "/games/" + CS2_GAME)) || {}; } catch (e) {}
    try { statsArr = (await api("/players/" + guid + "/stats?game=" + CS2_GAME))?.payload || []; } catch (e) {}
    try { hist = (await api("/players/" + guid + "/history?game=" + CS2_GAME + "&page=0&limit=10"))?.items || []; } catch (e) {}

    const mode5 = statsArr.find(s => s.game_mode === "5v5" && s.game_type === "ranked")
      || statsArr.find(s => s.game_mode === "5v5") || statsArr[0] || {};
    const core = mode5.core || mode5.sums || mode5.stats || {};
    const avg = core.average || mode5.average || {};
    const kills = num(core.kills) ?? num(avg.kills), deaths = num(core.deaths) ?? num(avg.deaths);
    const wins = num(core.rounds_won) ?? num(core.wins), losses = num(core.rounds_lost) ?? num(core.losses);
    const games = num(mode5.total_matches) ?? num(core.total_matches);
    const kd2 = (num(avg.kills_avg) && num(avg.deaths_avg)) ? num(avg.kills_avg) / num(avg.deaths_avg)
      : (kills !== null && deaths ? kills / deaths : null);
    const wr = (wins !== null && (wins + losses)) ? 100 * wins / (wins + losses) : null;

    const matches = hist.map(g => {
      const x = g.game || g;
      const sum = x.sum || x.score || [];
      const cr = (x.cr || x.result || "").toLowerCase();
      const win = cr.startsWith("w") ? true : cr.startsWith("l") ? false : null;
      return {
        map: MAPS_RU[x.cmp || x.map] || x.cmp || x.map || "—",
        score: Array.isArray(sum) && sum.length === 2 ? sum[0] + ":" + sum[1] : (x.score ? String(x.score) : "—"),
        win,
        when: x.timestamp ? new Date(+x.timestamp || x.timestamp).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""
      };
    });

    return {
      nick: p.nickname || nick,
      avatar: p.avatar || "",
      country: (p.country || "").toUpperCase(),
      level: num(skill.level), elo: num(skill.elo),
      stats: {
        kd: fmt(kd2), hs: num(core.hs_percentage) !== null ? Math.round(num(core.hs_percentage)) + "%" : (num(avg.headshot_percentage) !== null ? Math.round(num(avg.headshot_percentage)) + "%" : "—"),
        wr: wr !== null ? Math.round(wr) + "%" : "—",
        games: games !== null ? String(games) : "—",
        kpr: fmt(num(core.KPR) ?? num(avg.kpr), 2), mvp: fmt(num(core.MVP) ?? num(avg.mvp), 1)
      },
      matches,
      live: true,
      url: "https://www.faceit.com/players/" + guid
    };
  }

  // ───────── Рендер ─────────
  function lvBadge(l, elo) {
    if (!l) return "";
    const c = LEVEL_COLORS[l] || "#9e9e9e";
    return `<span class="lvb" style="--lvc:${c}">LV${esc(l)}<small>${elo ? esc(elo) + " ELO" : ""}</small></span>`;
  }
  function cardHtml(pr, savedEntry) {
    const demo = !pr.live;
    const av = pr.avatar ? `<img src="${esc(pr.avatar)}" alt="" loading="lazy">` : `<span class="avf">${esc((pr.nick || "?").slice(0, 2).toUpperCase())}</span>`;
    return `<div class="procard${demo ? " demo" : ""}" data-nick="${esc(pr.nick)}">
      <a href="#player/${encodeURIComponent(pr.nick)}">${av}
        <b>${esc(pr.nick)}</b>
        ${lvBadge(pr.level, pr.elo)}
        <div class="qstat"><span><i>K/D</i><b>${esc(pr.stats?.kd ?? "—")}</b></span><span><i>WR</i><b>${esc(pr.stats?.wr ?? "—")}</b></span><span><i>Игр</i><b>${esc(pr.stats?.games ?? "—")}</b></span></div>
      </a>
      ${demo ? `<small class="demotag">демо-данные</small>` : ""}
      ${savedEntry ? `<button class="pdel" data-del="${esc(pr.nick)}" aria-label="Удалить профиль ${esc(pr.nick)}">✕</button>` : ""}
    </div>`;
  }

  function matchesTable(pr) {
    if (!pr.matches || !pr.matches.length) return `<div class="pempty">Матчи пока не подтянулись${pr.live ? "" : " — это заглушка, добавь API-ключ для живых данных"}.</div>`;
    return `<table class="pmatch"><thead><tr><th>Карта</th><th>Счёт</th><th>Итог</th><th>Когда</th></tr></thead><tbody>${
      pr.matches.map(m => `<tr><td>${esc(m.map)}</td><td><b>${esc(m.score)}</b></td>
        <td>${m.win === null ? "—" : m.win ? '<span class="pw">Победа</span>' : '<span class="pl">Поражение</span>'}</td><td>${esc(m.when || "")}</td></tr>`).join("")
    }</tbody></table>`;
  }

  function shell(html) {
    const v = document.getElementById("proView");
    v.innerHTML = html;
    bind(v);
  }

  function renderList() {
    window.__site && window.__site.setView("player");
    const list = saved();
    const key = getKey();
    const cards = list.map(e => cardHtml(e.data || { nick: e.nick }, true)).join("")
      + (!list.length ? DEMO.map(d => cardHtml(d)).join("") : "");
    shell(`
    <div class="teamhead"><h2>Игроки</h2><p>Введи свой FACEIT-ник — сайт соберёт профиль: уровень, статистику и последние матчи. Профили хранятся в этом браузере.</p></div>
    <form class="proform" id="pform">
      <input id="pnick" placeholder="FACEIT ник, например sh1ro" autocomplete="off" aria-label="FACEIT ник">
      <button type="submit" id="pbtn">${key ? "Создать профиль" : "Создать профиль (демо)"}</button>
      <button type="button" class="ghost" id="pkey" aria-label="Настроить API-ключ">⚙ ключ API</button>
    </form>
    ${key ? "" : `<div class="pnotice">Живая статистика отключена: для доступа к FACEIT API нужен бесплатный личный ключ (developers.faceit.com → твой аккаунт → API key). Вставь его через «⚙ ключ API» — он сохранится только в твоём браузере. Сейчас показаны демо-профили.</div>`}
    ${lastError ? `<div class="perror" id="perr">${esc(lastError)} <button class="ghost" id="pcloseerr">скрыть</button></div>` : ""}
    <div class="players proflex">${cards}</div>
    ${list.length ? `<div class="pdemohint"><a href="#player-demo">Смотреть демо-профили →</a></div>` : ""}`);
  }

  async function renderProfile(nick) {
    window.__site && window.__site.setView("player");
    shell(`
    <a class="back" href="#player">← Все профили</a>
    <div class="proload" id="proload">Загружаем профиль ${esc(nick)} с FACEIT…</div>`);
    const v = document.getElementById("proView");

    let pr = null;
    const entry = saved().find(e => e.nick.toLowerCase() === nick.toLowerCase());
    if (entry && entry.data) pr = entry.data;
    const fresh = entry && entry.data && entry.data.ts && (Date.now() - entry.data.ts < TTL);

    if (!fresh) {
      try {
        const live = await faceitProfile(nick);
        live.ts = Date.now();
        pr = live;
        const list = saved().filter(e => e.nick.toLowerCase() !== nick.toLowerCase());
        list.unshift({ nick: live.nick, data: live });
        save(list);
      } catch (e) {
        if (entry && entry.data) { /* показываем кэш */ }
        else if (e.code === "nokey") {
          pr = DEMO.find(d => d.nick.toLowerCase() === nick.toLowerCase())
            || { nick, stats: { kd: "—", wr: "—", games: "—" }, matches: [], note: "Профиль создан без API-ключа. Заполни данные вручную в PLAYER_DEMO (profile.js) или добавь ключ — и статистика подтянется сама." };
          pr.live = false;
        } else {
          const msg = { badkey: "FACEIT отклонил API-ключ — проверь его в «⚙ ключ API».", notfound: "Игрок с таким ником на FACEIT не найден.", rate: "Слишком много запросов к FACEIT — попробуй через минуту." }[e.code] || "Не удалось получить данные FACEIT (" + e.message + ").";
          v.innerHTML = `<a class="back" href="#player">← Все профили</a>
            <div class="teamhead"><h2>${esc(nick)}</h2></div>
            <div class="perror">${esc(msg)}</div>
            <p><button class="ghost" id="pretry">Повторить</button></p>`;
          bind(v);
          document.getElementById("pretry") && (document.getElementById("pretry").onclick = () => renderProfile(nick));
          return;
        }
      }
    }
    if (!pr) return;
    const av = pr.avatar ? `<img src="${esc(pr.avatar)}" alt="Аватар ${esc(pr.nick)}">` : `<span class="avf big">${esc((pr.nick || "?").slice(0, 2).toUpperCase())}</span>`;
    const s = pr.stats || {};
    v.innerHTML = `
    <a class="back" href="#player">← Все профили</a>
    <div class="prohead card">
      ${av}
      <div class="phinfo">
        <h2>${esc(pr.nick)} ${lvBadge(pr.level, pr.elo)}${pr.live ? "" : ' <span class="demotag inline">демо-данные</span>'}</h2>
        ${pr.country ? `<p class="pcountry">${esc(pr.country)}</p>` : ""}
        ${pr.note ? `<p class="pnote">${esc(pr.note)}</p>` : ""}
      </div>
      <div class="phact">
        ${pr.url ? `<a href="${esc(pr.url)}" target="_blank" rel="noopener">Страница на FACEIT ↗</a>` : ""}
        <button class="ghost" id="pupd">Обновить</button>
        <button class="ghost danger" data-del="${esc(pr.nick)}">Удалить профиль</button>
      </div>
    </div>
    <div class="pstats">
      <div><i>K / D</i><b>${esc(s.kd ?? "—")}</b></div>
      <div><i>Хедшоты</i><b>${esc(s.hs ?? "—")}</b></div>
      <div><i>Winrate</i><b>${esc(s.wr ?? "—")}</b></div>
      <div><i>Матчей</i><b>${esc(s.games ?? "—")}</b></div>
      <div><i>KPR</i><b>${esc(s.kpr ?? "—")}</b></div>
      <div><i>MVP</i><b>${esc(s.mvp ?? "—")}</b></div>
    </div>
    <section class="block"><h3>Последние матчи</h3>${matchesTable(pr)}</section>
    <div class="others"><h3>Профили</h3><div class="orow">${(saved().map(e => e.nick).concat(saved().length ? [] : DEMO.map(d => d.nick))).map(n => `<a href="#player/${encodeURIComponent(n)}"${n.toLowerCase() === nick.toLowerCase() ? ' aria-current="page"' : ""}><span class="avf sm">${esc((n || "?").slice(0, 2).toUpperCase())}</span><span>${esc(n)}</span></a>`).join("")}</div></div>`;
    bind(v);
    const up = document.getElementById("pupd");
    if (up) up.onclick = () => { save(saved().filter(e => e.nick.toLowerCase() !== nick.toLowerCase())); renderProfile(nick); };
  }

  function renderDemoAll() {
    window.__site && window.__site.setView("player");
    shell(`
    <a class="back" href="#player">← Все профили</a>
    <div class="teamhead"><h2>Демо-профили</h2><p>Образцы карточек, которые видит посетитель до подключения FACEIT API. Структура данных — <code>PLAYER_DEMO</code> в <code>profile.js</code>: заполнишь реальными цифрами в любой момент.</p></div>
    <div class="players proflex">${DEMO.map(d => cardHtml(d)).join("")}</div>`);
  }

  function bind(root) {
    const form = root.querySelector("#pform");
    if (form) form.onsubmit = async ev => {
      ev.preventDefault();
      if (busy) return;
      const nick = (document.getElementById("pnick").value || "").trim();
      if (!nick) return;
      busy = true; lastError = "";
      renderProfile(nick).finally(() => { busy = false; });
    };
    const kb = root.querySelector("#pkey");
    if (kb) kb.onclick = () => {
      const cur = getKey();
      const v2 = prompt("FACEIT API-ключ (developers.faceit.com → профиль → Developer Settings → API key). Оставь пустым, чтобы сбросить.", cur ? "••••" : "");
      if (v2 === null) return;
      const nk = v2.trim() === "••••" ? cur : v2.trim();
      if (nk) ls.setRaw(LS_KEY, nk); else try { localStorage.removeItem(LS_KEY); } catch (e) {}
      renderList();
    };
    const ce = root.querySelector("#pcloseerr");
    if (ce) ce.onclick = () => { lastError = ""; renderList(); };
    root.querySelectorAll("[data-del]").forEach(b => b.onclick = ev => {
      ev.preventDefault(); ev.stopPropagation();
      save(saved().filter(e => e.nick.toLowerCase() !== b.dataset.del.toLowerCase()));
      renderList();
    });
    root.querySelectorAll(".procard a").forEach(a => { /* переход через hash — обрабатывает route */ });
  }

  window.PLAYERS = {
    render(hash) {
      const parts = hash.split("/");
      if (parts[1] === "demo") return renderDemoAll();
      if (parts[1]) return renderProfile(decodeURIComponent(parts[1]));
      return renderList();
    },
    _faceit: faceitProfile, _demo: DEMO
  };
})();
