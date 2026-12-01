import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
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
});
