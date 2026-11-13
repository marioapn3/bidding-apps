import * as XLSX from "xlsx";

export async function GET() {
  const rows = [
    {
      No: 1,
      Unit: "12L Gas",
      Qty: 3,
      Manufacturer: "Pertamina Gas",
      "Serial Number": "",
      Model: "",
      Holder: "",
      "Used Price": 250000,
      Limit: "Yes",
      Placement: "store room under ladder",
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows, {
    header: [
      "No",
      "Unit",
      "Qty",
      "Manufacturer",
      "Serial Number",
      "Model",
      "Holder",
      "Used Price",
      "Limit",
      "Placement",
    ],
  });
  ws["!cols"] = [6, 30, 8, 22, 20, 20, 24, 18, 10, 40].map((wch) => ({ wch }));
  ws.H2.z = '"Rp "#,##0';
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Assets");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="asset-import-template.xlsx"',
    },
  });
}
