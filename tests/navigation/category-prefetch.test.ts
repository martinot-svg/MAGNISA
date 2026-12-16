import { describe, expect, it } from "vitest";
import { collectCategoryPrefetchHrefs } from "@/components/app-workspace";

describe("category navigation prefetch", () => {
  it("collects only terminal destinations in navigation order", () => {
    const hrefs = collectCategoryPrefetchHrefs([
      {
        key: "finance",
        label: "Finance",
        href: "/finance",
        group: "Finance",
        children: [
          { key: "treasury", label: "Trésorerie", href: "/finance/treasury" },
          {
            key: "accounting",
            label: "Comptabilité",
            href: "/finance/accounting",
            children: [
              { key: "journals", label: "Journaux", href: "/finance/accounting/journals" },
            ],
          },
        ],
      },
      { key: "invoices", label: "Factures", href: "/invoices", group: "Finance" },
    ]);

    expect(hrefs).toEqual([
      "/finance/treasury",
      "/finance/accounting/journals",
      "/invoices",
    ]);
  });

  it("deduplicates destinations and respects the prefetch limit", () => {
    const hrefs = collectCategoryPrefetchHrefs([
      { key: "one", label: "Un", href: "/one", group: "Test" },
      { key: "one-copy", label: "Un bis", href: "/one", group: "Test" },
      { key: "two", label: "Deux", href: "/two", group: "Test" },
      { key: "three", label: "Trois", href: "/three", group: "Test" },
    ], 2);

    expect(hrefs).toEqual(["/one", "/two"]);
  });

  it("returns no destination for an empty category", () => {
    expect(collectCategoryPrefetchHrefs([])).toEqual([]);
  });
});
