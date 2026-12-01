(function () {
  "use strict";

  const STORAGE_KEY = "kitaptarayici_books_v1";
  const AUTO_ADD_KEY = "kitaptarayici_autoadd_v1";

  // State
  let books = [];
  let scanMode = "barcode"; // "barcode" | "ocr"
  let activeStream = null;
  let activeVideoTrack = null;
  let torchOn = false;
  let isScanningLoopRunning = false;
  let barcodeDetector = null;
  let zxingReader = null;
  let ocrWorker = null;
  let lastScannedIsbn = "";
  let lastScanTimestamp = 0;
  let isProcessingAction = false;

  // DOM Elements
  const els = {
    headerCount: document.getElementById("header-count"),
    tabCount: document.getElementById("tab-count"),
    headerExcelBtn: document.getElementById("header-excel-btn"),
    helpBtn: document.getElementById("help-btn"),
    secureWarning: document.getElementById("secure-warning"),

    mobileTabs: document.querySelectorAll(".mobile-tab"),
    tabScan: document.getElementById("tab-scan"),
    tabList: document.getElementById("tab-list"),

    modeBarcodeBtn: document.getElementById("mode-barcode-btn"),
    modeOcrBtn: document.getElementById("mode-ocr-btn"),
    modeHint: document.getElementById("mode-hint"),

    video: document.getElementById("camera-video"),
    canvas: document.getElementById("capture-canvas"),
    cameraPlaceholder: document.getElementById("camera-placeholder"),
    scanOverlay: document.getElementById("scan-overlay"),
    scanFrame: document.getElementById("scan-frame"),
    scanOverlayLabel: document.getElementById("scan-overlay-label"),
    floatingControls: document.getElementById("floating-controls"),
    torchBtn: document.getElementById("torch-btn"),

    startCameraBtn: document.getElementById("start-camera-btn"),
    stopCameraBtn: document.getElementById("stop-camera-btn"),
    captureOcrBtn: document.getElementById("capture-ocr-btn"),
    cameraSelect: document.getElementById("camera-select"),
    nativeCameraInput: document.getElementById("native-camera-input"),
    galleryInput: document.getElementById("gallery-input"),

    scanStatus: document.getElementById("scan-status"),
    scanStatusText: document.getElementById("scan-status-text"),
    progressTrack: document.getElementById("progress-track"),
    progressBar: document.getElementById("progress-bar"),
    autoAddToggle: document.getElementById("auto-add-toggle"),

    bookForm: document.getElementById("book-form"),
    isbnInput: document.getElementById("isbn-input"),
    lookupIsbnBtn: document.getElementById("lookup-isbn-btn"),
    isbnFeedback: document.getElementById("isbn-feedback"),
    titleInput: document.getElementById("title-input"),
    authorInput: document.getElementById("author-input"),
    editionInput: document.getElementById("edition-input"),
    yearInput: document.getElementById("year-input"),
    publisherInput: document.getElementById("publisher-input"),
    pagesInput: document.getElementById("pages-input"),
    notesInput: document.getElementById("notes-input"),
    ocrRawBox: document.getElementById("ocr-raw-box"),
    ocrRawText: document.getElementById("ocr-raw-text"),
    clearFormBtn: document.getElementById("clear-form-btn"),

    listStats: document.getElementById("list-stats"),
    searchInput: document.getElementById("search-input"),
    exportXlsxBtn: document.getElementById("export-xlsx-btn"),
    exportCsvBtn: document.getElementById("export-csv-btn"),
    exportJsonBtn: document.getElementById("export-json-btn"),
    importJsonInput: document.getElementById("import-json-input"),
    clearAllBtn: document.getElementById("clear-all-btn"),
    emptyState: document.getElementById("empty-state"),
    bookTableWrap: document.getElementById("book-table-wrap"),
    bookTableBody: document.getElementById("book-table-body"),
    bookCards: document.getElementById("book-cards"),

    editModal: document.getElementById("edit-modal"),
    editForm: document.getElementById("edit-form"),
    closeEditModal: document.getElementById("close-edit-modal"),
    cancelEditBtn: document.getElementById("cancel-edit-btn"),
    editId: document.getElementById("edit-id"),
    editIsbn: document.getElementById("edit-isbn"),
    editTitle: document.getElementById("edit-title"),
    editAuthor: document.getElementById("edit-author"),
    editEdition: document.getElementById("edit-edition"),
    editYear: document.getElementById("edit-year"),
    editPublisher: document.getElementById("edit-publisher"),
    editPages: document.getElementById("edit-pages"),
    editNotes: document.getElementById("edit-notes"),

    helpModal: document.getElementById("help-modal"),
    closeHelpModal: document.getElementById("close-help-modal"),
    okHelpBtn: document.getElementById("ok-help-btn"),

    toastContainer: document.getElementById("toast-container")
  };

  // --- Utilities ---
  function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3400);
  }

  function setStatus(text, { type = "", progress = null } = {}) {
    els.scanStatus.classList.remove("hidden", "success", "error");
    if (type) els.scanStatus.classList.add(type);
    els.scanStatusText.textContent = text;
    if (progress === null) {
      els.progressTrack.classList.add("hidden");
    } else {
      els.progressTrack.classList.remove("hidden");
      els.progressBar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
    }
  }

  function hideStatus() {
    els.scanStatus.classList.add("hidden");
  }

  function beepAndVibrate() {
    if (navigator.vibrate) {
      navigator.vibrate(90);
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 1046;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch {
      // AudioContext might be blocked before interaction; ignore
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // --- Storage ---
  function loadBooks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      books = Array.isArray(parsed) ? parsed : [];
    } catch {
      books = [];
    }
    const autoAdd = localStorage.getItem(AUTO_ADD_KEY) === "1";
    els.autoAddToggle.checked = autoAdd;
  }

  function saveBooks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(books));
    } catch {
      showToast("Tarayıcı hafızasına kaydedilemedi.", "error");
    }
  }

  // --- Barcode Readers Initialization ---
  async function initBarcodeTools() {
    if ("BarcodeDetector" in window) {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const wanted = ["ean_13", "ean_8", "upc_a", "code_128"].filter((f) => supported.includes(f));
        if (wanted.length > 0) {
          barcodeDetector = new window.BarcodeDetector({ formats: wanted });
        }
      } catch {
        barcodeDetector = null;
      }
    }

    if (typeof window.ZXing !== "undefined" && window.ZXing.BrowserMultiFormatReader) {
      try {
        const hints = new Map();
        if (window.ZXing.DecodeHintType && window.ZXing.BarcodeFormat) {
          hints.set(window.ZXing.DecodeHintType.POSSIBLE_FORMATS, [
            window.ZXing.BarcodeFormat.EAN_13,
            window.ZXing.BarcodeFormat.EAN_8,
            window.ZXing.BarcodeFormat.UPC_A,
            window.ZXing.BarcodeFormat.CODE_128
          ]);
          hints.set(window.ZXing.DecodeHintType.TRY_HARDER, true);
        }
        zxingReader = new window.ZXing.BrowserMultiFormatReader(hints);
      } catch {
        zxingReader = new window.ZXing.BrowserMultiFormatReader();
      }
    }
  }

  // --- Mode & Tab Switching ---
  function setScanMode(mode) {
    scanMode = mode;
    const isBarcode = mode === "barcode";

    els.modeBarcodeBtn.classList.toggle("active", isBarcode);
    els.modeBarcodeBtn.setAttribute("aria-selected", String(isBarcode));
    els.modeOcrBtn.classList.toggle("active", !isBarcode);
    els.modeOcrBtn.setAttribute("aria-selected", String(!isBarcode));

    els.scanFrame.classList.toggle("ocr-mode", !isBarcode);
    if (isBarcode) {
      els.modeHint.innerHTML =
        "Kitabın arka kapağındaki <strong>ISBN barkodunu</strong> kameraya gösterin. Kitap bilgileri otomatik getirilir.";
      els.scanOverlayLabel.textContent = "ISBN barkodunu kutuya hizalayın";
      els.captureOcrBtn.classList.add("hidden");
      if (activeStream && !isScanningLoopRunning) {
        startBarcodeLoop();
      }
    } else {
      els.modeHint.innerHTML =
        "Kitabın <strong>künye sayfasını</strong> (baskı, yıl, yazar bilgisi olan sayfa) veya kapağını çekip metni okutun.";
      els.scanOverlayLabel.textContent = "Künye sayfasını net şekilde çerçeveleyin";
      isScanningLoopRunning = false;
      if (activeStream) {
        els.captureOcrBtn.classList.remove("hidden");
      }
    }
  }

  function switchMobileTab(tabName) {
    els.mobileTabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    els.tabScan.classList.toggle("active", tabName === "scan");
    els.tabList.classList.toggle("active", tabName === "list");
  }

  // --- Camera Management ---
  async function populateCameraList(currentDeviceId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((d) => d.kind === "videoinput");
      if (cameras.length <= 1) {
        els.cameraSelect.classList.add("hidden");
        return;
      }

      els.cameraSelect.innerHTML = "";
      cameras.forEach((cam, idx) => {
        const opt = document.createElement("option");
        opt.value = cam.deviceId;
        opt.textContent = cam.label || `Kamera ${idx + 1}`;
        if (currentDeviceId && cam.deviceId === currentDeviceId) {
          opt.selected = true;
        }
        els.cameraSelect.appendChild(opt);
      });
      els.cameraSelect.classList.remove("hidden");
    } catch {
      // Ignore enumerateDevices errors
    }
  }

  async function startCamera(preferredDeviceId = "") {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Bu tarayıcıda canlı kamera desteklenmiyor. 'Fotoğraf Çek' butonunu kullanın.", "warn");
      return;
    }

    stopCamera();

    const videoConstraints = preferredDeviceId
      ? { deviceId: { exact: preferredDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } };

    try {
      setStatus("Kamera başlatılıyor...");
      activeStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false
      });

      els.video.srcObject = activeStream;
      await els.video.play();

      activeVideoTrack = activeStream.getVideoTracks()[0] || null;
      const settings = activeVideoTrack ? activeVideoTrack.getSettings() : {};
      await populateCameraList(settings.deviceId);

      // Torch capability check
      torchOn = false;
      els.torchBtn.classList.remove("active");
      const caps = activeVideoTrack && activeVideoTrack.getCapabilities ? activeVideoTrack.getCapabilities() : {};
      if (caps && caps.torch) {
        els.torchBtn.classList.remove("hidden");
      } else {
        els.torchBtn.classList.add("hidden");
      }

      els.cameraPlaceholder.classList.add("hidden");
      els.scanOverlay.classList.remove("hidden");
      els.floatingControls.classList.remove("hidden");
      els.startCameraBtn.classList.add("hidden");
      els.stopCameraBtn.classList.remove("hidden");

      if (scanMode === "ocr") {
        els.captureOcrBtn.classList.remove("hidden");
        setStatus("Kamera hazır. Künye sayfasını çerçeveleyip 'Fotoğraf Çek ve Metni Oku'ya basın.");
      } else {
        els.captureOcrBtn.classList.add("hidden");
        setStatus("Barkod aranıyor... Kitabın arka kapağındaki barkodu hizalayın.");
        startBarcodeLoop();
      }
    } catch (err) {
      stopCamera();
      const msg =
        err && err.name === "NotAllowedError"
          ? "Kamera izni reddedildi. Tarayıcı ayarlarından kamera izni verin veya 'Fotoğraf Çek' butonunu kullanın."
          : "Kamera açılamadı. HTTPS üzerinden bağlandığınızdan emin olun veya 'Fotoğraf Çek' butonunu kullanın.";
      setStatus(msg, { type: "error" });
      showToast(msg, "error");
    }
  }

  function stopCamera() {
    isScanningLoopRunning = false;
    torchOn = false;
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
    activeVideoTrack = null;
    els.video.srcObject = null;
    els.cameraPlaceholder.classList.remove("hidden");
    els.scanOverlay.classList.add("hidden");
    els.floatingControls.classList.add("hidden");
    els.startCameraBtn.classList.remove("hidden");
    els.stopCameraBtn.classList.add("hidden");
    els.captureOcrBtn.classList.add("hidden");
  }

  async function toggleTorch() {
    if (!activeVideoTrack) return;
    try {
      torchOn = !torchOn;
      await activeVideoTrack.applyConstraints({ advanced: [{ torch: torchOn }] });
      els.torchBtn.classList.toggle("active", torchOn);
    } catch {
      torchOn = false;
      showToast("Bu cihazda flaş kontrolü desteklenmiyor.", "warn");
    }
  }

  // --- Barcode Scanning Loop ---
  async function decodeCanvasWithZXing(canvas) {
    if (!zxingReader) return null;
    try {
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      const res = await zxingReader.decodeFromImageUrl(dataUrl);
      return res ? res.getText() : null;
    } catch {
      return null;
    }
  }

  async function startBarcodeLoop() {
    if (isScanningLoopRunning || !activeStream || scanMode !== "barcode") return;
    isScanningLoopRunning = true;

    const canvas = els.canvas;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const tick = async () => {
      if (!isScanningLoopRunning || !activeStream || scanMode !== "barcode") return;

      if (els.video.readyState >= 2 && !isProcessingAction) {
        try {
          let detectedCode = null;

          if (barcodeDetector) {
            const barcodes = await barcodeDetector.detect(els.video);
            for (const b of barcodes) {
              const cleaned = window.KunyeParser.cleanIsbn(b.rawValue);
              if (window.KunyeParser.isValidIsbn(cleaned)) {
                detectedCode = cleaned;
                break;
              }
            }
          } else if (zxingReader) {
            const vw = els.video.videoWidth;
            const vh = els.video.videoHeight;
            if (vw > 0 && vh > 0) {
              // Crop middle strip matching the visual scan frame for faster & sharper decoding
              const cropW = Math.floor(vw * 0.84);
              const cropH = Math.floor(vh * 0.5);
              const sx = Math.floor((vw - cropW) / 2);
              const sy = Math.floor((vh - cropH) / 2);
              canvas.width = Math.min(cropW, 640);
              canvas.height = Math.round((canvas.width / cropW) * cropH);
              ctx.drawImage(els.video, sx, sy, cropW, cropH, 0, 0, canvas.width, canvas.height);

              const raw = await decodeCanvasWithZXing(canvas);
              if (raw) {
                const cleaned = window.KunyeParser.cleanIsbn(raw);
                if (window.KunyeParser.isValidIsbn(cleaned)) {
                  detectedCode = cleaned;
                }
              }
            }
          }

          if (detectedCode) {
            const now = Date.now();
            if (detectedCode !== lastScannedIsbn || now - lastScanTimestamp > 4500) {
              lastScannedIsbn = detectedCode;
              lastScanTimestamp = now;
              await handleDetectedIsbn(detectedCode);
            }
          }
        } catch {
          // Ignore single frame decode errors
        }
      }

      if (isScanningLoopRunning) {
        setTimeout(() => requestAnimationFrame(tick), barcodeDetector ? 180 : 350);
      }
    };

    requestAnimationFrame(tick);
  }

  // --- ISBN Handling & API Lookup ---
  async function handleDetectedIsbn(rawIsbn) {
    const isbn = window.KunyeParser.toIsbn13(rawIsbn);
    beepAndVibrate();
    els.isbnInput.value = isbn;
    updateIsbnValidationHint(isbn);

    showToast(`ISBN okundu: ${isbn}`, "success");
    const foundData = await performIsbnLookup(isbn);

    if (els.autoAddToggle.checked && foundData && foundData.title) {
      addBookFromForm({ silentValidation: true });
    }
  }

  function updateIsbnValidationHint(raw) {
    const cleaned = window.KunyeParser.cleanIsbn(raw);
    if (!cleaned) {
      els.isbnFeedback.textContent = "";
      els.isbnFeedback.className = "field-help";
      return;
    }
    if (window.KunyeParser.isValidIsbn(cleaned)) {
      els.isbnFeedback.textContent = "Geçerli ISBN formatı.";
      els.isbnFeedback.className = "field-help ok";
    } else {
      els.isbnFeedback.textContent = "ISBN doğrulama basamağı uyuşmuyor, yine de sorgulayabilirsiniz.";
      els.isbnFeedback.className = "field-help warn";
    }
  }

  async function performIsbnLookup(isbnValue) {
    const cleaned = window.KunyeParser.cleanIsbn(isbnValue || els.isbnInput.value);
    if (!cleaned) {
      showToast("Lütfen önce bir ISBN numarası girin veya okutun.", "warn");
      return null;
    }

    isProcessingAction = true;
    els.lookupIsbnBtn.disabled = true;
    els.lookupIsbnBtn.textContent = "Aranıyor...";
    setStatus(`ISBN ${cleaned} veritabanlarında sorgulanıyor...`);

    try {
      const result = await window.BookApi.lookupByIsbn(cleaned);
      if (result.found) {
        els.isbnInput.value = result.isbn || cleaned;
        if (result.title) els.titleInput.value = result.title;
        if (result.author) els.authorInput.value = result.author;
        if (result.publisher) els.publisherInput.value = result.publisher;
        if (result.year) els.yearInput.value = result.year;
        if (result.pages) els.pagesInput.value = result.pages;
        if (result.edition && !els.editionInput.value) els.editionInput.value = result.edition;

        const msg = `Bilgiler getirildi (${result.source}). Baskı numarası boşsa ekleyebilirsiniz.`;
        setStatus(msg, { type: "success" });
        showToast("Kitap bilgileri dolduruldu!", "success");
        return result;
      } else {
        setStatus(result.error, { type: "error" });
        showToast("Kitap bulunamadı, künye OCR veya elle giriş kullanabilirsiniz.", "warn");
        return null;
      }
    } catch {
      setStatus("Sorgulama sırasında ağ hatası oluştu.", { type: "error" });
      showToast("Bağlantı hatası oluştu.", "error");
      return null;
    } finally {
      els.lookupIsbnBtn.disabled = false;
      els.lookupIsbnBtn.textContent = "Sorgula";
      isProcessingAction = false;
    }
  }

  // --- OCR Processing (Live Snapshot or Uploaded/Native Photo) ---
  function preprocessImageToCanvas(imgOrVideo, srcWidth, srcHeight) {
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(srcWidth, srcHeight));
    const w = Math.max(1, Math.round(srcWidth * scale));
    const h = Math.max(1, Math.round(srcHeight * scale));

    const canvas = els.canvas;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(imgOrVideo, 0, 0, w, h);

    // Grayscale + mild contrast boost for crisp Turkish book print recognition
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const contrast = 1.28;
    const intercept = 128 * (1 - contrast);

    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const enhanced = Math.max(0, Math.min(255, gray * contrast + intercept));
      d[i] = enhanced;
      d[i + 1] = enhanced;
      d[i + 2] = enhanced;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  async function ensureOcrWorker() {
    if (ocrWorker) return ocrWorker;
    if (typeof window.Tesseract === "undefined") {
      throw new Error("OCR kütüphanesi (Tesseract.js) yüklenemedi.");
    }

    setStatus("Türkçe metin okuyucu hazırlanıyor (ilk seferde birkaç saniye sürer)...", { progress: 10 });
    ocrWorker = await window.Tesseract.createWorker("tur+eng", 1, {
      logger: (m) => {
        if (m.status === "recognizing text" && typeof m.progress === "number") {
          const pct = Math.round(m.progress * 100);
          setStatus(`Sayfa metni okunuyor... %${pct}`, { progress: pct });
        } else if (m.status && typeof m.progress === "number") {
          setStatus(`OCR yükleniyor (${m.status})...`, { progress: Math.round(m.progress * 100) });
        }
      }
    });
    return ocrWorker;
  }

  async function runOcrOnCanvas(canvas) {
    isProcessingAction = true;
    try {
      const worker = await ensureOcrWorker();
      setStatus("Metin çözümleniyor...", { progress: 15 });
      const { data } = await worker.recognize(canvas);
      const rawText = data && data.text ? data.text : "";

      if (!rawText.trim()) {
        setStatus("Fotoğraftan okunabilir metin çıkarılamadı. Daha net ışıkta tekrar deneyin.", { type: "error" });
        showToast("Metin okunamadı.", "warn");
        return;
      }

      const parsed = window.KunyeParser.parseKunyeText(rawText);

      // Show raw OCR output drawer
      els.ocrRawText.textContent = parsed.rawText;
      els.ocrRawBox.classList.remove("hidden");

      // Fill form fields thoughtfully (don't wipe better values unless empty, or overwrite with freshly parsed edition/year)
      if (parsed.isbn) {
        els.isbnInput.value = parsed.isbn;
        updateIsbnValidationHint(parsed.isbn);
      }
      if (parsed.edition) els.editionInput.value = parsed.edition;
      if (parsed.year) els.yearInput.value = parsed.year;
      if (parsed.publisher) els.publisherInput.value = parsed.publisher;
      if (parsed.pages && !els.pagesInput.value) els.pagesInput.value = parsed.pages;
      if (parsed.title && !els.titleInput.value) els.titleInput.value = parsed.title;
      if (parsed.author && !els.authorInput.value) els.authorInput.value = parsed.author;

      beepAndVibrate();

      const foundSummary = [];
      if (parsed.isbn) foundSummary.push("ISBN");
      if (parsed.edition) foundSummary.push("Baskı");
      if (parsed.year) foundSummary.push("Yıl");
      if (parsed.publisher) foundSummary.push("Yayınevi");
      if (parsed.title) foundSummary.push("Başlık");

      // If ISBN was found in künye text and title/author still incomplete, optionally enrich via API!
      if (parsed.isbn && (!els.titleInput.value || !els.authorInput.value)) {
        setStatus(`Künyeden (${foundSummary.join(", ")}) okundu. ISBN ile eksik bilgiler tamamlanıyor...`, {
          progress: 100
        });
        const apiRes = await window.BookApi.lookupByIsbn(parsed.isbn);
        if (apiRes && apiRes.found) {
          if (apiRes.title) els.titleInput.value = apiRes.title;
          if (apiRes.author) els.authorInput.value = apiRes.author;
          if (apiRes.publisher && !els.publisherInput.value) els.publisherInput.value = apiRes.publisher;
          if (apiRes.year && !els.yearInput.value) els.yearInput.value = apiRes.year;
          if (apiRes.pages && !els.pagesInput.value) els.pagesInput.value = apiRes.pages;
        }
      }

      setStatus(
        foundSummary.length > 0
          ? `Künye okundu (${foundSummary.join(", ")}). Kontrol edip 'Listeye Ekle'ye basın.`
          : "Metin okundu. Alanları kontrol edip eksik varsa düzeltin.",
        { type: "success" }
      );
      showToast("Künye metni okundu!", "success");
    } catch (err) {
      setStatus(`OCR hatası: ${err.message || "Okuma başarısız oldu."}`, { type: "error" });
      showToast("Metin okuma sırasında hata oluştu.", "error");
    } finally {
      isProcessingAction = false;
    }
  }

  async function captureLiveFrameForOcr() {
    if (!activeStream || els.video.readyState < 2) {
      showToast("Önce kamerayı başlatın.", "warn");
      return;
    }
    const canvas = preprocessImageToCanvas(els.video, els.video.videoWidth, els.video.videoHeight);
    await runOcrOnCanvas(canvas);
  }

  async function handlePhotoFile(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("Görsel yüklenemedi."));
        i.src = url;
      });

      // In barcode mode, first try decoding barcode from the photo!
      if (scanMode === "barcode") {
        setStatus("Fotoğraftaki barkod aranıyor...");
        let detected = null;

        if (barcodeDetector) {
          try {
            const found = await barcodeDetector.detect(img);
            for (const b of found) {
              const c = window.KunyeParser.cleanIsbn(b.rawValue);
              if (window.KunyeParser.isValidIsbn(c)) {
                detected = c;
                break;
              }
            }
          } catch {
            // Fall through to ZXing
          }
        }

        if (!detected && zxingReader) {
          try {
            const res = await zxingReader.decodeFromImageElement(img);
            if (res) {
              const c = window.KunyeParser.cleanIsbn(res.getText());
              if (window.KunyeParser.isValidIsbn(c)) detected = c;
            }
          } catch {
            // Not found in full image; try OCR fallback below
          }
        }

        if (detected) {
          await handleDetectedIsbn(detected);
          return;
        }

        // If barcode not detected, run OCR automatically so user still gets ISBN/text from photo!
        showToast("Barkod net okunamadı, metin taraması (OCR) deneniyor...", "warn");
      }

      const canvas = preprocessImageToCanvas(img, img.naturalWidth, img.naturalHeight);
      await runOcrOnCanvas(canvas);
    } catch (err) {
      setStatus(err.message || "Fotoğraf işlenemedi.", { type: "error" });
      showToast("Fotoğraf işlenemedi.", "error");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // --- Form & Book List CRUD ---
  function clearForm() {
    els.bookForm.reset();
    els.isbnFeedback.textContent = "";
    els.isbnFeedback.className = "field-help";
    els.ocrRawBox.classList.add("hidden");
    els.ocrRawText.textContent = "";
    hideStatus();
  }

  function addBookFromForm({ silentValidation = false } = {}) {
    const title = els.titleInput.value.trim();
    if (!title) {
      if (!silentValidation) {
        showToast("Lütfen en azından 'Kitap Adı' alanını doldurun.", "error");
        els.titleInput.focus();
      }
      return;
    }

    const isbn = window.KunyeParser.cleanIsbn(els.isbnInput.value);
    const edition = els.editionInput.value.trim();

    if (isbn) {
      const duplicate = books.find((b) => b.isbn === isbn && (!edition || b.edition === edition));
      if (duplicate && !silentValidation) {
        const proceed = window.confirm(
          `"${duplicate.title}" (${isbn}) zaten listenizde var. Yine de yeni bir kayıt olarak eklemek istiyor musunuz?`
        );
        if (!proceed) return;
      }
    }

    const newBook = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      isbn,
      title,
      author: els.authorInput.value.trim(),
      edition,
      year: els.yearInput.value.trim(),
      publisher: els.publisherInput.value.trim(),
      pages: els.pagesInput.value.trim(),
      notes: els.notesInput.value.trim(),
      createdAt: new Date().toISOString()
    };

    books.unshift(newBook);
    saveBooks();
    renderBooks();
    clearForm();
    showToast(`"${newBook.title}" listeye eklendi.`, "success");
  }

  function openEditModal(bookId) {
    const book = books.find((b) => b.id === bookId);
    if (!book) return;
    els.editId.value = book.id;
    els.editIsbn.value = book.isbn || "";
    els.editTitle.value = book.title || "";
    els.editAuthor.value = book.author || "";
    els.editEdition.value = book.edition || "";
    els.editYear.value = book.year || "";
    els.editPublisher.value = book.publisher || "";
    els.editPages.value = book.pages || "";
    els.editNotes.value = book.notes || "";
    els.editModal.classList.remove("hidden");
  }

  function closeEditModal() {
    els.editModal.classList.add("hidden");
  }

  function saveEditForm(e) {
    e.preventDefault();
    const id = els.editId.value;
    const title = els.editTitle.value.trim();
    if (!title) {
      showToast("Kitap adı boş bırakılamaz.", "error");
      return;
    }

    const idx = books.findIndex((b) => b.id === id);
    if (idx === -1) return;

    books[idx] = {
      ...books[idx],
      isbn: window.KunyeParser.cleanIsbn(els.editIsbn.value),
      title,
      author: els.editAuthor.value.trim(),
      edition: els.editEdition.value.trim(),
      year: els.editYear.value.trim(),
      publisher: els.editPublisher.value.trim(),
      pages: els.editPages.value.trim(),
      notes: els.editNotes.value.trim()
    };

    saveBooks();
    renderBooks();
    closeEditModal();
    showToast("Kitap güncellendi.", "success");
  }

  function deleteBook(bookId) {
    const book = books.find((b) => b.id === bookId);
    if (!book) return;
    if (!window.confirm(`"${book.title}" listeden silinsin mi?`)) return;
    books = books.filter((b) => b.id !== bookId);
    saveBooks();
    renderBooks();
    showToast("Kayıt silindi.");
  }

  function renderBooks() {
    const query = (els.searchInput.value || "").trim().toLocaleLowerCase("tr-TR");
    const filtered = query
      ? books.filter((b) =>
          [b.title, b.author, b.isbn, b.publisher, b.edition, b.year, b.notes]
            .filter(Boolean)
            .some((v) => String(v).toLocaleLowerCase("tr-TR").includes(query))
        )
      : books;

    const total = books.length;
    els.headerCount.textContent = `${total} kitap`;
    els.tabCount.textContent = String(total);

    if (total === 0) {
      els.listStats.textContent = "Henüz kitap eklenmedi.";
    } else {
      const uniqueAuthors = new Set(books.map((b) => b.author).filter(Boolean)).size;
      const uniquePubs = new Set(books.map((b) => b.publisher).filter(Boolean)).size;
      els.listStats.textContent = `Toplam ${total} kitap • ${uniqueAuthors} yazar • ${uniquePubs} yayınevi`;
    }

    if (filtered.length === 0) {
      els.emptyState.classList.remove("hidden");
      els.bookTableWrap.classList.add("hidden");
      els.bookCards.classList.add("hidden");
      if (total > 0 && query) {
        els.emptyState.querySelector("h3").textContent = "Aramayla eşleşen kitap yok";
        els.emptyState.querySelector("p").textContent = `"${els.searchInput.value}" için sonuç bulunamadı.`;
      } else {
        els.emptyState.querySelector("h3").textContent = "Listeniz şu an boş";
        els.emptyState.querySelector("p").innerHTML =
          'Sol taraftan (veya <strong>Tara &amp; Ekle</strong> sekmesinden) kitabın barkodunu ya da künye sayfasını okutarak ilk kitabınızı ekleyin.';
      }
      return;
    }

    els.emptyState.classList.add("hidden");
    els.bookTableWrap.classList.remove("hidden");
    els.bookCards.classList.remove("hidden");

    // Table rows
    els.bookTableBody.innerHTML = filtered
      .map((b, i) => {
        const noteHtml = b.notes ? `<div class="table-note">${escapeHtml(b.notes)}</div>` : "";
        return `
          <tr>
            <td>${i + 1}</td>
            <td>
              <div class="table-title">${escapeHtml(b.title)}</div>
              ${noteHtml}
            </td>
            <td>${escapeHtml(b.author || "—")}</td>
            <td class="isbn-mono">${escapeHtml(b.isbn || "—")}</td>
            <td>${escapeHtml(b.edition || "—")}</td>
            <td>${escapeHtml(b.year || "—")}</td>
            <td>${escapeHtml(b.publisher || "—")}</td>
            <td class="col-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-action="edit" data-id="${escapeHtml(b.id)}">Düzenle</button>
              <button type="button" class="btn btn-ghost-danger btn-xs" data-action="delete" data-id="${escapeHtml(b.id)}">Sil</button>
            </td>
          </tr>
        `;
      })
      .join("");

    // Mobile cards
    els.bookCards.innerHTML = filtered
      .map((b, i) => {
        const tags = [
          b.isbn ? `<span class="meta-tag isbn">ISBN: ${escapeHtml(b.isbn)}</span>` : "",
          b.edition ? `<span class="meta-tag">${escapeHtml(b.edition)}</span>` : "",
          b.year ? `<span class="meta-tag">${escapeHtml(b.year)}</span>` : "",
          b.publisher ? `<span class="meta-tag">${escapeHtml(b.publisher)}</span>` : "",
          b.pages ? `<span class="meta-tag">${escapeHtml(b.pages)} sf.</span>` : ""
        ]
          .filter(Boolean)
          .join("");

        return `
          <div class="book-item-card">
            <div class="book-item-top">
              <div>
                <h3 class="book-item-title">${i + 1}. ${escapeHtml(b.title)}</h3>
                <p class="book-item-author">${escapeHtml(b.author || "Yazar belirtilmedi")}</p>
              </div>
            </div>
            ${tags ? `<div class="book-meta-tags">${tags}</div>` : ""}
            ${b.notes ? `<p class="table-note">Not: ${escapeHtml(b.notes)}</p>` : ""}
            <div class="book-item-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-action="edit" data-id="${escapeHtml(b.id)}">Düzenle</button>
              <button type="button" class="btn btn-ghost-danger btn-xs" data-action="delete" data-id="${escapeHtml(b.id)}">Sil</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // --- Event Listeners ---
  function bindEvents() {
    els.mobileTabs.forEach((btn) => {
      btn.addEventListener("click", () => switchMobileTab(btn.dataset.tab));
    });

    els.modeBarcodeBtn.addEventListener("click", () => setScanMode("barcode"));
    els.modeOcrBtn.addEventListener("click", () => setScanMode("ocr"));

    els.startCameraBtn.addEventListener("click", () => startCamera(els.cameraSelect.value));
    els.stopCameraBtn.addEventListener("click", stopCamera);
    els.torchBtn.addEventListener("click", toggleTorch);
    els.captureOcrBtn.addEventListener("click", captureLiveFrameForOcr);

    els.cameraSelect.addEventListener("change", () => {
      if (activeStream) startCamera(els.cameraSelect.value);
    });

    const onPhotoSelected = async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (file) await handlePhotoFile(file);
    };
    els.nativeCameraInput.addEventListener("change", onPhotoSelected);
    els.galleryInput.addEventListener("change", onPhotoSelected);

    els.autoAddToggle.addEventListener("change", () => {
      localStorage.setItem(AUTO_ADD_KEY, els.autoAddToggle.checked ? "1" : "0");
    });

    els.isbnInput.addEventListener("input", () => updateIsbnValidationHint(els.isbnInput.value));
    els.isbnInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        performIsbnLookup();
      }
    });
    els.lookupIsbnBtn.addEventListener("click", () => performIsbnLookup());
    els.clearFormBtn.addEventListener("click", clearForm);

    els.bookForm.addEventListener("submit", (e) => {
      e.preventDefault();
      addBookFromForm();
    });

    els.searchInput.addEventListener("input", renderBooks);

    const handleListClick = (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const { action, id } = btn.dataset;
      if (action === "edit") openEditModal(id);
      if (action === "delete") deleteBook(id);
    };
    els.bookTableBody.addEventListener("click", handleListClick);
    els.bookCards.addEventListener("click", handleListClick);

    const handleExcelExport = () => {
      try {
        const name = window.ExcelExport.exportToXlsx(books);
        showToast(`Excel indirildi: ${name}`, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    };
    els.exportXlsxBtn.addEventListener("click", handleExcelExport);
    els.headerExcelBtn.addEventListener("click", handleExcelExport);

    els.exportCsvBtn.addEventListener("click", () => {
      try {
        const name = window.ExcelExport.exportToCsv(books);
        showToast(`CSV indirildi: ${name}`, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    els.exportJsonBtn.addEventListener("click", () => {
      if (books.length === 0) {
        showToast("Yedeklenecek kitap yok.", "warn");
        return;
      }
      const name = window.ExcelExport.exportToJson(books);
      showToast(`Yedek indirildi: ${name}`, "success");
    });

    els.importJsonInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const imported = JSON.parse(text);
        if (!Array.isArray(imported)) throw new Error("Geçersiz yedek dosyası.");
        const validItems = imported.filter((x) => x && typeof x.title === "string" && x.title.trim());
        books = [...validItems, ...books];
        saveBooks();
        renderBooks();
        showToast(`${validItems.length} kitap yedekten yüklendi.`, "success");
      } catch (err) {
        showToast(err.message || "Yedek dosyası okunamadı.", "error");
      }
    });

    els.clearAllBtn.addEventListener("click", () => {
      if (books.length === 0) return;
      if (!window.confirm(`Listedeki tüm (${books.length}) kitaplar kalıcı olarak silinsin mi?`)) return;
      books = [];
      saveBooks();
      renderBooks();
      showToast("Liste temizlendi.");
    });

    // Modals
    els.editForm.addEventListener("submit", saveEditForm);
    els.closeEditModal.addEventListener("click", closeEditModal);
    els.cancelEditBtn.addEventListener("click", closeEditModal);
    els.editModal.addEventListener("click", (e) => {
      if (e.target === els.editModal) closeEditModal();
    });

    const openHelp = () => els.helpModal.classList.remove("hidden");
    const closeHelp = () => els.helpModal.classList.add("hidden");
    els.helpBtn.addEventListener("click", openHelp);
    els.closeHelpModal.addEventListener("click", closeHelp);
    els.okHelpBtn.addEventListener("click", closeHelp);
    els.helpModal.addEventListener("click", (e) => {
      if (e.target === els.helpModal) closeHelp();
    });
  }

  // --- Boot ---
  async function init() {
    if (!window.isSecureContext) {
      els.secureWarning.classList.remove("hidden");
    }
    loadBooks();
    renderBooks();
    bindEvents();
    await initBarcodeTools();
  }

  init();
})();
