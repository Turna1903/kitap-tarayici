(function (global) {
  "use strict";

  function todaySlug() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function toTrUpper(str) {
    return String(str || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLocaleUpperCase("tr-TR");
  }

  function formatAuthorTitle(book) {
    const author = toTrUpper(book.author);
    const title = toTrUpper(book.title);
    if (author && title) return `${author};${title}`;
    return author || title || "";
  }

  function formatEdition(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    const m = s.match(/^(\d{1,4})\s*\.?\s*(?:bask[ıi]|bas[ıi]m|edition|ed\.?)?$/i);
    if (m) {
      return `${m[1]}.baskı`;
    }
    return s.replace(/\.\s+/g, ".").toLocaleLowerCase("tr-TR");
  }

  // Exact column layout:
  // A (0): ISBN
  // B (1): (boş)
  // C (2): Basım Yılı
  // D (3): YAZAR;KİTAP ADI
  // E (4): 1.baskı
  const HEADERS = ["ISBN", "", "Basım Yılı", "Yazar;Kitap Adı", "Baskı"];

  function buildAoA(books) {
    const dataRows = books.map((book) => [
      book.isbn ? String(book.isbn).trim() : "",
      "",
      book.year ? String(book.year).trim() : "",
      formatAuthorTitle(book),
      formatEdition(book.edition)
    ]);
    return [HEADERS, ...dataRows];
  }

  function exportToXlsx(books) {
    if (!books || books.length === 0) {
      throw new Error("Aktarılacak kitap bulunamadı.");
    }
    if (typeof global.XLSX === "undefined") {
      throw new Error("Excel kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edip CSV indirmeyi deneyebilirsiniz.");
    }

    const aoa = buildAoA(books);
    const worksheet = global.XLSX.utils.aoa_to_sheet(aoa);

    // Force Column A (ISBN) to text so Excel never converts 13-digit ISBNs to 9.78E+12
    const range = global.XLSX.utils.decode_range(worksheet["!ref"]);
    for (let r = 1; r <= range.e.r; r++) {
      const isbnAddr = global.XLSX.utils.encode_cell({ r, c: 0 });
      if (worksheet[isbnAddr] && worksheet[isbnAddr].v !== "") {
        worksheet[isbnAddr].t = "s";
        worksheet[isbnAddr].z = "@";
        worksheet[isbnAddr].v = String(worksheet[isbnAddr].v);
      }
    }

    worksheet["!cols"] = [
      { wch: 16 }, // A: ISBN
      { wch: 6 },  // B: Boş
      { wch: 12 }, // C: Basım Yılı
      { wch: 48 }, // D: YAZAR;KİTAP ADI
      { wch: 14 }  // E: Baskı
    ];

    const workbook = global.XLSX.utils.book_new();
    global.XLSX.utils.book_append_sheet(workbook, worksheet, "Kitaplar");

    const fileName = `kitap-listesi-${todaySlug()}.xlsx`;
    global.XLSX.writeFile(workbook, fileName);
    return fileName;
  }

  function csvCell(value) {
    const str = String(value ?? "");
    if (/[",\n\r;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportToCsv(books) {
    if (!books || books.length === 0) {
      throw new Error("Aktarılacak kitap bulunamadı.");
    }
    const aoa = buildAoA(books);
    const lines = aoa.map((row) => row.map(csvCell).join(";"));

    const bom = "\uFEFF";
    const blob = new Blob([bom + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const fileName = `kitap-listesi-${todaySlug()}.csv`;
    downloadBlob(blob, fileName);
    return fileName;
  }

  function exportToJson(books) {
    const blob = new Blob([JSON.stringify(books, null, 2)], { type: "application/json;charset=utf-8;" });
    const fileName = `kitap-yedek-${todaySlug()}.json`;
    downloadBlob(blob, fileName);
    return fileName;
  }

  const api = {
    formatAuthorTitle,
    formatEdition,
    buildAoA,
    exportToXlsx,
    exportToCsv,
    exportToJson
  };

  global.ExcelExport = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
