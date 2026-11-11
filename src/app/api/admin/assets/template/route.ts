import * as XLSX from "xlsx";

export async function GET() {
  const rows = [
    { No: 1, Unit: "Dining Table", Manufacturer: "Oakwood", "Serial Number": "SN-001", "Product ID": "P-001", Model: "DT-6", Holder: "Warehouse A", "Used Price": 1500000, Quantity: 1 },
  ];
  const ws = XLSX.utils.json_to_sheet(rows, { header: ["No", "Unit", "Manufacturer", "Serial Number", "Product ID", "Model", "Holder", "Used Price", "Quantity"] });
  ws["!cols"] = [6, 24, 22, 20, 18, 18, 24, 18, 12].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Assets");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="asset-import-template.xlsx"',
    },
  });
}
