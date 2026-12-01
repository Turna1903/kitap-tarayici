(function (global) {
  "use strict";

  async function fetchWithTimeout(url, timeoutMs = 7000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function extractYear(dateStr) {
    if (!dateStr) return "";
    const m = String(dateStr).match(/\b((?:19|20)\d{2})\b/);
    return m ? m[1] : "";
  }

  async function queryGoogleBooks(isbn) {
    const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}`;
    const data = await fetchWithTimeout(url);
    if (!data || !Array.isArray(data.items) || data.items.length === 0) {
      return null;
    }

    const info = data.items[0].volumeInfo || {};
    const title = [info.title, info.subtitle].filter(Boolean).join(" - ");
    return {
      title: title || "",
      author: Array.isArray(info.authors) ? info.authors.join(", ") : "",
      publisher: info.publisher || "",
      year: extractYear(info.publishedDate),
      pages: info.pageCount ? String(info.pageCount) : "",
      edition: "",
      source: "Google Books"
    };
  }

  async function queryOpenLibrary(isbn) {
    const key = `ISBN:${isbn}`;
    const url = `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`;
    const data = await fetchWithTimeout(url);
    const book = data && data[key];
    if (!book) return null;

    const authors = Array.isArray(book.authors)
      ? book.authors.map((a) => a.name).filter(Boolean).join(", ")
      : "";
    const publishers = Array.isArray(book.publishers)
      ? book.publishers.map((p) => p.name).filter(Boolean).join(", ")
      : "";

    return {
      title: book.title || "",
      author: authors,
      publisher: publishers,
      year: extractYear(book.publish_date),
      pages: book.number_of_pages ? String(book.number_of_pages) : "",
      edition: book.edition_name || "",
      source: "Open Library"
    };
  }

  async function lookupByIsbn(rawIsbn) {
    const parser = global.KunyeParser;
    const cleaned = parser ? parser.cleanIsbn(rawIsbn) : String(rawIsbn).replace(/[^0-9X]/gi, "");
    if (!cleaned) {
      return { found: false, error: "Geçerli bir ISBN girilmedi." };
    }

    const isbnCandidates = [cleaned];
    if (parser && cleaned.length === 10 && parser.isValidIsbn10(cleaned)) {
      const isbn13 = parser.toIsbn13(cleaned);
      if (isbn13 && isbn13 !== cleaned) isbnCandidates.push(isbn13);
    }

    const primaryIsbn = isbnCandidates[0];
    const [googleRes, openLibRes] = await Promise.allSettled([
      queryGoogleBooks(primaryIsbn),
      queryOpenLibrary(primaryIsbn)
    ]);

    let g = googleRes.status === "fulfilled" ? googleRes.value : null;
    let ol = openLibRes.status === "fulfilled" ? openLibRes.value : null;

    // Retry with ISBN-13 if ISBN-10 returned nothing
    if (!g && !ol && isbnCandidates[1]) {
      const [g2, ol2] = await Promise.allSettled([
        queryGoogleBooks(isbnCandidates[1]),
        queryOpenLibrary(isbnCandidates[1])
      ]);
      g = g2.status === "fulfilled" ? g2.value : null;
      ol = ol2.status === "fulfilled" ? ol2.value : null;
    }

    if (!g && !ol) {
      return {
        found: false,
        isbn: primaryIsbn,
        error: "Kitap çevrimiçi veritabanlarında bulunamadı. Künye OCR ile okutabilir veya elle girebilirsiniz."
      };
    }

    const sources = [];
    if (g) sources.push(g.source);
    if (ol) sources.push(ol.source);

    return {
      found: true,
      isbn: primaryIsbn,
      title: (g && g.title) || (ol && ol.title) || "",
      author: (g && g.author) || (ol && ol.author) || "",
      publisher: (g && g.publisher) || (ol && ol.publisher) || "",
      year: (g && g.year) || (ol && ol.year) || "",
      pages: (g && g.pages) || (ol && ol.pages) || "",
      edition: (ol && ol.edition) || (g && g.edition) || "",
      source: sources.join(" + ")
    };
  }

  global.BookApi = {
    lookupByIsbn
  };
})(typeof window !== "undefined" ? window : globalThis);
