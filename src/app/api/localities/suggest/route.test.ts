import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/localities/suggest", () => {
  it("requires a region before returning locality suggestions", async () => {
    const request = new NextRequest("http://localhost/api/localities/suggest?q=Ambahikily");
    const response = await GET(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ results: [], coverage: false });
  });

  it("lists communes before fokontany and GeoNames cities", async () => {
    const request = new NextRequest("http://localhost/api/localities/suggest?region=904");
    const response = await GET(request);
    const body = await response.json();
    const priorities = body.results.map((item: { type: "commune" | "fokontany" | "city" }) => ({
      commune: 0,
      fokontany: 1,
      city: 2,
    })[item.type]);

    expect(response.status).toBe(200);
    expect(priorities.length).toBeGreaterThan(0);
    expect(priorities).toEqual([...priorities].sort((a: number, b: number) => a - b));
    expect(body.results.some((item: { type: string }) => item.type === "commune")).toBe(true);
    expect(body.results.some((item: { type: string }) => item.type === "fokontany")).toBe(true);
  });

  it("preserves same-named localities when they belong to different districts", async () => {
    const request = new NextRequest("http://localhost/api/localities/suggest?region=904&q=Fiadanana");
    const response = await GET(request);
    const body = await response.json();
    const fiadanana = body.results.filter((item: { name: string }) => item.name === "Fiadanana");

    expect(response.status).toBe(200);
    const districts = new Set(fiadanana.map((item: { district: string }) => item.district));
    expect(districts.has("Ambohidratrimo")).toBe(true);
    expect(districts.has("Ankazobe")).toBe(true);
    expect(new Set(fiadanana.map((item: { ref: string }) => item.ref)).size).toBeGreaterThanOrEqual(2);
  });

  it("rejects an unknown Madagascar region code", async () => {
    const request = new NextRequest("http://localhost/api/localities/suggest?region=999&q=Fiadanana");
    const response = await GET(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ results: [], coverage: false });
  });
});
