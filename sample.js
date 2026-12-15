/* Dati di esempio, con date relative a oggi. */
(function (root) {
  function makeSample(E) {
    const t = E.today();
    const ch = (names, pages, weights) => names.map((n, i) => ({ id: 'c' + (i + 1), name: n, pages: pages[i], weight: weights[i] || 'media' }));
    const profile = {
      wake: '07:30', sleep: 8, lunchFrom: '13:00', lunchTo: '14:00', dinnerFrom: '20:00', dinnerTo: '21:00',
      share: 60, maxHours: 6, restDays: [0], extraMin: 0,
      readSlow: 'no', concentration: 'avolte', shortSessions: 'no',
      commitments: [
        { id: 'k1', name: 'Lezioni', repeat: 'weekly', days: [1, 2, 3, 4, 5], start: '09:00', end: '13:00' },
        { id: 'k2', name: 'Palestra', repeat: 'weekly', days: [2, 4], start: '18:00', end: '19:30' },
        { id: 'k3', name: 'Visita medica', repeat: 'once', date: E.addDays(t, 2), start: '15:00', end: '17:00' }
      ]
    };
    const allMethods = { lettura1: true, evidenziatura: true, comprensione: false, lettura2: true, schemi: true, flashcard: false, ripetizioni: true, ripassoAttivo: true, esercitazione: false, simulazione: true, ripassoFinale: true };
    const exams = [
      {
        id: 'e1', name: 'Diritto privato', kind: 'uni', cfu: 9, date: E.addDays(t, 32), depth: 4, priority: 'alta', familiarity: 2, buffer: 2,
        start: { mode: 'oggi' }, pause: null, order: 'libro', methods: allMethods,
        materials: [
          { id: 'm1', kind: 'libro', title: 'Manuale di diritto privato', difficulty: 3, pages: 210,
            chapters: ch(['Le fonti', 'Il rapporto giuridico', 'Persone fisiche', 'Enti', 'Beni e proprietà', 'Possesso', 'Obbligazioni', 'Contratto in generale', 'Singoli contratti', 'Responsabilità civile'],
              [14, 16, 20, 16, 26, 12, 30, 32, 26, 18], ['bassa', 'media', 'media', 'bassa', 'alta', 'bassa', 'alta', 'alta', 'media', 'alta']) },
          { id: 'm2', kind: 'appunti', title: 'Appunti delle lezioni', difficulty: 2, pages: 40, others: false, chapters: [] }
        ]
      },
      {
        id: 'e2', name: 'Statistica', kind: 'uni', cfu: 6, date: E.addDays(t, 50), depth: 3, priority: 'media', familiarity: 3, buffer: 2,
        start: { mode: 'data', date: E.addDays(t, 5) }, pause: null, order: 'libro',
        methods: Object.assign({}, allMethods, { lettura2: false, esercitazione: true, flashcard: true, ripetizioni: false, evidenziatura: false }),
        materials: [
          { id: 'm3', kind: 'libro', title: 'Statistica di base', difficulty: 4, pages: 130, chapters: [] },
          { id: 'm4', kind: 'appunti', title: 'Dispense del corso', difficulty: 3, pages: 45, others: true, chapters: [] }
        ]
      }
    ];
    return { v: 1, sample: true, profile, exams, log: {}, plan: null, dismissed: {} };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = makeSample; else root.makeSample = makeSample;
})(typeof window !== 'undefined' ? window : globalThis);
