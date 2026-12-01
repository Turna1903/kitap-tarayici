(function (global) {
  "use strict";

  const TURKISH_ORDINALS = {
    ilk: 1,
    birinci: 1,
    ikinci: 2,
    ucuncu: 3,
    "üçüncü": 3,
    dorduncu: 4,
    "dördüncü": 4,
    besinci: 5,
    "beşinci": 5,
    altinci: 6,
    "altıncı": 6,
    yedinci: 7,
    sekizinci: 8,
    dokuzuncu: 9,
    onuncu: 10,
    "on birinci": 11,
    "on ikinci": 12,
    "on üçüncü": 13,
    "on dördüncü": 14,
    "on beşinci": 15,
    "on altıncı": 16,
    "on yedinci": 17,
    "on sekizinci": 18,
    "on dokuzuncu": 19,
    yirminci: 20,
    otuzuncu: 30,
    "kırkıncı": 40,
    ellinci: 50,
    first: 1,
    second: 2,
    third: 3,
    fourth: 4,
    fifth: 5
  };

  function trLower(str) {
    return (str || "").toLocaleLowerCase("tr-TR");
  }

  function cleanIsbn(raw) {
    if (!raw) return "";
    return String(raw)
      .toUpperCase()
      .replace(/^ISBN(?:-1[03])?\s*:?\s*/i, "")
      .replace(/[^0-9X]/g, "");
  }

  function isValidIsbn10(code) {
    if (!/^\d{9}[\dX]$/.test(code)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      sum += (10 - i) * Number(code[i]);
    }
    const last = code[9] === "X" ? 10 : Number(code[9]);
    sum += last;
    return sum % 11 === 0;
  }

  function isValidIsbn13(code) {
    if (!/^\d{13}$/.test(code)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return check === Number(code[12]);
  }

  function isValidIsbn(raw) {
    const cleaned = cleanIsbn(raw);
    return isValidIsbn13(cleaned) || isValidIsbn10(cleaned);
  }

  function toIsbn13(raw) {
    const cleaned = cleanIsbn(raw);
    if (isValidIsbn13(cleaned)) return cleaned;
    if (!isValidIsbn10(cleaned)) return cleaned;
    const core = "978" + cleaned.slice(0, 9);
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return core + String(check);
  }

  function extractIsbnFromText(text) {
    if (!text) return "";

    // 1. Explicit ISBN label matches
    const explicitRegex = /ISBN(?:-1[03])?\s*[:.]?\s*([0-9X][0-9\-\s.]{8,19}[0-9X])/gi;
    let match;
    while ((match = explicitRegex.exec(text)) !== null) {
      const candidate = cleanIsbn(match[1]);
      if (isValidIsbn(candidate)) {
        return toIsbn13(candidate);
      }
    }

    // 2. Any 978/979 13-digit sequence with dashes/spaces
    const eanRegex = /(97[89][\s\-.]?(?:\d[\s\-.]?){10})/g;
    while ((match = eanRegex.exec(text)) !== null) {
      const candidate = cleanIsbn(match[1]);
      if (isValidIsbn13(candidate)) {
        return candidate;
      }
    }

    // 3. Fallback: first explicit 10/13-digit candidate even if OCR missed a check digit
    const looseMatch = text.match(/ISBN(?:-1[03])?\s*[:.]?\s*([0-9][0-9\-\s]{8,17}[0-9X])/i);
    if (looseMatch) {
      const cleaned = cleanIsbn(looseMatch[1]);
      if (cleaned.length === 13 || cleaned.length === 10) {
        return cleaned;
      }
    }

    return "";
  }

  function parseEdition(text) {
    if (!text) return "";

    // Numeric: "14. Baskı", "3. Basım", "12 Baskı", "2nd Edition"
    const numMatches = [...text.matchAll(/(\d{1,3})\s*\.?\s*(?:bask[ıi]|bas[ıi]m|edition|ed\.?)/gi)];
    if (numMatches.length > 0) {
      // Often copyright pages list "1. Baskı: 2010 ... 14. Baskı: 2024"; take the highest edition number
      let bestNum = 0;
      for (const m of numMatches) {
        const n = parseInt(m[1], 10);
        if (n > 0 && n <= 500 && n >= bestNum) {
          bestNum = n;
        }
      }
      if (bestNum > 0) {
        return `${bestNum}.baskı`;
      }
    }

    // Turkish ordinal words: "Birinci Baskı", "Üçüncü Basım", "İlk Baskı"
    const lower = trLower(text);
    const wordKeys = Object.keys(TURKISH_ORDINALS).sort((a, b) => b.length - a.length);
    for (const word of wordKeys) {
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\b${escaped}\\s+(bask[ıi]|bas[ıi]m|edition)\\b`, "i");
      const m = lower.match(re);
      if (m) {
        const num = TURKISH_ORDINALS[word];
        return `${num}.baskı`;
      }
    }

    return "";
  }

  function parseYear(text) {
    if (!text) return "";
    const maxYear = new Date().getFullYear() + 1;
    const isPlausible = (y) => y >= 1850 && y <= maxYear;

    // Priority 1: Years directly tied to edition / print / city / copyright lines
    const contextualYears = [];
    const ctxPatterns = [
      /(?:bask[ıi]|bas[ıi]m|yay[ıi]n|tarih|y[ıi]l[ıi]|istanbul|ankara|izmir|©)\s*[:,.\-]?\s*(?:[a-zçğıöşü]+\s+)?((?:19|20)\d{2})/gi,
      /((?:19|20)\d{2})\s*[,.\-]?\s*(?:bask[ıi]|bas[ıi]m)/gi
    ];

    for (const pattern of ctxPatterns) {
      let m;
      while ((m = pattern.exec(text)) !== null) {
        const y = parseInt(m[1], 10);
        if (isPlausible(y)) contextualYears.push(y);
      }
    }

    if (contextualYears.length > 0) {
      // On copyright pages with multiple reprints ("1. Baskı: 2015, 8. Baskı: 2023"), latest year is current edition
      return String(Math.max(...contextualYears));
    }

    // Priority 2: Standalone 4-digit years
    const allYears = [];
    const yearMatches = text.matchAll(/\b((?:19|20)\d{2})\b/g);
    for (const m of yearMatches) {
      const y = parseInt(m[1], 10);
      if (isPlausible(y)) allYears.push(y);
    }

    if (allYears.length > 0) {
      return String(Math.max(...allYears));
    }

    return "";
  }

  function parsePublisher(lines) {
    const pubKeyword = /(yay[ıi]nlar[ıi]|yay[ıi]nc[ıi]l[ıi]k|yay[ıi]nevi|kitabevi|kitapl[ıi][ğg][ıi]|bas[ıi]mevi|k[üu]lt[üu]r\s+yay[ıi]n|matbaac[ıi]l[ıi]k|press|publishing)/i;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.length > 90) continue;
      if (!pubKeyword.test(line)) continue;

      // Ignore legal boilerplate sentences unless we can isolate the publisher phrase
      if (/haklar[ıi]\s+sakl[ıi]d[ıi]r|izinsiz\s+[çc]o[ğg]alt[ıi]lamaz|t[üu]m\s+haklar/i.test(line)) {
        const sub = line.match(/([A-ZÇĞİÖŞÜ0-9][A-Za-zÇĞİÖŞÜçğıöşü0-9\s&.\-]{2,45}?(?:Yayınları|Yayıncılık|Yayınevi|Kitabevi))/i);
        if (sub) return sub[1].trim();
        continue;
      }

      // Clean prefix labels like "Yayınevi:" or "©"
      const cleaned = line
        .replace(/^(?:yayınevi|yayınlayan|publisher)\s*[:\-]\s*/i, "")
        .replace(/^©\s*\d{4}\s*,?\s*/i, "")
        .replace(/[,;:\-]+$/, "")
        .trim();

      if (cleaned.length >= 3 && cleaned.length <= 70) {
        return cleaned;
      }
    }
    return "";
  }

  function parsePages(text) {
    const m = text.match(/\b(\d{2,4})\s*(?:sayfa|s\.|pages|pp\.)\b/i);
    if (m) {
      const p = parseInt(m[1], 10);
      if (p >= 10 && p <= 5000) return String(p);
    }
    return "";
  }

  function parseAuthorAndTitle(lines) {
    let title = "";
    let author = "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (!title) {
        const tm = line.match(/^(?:kitap\s*ad[ıi]|eser(?:\s*ad[ıi])?|title)\s*[:\-]\s*(.+)$/i);
        if (tm) title = tm[1].trim();
      }

      if (!author) {
        const am = line.match(/^(?:yazar[ıi]?|yazan|author|haz[ıi]rlayan)\s*[:\-]\s*(.+)$/i);
        if (am) author = am[1].trim();
      }
    }

    // Heuristic for unlabelled copyright/cover lines:
    // Filter out technical/copyright metadata lines
    const ignorePattern = /^(?:isbn|bask[ıi]|bas[ıi]m|yay[ıi]n|edit[öo]r|[çc]evir|kapak|dizgi|matbaa|sertifika|adres|tel|faks|www\.|http|@|©|t[üu]m haklar|bu kitab[ıi]n|birinci|ikinci|\d+\s*\.)/i;
    const pubKeyword = /(yay[ıi]nlar[ıi]|yay[ıi]nc[ıi]l[ıi]k|yay[ıi]nevi|kitabevi|matbaa|a\.?[şs]\.?|ltd\.?)/i;

    const cleanCandidates = lines
      .map((l) => l.trim())
      .filter((l) => {
        if (l.length < 3 || l.length > 80) return false;
        if (ignorePattern.test(l) || pubKeyword.test(l)) return false;
        if (/^\d[\d\s\-.:/]+$/.test(l)) return false;
        return true;
      });

    if (!title && cleanCandidates.length > 0) {
      title = cleanCandidates[0];
    }
    if (!author && cleanCandidates.length > 1) {
      // Second meaningful line is frequently author (or vice versa, user can review)
      const second = cleanCandidates[1];
      if (second.split(/\s+/).length <= 5) {
        author = second;
      }
    }

    return { title, author };
  }

  function parseKunyeText(rawText) {
    const text = (rawText || "").replace(/\r/g, "");
    const lines = text
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    const isbn = extractIsbnFromText(text);
    const edition = parseEdition(text);
    const year = parseYear(text);
    const publisher = parsePublisher(lines);
    const pages = parsePages(text);
    const { title, author } = parseAuthorAndTitle(lines);

    return {
      isbn,
      title,
      author,
      edition,
      year,
      publisher,
      pages,
      rawText: text
    };
  }

  const api = {
    cleanIsbn,
    isValidIsbn10,
    isValidIsbn13,
    isValidIsbn,
    toIsbn13,
    extractIsbnFromText,
    parseEdition,
    parseYear,
    parsePublisher,
    parsePages,
    parseKunyeText
  };

  global.KunyeParser = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
