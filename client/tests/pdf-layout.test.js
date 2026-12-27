import test from "node:test";
import assert from "node:assert/strict";
import { groupPdfTextItems } from "../src/pdf-layout.js";

test("PDF text items are ordered into visual lines and preserve spaced table columns", () => {
  const items = [
    {str:"Description",transform:[1,0,0,10,150,700],width:75,height:10},
    {str:"Date",transform:[1,0,0,10,20,700],width:20,height:10},
    {str:"Withdrawal (Dr.)",transform:[1,0,0,10,330,700],width:90,height:10},
    {str:"UPI payment to merchant",transform:[1,0,0,10,150,680],width:110,height:10},
    {str:"14 Nov 2026",transform:[1,0,0,10,20,680],width:55,height:10},
    {str:"500.00",transform:[1,0,0,10,330,680],width:32,height:10}
  ];
  const rows=groupPdfTextItems(items);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].cells,["Date","Description","Withdrawal (Dr.)"]);
  assert.deepEqual(rows[1].cells,["14 Nov 2026","UPI payment to merchant","500.00"]);
  assert.match(rows[1].text,/14 Nov 2026\s+UPI payment to merchant\s+500.00/);
});

test("PDF extraction helper ignores empty and unpositioned text items", () => {
  const rows=groupPdfTextItems([
    {str:"",transform:[1,0,0,10,0,0],width:0,height:10},
    {str:"unpositioned"},
    {str:"Visible",transform:[1,0,0,10,10,500],width:30,height:10}
  ]);
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].cells,["Visible"]);
});
