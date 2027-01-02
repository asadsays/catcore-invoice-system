import assert from "node:assert/strict";
import { calculateInvoice as calc } from "./calculations.ts";
const base = {
  line_items: [
    { description: "Retainer", quantity: 1, rate: 25000 },
    { description: "Meta ads", quantity: 1, rate: 40000, card_tax_rate: 10 },
  ],
};
assert.equal(calc(base).total, 69000);
assert.equal(calc(base).cardTax, 4000);
assert.equal(calc({ ...base, tax_rate: 5 }).tax, 3250);
assert.equal(
  calc({ ...base, discount: 10, discount_mode: "percent", tax_rate: 5 }).total,
  65425,
);
assert.equal(calc({ ...base, discount: 1000 }).total, 68000);
assert.equal(
  calc({ line_items: [{ description: "Service", quantity: 1, rate: 60000 }] })
    .total,
  60000,
);
assert.throws(() => calc({ ...base, discount: 70000 }));
assert.throws(() => calc({ ...base, tax_rate: 101 }));
assert.throws(() =>
  calc({ line_items: [{ description: "bad", quantity: 1, rate: -1 }] }),
);
assert.throws(() =>
  calc({ line_items: [{ description: "bad", quantity: 1, rate: Infinity }] }),
);
console.log("10 calculation assertions passed");

const partial={description:"Monthly Retainer",quantity:1,rate:50000,billing:{mode:"prorata" as const,start_date:"2026-12-09",end_date:"2026-12-31"}};
const c=calc({line_items:[partial]});
assert.equal(c.total,37096.77);
assert.equal(c.items[0].display_quantity,"23/31");
assert.equal(c.items[0].rate,50000);
assert.equal(calc({line_items:[{...partial,billing:{mode:"monthly",start_date:"2027-01-01",end_date:"2027-01-31"}}]}).total,50000);
assert.equal(calc({line_items:[{...partial,quantity:99},{description:"One-off",quantity:1,rate:5000}]}).total,42096.77);
assert.equal(calc({line_items:[{...partial,billing:{mode:"prorata",start_date:"2028-02-29",end_date:"2028-02-29"}}]}).total,1724.14);
assert.throws(()=>calc({line_items:[{...partial,billing:{mode:"prorata",start_date:"2026-12-31",end_date:"2027-01-01"}}]}));
assert.throws(()=>calc({line_items:[{...partial,billing:{mode:"prorata",start_date:"2027-02-30",end_date:"2027-02-30"}}]}));
assert.throws(()=>calc({line_items:[{...partial,billing:{mode:"monthly",start_date:"2026-12-09",end_date:"2026-12-31"}}]}));
console.log("Pro-rata, full month, leap year and validation tests passed.");
