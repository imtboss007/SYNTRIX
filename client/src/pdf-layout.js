export function groupPdfTextItems(items) {
  const positioned = items.filter(item => String(item.str || "").trim() && Array.isArray(item.transform));
  const rows = [];
  for (const item of positioned) {
    const x = Number(item.transform[4] || 0);
    const y = Number(item.transform[5] || 0);
    const height = Math.abs(Number(item.height || item.transform[3] || 10));
    let row = rows.find(candidate => Math.abs(candidate.y - y) <= Math.max(1.8, Math.min(3.2, height * 0.28)));
    if (!row) {
      row = { y, items: [] };
      rows.push(row);
    }
    row.items.push({ item, x, right: x + Math.max(0, Number(item.width || 0)) });
  }
  return rows.sort((a,b) => b.y-a.y).map(row => {
    const positionedItems = row.items.sort((a,b) => a.x-b.x);
    const cells = [];
    const cellXs = [];
    let current = null;
    let previousRight = null;
    for (const entry of positionedItems) {
      const raw = String(entry.item.str || "").trim();
      if (!raw) continue;
      const gap = previousRight === null ? 0 : entry.x-previousRight;
      if (!current || gap > 14) {
        current = raw;
        cells.push(current);
        cellXs.push(entry.x);
      } else {
        current += (gap > 3 ? " " : "") + raw;
        cells[cells.length-1] = current;
      }
      previousRight = Math.max(entry.right, entry.x + raw.length * 3.4);
    }
    const cleanCells = cells.map(value=>value.replace(/\s+/g," ").trim()).filter(Boolean);
    return {
      y:row.y,
      cells:cleanCells,
      cellXs,
      text:cleanCells.join("    ")
    };
  }).filter(row=>row.text);
}
