(() => {
  const STORAGE_KEY = "pokemon-card-collection-v1";
  const TCGDEX = "https://api.tcgdex.net/v2/en";
  const CARDDEX = "https://api.carddex.dev/compat/pokemontcg/v2";

  const els = {
    count: document.getElementById("collection-count"),
    tabs: [...document.querySelectorAll(".tab")],
    views: {
      collection: document.getElementById("view-collection"),
      camera: document.getElementById("view-camera"),
      lookup: document.getElementById("view-lookup"),
    },
    search: document.getElementById("collection-search"),
    empty: document.getElementById("collection-empty"),
    grid: document.getElementById("collection-grid"),
    video: document.getElementById("camera-video"),
    canvas: document.getElementById("camera-canvas"),
    still: document.getElementById("camera-still"),
    cameraStatus: document.getElementById("camera-status"),
    startBtn: document.getElementById("camera-start"),
    captureBtn: document.getElementById("camera-capture"),
    retakeBtn: document.getElementById("camera-retake"),
    confirm: document.getElementById("camera-confirm"),
    identifyNote: document.getElementById("camera-identify-note"),
    cameraForm: document.getElementById("camera-form"),
    cameraName: document.getElementById("camera-name"),
    cameraNumber: document.getElementById("camera-number"),
    cameraResults: document.getElementById("camera-results"),
    lookupForm: document.getElementById("lookup-form"),
    lookupName: document.getElementById("lookup-name"),
    lookupNumber: document.getElementById("lookup-number"),
    lookupStatus: document.getElementById("lookup-status"),
    lookupResults: document.getElementById("lookup-results"),
    toast: document.getElementById("toast"),
  };

  let collection = loadCollection();
  let mediaStream = null;
  let capturedPhoto = "";
  let toastTimer = 0;

  function loadCollection() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveCollection() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collection));
  }

  function showToast(message) {
    els.toast.hidden = false;
    els.toast.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  function setView(name) {
    els.tabs.forEach((tab) => {
      tab.classList.toggle("is-active", tab.dataset.view === name);
    });
    Object.entries(els.views).forEach(([key, panel]) => {
      const active = key === name;
      panel.classList.toggle("is-active", active);
      panel.hidden = !active;
    });
    if (name !== "camera") stopCamera();
  }

  function normalizeLocalId(value) {
    const text = String(value || "").trim();
    const match = text.match(/^([A-Za-z]*)0*(\d+)([A-Za-z]*)$/);
    if (!match) return text.toLowerCase();
    return `${match[1]}${Number(match[2])}${match[3]}`.toLowerCase();
  }

  function parsePrintedNumber(input) {
    const raw = String(input || "").trim();
    const slash = raw.match(/^([A-Za-z]*\d+[A-Za-z]?)\s*\/\s*(\d+)\s*$/);
    if (slash) {
      return { localId: slash[1], printedTotal: Number(slash[2]), display: raw };
    }
    const simple = raw.match(/^([A-Za-z]*\d+[A-Za-z]?)$/);
    if (simple) {
      return { localId: simple[1], printedTotal: null, display: raw };
    }
    return { localId: raw, printedTotal: null, display: raw };
  }

  function namesMatch(cardName, query) {
    const a = String(cardName || "").trim().toLowerCase();
    const b = String(query || "").trim().toLowerCase();
    return a === b || a.startsWith(`${b} `) || a.startsWith(`${b}-`);
  }

  function displayNumber(card) {
    if (card.printedTotal) return `${card.number}/${card.printedTotal}`;
    return card.number;
  }

  function tcgdexImage(image) {
    if (!image) return "";
    return image.endsWith(".webp") || image.endsWith(".png") ? image : `${image}/high.webp`;
  }

  async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Lookup failed (${response.status})`);
    }
    return response.json();
  }

  async function lookupWithTcgdex(name, parsed) {
    const list = await fetchJson(`${TCGDEX}/cards?name=${encodeURIComponent(name)}`);
    if (!Array.isArray(list)) return [];

    const candidates = list.filter(
      (card) =>
        namesMatch(card.name, name) &&
        normalizeLocalId(card.localId) === normalizeLocalId(parsed.localId)
    );

    const detailed = await Promise.all(
      candidates.slice(0, 24).map(async (card) => {
        try {
          const detail = await fetchJson(`${TCGDEX}/cards/${encodeURIComponent(card.id)}`);
          return {
            id: detail.id,
            name: detail.name,
            number: detail.localId || card.localId,
            printedTotal: detail.set?.cardCount?.official || null,
            setName: detail.set?.name || "Unknown set",
            setId: detail.set?.id || "",
            imageUrl: tcgdexImage(detail.image || card.image),
            source: "tcgdex",
          };
        } catch {
          return {
            id: card.id,
            name: card.name,
            number: card.localId,
            printedTotal: null,
            setName: "Unknown set",
            setId: "",
            imageUrl: tcgdexImage(card.image),
            source: "tcgdex",
          };
        }
      })
    );

    if (parsed.printedTotal) {
      const bySetSize = detailed.filter((card) => card.printedTotal === parsed.printedTotal);
      if (bySetSize.length) return bySetSize;
    }
    return detailed;
  }

  async function lookupWithCarddex(name, parsed) {
    const numberValue = String(parsed.localId).replace(/^0+(?=\d)/, "");
    const query = `name:"${name.replace(/"/g, "")}" number:${numberValue}`;
    const payload = await fetchJson(
      `${CARDDEX}/cards?q=${encodeURIComponent(query)}&pageSize=40`
    );
    const rows = Array.isArray(payload.data) ? payload.data : [];
    const mapped = rows
      .filter(
        (card) =>
          namesMatch(card.name, name) &&
          normalizeLocalId(card.number) === normalizeLocalId(parsed.localId)
      )
      .map((card) => ({
        id: card.id,
        name: card.name,
        number: card.number,
        printedTotal: card.set?.printedTotal || null,
        setName: card.set?.name || "Unknown set",
        setId: card.set?.id || "",
        imageUrl: card.images?.large || card.images?.small || "",
        source: "carddex",
      }));

    if (parsed.printedTotal) {
      const bySetSize = mapped.filter((card) => card.printedTotal === parsed.printedTotal);
      if (bySetSize.length) return bySetSize;
    }
    return mapped;
  }

  async function lookupCards(name, numberInput) {
    const parsed = parsePrintedNumber(numberInput);
    const errors = [];

    try {
      const tcgdex = await lookupWithTcgdex(name, parsed);
      if (tcgdex.length) return tcgdex;
    } catch (error) {
      errors.push(error);
    }

    try {
      const carddex = await lookupWithCarddex(name, parsed);
      if (carddex.length) return carddex;
    } catch (error) {
      errors.push(error);
    }

    if (errors.length === 2) {
      throw new Error("Card lookup is unavailable right now. Try again in a moment.");
    }
    return [];
  }

  function renderCollection() {
    const query = els.search.value.trim().toLowerCase();
    const visible = collection.filter((card) => {
      if (!query) return true;
      return [card.name, card.number, displayNumber(card), card.setName]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });

    els.count.textContent = `${collection.length} ${collection.length === 1 ? "card" : "cards"}`;
    els.grid.innerHTML = "";

    if (!collection.length) {
      els.empty.hidden = false;
      els.grid.hidden = true;
      return;
    }

    els.empty.hidden = true;
    els.grid.hidden = false;

    if (!visible.length) {
      els.grid.hidden = true;
      els.empty.hidden = false;
      els.empty.innerHTML = "<h2>No cards match that search</h2><p>Try a name, number, or set.</p>";
      return;
    }

    els.empty.innerHTML =
      "<h2>Your collection is empty</h2><p>Add a card with the camera, or look one up by name and number.</p>";

    visible.forEach((card) => {
      const item = document.createElement("li");
      item.className = "card-tile";
      item.innerHTML = `
        <img src="${escapeAttr(card.imageUrl)}" alt="${escapeAttr(card.name)} card" />
        <div class="card-meta">
          <h3>${escapeHtml(card.name)}</h3>
          <p>Number ${escapeHtml(displayNumber(card))}</p>
          <p>Set ${escapeHtml(card.setName)}</p>
          <button type="button" class="btn ghost remove" data-id="${escapeAttr(card.id)}">Remove card</button>
        </div>
      `;
      els.grid.appendChild(item);
    });
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/'/g, "&#39;");
  }

  function addCard(card) {
    const existing = collection.find((entry) => entry.id === card.id);
    if (existing) {
      existing.quantity = (existing.quantity || 1) + 1;
      saveCollection();
      renderCollection();
      showToast(`${card.name} is already in the collection. Quantity is now ${existing.quantity}.`);
      return;
    }

    collection.unshift({
      ...card,
      quantity: 1,
      addedAt: new Date().toISOString(),
    });
    saveCollection();
    renderCollection();
    showToast(`${card.name} added to the collection.`);
  }

  function renderResults(container, cards, photo) {
    container.hidden = false;
    if (!cards.length) {
      container.innerHTML =
        '<p class="status is-error">No card matched that name and number. Check the printing and try again.</p>';
      return;
    }

    const list = document.createElement("ul");
    list.className = "results-list";
    cards.forEach((card) => {
      const item = document.createElement("li");
      item.className = "result-tile";
      item.innerHTML = `
        <img src="${escapeAttr(card.imageUrl)}" alt="${escapeAttr(card.name)} official card image" />
        <div class="result-meta">
          <h3>${escapeHtml(card.name)}</h3>
          <p>Number ${escapeHtml(displayNumber(card))}</p>
          <p>Set ${escapeHtml(card.setName)}</p>
        </div>
        <button type="button" class="btn primary">Add to collection</button>
      `;
      item.querySelector("button").addEventListener("click", () => {
        addCard({ ...card, photoDataUrl: photo || "" });
        setView("collection");
      });
      list.appendChild(item);
    });
    container.innerHTML = "";
    container.appendChild(list);
  }

  async function runLookup(name, number, statusEl, resultsEl, photo) {
    const trimmedName = name.trim();
    const trimmedNumber = number.trim();
    if (!trimmedName || !trimmedNumber) {
      if (statusEl) {
        statusEl.textContent = "Enter both the name and the number printed on the card.";
        statusEl.className = "status is-error";
      }
      return;
    }

    if (statusEl) {
      statusEl.textContent = "Looking up the card…";
      statusEl.className = "status";
    }
    resultsEl.hidden = true;

    try {
      const cards = await lookupCards(trimmedName, trimmedNumber);
      if (statusEl) {
        statusEl.textContent = cards.length
          ? `${cards.length} matching ${cards.length === 1 ? "card" : "cards"} found.`
          : "";
        statusEl.className = cards.length ? "status is-ok" : "status";
      }
      renderResults(resultsEl, cards, photo);
    } catch (error) {
      if (statusEl) {
        statusEl.textContent = error.message || "Card lookup failed.";
        statusEl.className = "status is-error";
      } else {
        resultsEl.hidden = false;
        resultsEl.innerHTML = `<p class="status is-error">${escapeHtml(error.message || "Card lookup failed.")}</p>`;
      }
    }
  }

  function stopCamera() {
    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      mediaStream = null;
    }
    els.video.srcObject = null;
    els.captureBtn.disabled = true;
    if (!capturedPhoto) {
      els.cameraStatus.textContent = "Camera is off.";
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      els.cameraStatus.textContent = "This browser cannot open the camera.";
      return;
    }

    stopCamera();
    capturedPhoto = "";
    els.still.hidden = true;
    els.video.hidden = false;
    els.confirm.hidden = true;
    els.retakeBtn.hidden = true;
    els.cameraResults.hidden = true;
    els.cameraStatus.textContent = "Requesting camera…";

    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      els.video.srcObject = mediaStream;
      await els.video.play();
      els.captureBtn.disabled = false;
      els.cameraStatus.textContent = "Camera is on. Frame the card, then take a picture.";
    } catch (error) {
      els.cameraStatus.textContent =
        error && error.name === "NotAllowedError"
          ? "Camera permission was denied. Allow the camera, or add the card by name and number."
          : "The camera could not be started. Add the card by name and number instead.";
    }
  }

  function parseOcrText(text) {
    const raw = String(text || "");
    const cleaned = raw.replace(/[Oo]/g, "0").replace(/\s+/g, " ");
    const numberMatch =
      raw.match(/\b([A-Z]{0,5}\d{1,3}[A-Z]?)\s*[\/|]\s*(\d{1,3})\b/i) ||
      cleaned.match(/\b([A-Z]{0,5}\d{1,3}[A-Z]?)\s*[\/|]\s*(\d{1,3})\b/i) ||
      cleaned.match(/\b(\d{2,3})\s*[\/|]\s*(\d{2,3})\b/);

    const blocked = new Set([
      "basic",
      "stage",
      "charge",
      "punch",
      "search",
      "your",
      "deck",
      "for",
      "energy",
      "card",
      "and",
      "attach",
      "this",
      "pokemon",
      "pokémon",
      "then",
      "shuffle",
      "weakness",
      "resistance",
      "retreat",
      "illus",
      "trainer",
      "when",
      "angered",
      "immediately",
      "discharges",
      "stored",
      "pouches",
      "cheeks",
      "nintendo",
      "creatures",
      "game",
      "freak",
      "pika",
    ]);
    const tokens = raw.match(/[A-Za-z][A-Za-z.'\-]{2,}/g) || [];
    const name =
      tokens.find((token) => {
        const key = token.toLowerCase();
        return token[0] === token[0].toUpperCase() && !blocked.has(key);
      }) || "";

    return {
      name,
      number: numberMatch ? `${numberMatch[1]}/${numberMatch[2]}` : "",
      raw: text,
    };
  }

  function cropDataUrl(dataUrl, region) {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        const sx = Math.round(image.width * region.x);
        const sy = Math.round(image.height * region.y);
        const sw = Math.round(image.width * region.w);
        const sh = Math.round(image.height * region.h);
        canvas.width = sw * 2;
        canvas.height = sh * 2;
        const context = canvas.getContext("2d");
        context.imageSmoothingEnabled = true;
        context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };
      image.onerror = () => resolve(dataUrl);
      image.src = dataUrl;
    });
  }

  function looksLikeCardName(name) {
    return /^[A-Za-z][A-Za-z .'\-]{2,30}$/.test(name) && !/\d/.test(name);
  }

  async function identifyCapture(dataUrl) {
    els.identifyNote.textContent = "Reading the name and number from the photo…";
    els.cameraName.value = "";
    els.cameraNumber.value = "";

    if (!window.Tesseract) {
      els.identifyNote.textContent =
        "Automatic identification is unavailable. Confirm the card by name and number before saving.";
      return;
    }

    try {
      const full = await window.Tesseract.recognize(dataUrl, "eng");
      const parsed = parseOcrText(full?.data?.text || "");

      if (!parsed.number) {
        const numberCrops = [
          { x: 0.22, y: 0.68, w: 0.56, h: 0.3 },
          { x: 0.08, y: 0.74, w: 0.84, h: 0.26 },
          { x: 0.15, y: 0.5, w: 0.7, h: 0.5 },
        ];
        for (const region of numberCrops) {
          const cropped = await cropDataUrl(dataUrl, region);
          const cropResult = await window.Tesseract.recognize(cropped, "eng");
          const cropParsed = parseOcrText(cropResult?.data?.text || "");
          if (cropParsed.number) {
            parsed.number = cropParsed.number;
            break;
          }
        }
      }

      if (!looksLikeCardName(parsed.name)) {
        const topBand = await cropDataUrl(dataUrl, { x: 0.15, y: 0.0, w: 0.7, h: 0.28 });
        const top = await window.Tesseract.recognize(topBand, "eng");
        const topParsed = parseOcrText(top?.data?.text || "");
        if (looksLikeCardName(topParsed.name)) parsed.name = topParsed.name;
      }

      els.cameraName.value = looksLikeCardName(parsed.name) ? parsed.name : "";
      els.cameraNumber.value = parsed.number;

      if (looksLikeCardName(parsed.name) && parsed.number) {
        els.identifyNote.textContent =
          "A name and number were read from the photo. Confirm them, then look up the official card.";
        await runLookup(parsed.name, parsed.number, null, els.cameraResults, dataUrl);
      } else {
        els.identifyNote.textContent =
          "Automatic identification was unreliable. Check the photo and confirm the card by name and number before saving.";
      }
    } catch {
      els.identifyNote.textContent =
        "Automatic identification was unreliable. Check the photo and confirm the card by name and number before saving.";
    }
  }

  async function capturePhoto() {
    if (!mediaStream) return;
    const width = els.video.videoWidth || 1280;
    const height = els.video.videoHeight || 720;
    els.canvas.width = width;
    els.canvas.height = height;
    const context = els.canvas.getContext("2d");
    context.drawImage(els.video, 0, 0, width, height);
    capturedPhoto = els.canvas.toDataURL("image/jpeg", 0.92);

    els.still.src = capturedPhoto;
    els.still.hidden = false;
    els.video.hidden = true;
    els.captureBtn.disabled = true;
    els.retakeBtn.hidden = false;
    els.confirm.hidden = false;
    els.cameraStatus.textContent = "Photo captured.";
    stopCamera();
    await identifyCapture(capturedPhoto);
  }

  els.tabs.forEach((tab) => {
    tab.addEventListener("click", () => setView(tab.dataset.view));
  });

  els.search.addEventListener("input", renderCollection);

  els.grid.addEventListener("click", (event) => {
    const button = event.target.closest(".remove");
    if (!button) return;
    collection = collection.filter((card) => card.id !== button.dataset.id);
    saveCollection();
    renderCollection();
    showToast("Card removed from the collection.");
  });

  els.lookupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    runLookup(els.lookupName.value, els.lookupNumber.value, els.lookupStatus, els.lookupResults);
  });

  els.cameraForm.addEventListener("submit", (event) => {
    event.preventDefault();
    runLookup(els.cameraName.value, els.cameraNumber.value, null, els.cameraResults, capturedPhoto);
  });

  els.startBtn.addEventListener("click", startCamera);
  els.captureBtn.addEventListener("click", capturePhoto);
  els.retakeBtn.addEventListener("click", () => {
    capturedPhoto = "";
    startCamera();
  });

  window.addEventListener("beforeunload", stopCamera);

  renderCollection();
})();
