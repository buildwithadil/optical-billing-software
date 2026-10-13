import { describe, expect, test } from "vitest";
import { mergeReportRows } from "./reports";

describe("report aggregation", () => {
  test("keeps payment and refund totals when a period has no active sale", () => {
    const rows = mergeReportRows(
      [],
      [{ shop_id: "shop-1", cash_received_paise: 1000, upi_received_paise: 2000, refunds_paise: 500, dues_collected_paise: 0 }],
      [],
      [{ shop_id: "shop-1", shop_name: "Main shop" }]
    );
    expect(rows).toEqual([{ shop_id: "shop-1", shop_name: "Main shop", sale_count: 0, total_billed_paise: 0, cash_received_paise: 1000, upi_received_paise: 2000, refunds_paise: 500, dues_collected_paise: 0, balance_due_paise: 0 }]);
  });
});
