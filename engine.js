/* Motore di calcolo del pianificatore. Funzioni pure: nessun accesso al DOM. */
(function (root) {
  'use strict';

  // ---------- date locali (mai toISOString) ----------
  const pad = n => String(n).padStart(2, '0');
  const ds = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
  const diffDays = (a, b) => Math.round((pd(b) - pd(a)) / 864e5); // b - a
  const dow = s => pd(s).getDay(); // 0 = domenica
  const tmin = t => { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
  const today = () => ds(new Date());

  // ---------- costanti del modello (tutte visibili nella pagina "Come stimiamo") ----------
  const K = {
    minPerPage: [2, 3, 4.5, 6.5, 9],            // difficoltà testo 1..5: minuti a pagina per una lettura attenta
    familiarity: { 1: 1.3, 2: 1.15, 3: 1, 4: 0.85 }, // nuova, poca, discreta, buona
    pace: { no: 1, avolte: 1.15, spesso: 1.3 },   // "leggere ti richiede più tempo?"
    session: { no: [50, 10], avolte: [40, 10], spesso: [25, 5] }, // concentrazione: [studio, pausa]
    depthCore: [0.85, 0.92, 1, 1.1, 1.2],         // profondità 1..5: fattore sullo studio di base
    depthReviews: [1, 1, 2, 3, 3],                // ripetizioni distanziate per argomento
    reviewGap: [1, 3, 7],                         // giorni dopo il passo precedente
    reviewCoef: [0.4, 0.3, 0.2],
    exerciseHours: [2, 4, 6, 9, 12],
    simulations: [1, 1, 2, 2, 3],
    weight: { alta: 3, media: 2, bassa: 1 },
    othersNotes: 1.2,
    slide: { complete: 0.4, sintetiche: 0.6 }, // minuti a slide = minuti a pagina × fattore
    chunkSlides: 30,
    chunkPages: 15,
    minPiece: 10
  };

  const METHODS = [
    ['lettura1', 'Prima lettura'],
    ['evidenziatura', 'Evidenziatura'],
    ['comprensione', 'Comprensione'],
    ['lettura2', 'Seconda lettura'],
    ['schemi', 'Schemi'],
    ['flashcard', 'Flashcard'],
    ['ripetizioni', 'Ripetizioni distanziate'],
    ['ripassoAttivo', 'Ripasso attivo'],
    ['esercitazione', 'Esercitazione scritta'],
    ['simulazione', "Simulazione d'esame"],
    ['ripassoFinale', 'Ripasso finale']
  ];
  const ACTIVE_RECALL = ['ripetizioni', 'flashcard', 'ripassoAttivo', 'esercitazione', 'simulazione'];

  // Tipo di prova scelto dallo studente, tra quelli possibili per scuola, università o esame singolo.
  // Dati vecchi o combinazioni impossibili: a scuola verifica, altrove esame.
  const TESTS_BY_KIND = { scuola: ['verifica', 'interrogazione', 'esame'], uni: ['esame', 'esonero'], singolo: ['esame'] };
  function testsFor(kind) { return TESTS_BY_KIND[kind] || TESTS_BY_KIND.uni; }
  function testOf(exam) {
    const t = exam && exam.test, ok = testsFor(exam && exam.kind);
    return ok.includes(t) ? t : ok[0];
  }
  // La profondità consigliata ha una base solo per gli esami universitari (CFU).
  function cfuBased(exam) { return exam.kind === 'uni' && testOf(exam) === 'esame' && +exam.cfu > 0; }
  function simLabel(exam) { return { esame: "Simulazione d'esame", esonero: "Simulazione dell'esonero", verifica: 'Verifica di prova', interrogazione: 'Interrogazione simulata' }[testOf(exam)]; }

  function suggestDepth(exam) {
    if (!cfuBased(exam)) return 3;
    const c = +exam.cfu;
    return c <= 4 ? 2 : c <= 6 ? 3 : c <= 9 ? 4 : 5;
  }

  // ---------- tempo disponibile ----------
  function commitmentsOn(profile, date) {
    return (profile.commitments || []).filter(c =>
      c.repeat === 'once' ? c.date === date
        : (c.days || []).includes(dow(date)) && (!c.from || date >= c.from) && (!c.to || date <= c.to));
  }

  function freeMinutes(profile, date) {
    const wake = tmin(profile.wake || '07:30');
    const end = wake + (24 - (+profile.sleep || 8)) * 60;
    const busy = [];
    if (profile.lunchFrom) busy.push([tmin(profile.lunchFrom), tmin(profile.lunchTo)]);
    if (profile.dinnerFrom) busy.push([tmin(profile.dinnerFrom), tmin(profile.dinnerTo)]);
    commitmentsOn(profile, date).forEach(c => busy.push([tmin(c.start), tmin(c.end)]));
    const iv = busy.map(([a, b]) => [Math.max(a, wake), Math.min(b, end)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    let used = 0, cur = null;
    for (const [a, b] of iv) {
      if (!cur || a > cur[1]) { if (cur) used += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b);
    }
    if (cur) used += cur[1] - cur[0];
    return Math.max(0, end - wake - used);
  }

  // minuti di studio effettivo (pause escluse) per una data
  function capacity(profile, date) {
    if ((profile.restDays || []).includes(dow(date))) return 0;
    const free = freeMinutes(profile, date);
    const share = (profile.share ?? 60) / 100;
    let gross = Math.min(free * share, (+profile.maxHours || 6) * 60);
    const [s, p] = K.session[profile.concentration || 'no'];
    const [s2, p2] = profile.shortSessions === 'spesso' ? K.session.spesso : profile.shortSessions === 'avolte' ? K.session.avolte : [s, p];
    const ses = Math.min(s, s2), pau = Math.min(ses, Math.max(p, p2));
    let net = gross * ses / (ses + pau) + (+profile.extraMin || 0);
    return Math.max(0, Math.round(net / 5) * 5);
  }

  function sessionOf(profile) {
    const a = K.session[profile.concentration || 'no'], b = K.session[profile.shortSessions || 'no'];
    return a[0] <= b[0] ? a : b;
  }

  // ---------- argomenti e attività ----------
  function units(exam) {
    const out = [];
    (exam.materials || []).forEach(m => {
      const diff = Math.min(5, Math.max(1, +m.difficulty || 3));
      let mpp = K.minPerPage[diff - 1] * (m.kind === 'appunti' && m.others ? K.othersNotes : 1) * (m.kind === 'slide' ? K.slide[m.slideType || 'complete'] : 1);
      const isS = m.kind === 'slide', step = isS ? K.chunkSlides : K.chunkPages;
      const chs = (m.chapters || []).filter(c => +c.pages > 0);
      const prog = (exam.program || []).filter(x => x && String(x.name || '').trim());
      if (chs.length) chs.forEach(c => out.push({ id: m.id + '.' + c.id, name: c.name, mat: m.title, pages: +c.pages, mpp, weight: c.weight || 'media' }));
      else if (prog.length && +m.pages > 0) {
        // Programma dell'esame: le pagine del materiale si dividono tra gli argomenti in base al peso (alta 3, media 2, bassa 1).
        const W = { alta: 3, media: 2, bassa: 1 }, tot = prog.reduce((a, x) => a + (W[x.weight] || 2), 0);
        prog.forEach(x => {
          const P = Math.max(1, Math.round(+m.pages * (W[x.weight] || 2) / tot)), n = Math.ceil(P / step);
          for (let k = 0; k < n; k++) {
            const pg = k < n - 1 ? step : P - step * (n - 1);
            out.push({ id: m.id + '.' + x.id + (n > 1 ? '.' + (k + 1) : ''), name: x.name + (n > 1 ? ' (' + (k + 1) + '/' + n + ')' : ''), mat: m.title, pages: pg, mpp, weight: x.weight || 'media' });
          }
        });
      } else {
        const P = +m.pages || 0;
        for (let p = 1; p <= P; p += step) {
          const q = Math.min(P, p + step - 1);
          out.push({ id: m.id + '.p' + p, name: (isS ? 'slide ' : 'pp. ') + p + '–' + q, mat: m.title, pages: q - p + 1, mpp, weight: 'media' });
        }
      }
    });
    return out;
  }

  function factor(profile, exam) {
    return (K.familiarity[exam.familiarity || 3]) * K.pace[profile.readSlow || 'no'] * (+exam.calib || 1);
  }

  // Ultimo giorno di studio: un giorno scelto dallo studente (prima della prova) oppure la prova meno i giorni cuscinetto.
  function deadlineOf(exam) {
    const en = exam.end || {};
    if (en.mode === 'data' && en.date && en.date < exam.date) return en.date;
    return addDays(exam.date, -(+exam.buffer || 0) - 1);
  }

  function window_(exam, from) {
    const deadline = deadlineOf(exam);
    let start = from;
    const st = exam.start || { mode: 'oggi' };
    if (st.mode === 'data' && st.date) start = st.date;
    if (st.mode === 'giorni' && st.days) start = addDays(deadline, -(+st.days) + 1);
    if (st.mode === 'consigliato' && exam._suggestedStart) start = exam._suggestedStart;
    if (start < from) start = from;
    return { start, deadline };
  }

  // Genera le attività di un esame. Ogni attività: {id, exam, unit, kind, label, min, pred, gap, earliest, weight}
  function tasks(profile, exam, from) {
    const M = exam.methods || {};
    const d = Math.min(5, Math.max(1, +exam.depth || 3));
    const f = factor(profile, exam) * K.depthCore[d - 1];
    const { start, deadline } = window_(exam, from);
    const period = Math.max(1, diffDays(start, deadline) + 1);
    let us = units(exam);
    // fase finale: abbastanza giorni per ripasso finale e simulazioni, almeno 3, al massimo metà periodo
    const Utot = us.reduce((s, u) => s + u.pages * u.mpp * f, 0);
    const F = (M.ripassoFinale ? 0.25 * Utot : 0) + (M.simulazione ? 120 * K.simulations[d - 1] : 0);
    let capSum = 0, nd = 0;
    for (let x = start; x <= deadline; x = addDays(x, 1)) { const c = capacity(profile, x); if (c) { capSum += c; nd++; } }
    const avg = nd ? capSum / nd : 120;
    const fd = Math.min(Math.max(3, Math.round(period * 0.2), Math.ceil(F / (avg * 0.6) * 7 / 6)), Math.max(3, Math.floor(period / 2)));
    const finalStart = addDays(deadline, -fd + 1);
    const out = [];
    if (exam.order === 'peso') us = us.slice().sort((a, b) => K.weight[b.weight] - K.weight[a.weight]);
    us.forEach(u => {
      const U = u.pages * u.mpp * f;
      let prev = null;
      const add = (kind, label, coef, gap = 0, earliest = null) => {
        const t = { id: exam.id + ':' + u.id + ':' + kind, exam: exam.id, unit: u.id, unitName: u.name, mat: u.mat, kind, label, min: Math.max(5, Math.round(U * coef)), pred: prev, gap, earliest, weight: u.weight };
        out.push(t); prev = t.id; return t;
      };
      if (M.lettura1 !== false) add('lettura1', 'Prima lettura' + (M.evidenziatura ? ' + evidenziatura' : ''), 1 + (M.evidenziatura ? 0.15 : 0));
      if (M.comprensione) add('comprensione', 'Comprensione', 0.4);
      if (M.lettura2) add('lettura2', 'Seconda lettura', 0.6, 1);
      if (M.schemi || M.flashcard) add('schemi', [M.schemi && 'Schemi', M.flashcard && 'flashcard'].filter(Boolean).join(' e '), (M.schemi ? 0.5 : 0) + (M.flashcard ? 0.2 : 0));
      if (M.ripetizioni || M.flashcard) {
        for (let i = 0; i < K.depthReviews[d - 1]; i++)
          add('rip' + (i + 1), (M.ripetizioni ? 'Ripetizione' : 'Ripasso flashcard') + ' ' + (i + 1), M.ripetizioni ? K.reviewCoef[i] : 0.1, K.reviewGap[i]);
      }
      if (M.ripassoAttivo) add('attivo', 'Ripasso attivo (senza guardare)', 0.3, 2);
      if (M.ripassoFinale) add('finale', 'Ripasso finale', 0.25, 1, finalStart);
    });
    if (M.esercitazione) {
      const h = K.exerciseHours[d - 1] * K.familiarity[exam.familiarity || 3];
      const n = Math.max(1, Math.round(h));
      const ex0 = addDays(start, Math.round(period * 0.3));
      for (let i = 0; i < n; i++) out.push({ id: exam.id + ':ex:' + (i + 1), exam: exam.id, unit: 'ex', unitName: 'Esercizi', kind: 'ex', label: 'Esercitazione scritta ' + (i + 1), min: Math.round(h * 60 / n), pred: null, gap: 0, earliest: ex0, weight: 'alta' });
    }
    if (M.simulazione) {
      const n = K.simulations[d - 1];
      for (let i = 0; i < n; i++) out.push({ id: exam.id + ':sim:' + (i + 1), exam: exam.id, unit: 'sim', unitName: 'Simulazione', kind: 'sim', label: simLabel(exam) + ' ' + (i + 1), min: 120, pred: i ? exam.id + ':sim:' + i : null, gap: 1, earliest: finalStart, weight: 'alta' });
    }
    return out;
  }

  function lastPhaseHasRecall(exam) {
    const M = exam.methods || {};
    return ACTIVE_RECALL.some(k => M[k]);
  }

  // ---------- pianificazione ----------
  // log: { taskId: {planned, actual, last} } minuti già fatti
  function schedule(profile, exams, log, from, opts = {}) {
    log = log || {};
    const active = exams.filter(e => e.date && e.date > from);
    const W = {}, T = {}, rem = {}, fin = {}, byExam = {};
    // pausa voluta (piano a fasi)
    const paused = (e, d) => e.pause && e.pause.from && e.pause.to && d >= e.pause.from && d <= e.pause.to;
    active.forEach(e => {
      if ((e.start || {}).mode === 'consigliato') e._suggestedStart = suggestStart(profile, e, from, log);
      W[e.id] = window_(e, from);
      const ts = tasks(profile, e, from);
      // scadenza interna di ogni attività: la scadenza dell'esame meno gli intervalli dei passi che la seguono
      const next = {}; ts.forEach(t => { if (t.pred) next[t.pred] = t; });
      const dueOf = t => { if (t._due) return t._due; const n = next[t.id]; t._due = n ? addDays(dueOf(n), -(n.gap || 0)) : W[e.id].deadline; if (t._due < from) t._due = from; return t._due; };
      ts.forEach(dueOf);
      ts.forEach((t, i) => t._i = i);
      ts.sort((a, b) => (a._due < b._due ? -1 : a._due > b._due ? 1 : a._i - b._i));
      byExam[e.id] = ts.map(t => {
        const done = (log[t.id] || {}).planned || 0;
        rem[t.id] = Math.max(0, t.min - done);
        if (rem[t.id] === 0) fin[t.id] = (log[t.id] || {}).last || addDays(from, -1);
        T[t.id] = t; return t;
      });
    });
    const lastDay0 = active.reduce((m, e) => (addDays(e.date, -1) > m ? addDays(e.date, -1) : m), from);
    let lastDay = active.reduce((m, e) => (addDays(e.date, -1) > m ? addDays(e.date, -1) : m), from);
    if ((opts.open || []).length) lastDay = addDays(lastDay, 365);
    const horizon = opts.horizon || lastDay;
    const days = {}, capOf = {};
    for (let d = from; d <= horizon; d = addDays(d, 1)) capOf[d] = capacity(profile, d);
    const remOf = id => byExam[id].reduce((s, t) => s + rem[t.id], 0);
    const capLeft = (e, d, D) => { let s = 0; for (let x = d; x <= (D || W[e.id].deadline); x = addDays(x, 1)) if (!paused(e, x)) s += capOf[x] || 0; return s; };
    // quota minima di oggi: la più alta densità "lavoro dovuto entro D / capacità fino a D"
    const density = (e, d) => {
      let acc = 0, best = 0; const list = byExam[e.id];
      for (let i = 0; i < list.length; i++) {
        acc += rem[list[i].id];
        if (i + 1 < list.length && list[i + 1]._due === list[i]._due) continue;
        const D = list[i]._due < d ? d : list[i]._due;
        const CL = capLeft(e, d, D);
        best = Math.max(best, CL > 0 ? acc / CL : (acc > 0 ? Infinity : 0));
      }
      return best;
    };
    const ready = (t, d) => {
      if (rem[t.id] <= 0) return false;
      if (t.earliest && d < t.earliest) return false;
      if (t.pred) { const f = fin[t.pred]; if (!f) return false; if (t.gap ? diffDays(f, d) < t.gap : f > d) return false; }
      return true;
    };
    const order = active.slice().sort((a, b) => K.weight[b.priority || 'media'] - K.weight[a.priority || 'media'] || (a.date < b.date ? -1 : 1));
    const report = {};
    active.forEach(e => report[e.id] = { need: remOf(e.id), total: byExam[e.id].reduce((s, t) => s + t.min, 0), inBuffer: 0, late: 0, finish: null, overloadDays: 0 });

    for (let d = from; d <= horizon; d = addDays(d, 1)) {
      if (opts.open && d > lastDay0 && active.every(e => remOf(e.id) === 0)) break;
      const cap = capOf[d];
      const list = days[d] = [];
      if (!cap) continue;
      const elig = order.filter(e => d >= W[e.id].start && (d < e.date || (opts.open || []).includes(e.id)) && !paused(e, d) && remOf(e.id) > 0);
      if (!elig.length) continue;
      // 1) minimo garantito: lavoro restante / capacità restante fino alla scadenza.
      //    Se i minimi non ci stanno, passa prima l'esame più sotto pressione.
      const alloc = {}; let sum = 0;
      elig.map(e => [e, density(e, d)]).sort((a, b) => b[1] - a[1] || (W[a[0].id].deadline < W[b[0].id].deadline ? -1 : 1)).forEach(([e, dens]) => {
        const R = remOf(e.id);
        const want = Math.min(R, dens * cap);
        const m = Math.min(want, cap - sum);
        if (m < want - 1) report[e.id].overloadDays++;
        alloc[e.id] = m; sum += m;
      });
      // 2) il tempo che avanza va per priorità
      let left = cap - sum;
      const wsum = elig.reduce((s, e) => s + K.weight[e.priority || 'media'], 0);
      elig.forEach(e => alloc[e.id] += left * K.weight[e.priority || 'media'] / wsum);
      // 3) riempimento con le attività pronte; ciò che non si usa torna nel serbatoio
      let pool = 0;
      const fill = (e, budget) => {
        let used = 0;
        for (const t of byExam[e.id]) {
          if (budget - used < K.minPiece && used > 0) break;
          if (!ready(t, d)) continue;
          let take = Math.min(rem[t.id], budget - used);
          if (take < rem[t.id] && take < K.minPiece) continue;
          take = Math.round(take);
          if (take <= 0) continue;
          rem[t.id] -= take; used += take;
          if (rem[t.id] <= 0) { rem[t.id] = 0; fin[t.id] = d; }
          const prevPiece = list.find(p => p.id === t.id);
          if (prevPiece) prevPiece.min += take; else list.push({ id: t.id, exam: e.id, min: take });
        }
        return used;
      };
      elig.forEach(e => { const u = fill(e, Math.floor(alloc[e.id])); pool += alloc[e.id] - u; });
      pool = Math.floor(pool);
      for (const e of elig) { if (pool < K.minPiece) break; pool -= fill(e, pool); }
    }
    // resoconto
    active.forEach(e => {
      const r = report[e.id], dl = W[e.id].deadline;
      Object.keys(days).forEach(d => days[d].forEach(p => {
        if (p.exam !== e.id) return;
        if (d > dl) r.inBuffer += p.min;
        if (!r.finish || d > r.finish) r.finish = d;
      }));
      r.late = remOf(e.id); r.deadline = dl; r.start = W[e.id].start;
      r.status = r.late > 0 ? 'nonci' : r.inBuffer > 0 ? 'cuscinetto' : 'ok';
    });
    return { from, days, report, tasks: T };
  }

  // giorni consigliati: lavoro previsto / capacità media, con il 25% di margine
  function suggestStart(profile, exam, from, log) {
    const e = Object.assign({}, exam, { start: { mode: 'oggi' } });
    const need = tasks(profile, e, from).reduce((s, t) => s + Math.max(0, t.min - ((log || {})[t.id] || {}).planned || 0), 0);
    const dl = deadlineOf(exam);
    let acc = 0, d = dl;
    while (d >= from && acc < need * 1.25) { acc += capacity(profile, d) * 0.6; d = addDays(d, -1); }
    return d < from ? from : addDays(d, 1);
  }

  // Le cinque strade quando un esame non ci sta, sempre in quest'ordine.
  function remedies(profile, exams, log, from, examId) {
    const base = schedule(profile, exams, log, from);
    const r = base.report[examId];
    if (!r || r.status === 'ok') return null;
    const exam = exams.find(e => e.id === examId);
    const over = r.late + r.inBuffer;
    const studyDays = Object.keys(base.days).filter(d => d >= r.start && d <= r.deadline && capacity(profile, d) > 0).length || 1;
    // 1-2: spalmare = minuti in più al giorno; verifichiamo davvero col ricalcolo
    let extra = null;
    for (const x of [10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240]) {
      if (x < over / studyDays - 5) continue;
      const s = schedule(Object.assign({}, profile, { extraMin: (+profile.extraMin || 0) + x }), exams, log, from);
      if (s.report[examId].status === 'ok') { extra = x; break; }
    }
    // 2: profondità più bassa
    let depthFix = null;
    for (let dd = (+exam.depth || 3) - 1; dd >= 1; dd--) {
      const ex2 = exams.map(e => e.id === examId ? Object.assign({}, e, { depth: dd }) : e);
      if (schedule(profile, ex2, log, from).report[examId].status === 'ok') { depthFix = dd; break; }
    }
    // 3: data realistica, senza limite
    // stesse scadenze, ma l'esame può proseguire oltre la data: dove si arriva al ritmo attuale?
    const sf = schedule(profile, exams, log, from, { open: [examId] });
    const realistic = sf.report[examId].finish;
    // 4: triage per peso
    const ex4 = exams.map(e => e.id === examId ? Object.assign({}, e, { order: 'peso' }) : e);
    const s4 = schedule(profile, ex4, log, from);
    const uncovered = [];
    Object.values(s4.tasks).forEach(t => {
      if (t.exam !== examId || t.kind !== 'lettura1') return;
      let placed = 0;
      Object.keys(s4.days).forEach(d => { if (d <= s4.report[examId].deadline) s4.days[d].forEach(p => { if (p.id === t.id) placed += p.min; }); });
      const done = (log[t.id] || {}).planned || 0;
      if (placed + done < t.min) uncovered.push(t.unitName + ' (' + t.weight + ')');
    });
    return { over, late: r.late, inBuffer: r.inBuffer, extra, depthFix, realistic, deadline: r.deadline, uncovered };
  }

  // velocità reale rispetto al previsto, per esame
  function speed(log, examId) {
    let p = 0, a = 0, n = 0;
    Object.entries(log || {}).forEach(([id, v]) => {
      if (!id.startsWith(examId + ':') || !v.actual || !v.planned) return;
      p += v.planned; a += v.actual; n++;
    });
    return { n, planned: p, actual: a, ratio: p ? a / p : 1 };
  }

  const api = { K, METHODS, testOf, testsFor, deadlineOf, cfuBased, simLabel, ACTIVE_RECALL, ds, pd, addDays, diffDays, dow, tmin, today, suggestDepth, commitmentsOn, freeMinutes, capacity, sessionOf, units, tasks, schedule, suggestStart, remedies, speed, lastPhaseHasRecall };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
