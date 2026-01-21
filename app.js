// -------- CONFIGURAZIONE FIREBASE (Realtime Database) --------
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// ID documento (per link condivisibile): ?docId=xxxx
function getDocId() {
  const params = new URLSearchParams(window.location.search);
  let id = params.get("docId");
  if (!id) {
    id = Math.random().toString(36).substring(2, 10);
    window.history.replaceState({}, "", `?docId=${id}`);
  }
  return id;
}
const DOC_ID = getDocId();
const primaNotaRef = db.ref(`documents/${DOC_ID}/rows`);
const chatRef = db.ref(`documents/${DOC_ID}/chat`);

document.addEventListener("DOMContentLoaded", () => {
  // elementi DOM
  const tbody = document.getElementById("primaNotaBody");
  const addRowBtn = document.getElementById("addRowBtn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const exportXlsBtn = document.getElementById("exportXlsBtn");
  const exportPdfBtn = document.getElementById("exportPdfBtn");
  const totEntrateSpan = document.getElementById("totEntrate");
  const totUsciteSpan = document.getElementById("totUscite");
  const saldoCassaSpan = document.getElementById("saldoCassa");

  const ocrInput = document.getElementById("ocrInput");
  const runOcrBtn = document.getElementById("runOcrBtn");
  const ocrStatus = document.getElementById("ocrStatus");
  const ocrDate = document.getElementById("ocrDate");
  const ocrAmount = document.getElementById("ocrAmount");
  const ocrSupplier = document.getElementById("ocrSupplier");
  const ocrTipo = document.getElementById("ocrTipo");
  const ocrCategoria = document.getElementById("ocrCategoria");
  const ocrNote = document.getElementById("ocrNote");
  const addFromOcrBtn = document.getElementById("addFromOcrBtn");

  const chatMessages = document.getElementById("chatMessages");
  const chatText = document.getElementById("chatText");
  const sendChatBtn = document.getElementById("sendChatBtn");

  const newLinkBtn = document.getElementById("newLinkBtn");
  const shareLinkSpan = document.getElementById("shareLink");

  shareLinkSpan.textContent = window.location.href;

  // dati locali
  let rows = [];
  let saldoMensileChart, categoriePieChart;

  // -------- Funzioni utili --------
  function formatCurrency(val) {
    const num = Number(val) || 0;
    return num.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // Normalizza stringhe numeriche italiane (es. "1.234,56" -> 1234.56)
  function normalizeNumberInput(val) {
    if (typeof val === "number") return val;
    if (!val && val !== 0) return 0;
    let s = String(val).trim();
    // rimuovi spazi
    s = s.replace(/\s/g, "");
    // se contiene sia . che , assumiamo . migliaia e , decimale
    if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      // solo virgola -> sostituisci con punto
      if (s.indexOf(",") !== -1) s = s.replace(",", ".");
      // altrimenti lascia i punti (es "1234.56")
      // se ci sono punti come separatori migliaia senza virgola, rimuovili
      if (s.indexOf(".") !== -1 && !/^\\d+\.\\d{2}$/.test(s)) {
        s = s.replace(/\./g, "");
      }
    }
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }

  function recalc() {
    let totEntrate = 0;
    let totUscite = 0;
    let saldo = 0;

    // ordina per data se presente (formato yyyy-mm-dd)
    rows.sort((a, b) => (a.data || "").localeCompare(b.data || ""));

    // aggiorna saldo cumulativo
    rows.forEach((r, idx) => {
      const importo = normalizeNumberInput(r.importo);
      r.importo = importo;
      if (r.categoria === "Entrate") totEntrate += importo;
      if (r.categoria === "Uscite") totUscite += importo;
      if (r.categoria === "Entrate") saldo += importo;
      else if (r.categoria === "Uscite") saldo -= importo;
      r.saldo = saldo;
      r.index = idx + 1;
    });

    totEntrateSpan.textContent = formatCurrency(totEntrate);
    totUsciteSpan.textContent = formatCurrency(totUscite);
    saldoCassaSpan.textContent = formatCurrency(saldo);

    renderTable();
    updateCharts();
  }

  function createCell(text, editable = false, fieldName = "") {
    const td = document.createElement("td");
    if (editable) {
      td.contentEditable = "true";
      td.dataset.field = fieldName;
      td.classList.add("editable-cell");
    }
    td.textContent = text != null ? String(text) : "";
    return td;
  }

  function renderTable() {
    tbody.innerHTML = "";
    rows.forEach((r, idx) => {
      const tr = document.createElement("tr");
      tr.dataset.id = r.id;

      // numero riga
      tr.appendChild(createCell(idx + 1, false));

      // campi editabili: data, tipo, importo, soggetto, note, categoria
      tr.appendChild(createCell(r.data || "", true, "data"));
      // tipo
      tr.appendChild(createCell(r.tipo || "", true, "tipo"));
      // importo: mostra formattato per leggibilità ma manteniamo il valore numerico in r.importo
      tr.appendChild(createCell(formatCurrency(r.importo || 0), true, "importo"));
      tr.appendChild(createCell(r.soggetto || "", true, "soggetto"));
      tr.appendChild(createCell(r.note || "", true, "note"));
      tr.appendChild(createCell(r.categoria || "", true, "categoria"));
      // saldo cumulativo non editabile
      tr.appendChild(createCell(formatCurrency(r.saldo || 0), false));

      tbody.appendChild(tr);
    });
  }

  function pushRowsToFirebase() {
    const dataObj = {};
    rows.forEach(r => {
      // assicurati che importo sia numerico
      const importoNum = normalizeNumberInput(r.importo);
      dataObj[r.id] = {
        data: r.data || "",
        tipo: r.tipo || "",
        importo: importoNum,
        soggetto: r.soggetto || "",
        note: r.note || "",
        categoria: r.categoria || "Entrate",
        saldo: r.saldo || 0
      };
    });
    // Attenzione: set sovrascrive l'intero nodo rows. In scenari multi-utente valutare .update o child per child.
    primaNotaRef.set(dataObj).catch(err => console.error("Firebase set error:", err));
  }

  // -------- inizializzazione demo (solo se DB vuoto) --------
  function getDemoRows() {
    return [
      ["2026-01-02", "Fattura", 1500, "Cliente A", "Fattura n.1", "Entrate"],
      ["2026-01-03", "Pagamento", 200, "Fornitore X", "Cancelleria", "Uscite"],
      ["2026-01-05", "Pagamento", 800, "Fornitore Y", "Affitto", "Uscite"],
      ["2026-01-06", "Fattura", 2500, "Cliente B", "Fattura n.2", "Entrate"],
      ["2026-01-10", "Pagamento", 300, "Fornitore Z", "Servizi cloud", "Uscite"],
      ["2026-01-12", "Fattura", 900, "Cliente C", "Fattura n.3", "Entrate"],
      ["2026-01-14", "Pagamento", 120, "Fornitore X", "Materiale ufficio", "Uscite"],
      ["2026-01-17", "Fattura", 1800, "Cliente D", "Fattura n.4", "Entrate"],
      ["2026-01-18", "Pagamento", 450, "Fornitore Y", "Consulenza", "Uscite"],
      ["2026-01-20", "Fattura", 1100, "Cliente E", "Fattura n.5", "Entrate"
      ]
    ].map((r, i) => ({
      id: `demo_${i}`,
      data: r[0],
      tipo: r[1],
      importo: normalizeNumberInput(r[2]),
      soggetto: r[3],
      note: r[4],
      categoria: r[5],
      saldo: 0
    }));
  }

  primaNotaRef.once("value").then(snap => {
    if (!snap.exists()) {
      rows = getDemoRows();
      recalc();
      pushRowsToFirebase();
    }
  });

  // -------- ascolto realtime database (rows) --------
  primaNotaRef.on("value", snap => {
    const data = snap.val();
    if (!data) return;
    rows = Object.keys(data).map((id, idx) => ({
      id,
      data: data[id].data || "",
      tipo: data[id].tipo || "",
      importo: normalizeNumberInput(data[id].importo || 0),
      soggetto: data[id].soggetto || "",
      note: data[id].note || "",
      categoria: data[id].categoria || "Entrate",
      saldo: data[id].saldo || 0,
      index: idx + 1
    }));
    recalc();
  });

  // -------- eventi tabella (edit celle) --------
  tbody.addEventListener("blur", e => {
    const td = e.target;
    if (td.tagName !== "TD" || !td.dataset.field) return;
    const tr = td.closest("tr");
    const id = tr && tr.dataset.id;
    const row = rows.find(r => r.id === id);
    if (!row) return;
    const field = td.dataset.field;
    let val = td.textContent.trim();

    if (field === "importo") {
      // l'utente vede il valore formattato, dobbiamo normalizzare
      const numeric = normalizeNumberInput(val);
      row.importo = numeric;
      // Aggiorna la cella con la formattazione standard italiana
      td.textContent = formatCurrency(numeric);
    } else {
      row[field] = val;
    }

    recalc();
    pushRowsToFirebase();
  }, true);

  // aggiungi riga
  addRowBtn.addEventListener("click", () => {
    const id = `row_${Date.now()}`;
    rows.push({
      id,
      data: "",
      tipo: "",
      importo: 0,
      soggetto: "",
      note: "",
      categoria: "Entrate",
      saldo: 0
    });
    recalc();
    pushRowsToFirebase();
  });

  // -------- OCR con Tesseract.js --------
  let ocrFile = null;
  ocrInput.addEventListener("change", e => {
    ocrFile = e.target.files[0] || null;
  });

  runOcrBtn.addEventListener("click", async () => {
    if (!ocrFile) {
      ocrStatus.textContent = "Seleziona prima un file immagine o PDF.";
      return;
    }
    ocrStatus.textContent = "OCR in corso, attendere...";
    try {
      const { data: { text } } = await Tesseract.recognize(ocrFile, "ita+eng", {
        logger: m => {
          if (m.status === "recognizing text") {
            ocrStatus.textContent = `OCR: ${Math.round(m.progress * 100)}%`;
          }
        }
      });

      // parsing molto semplice: cerca pattern tipici (EUR, importo con virgola/punto, date)
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

      // importo: primo numero con decimale
      const amountMatch = text.match(/(\d{1,3}(?:[.,]\d{3})*[.,]\d{2}|\d+[.,]\d{2})/);
      if (amountMatch) {
        // normalizza e imposta come stringa con punto per input numeric
        const normalized = normalizeNumberInput(amountMatch[1]);
        ocrAmount.value = normalized;
      }

      // data: formato gg/mm/aaaa o aaaa-mm-gg
      const dateMatch = text.match(/(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/);
      if (dateMatch) {
        let d = dateMatch[1];
        if (d.includes("/")) {
          const [gg, mm, aa] = d.split("/");
          d = `${aa}-${mm}-${gg}`;
        }
        ocrDate.value = d;
      }

      // fornitore/cliente: usa prima riga utile come ipotesi
      ocrSupplier.value = lines[0] || "";
      ocrNote.value = "Importato da OCR";
      ocrStatus.textContent = "OCR completato. Verifica i campi e clicca 'Aggiungi a prima nota'.";
    } catch (err) {
      console.error(err);
      ocrStatus.textContent = "Errore OCR: " + (err.message || err);
    }
  });

  addFromOcrBtn.addEventListener("click", () => {
    const id = `row_${Date.now()}`;
    const importoNorm = normalizeNumberInput(ocrAmount.value || 0);
    rows.push({
      id,
      data: ocrDate.value || "",
      tipo: ocrTipo.value || "Fattura",
      importo: importoNorm,
      soggetto: ocrSupplier.value || "",
      note: ocrNote.value || "",
      categoria: ocrCategoria.value || "Entrate",
      saldo: 0
    });
    recalc();
    pushRowsToFirebase();
    ocrStatus.textContent = "Riga aggiunta alla prima nota.";
  });

  // -------- Chat collaborativa (tipo WebSocket simulato via Firebase) --------
  chatRef.limitToLast(100).on("child_added", snap => {
    const msg = snap.val();
    renderChatMessage(msg);
  });

  function renderChatMessage(msg) {
    const div = document.createElement("div");
    div.className = "chat-message";
    const meta = document.createElement("div");
    meta.className = "chat-meta";
    const date = new Date(msg.timestamp || Date.now());
    meta.textContent = `${msg.user || "Utente"} • ${date.toLocaleString("it-IT")}`;
    const text = document.createElement("div");
    text.textContent = msg.text;
    div.appendChild(meta);
    div.appendChild(text);
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  sendChatBtn.addEventListener("click", () => {
    const txt = chatText.value.trim();
    if (!txt) return;
    const msg = {
      user: "Utente",
      text: txt,
      timestamp: Date.now()
    };
    chatRef.push(msg);
    chatText.value = "";
  });

  chatText.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      sendChatBtn.click();
    }
  });

  // -------- Link di condivisione --------
  newLinkBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(window.location.href).catch(() => {});
    alert("Link copiato negli appunti. Condividilo per collaborazione in tempo reale.");
  });

  // -------- Grafici con Chart.js --------
  function updateCharts() {
    const ctxSaldo = document.getElementById("saldoMensileChart").getContext("2d");
    const ctxCat = document.getElementById("categoriePieChart").getContext("2d");

    const saldoByMonth = {};
    rows.forEach(r => {
      if (!r.data) return;
      const month = r.data.slice(0, 7); // yyyy-mm
      // salva l'ultimo saldo del mese (dato che rows è ordinato)
      saldoByMonth[month] = r.saldo;
    });
    const months = Object.keys(saldoByMonth).sort();
    const saldoValues = months.map(m => saldoByMonth[m] || 0);

    if (saldoMensileChart) saldoMensileChart.destroy();
    saldoMensileChart = new Chart(ctxSaldo, {
      type: "line",
      data: {
        labels: months,
        datasets: [{
          label: "Saldo",
          data: saldoValues,
          borderColor: "#1f4f7b",
          backgroundColor: "rgba(31,79,123,0.1)",
          tension: 0.2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } }
      }
    });

    // categorie
    let entrate = 0, uscite = 0;
    rows.forEach(r => {
      const imp = normalizeNumberInput(r.importo) || 0;
      if (r.categoria === "Entrate") entrate += imp;
      if (r.categoria === "Uscite") uscite += imp;
    });

    if (categoriePieChart) categoriePieChart.destroy();
    categoriePieChart = new Chart(ctxCat, {
      type: "pie",
      data: {
        labels: ["Entrate", "Uscite"],
        datasets: [{
          data: [entrate, uscite],
          backgroundColor: ["#2ecc71", "#e74c3c"]
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false
      }
    });
  }

  // -------- Export CSV/Excel/PDF (SheetJS + jsPDF) --------
  function getTableDataForExport() {
    return rows.map(r => ({
      Data: r.data,
      Tipo: r.tipo,
      Importo: normalizeNumberInput(r.importo) || 0,
      "Fornitore/Cliente": r.soggetto,
      Note: r.note,
      Categoria: r.categoria,
      "Saldo cumulativo": r.saldo
    }));
  }

  exportCsvBtn.addEventListener("click", () => {
    const data = getTableDataForExport();
    const escapeField = v => {
      if (v == null) return "";
      const s = String(v);
      if (s.indexOf('"') !== -1 || s.indexOf(';') !== -1 || s.indexOf('\n') !== -1) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    let csv = "Data;Tipo;Importo;Fornitore/Cliente;Note;Categoria;Saldo cumulativo\n";
    data.forEach(r => {
      csv += [
        escapeField(r.Data),
        escapeField(r.Tipo),
        escapeField(r.Importo),
        escapeField(r["Fornitore/Cliente"]),
        escapeField(r.Note),
        escapeField(r.Categoria),
        escapeField(r["Saldo cumulativo"])
      ].join(";") + "\n";
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "prima-nota-cassa.csv";
    a.click();
    URL.revokeObjectURL(url);
  });

  exportXlsBtn.addEventListener("click", () => {
    const data = getTableDataForExport();
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Prima Nota");
    XLSX.writeFile(wb, "prima-nota-cassa.xlsx");
  });

  exportPdfBtn.addEventListener("click", () => {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF("l", "pt", "a4");
    const data = getTableDataForExport();
    const columns = [
      "Data",
      "Tipo",
      "Importo",
      "Fornitore/Cliente",
      "Note",
      "Categoria",
      "Saldo cumulativo"
    ];
    const rowsExport = data.map(r => [
      r.Data,
      r.Tipo,
      formatCurrency(r.Importo),
      r["Fornitore/Cliente"],
      r.Note,
      r.Categoria,
      formatCurrency(r["Saldo cumulativo"])
    ]);
    doc.text("Prima Nota Cassa PMI", 40, 40);
    doc.autoTable({
      head: [columns],
      body: rowsExport,
      startY: 60,
      styles: { fontSize: 8 }
    });
    doc.save("prima-nota-cassa.pdf");
  });
});
