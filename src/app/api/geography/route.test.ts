import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/geo/geonames-catalog", () => ({
  getGeoNamesRegions: (country: string) => country === "US"
    ? [{ code: "CA", name: "California" }]
    : [],
  getGeoNamesCities: (country: string) => country === "US"
    ? [{
        id: 5368361,
        name: "Los Angeles",
        admin1Code: "CA",
        admin1Name: "California",
        admin2Code: "037",
        population: 3898747,
        featureCode: "PPLA",
      }]
    : [],
}));

import { GET } from "./route";

describe("GET /api/geography", () => {
  it("does not claim region coverage when the country has no region catalogue", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=regions&country=ZZ");
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.results).toEqual([]);
    expect(body.coverage).toBe(false);
  });

  it("returns the complete registration region list for Madagascar", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=regions&country=MG");
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.results).toHaveLength(24);
    expect(body.coverage).toBe(true);
  });

  it("does not report city coverage when the region parameter is missing", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=cities&country=US");
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.results).toEqual([]);
    expect(body.coverage).toBe(false);
  });

  it("merges package-only states when the GeoNames region list is partial", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=regions&country=US");
    const response = await GET(request);
    const body = await response.json();
    const names = new Set(body.results.map((item: { name: string }) => item.name));

    expect(names.has("California")).toBe(true);
    expect(names.has("Alabama")).toBe(true);
    expect(body.coverage).toBe(true);
  });

  it("does not claim coverage for an unknown region even when the country has GeoNames cities", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=cities&country=US&region=Atlantis");
    const response = await GET(request);
    const body = await response.json();

    expect(body.results).toEqual([]);
    expect(body.coverage).toBe(false);
  });

  it("keeps city coverage true when a region has cities but the search term has no match", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=cities&country=US&region=CA&q=NoSuchCity");
    const response = await GET(request);
    const body = await response.json();

    expect(body.results).toEqual([]);
    expect(body.coverage).toBe(true);
  });

  it("returns GeoNames cities for a canonical region code", async () => {
    const request = new NextRequest("http://localhost/api/geography?kind=cities&country=US&region=CA&q=Los");
    const response = await GET(request);
    const body = await response.json();

    // The endpoint merges GeoNames with countrycitystatejson supplements.
    // Keep the canonical GeoNames record assertion without rejecting valid additions.
    expect(body.results).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ref: "geonames:5368361",
        name: "Los Angeles",
        district: "California",
      }),
    ]));
    expect(body.results.length).toBeGreaterThanOrEqual(1);
    expect(body.results.every((city: { name: string }) =>
      city.name.toLocaleLowerCase("en").includes("los")
    )).toBe(true);
    expect(body.coverage).toBe(true);
  });
});
