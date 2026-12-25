/* ربط اللعبة: المضيف يشغّل منطق اللعبة، والباقون يرسلون حركاتهم ويستلمون الحالة. */
(() => {
  const O = WanneshaaOnline, base = { createRoom, joinRoom, renderLobby, members, confirmRoles, acceptClue, reveal, passTurn, useAbility, startGame };
  let on = false, host = false, info = null, last = '';
  const fail = e => alert(e.message || e);
  const nameOf = id => info.players.find(p => p.id === id)?.name;
  O.connect(location.origin);

  members = t => !on ? base.members(t) : info.players.filter(p => isCoop() ? t === 'navy' : p.team === t).map(p => p.name);

  createRoom = () => {
    if (!playerName) return requireName('create');
    if ($('mode').value === 'ai') return base.createRoom();
    base.createRoom();
    const settings = { ...room };
    O.createRoom({ playerName, roomName: room.name, mode: room.mode, settings }).then(r => {
      on = host = true; info = r.room; room.code = r.room.code; renderLobby();
    }).catch(fail);
  };
  joinRoom = () => {
    if (!playerName) return requireName('join');
    O.joinRoom($('joinCode').value.trim(), playerName).then(r => {
      on = true; host = false; info = r.room; room = { ...r.room.settings, code: r.room.code };
      match = null; renderLobby(); show('lobby');
    }).catch(fail);
  };
  renderLobby = () => {
    base.renderLobby();
    if (!on) return;
    const ed = $('rosterEditor'); ed.style.display = host && room.mode === 'teams' ? 'block' : 'none';
    ed.innerHTML = info.players.map(p => `<div class="roster-item"><span>${escapeHtml(p.name)}</span><select data-id="${p.id}">${['navy','wine'].map(t => `<option value="${t}" ${p.team === t ? 'selected' : ''}>${escapeHtml(teamName(t))}</option>`).join('')}</select></div>`).join('');
    ed.querySelectorAll('select').forEach(s => s.onchange = () => O.setTeam(s.dataset.id, s.value).catch(fail));
    $('readyBtn').style.display = 'none'; $('startBtn').disabled = !host;
    $('lobbyMessage').textContent = host ? 'دز رمز الغرفة لأصدقائك، وبعد ما يدخلون اضغط بدء.' : 'بانتظار المضيف يبدأ اللعبة.';
  };
  startGame = () => { if (on) { if (!host) return; ready = true; } base.startGame(); };
  O.on('room', r => {
    if (!on) return;
    info = r; host = r.hostId && host; last = '';
    if (!match) renderLobby();
  });

  confirmRoles = () => { if (on && !host) return; base.confirmRoles(); if (on && match) { match.multiHuman = false; match.holder = playerName; match.pending = false; render(); } };

  // حركات الضيف تنرسل للمضيف بدل ما تنفذ محلياً
  acceptClue = (word, num) => on && !host ? O.sendAction('clue', { word, num }).catch(fail) : base.acceptClue(word, num);
  reveal = () => on && !host ? O.sendAction('select', { selected: match.selected }).catch(fail) : base.reveal();
  passTurn = () => on && !host ? O.sendAction('pass').catch(fail) : base.passTurn();
  useAbility = (type, team) => {
    if (!on || host) return base.useAbility(type, team);
    if (type !== 'hint') O.sendAction('ability', { type, team }).catch(fail);
  };
  $('clueSubmit').onclick = () => setGameClue();
  $('passBtn').onclick = () => passTurn();

  O.on('action', ({ action, data, by }) => {
    const who = nameOf(by);
    if (!host || !match || !who || !['clue','guess'].includes(match.phase) || match.busy || who !== actor()) return;
    match.holder = who;
    if (action === 'clue' && match.phase === 'clue') base.acceptClue(String(data.word).slice(0, 40), Math.min(5, Math.max(1, +data.num || 1)));
    if (action === 'select' && match.phase === 'guess') {
      match.selected = [...new Set(data.selected)].filter(i => match.cards[i] && !match.cards[i].revealed).slice(0, maxGuesses() - match.guesses);
      if (match.selected.length) base.reveal();
    }
    if (action === 'pass' && match.phase === 'guess') base.passTurn();
    if (action === 'ability' && data.team === match.turn && ['again','save'].includes(data.type) && match.abilities[data.team][data.type] && !(data.type === 'again' && isCoop())) {
      match.abilities[data.team][data.type]--; match[data.type][data.team] = true;
    }
    match.holder = playerName; render();
  });

  // المضيف ينشر الحالة كلما تغيرت
  setInterval(() => {
    if (!on || !host || !match) return;
    const state = { room, msg: $('gameMessage').textContent, match: { ...match, targets: [], selected: match.selected || [], holder: null } };
    const s = JSON.stringify(state);
    if (s !== last) { last = s; O.publishState(JSON.parse(s)).catch(() => { last = ''; }); }
  }, 400);

  O.on('state', ({ state }) => {
    if (!on || host) return;
    const old = match, m = state.match;
    room = state.room;
    const same = old && old.phase === m.phase && old.turn === m.turn && old.guesses === m.guesses && old.round === m.round;
    match = { ...m, holder: playerName, pending: false, multiHuman: false, targets: same && old.targets || new Set(), selected: same && m.phase === 'guess' && !m.busy ? old.selected : m.selected };
    if (m.phase === 'roles') {
      showRoles(); $('rrConfirm').disabled = true; $('rrRuleNote').textContent = 'المضيف يختار الأدوار...'; return;
    }
    const root = $('cards'), sig = m.cards.map(c => c.key).join('|');
    if (root.dataset.sig !== sig) {
      root.dataset.sig = sig; root.dataset.count = m.cards.length; root.innerHTML = '';
      m.cards.forEach((c, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'card';
        b.innerHTML = `<span class="word">${escapeHtml(c.word)}</span><span class="art">${escapeHtml(c.art)}</span>`;
        b.onclick = () => toggleCard(i); root.appendChild(b);
      });
    }
    if (!$('board').classList.contains('active')) { closeModal(); show('board'); }
    $('gameMessage').textContent = state.msg; render();
  });
})();
