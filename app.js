(() => {
  const STORAGE_KEY = "pokemon-card-collection-v1";
  const TCGDEX = "https://api.tcgdex.net/v2/en";
  const CARDDEX = "https://api.carddex.dev/compat/pokemontcg/v2";
  const METAL_CARDS_API =
    "https://bulbapedia.bulbagarden.net/w/api.php?action=parse&page=Metal_cards_(TCG)&prop=wikitext&format=json&origin=*";
  const FALLBACK_METAL_CARDS = [
    { name: "Charizard", localId: "4", printedTotal: 102, setName: "Base Set" },
    { name: "Pikachu", localId: "58", printedTotal: 102, setName: "Base Set" },
    { name: "Arceus V", localId: "122", printedTotal: 172, setName: "Brilliant Stars" },
    { name: "Arceus VSTAR", localId: "123", printedTotal: 172, setName: "Brilliant Stars" },
    { name: "Mew ex", localId: "205", printedTotal: 165, setName: "151" },
    { name: "Greninja ex", localId: "106", printedTotal: 167, setName: "Twilight Masquerade" },
  ];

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
    lookupSuggestions: document.getElementById("lookup-suggestions"),
    lookupSuggestStatus: document.getElementById("lookup-suggest-status"),
    lookupSuggestList: document.getElementById("lookup-suggest-list"),
    detail: document.getElementById("card-detail"),
    detailClose: document.getElementById("detail-close"),
    detailImage: document.getElementById("detail-image"),
    detailName: document.getElementById("detail-name"),
    detailStatus: document.getElementById("detail-status"),
    detailFields: document.getElementById("detail-fields"),
    toast: document.getElementById("toast"),
  };

  let collection = loadCollection();
  let mediaStream = null;
  let capturedPhoto = "";
  let toastTimer = 0;
  let suggestTimer = 0;
  let suggestRequest = 0;
  let suggestions = [];
  let activeSuggestion = -1;
  const SUGGEST_MIN_CHARS = 2;
  const SUGGEST_LIMIT = 12;
  let metalCardsPromise = null;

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
    if (name !== "lookup") hideSuggestions();
    if (name !== "collection") closeCardDetail();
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

  function titleCase(value) {
    return String(value || "")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function versionLabel(variant, rarity) {
    const size = String(variant?.size || "standard").toLowerCase();
    if (size === "jumbo") return "Jumbo";

    const parts = [];
    const type = String(variant?.type || "normal").toLowerCase();
    if (type === "normal") parts.push("Regular");
    else if (type === "reverse") parts.push("Reverse holo");
    else if (type === "holo") parts.push("Holo");
    else parts.push(titleCase(type));

    if (variant?.foil) parts.push(`${titleCase(variant.foil)} foil`);
    if (variant?.subtype) parts.push(titleCase(variant.subtype));
    if (Array.isArray(variant?.stamp) && variant.stamp.length) {
      parts.push(`${variant.stamp.map(titleCase).join(", ")} stamp`);
    }

    const rarityText = String(rarity || "");
    if (/metal/i.test(rarityText) && !parts.some((part) => /metal/i.test(part))) {
      parts.push("Metal");
    }

    return parts.join(" · ");
  }

  function versionKey(variant) {
    return [
      variant?.type || "normal",
      variant?.foil || "",
      variant?.subtype || "",
      variant?.size || "standard",
      Array.isArray(variant?.stamp) ? variant.stamp.join("+") : "",
    ].join("|");
  }

  function versionsFromTcgdex(detail) {
    const rarity = detail?.rarity || "";
    const detailed = Array.isArray(detail?.variants_detailed) ? detail.variants_detailed : [];
    const versions = detailed.map((variant) => ({
      key: versionKey(variant),
      label: versionLabel(variant, rarity),
    }));

    if (!versions.length && detail?.variants) {
      Object.entries(detail.variants).forEach(([type, present]) => {
        if (!present || type === "wPromo") return;
        const variant = { type: type === "firstEdition" ? "first-edition" : type };
        versions.push({
          key: versionKey(variant),
          label: versionLabel(variant, rarity),
        });
      });
    }

    if (/metal/i.test(rarity) && !versions.some((version) => /metal/i.test(version.label))) {
      versions.push({ key: "metal", label: "Metal" });
    }

    if (!versions.length) {
      versions.push({ key: "normal||standard|", label: /metal/i.test(rarity) ? "Metal" : "Regular" });
    }

    const seen = new Set();
    return versions.filter((version) => {
      if (seen.has(version.key)) return false;
      seen.add(version.key);
      return true;
    });
  }

  function versionsFromCarddex(card) {
    const prices = card?.tcgplayer?.prices || {};
    const labels = {
      normal: "Regular",
      holofoil: "Holo",
      reverseHolofoil: "Reverse holo",
      "1stEditionNormal": "Regular · First edition",
      "1stEditionHolofoil": "Holo · First edition",
      unlimited: "Regular · Unlimited",
      unlimitedHolofoil: "Holo · Unlimited",
    };
    const versions = Object.keys(prices).map((key) => ({
      key,
      label: labels[key] || titleCase(key),
    }));
    const rarity = card?.rarity || "";
    if (/metal/i.test(rarity) && !versions.some((version) => /metal/i.test(version.label))) {
      versions.push({ key: "metal", label: "Metal" });
    }
    if (!versions.length) {
      versions.push({ key: "normal", label: /metal/i.test(rarity) ? "Metal" : "Regular" });
    }
    return versions;
  }

  function extraFromTcgdex(detail) {
    return {
      rarity: detail?.rarity && detail.rarity !== "None" ? detail.rarity : "",
      hp: detail?.hp || "",
      types: Array.isArray(detail?.types) ? detail.types : [],
      illustrator: detail?.illustrator || "",
      category: detail?.category || "",
      stage: detail?.stage || "",
      retreat: detail?.retreat ?? "",
      description: detail?.description || "",
      attacks: Array.isArray(detail?.attacks)
        ? detail.attacks.map((attack) => ({
            name: attack.name || "",
            damage: attack.damage || "",
            effect: attack.effect || "",
          }))
        : [],
      weaknesses: Array.isArray(detail?.weaknesses)
        ? detail.weaknesses.map((item) => `${item.type || ""} ${item.value || ""}`.trim())
        : [],
      versions: versionsFromTcgdex(detail),
    };
  }

  function extraFromCarddex(card) {
    return {
      rarity: card?.rarity || "",
      hp: card?.hp || "",
      types: Array.isArray(card?.types) ? card.types : [],
      illustrator: card?.artist || "",
      category: card?.supertype || "",
      stage: Array.isArray(card?.subtypes) ? card.subtypes.join(", ") : "",
      retreat: card?.convertedRetreatCost ?? "",
      description: card?.flavorText || "",
      attacks: Array.isArray(card?.attacks)
        ? card.attacks.map((attack) => ({
            name: attack.name || "",
            damage: attack.damage || "",
            effect: attack.text || "",
          }))
        : [],
      weaknesses: Array.isArray(card?.weaknesses)
        ? card.weaknesses.map((item) => `${item.type || ""} ${item.value || ""}`.trim())
        : [],
      versions: versionsFromCarddex(card),
    };
  }

  function collectionId(card, version) {
    return `${card.cardId || card.id}::${version?.key || "normal"}`;
  }

  function parseMetalCardName(field) {
    const tcgId = String(field || "").match(/\{\{TCG ID\|[^|]+\|([^}|]+)\|/i);
    if (tcgId) return tcgId[1].trim();
    const titled = String(field || "").match(/\[\[([^|\]]+)/);
    if (titled) {
      return titled[1].replace(/\s*\([^)]*\)\s*$/, "").trim();
    }
    return String(field || "")
      .replace(/\{\{[^}]+\}\}/g, " ")
      .replace(/\[\[|\]\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseMetalCards(wikitext) {
    const cards = [];
    String(wikitext || "")
      .split("{{Setlist/nmentry|")
      .slice(1)
      .forEach((entry) => {
        const number = entry.match(/^(?:\{\{exp\|([^}]+)\}\}\s*)?(\d+)\s*\/\s*(\d+)\|/);
        if (!number) return;
        const rest = entry.slice(number[0].length);
        const tcgId = rest.match(/^\{\{TCG ID\|([^|]+)\|([^}|]+)\|/);
        cards.push({
          name: tcgId ? tcgId[2].trim() : parseMetalCardName(rest),
          localId: number[2],
          printedTotal: Number(number[3]),
          setName: number[1] || (tcgId ? tcgId[1] : ""),
        });
      });
    return cards.filter((card) => card.name && card.localId && card.printedTotal);
  }

  async function loadMetalCards() {
    if (!metalCardsPromise) {
      metalCardsPromise = (async () => {
        try {
          const payload = await fetchJson(METAL_CARDS_API);
          const parsed = parseMetalCards(payload?.parse?.wikitext?.["*"] || "");
          return parsed.length ? parsed : FALLBACK_METAL_CARDS;
        } catch {
          return FALLBACK_METAL_CARDS;
        }
      })();
    }
    return metalCardsPromise;
  }

  function metalNameMatches(cardName, metalName) {
    const card = String(cardName || "").trim().toLowerCase();
    const metal = String(metalName || "").trim().toLowerCase();
    if (!card || !metal) return false;
    return card === metal || card.startsWith(`${metal} `) || metal.startsWith(`${card} `);
  }

  function cardHasMetalVersion(card, metalCards) {
    return metalCards.some((metal) => {
      if (normalizeLocalId(card.number) !== normalizeLocalId(metal.localId)) return false;
      if (card.printedTotal && metal.printedTotal && Number(card.printedTotal) !== Number(metal.printedTotal)) {
        return false;
      }
      if (metal.setName && card.setName && !String(card.setName).toLowerCase().includes(metal.setName.toLowerCase()) &&
          !metal.setName.toLowerCase().includes(String(card.setName).toLowerCase())) {
        return false;
      }
      return metalNameMatches(card.name, metal.name);
    });
  }

  async function withMetalVersions(cards) {
    const metalCards = await loadMetalCards();
    return cards.map((card) => {
      const versions = card.versions?.length
        ? [...card.versions]
        : [{ key: "normal||standard|", label: "Regular" }];
      if (cardHasMetalVersion(card, metalCards) && !versions.some((version) => /metal/i.test(version.label))) {
        versions.push({ key: "metal", label: "Metal" });
      }
      return { ...card, versions };
    });
  }

  async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Lookup failed (${response.status})`);
    }
    return response.json();
  }

  async function mapPool(items, limit, mapper) {
    const results = new Array(items.length);
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await mapper(items[index], index);
      }
    }
    const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
    await Promise.all(workers);
    return results;
  }

  function sortLookupResults(cards, name) {
    const query = String(name || "").trim().toLowerCase();
    return [...cards].sort((a, b) => {
      const aExact = String(a.name || "").toLowerCase() === query ? 0 : 1;
      const bExact = String(b.name || "").toLowerCase() === query ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return (
        String(a.name || "").localeCompare(String(b.name || "")) ||
        String(a.setName || "").localeCompare(String(b.setName || "")) ||
        String(a.number || "").localeCompare(String(b.number || ""), undefined, { numeric: true })
      );
    });
  }

  async function tcgdexCardFromList(card) {
    try {
      const detail = await fetchJson(`${TCGDEX}/cards/${encodeURIComponent(card.id)}`);
      return {
        id: detail.id,
        cardId: detail.id,
        name: detail.name,
        number: detail.localId || card.localId,
        printedTotal: detail.set?.cardCount?.official || null,
        setName: detail.set?.name || "Unknown set",
        setId: detail.set?.id || "",
        imageUrl: tcgdexImage(detail.image || card.image),
        source: "tcgdex",
        ...extraFromTcgdex(detail),
      };
    } catch {
      return {
        id: card.id,
        cardId: card.id,
        name: card.name,
        number: card.localId,
        printedTotal: null,
        setName: "Unknown set",
        setId: "",
        imageUrl: tcgdexImage(card.image),
        source: "tcgdex",
        versions: [{ key: "normal||standard|", label: "Regular" }],
      };
    }
  }

  function carddexCardFromRow(card) {
    return {
      id: card.id,
      cardId: card.id,
      name: card.name,
      number: card.number,
      printedTotal: card.set?.printedTotal || null,
      setName: card.set?.name || "Unknown set",
      setId: card.set?.id || "",
      imageUrl: card.images?.large || card.images?.small || "",
      source: "carddex",
      ...extraFromCarddex(card),
    };
  }

  async function lookupWithTcgdex(name, parsed) {
    const list = await fetchJson(`${TCGDEX}/cards?name=${encodeURIComponent(name)}`);
    if (!Array.isArray(list)) return [];

    const nameOnly = !parsed.localId;
    const candidates = list.filter((card) => {
      if (!namesMatch(card.name, name)) return false;
      if (nameOnly) return true;
      return normalizeLocalId(card.localId) === normalizeLocalId(parsed.localId);
    });

    const limited = nameOnly ? candidates : candidates.slice(0, 24);
    const detailed = await mapPool(limited, nameOnly ? 10 : 8, tcgdexCardFromList);

    if (parsed.printedTotal) {
      const bySetSize = detailed.filter((card) => card.printedTotal === parsed.printedTotal);
      if (bySetSize.length) return sortLookupResults(bySetSize, name);
    }
    return sortLookupResults(detailed, name);
  }

  async function fetchCarddexPages(query, pageSize) {
    const rows = [];
    let page = 1;
    let totalCount = Infinity;
    while (rows.length < totalCount && page <= 20) {
      const payload = await fetchJson(
        `${CARDDEX}/cards?q=${encodeURIComponent(query)}&pageSize=${pageSize}&page=${page}`
      );
      const batch = Array.isArray(payload.data) ? payload.data : [];
      rows.push(...batch);
      totalCount = Number(payload.totalCount);
      if (!Number.isFinite(totalCount)) totalCount = rows.length;
      if (!batch.length) break;
      page += 1;
    }
    return rows;
  }

  async function lookupWithCarddex(name, parsed) {
    const nameOnly = !parsed.localId;
    const safeName = name.replace(/"/g, "");
    const query = nameOnly
      ? `name:"${safeName}"`
      : `name:"${safeName}" number:${String(parsed.localId).replace(/^0+(?=\d)/, "")}`;
    const rows = await fetchCarddexPages(query, nameOnly ? 250 : 40);
    const mapped = rows
      .filter((card) => {
        if (!namesMatch(card.name, name)) return false;
        if (nameOnly) return true;
        return normalizeLocalId(card.number) === normalizeLocalId(parsed.localId);
      })
      .map(carddexCardFromRow);

    if (parsed.printedTotal) {
      const bySetSize = mapped.filter((card) => card.printedTotal === parsed.printedTotal);
      if (bySetSize.length) return sortLookupResults(bySetSize, name);
    }
    return sortLookupResults(mapped, name);
  }

  function suggestionNumber(card) {
    if (card.printedTotal) return `${card.number}/${card.printedTotal}`;
    return card.number;
  }

  function rankSuggestions(cards, query) {
    const q = query.trim().toLowerCase();
    return [...cards].sort((a, b) => {
      const aName = String(a.name || "").toLowerCase();
      const bName = String(b.name || "").toLowerCase();
      const aStarts = aName.startsWith(q) ? 0 : 1;
      const bStarts = bName.startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      const aImage = a.imageUrl ? 0 : 1;
      const bImage = b.imageUrl ? 0 : 1;
      if (aImage !== bImage) return aImage - bImage;
      return aName.localeCompare(bName) || String(a.number).localeCompare(String(b.number));
    });
  }

  async function suggestWithTcgdex(query) {
    const list = await fetchJson(`${TCGDEX}/cards?name=${encodeURIComponent(query)}`);
    if (!Array.isArray(list)) return [];

    const q = query.trim().toLowerCase();
    const matched = list.filter((card) => String(card.name || "").toLowerCase().includes(q));
    const ranked = rankSuggestions(
      matched.map((card) => ({
        id: card.id,
        name: card.name,
        number: card.localId,
        printedTotal: null,
        setName: "",
        setId: "",
        imageUrl: tcgdexImage(card.image),
        source: "tcgdex",
      })),
      query
    );

    const withImages = ranked.filter((card) => card.imageUrl);
    const picked = (withImages.length ? withImages : ranked).slice(0, SUGGEST_LIMIT);

    return Promise.all(
      picked.map(async (card) => {
        try {
          const detail = await fetchJson(`${TCGDEX}/cards/${encodeURIComponent(card.id)}`);
          return {
            ...card,
            name: detail.name || card.name,
            number: detail.localId || card.number,
            printedTotal: detail.set?.cardCount?.official || null,
            setName: detail.set?.name || "",
            setId: detail.set?.id || "",
            imageUrl: tcgdexImage(detail.image) || card.imageUrl,
          };
        } catch {
          return card;
        }
      })
    );
  }

  async function suggestWithCarddex(query) {
    const safe = query.replace(/"/g, "").trim();
    const payload = await fetchJson(
      `${CARDDEX}/cards?q=${encodeURIComponent(`name:${safe}*`)}&pageSize=${SUGGEST_LIMIT}`
    );
    const rows = Array.isArray(payload.data) ? payload.data : [];
    const q = safe.toLowerCase();
    return rankSuggestions(
      rows
        .filter((card) => String(card.name || "").toLowerCase().includes(q))
        .map((card) => ({
          id: card.id,
          name: card.name,
          number: card.number,
          printedTotal: card.set?.printedTotal || null,
          setName: card.set?.name || "",
          setId: card.set?.id || "",
          imageUrl: card.images?.small || card.images?.large || "",
          source: "carddex",
        })),
      query
    ).slice(0, SUGGEST_LIMIT);
  }

  async function suggestCards(query) {
    const errors = [];
    try {
      const tcgdex = await suggestWithTcgdex(query);
      if (tcgdex.length) return tcgdex;
    } catch (error) {
      errors.push(error);
    }

    try {
      const carddex = await suggestWithCarddex(query);
      if (carddex.length) return carddex;
    } catch (error) {
      errors.push(error);
    }

    if (errors.length === 2) {
      throw new Error("Card suggestions are unavailable right now. Try again in a moment.");
    }
    return [];
  }

  function hideSuggestions() {
    suggestions = [];
    activeSuggestion = -1;
    els.lookupSuggestions.hidden = true;
    els.lookupSuggestList.innerHTML = "";
    els.lookupSuggestStatus.textContent = "";
    els.lookupName.setAttribute("aria-expanded", "false");
    els.lookupName.removeAttribute("aria-activedescendant");
  }

  function setActiveSuggestion(index) {
    const tiles = [...els.lookupSuggestList.querySelectorAll(".suggest-tile")];
    if (!tiles.length) {
      activeSuggestion = -1;
      els.lookupName.removeAttribute("aria-activedescendant");
      return;
    }

    activeSuggestion = (index + tiles.length) % tiles.length;
    tiles.forEach((tile, i) => {
      const active = i === activeSuggestion;
      tile.classList.toggle("is-active", active);
      tile.setAttribute("aria-selected", active ? "true" : "false");
    });
    const current = tiles[activeSuggestion];
    els.lookupName.setAttribute("aria-activedescendant", current.id);
    current.scrollIntoView({ block: "nearest" });
  }

  function renderSuggestions(cards, query) {
    suggestions = cards;
    activeSuggestion = -1;
    els.lookupSuggestions.hidden = false;
    els.lookupName.setAttribute("aria-expanded", "true");
    els.lookupSuggestList.innerHTML = "";
    els.lookupName.removeAttribute("aria-activedescendant");

    if (!cards.length) {
      els.lookupSuggestStatus.textContent = `No cards match “${query}”.`;
      els.lookupSuggestStatus.className = "status";
      return;
    }

    els.lookupSuggestStatus.textContent = `${cards.length} matching ${
      cards.length === 1 ? "card" : "cards"
    }. Choose one to fill the name and number.`;
    els.lookupSuggestStatus.className = "status is-ok";

    cards.forEach((card, index) => {
      const item = document.createElement("li");
      item.setAttribute("role", "presentation");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "suggest-tile";
      button.id = `lookup-suggest-${index}`;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", "false");
      const image = card.imageUrl
        ? `<img src="${escapeAttr(card.imageUrl)}" alt="${escapeAttr(card.name)} card" />`
        : `<span class="suggest-placeholder" aria-hidden="true"></span>`;
      button.innerHTML = `
        ${image}
        <div class="suggest-meta">
          <h3>${escapeHtml(card.name)}</h3>
          <p>Number ${escapeHtml(suggestionNumber(card))}</p>
        </div>
      `;
      button.addEventListener("click", () => chooseSuggestion(card));
      item.appendChild(button);
      els.lookupSuggestList.appendChild(item);
    });
  }

  async function enrichCard(card) {
    if (card.versions?.length && (card.rarity || card.hp || card.attacks?.length)) {
      const [withMetal] = await withMetalVersions([card]);
      return withMetal;
    }
    try {
      if (card.source === "carddex") {
        const detail = await fetchJson(`${CARDDEX}/cards/${encodeURIComponent(card.cardId || card.id)}`);
        const data = detail.data || detail;
        const [withMetal] = await withMetalVersions([{ ...card, ...extraFromCarddex(data) }]);
        return withMetal;
      }
      const detail = await fetchJson(`${TCGDEX}/cards/${encodeURIComponent(card.cardId || String(card.id).split("::")[0])}`);
      const [withMetal] = await withMetalVersions([
        {
          ...card,
          name: detail.name || card.name,
          number: detail.localId || card.number,
          printedTotal: detail.set?.cardCount?.official || card.printedTotal,
          setName: detail.set?.name || card.setName,
          imageUrl: tcgdexImage(detail.image) || card.imageUrl,
          source: "tcgdex",
          ...extraFromTcgdex(detail),
        },
      ]);
      return withMetal;
    } catch {
      const [withMetal] = await withMetalVersions([
        {
          ...card,
          versions: card.versions?.length ? card.versions : [{ key: "normal||standard|", label: "Regular" }],
        },
      ]);
      return withMetal;
    }
  }

  async function chooseSuggestion(card) {
    const number = suggestionNumber(card);
    els.lookupName.value = card.name;
    els.lookupNumber.value = number;
    hideSuggestions();
    els.lookupStatus.textContent = "Loading versions for the selected card…";
    els.lookupStatus.className = "status";
    const detailed = await enrichCard(card);
    const versionCount = detailed.versions?.length || 1;
    els.lookupStatus.textContent =
      versionCount > 1
        ? `${detailed.name} ${suggestionNumber(detailed)} selected. Choose the regular card or another version.`
        : `${detailed.name} ${suggestionNumber(detailed)} selected. Add it to the collection, or look up again.`;
    els.lookupStatus.className = "status is-ok";
    renderResults(els.lookupResults, [detailed]);
  }

  async function updateSuggestions() {
    const query = els.lookupName.value.trim();
    if (query.length < SUGGEST_MIN_CHARS) {
      hideSuggestions();
      return;
    }

    const requestId = ++suggestRequest;
    els.lookupSuggestions.hidden = false;
    els.lookupName.setAttribute("aria-expanded", "true");
    els.lookupSuggestStatus.textContent = "Looking up matching cards…";
    els.lookupSuggestStatus.className = "status";
    els.lookupSuggestList.innerHTML = "";

    try {
      const cards = await suggestCards(query);
      if (requestId !== suggestRequest) return;
      if (els.lookupName.value.trim() !== query) return;
      renderSuggestions(cards, query);
    } catch (error) {
      if (requestId !== suggestRequest) return;
      els.lookupSuggestions.hidden = false;
      els.lookupSuggestList.innerHTML = "";
      els.lookupSuggestStatus.textContent = error.message || "Card suggestions failed.";
      els.lookupSuggestStatus.className = "status is-error";
    }
  }

  function scheduleSuggestions() {
    clearTimeout(suggestTimer);
    suggestTimer = window.setTimeout(updateSuggestions, 220);
  }

  async function fillMissingImages(cards, name, parsed) {
    if (!cards.some((card) => !card.imageUrl)) return cards;
    try {
      const extras = await lookupWithCarddex(name, parsed);
      return cards.map((card) => {
        if (card.imageUrl) return card;
        const match = extras.find(
          (other) =>
            String(other.name || "").toLowerCase() === String(card.name || "").toLowerCase() &&
            normalizeLocalId(other.number) === normalizeLocalId(card.number) &&
            (!card.printedTotal ||
              !other.printedTotal ||
              Number(card.printedTotal) === Number(other.printedTotal))
        );
        return match?.imageUrl ? { ...card, imageUrl: match.imageUrl } : card;
      });
    } catch {
      return cards;
    }
  }

  async function lookupCards(name, numberInput) {
    const parsed = parsePrintedNumber(numberInput);
    const errors = [];

    try {
      const tcgdex = await lookupWithTcgdex(name, parsed);
      if (tcgdex.length) {
        const withImages = parsed.localId ? tcgdex : await fillMissingImages(tcgdex, name, parsed);
        return withMetalVersions(withImages);
      }
    } catch (error) {
      errors.push(error);
    }

    try {
      const carddex = await lookupWithCarddex(name, parsed);
      if (carddex.length) return withMetalVersions(carddex);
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
      item.tabIndex = 0;
      item.dataset.id = card.id;
      item.setAttribute("role", "button");
      item.setAttribute("aria-label", `Show more info for ${card.name}`);
      item.innerHTML = `
        <img src="${escapeAttr(card.imageUrl)}" alt="${escapeAttr(card.name)} card" />
        <div class="card-meta">
          <h3>${escapeHtml(card.name)}</h3>
          <p>Number ${escapeHtml(displayNumber(card))}</p>
          <p>Set ${escapeHtml(card.setName)}</p>
          ${card.versionLabel ? `<p>Version ${escapeHtml(card.versionLabel)}</p>` : ""}
          <p>Press for more info</p>
          <button type="button" class="btn ghost remove" data-id="${escapeAttr(card.id)}">Remove card</button>
        </div>
      `;
      els.grid.appendChild(item);
    });
  }

  function closeCardDetail() {
    els.detail.hidden = true;
    els.detailFields.innerHTML = "";
    els.detailStatus.textContent = "";
  }

  function detailRow(label, value) {
    if (value === "" || value == null || (Array.isArray(value) && !value.length)) return "";
    const text = Array.isArray(value) ? value.join(", ") : String(value);
    return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(text)}</dd></div>`;
  }

  function renderCardDetail(card) {
    els.detail.hidden = false;
    els.detailImage.src = card.imageUrl || "";
    els.detailImage.alt = `${card.name} card`;
    els.detailName.textContent = card.name;
    const attacks = (card.attacks || [])
      .map((attack) => {
        const damage = attack.damage ? ` ${attack.damage}` : "";
        const effect = attack.effect ? ` — ${attack.effect}` : "";
        return `${attack.name}${damage}${effect}`;
      })
      .filter(Boolean);
    els.detailFields.innerHTML = [
      detailRow("Number", displayNumber(card)),
      detailRow("Set", card.setName),
      detailRow("Version", card.versionLabel || "Regular"),
      detailRow("Quantity", card.quantity || 1),
      detailRow("Rarity", card.rarity),
      detailRow("Category", card.category),
      detailRow("Stage", card.stage),
      detailRow("HP", card.hp),
      detailRow("Type", card.types),
      detailRow("Retreat", card.retreat),
      detailRow("Weakness", card.weaknesses),
      detailRow("Illustrator", card.illustrator),
      detailRow("Attacks", attacks),
      detailRow("About", card.description),
      detailRow("Added", card.addedAt ? new Date(card.addedAt).toLocaleString() : ""),
    ].join("");
  }

  async function openCardDetail(cardId) {
    const card = collection.find((entry) => entry.id === cardId);
    if (!card) return;
    renderCardDetail(card);
    els.detailStatus.textContent = "Loading more card info…";
    els.detailStatus.className = "status";
    const detailed = await enrichCard(card);
    const merged = { ...card, ...detailed, id: card.id, quantity: card.quantity, addedAt: card.addedAt };
    const index = collection.findIndex((entry) => entry.id === card.id);
    if (index >= 0) {
      collection[index] = { ...collection[index], ...merged };
      saveCollection();
    }
    if (!els.detail.hidden && els.detailName.textContent === card.name) {
      renderCardDetail(merged);
      els.detailStatus.textContent = "";
    }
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

  function selectedVersion(item, card) {
    const checked = item.querySelector("input[name]:checked");
    const versions = card.versions?.length ? card.versions : [{ key: "normal||standard|", label: "Regular" }];
    return versions.find((version) => version.key === checked?.value) || versions[0];
  }

  function renderResults(container, cards, photo, options = {}) {
    container.hidden = false;
    if (!cards.length) {
      const emptyMessage = options.nameOnly
        ? "No card matched that name. Check the spelling and try again."
        : "No card matched that name and number. Check the printing and try again.";
      container.innerHTML = `<p class="status is-error">${emptyMessage}</p>`;
      return;
    }

    const confirm = Boolean(options.confirm);
    const list = document.createElement("ul");
    list.className = "results-list";
    cards.forEach((card, cardIndex) => {
      const versions = card.versions?.length ? card.versions : [{ key: "normal||standard|", label: "Regular" }];
      const group = `version-${container.id}-${cardIndex}`;
      const item = document.createElement("li");
      item.className = "result-tile";
      item.innerHTML = `
        ${
          card.imageUrl
            ? `<img src="${escapeAttr(card.imageUrl)}" alt="${escapeAttr(card.name)} official card image" />`
            : `<span class="result-placeholder" aria-hidden="true"></span>`
        }
        <div class="result-meta">
          <h3>${escapeHtml(card.name)}</h3>
          <p>Number ${escapeHtml(displayNumber(card))}</p>
          <p>Set ${escapeHtml(card.setName)}</p>
          ${card.rarity ? `<p>Rarity ${escapeHtml(card.rarity)}</p>` : ""}
          <div class="version-list" role="radiogroup" aria-label="Card versions">
            ${versions
              .map(
                (version, index) => `
              <label class="version-choice">
                <input type="radio" name="${escapeAttr(group)}" value="${escapeAttr(version.key)}" ${
                  index === 0 ? "checked" : ""
                } />
                ${escapeHtml(version.label)}
              </label>`
              )
              .join("")}
          </div>
        </div>
        <div class="result-actions">
          <button type="button" class="btn primary">${
            confirm ? "This is the right card" : "Add to collection"
          }</button>
        </div>
      `;
      item.querySelector("button").addEventListener("click", () => {
        const version = selectedVersion(item, card);
        addCard({
          ...card,
          id: collectionId(card, version),
          cardId: card.cardId || card.id,
          versionKey: version.key,
          versionLabel: version.label,
          photoDataUrl: photo || "",
        });
        setView("collection");
      });
      list.appendChild(item);
    });
    container.innerHTML = "";
    if (versionsHint(cards)) {
      const hint = document.createElement("p");
      hint.className = "status";
      hint.textContent = versionsHint(cards);
      container.appendChild(hint);
    }
    container.appendChild(list);
  }

  function versionsHint(cards) {
    const hasChoice = cards.some((card) => (card.versions || []).length > 1);
    return hasChoice
      ? "Choose the regular card or another version, including special versions when the card data has them."
      : "";
  }

  async function runLookup(name, number, statusEl, resultsEl, photo, options = {}) {
    const trimmedName = name.trim();
    const trimmedNumber = number.trim();
    const nameOnly = Boolean(options.allowNameOnly) && !trimmedNumber;
    if (!trimmedName || (!trimmedNumber && !nameOnly)) {
      if (statusEl) {
        statusEl.textContent = options.allowNameOnly
          ? "Enter the card name. The number is optional."
          : "Enter both the name and the number printed on the card.";
        statusEl.className = "status is-error";
      }
      return;
    }

    if (statusEl) {
      statusEl.textContent = nameOnly ? "Looking up matching cards…" : "Looking up the card…";
      statusEl.className = "status";
    }
    resultsEl.hidden = true;

    try {
      const cards = await lookupCards(trimmedName, trimmedNumber);
      if (statusEl) {
        if (!cards.length) {
          statusEl.textContent = "";
        } else if (nameOnly) {
          statusEl.textContent = `${cards.length} matching ${
            cards.length === 1 ? "card" : "cards"
          } found. Choose a card by its number, picture, and set, then choose a version if more than one is listed.`;
        } else {
          statusEl.textContent = `${cards.length} matching ${
            cards.length === 1 ? "card" : "cards"
          } found. Choose the regular card or another version when more than one is listed.`;
        }
        statusEl.className = cards.length ? "status is-ok" : "status";
      }
      renderResults(resultsEl, cards, photo, { ...options, nameOnly });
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

  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = dataUrl;
    });
  }

  async function findCardRegion(dataUrl) {
    try {
      const image = await loadImage(dataUrl);
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let minX = canvas.width;
      let minY = canvas.height;
      let maxX = 0;
      let maxY = 0;
      for (let y = 0; y < canvas.height; y += 2) {
        for (let x = 0; x < canvas.width; x += 2) {
          const index = (y * canvas.width + x) * 4;
          if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 90) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX - minX < canvas.width * 0.2 || maxY - minY < canvas.height * 0.2) {
        return { x: 0, y: 0, w: 1, h: 1 };
      }
      const padX = Math.round((maxX - minX) * 0.02);
      const padY = Math.round((maxY - minY) * 0.02);
      minX = Math.max(0, minX - padX);
      minY = Math.max(0, minY - padY);
      maxX = Math.min(canvas.width - 1, maxX + padX);
      maxY = Math.min(canvas.height - 1, maxY + padY);
      return {
        x: minX / canvas.width,
        y: minY / canvas.height,
        w: (maxX - minX) / canvas.width,
        h: (maxY - minY) / canvas.height,
      };
    } catch {
      return { x: 0, y: 0, w: 1, h: 1 };
    }
  }

  function regionInside(card, local) {
    return {
      x: card.x + card.w * local.x,
      y: card.y + card.h * local.y,
      w: card.w * local.w,
      h: card.h * local.h,
    };
  }

  async function recognizeRegion(dataUrl, region) {
    const cropped = await cropDataUrl(dataUrl, region);
    const result = await window.Tesseract.recognize(cropped, "eng");
    return parseOcrText(result?.data?.text || "");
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
      const card = await findCardRegion(dataUrl);
      const full = await window.Tesseract.recognize(dataUrl, "eng");
      const parsed = parseOcrText(full?.data?.text || "");

      const nameCrops = [
        regionInside(card, { x: 0.12, y: 0.02, w: 0.62, h: 0.12 }),
        regionInside(card, { x: 0.08, y: 0.0, w: 0.7, h: 0.16 }),
      ];
      for (const region of nameCrops) {
        const topParsed = await recognizeRegion(dataUrl, region);
        if (looksLikeCardName(topParsed.name)) {
          parsed.name = topParsed.name;
          break;
        }
      }

      if (!parsed.number) {
        const numberCrops = [
          regionInside(card, { x: 0.08, y: 0.86, w: 0.5, h: 0.12 }),
          regionInside(card, { x: 0.18, y: 0.7, w: 0.64, h: 0.28 }),
          { x: 0.22, y: 0.68, w: 0.56, h: 0.3 },
        ];
        for (const region of numberCrops) {
          const cropParsed = await recognizeRegion(dataUrl, region);
          if (cropParsed.number) {
            parsed.number = cropParsed.number;
            break;
          }
        }
      }

      els.cameraName.value = looksLikeCardName(parsed.name) ? parsed.name : "";
      els.cameraNumber.value = parsed.number;

      if (looksLikeCardName(parsed.name) && parsed.number) {
        els.identifyNote.textContent =
          "The name and number were read from the photo. Searching for the card…";
        await runLookup(parsed.name, parsed.number, null, els.cameraResults, dataUrl, { confirm: true });
        if (!els.cameraResults.hidden && els.cameraResults.querySelector(".result-tile")) {
          els.identifyNote.textContent =
            "Confirm this is the right card, choose a version if more than one is listed, or retake the picture.";
        } else {
          els.identifyNote.textContent =
            "The photo was read, but no matching card was found. Correct the name and number, search again, or retake the picture.";
        }
      } else {
        els.identifyNote.textContent =
          "Automatic identification was unreliable. Correct the name and number, search again, or retake the picture.";
      }
    } catch {
      els.identifyNote.textContent =
        "Automatic identification was unreliable. Correct the name and number, search again, or retake the picture.";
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
    if (button) {
      collection = collection.filter((card) => card.id !== button.dataset.id);
      saveCollection();
      renderCollection();
      showToast("Card removed from the collection.");
      return;
    }
    const tile = event.target.closest(".card-tile");
    if (tile) openCardDetail(tile.dataset.id);
  });

  els.grid.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const tile = event.target.closest(".card-tile");
    if (!tile || event.target.closest(".remove")) return;
    event.preventDefault();
    openCardDetail(tile.dataset.id);
  });

  els.detailClose.addEventListener("click", closeCardDetail);
  els.detail.addEventListener("click", (event) => {
    if (event.target === els.detail) closeCardDetail();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !els.detail.hidden) closeCardDetail();
  });

  els.lookupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    hideSuggestions();
    runLookup(els.lookupName.value, els.lookupNumber.value, els.lookupStatus, els.lookupResults, "", {
      allowNameOnly: true,
    });
  });

  els.lookupName.addEventListener("input", scheduleSuggestions);

  els.lookupName.addEventListener("keydown", (event) => {
    if (els.lookupSuggestions.hidden) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSuggestion(activeSuggestion + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestion(activeSuggestion <= 0 ? suggestions.length - 1 : activeSuggestion - 1);
    } else if (event.key === "Enter" && activeSuggestion >= 0 && suggestions[activeSuggestion]) {
      event.preventDefault();
      chooseSuggestion(suggestions[activeSuggestion]);
    } else if (event.key === "Escape") {
      hideSuggestions();
    }
  });

  document.addEventListener("click", (event) => {
    if (els.lookupSuggestions.hidden) return;
    if (event.target.closest("#view-lookup .name-field") || event.target.closest("#lookup-suggestions")) {
      return;
    }
    hideSuggestions();
  });

  els.cameraForm.addEventListener("submit", (event) => {
    event.preventDefault();
    runLookup(els.cameraName.value, els.cameraNumber.value, null, els.cameraResults, capturedPhoto, {
      confirm: true,
    });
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
