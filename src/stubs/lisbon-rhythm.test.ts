import { describe, expect, it } from "vitest";
import { buskersPlay, pedestrianDemand } from "./lisbon-rhythm";

describe("Lisbon's street rhythm (R7 C9)", () => {
  it("fills Baixa at the rush hours and empties it at night", () => {
    expect(pedestrianDemand("baixa", 8.6)).toBeGreaterThan(pedestrianDemand("baixa", 11));
    expect(pedestrianDemand("baixa", 18.4)).toBeGreaterThan(pedestrianDemand("baixa", 15.5));
    expect(pedestrianDemand("baixa", 3)).toBeLessThan(8);
  });

  it("keeps Bairro Alto and Cais do Sodré busy after midnight", () => {
    expect(pedestrianDemand("bairro-alto", 0.5)).toBeGreaterThan(20);
    expect(pedestrianDemand("cais-do-sodre", 1)).toBeGreaterThan(pedestrianDemand("baixa", 1) * 2);
    expect(pedestrianDemand("bairro-alto", 0.5)).toBeGreaterThan(
      pedestrianDemand("bairro-alto", 7),
    );
    expect(pedestrianDemand("monsanto", 0.5)).toBeLessThan(6);
  });

  it("fills the Belém waterfront with visitors through the afternoon", () => {
    expect(pedestrianDemand("belem", 15)).toBeGreaterThan(20);
    expect(pedestrianDemand("belem", 15)).toBeGreaterThan(pedestrianDemand("belem", 3));
  });

  it("puts buskers out by day in Alfama and Baixa and in the evening in Bairro Alto", () => {
    expect(buskersPlay("alfama", 15)).toBe(true);
    expect(buskersPlay("baixa", 11)).toBe(true);
    expect(buskersPlay("baixa", 3)).toBe(false);
    expect(buskersPlay("bairro-alto", 15)).toBe(false);
    expect(buskersPlay("bairro-alto", 23)).toBe(true);
    expect(buskersPlay("belem", 15)).toBe(false);
  });
});
