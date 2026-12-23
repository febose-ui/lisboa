import { describe, expect, it } from "vitest";
import { DISTRICTS, districtAt } from "./districts";
import { buildingDistrictStyle } from "../stubs/lisbon-style";
import { geoToLocal } from "./geo";

describe("districts", () => {
  it("names well-known places", () => {
    const at = (lat: number, lon: number) => districtAt(geoToLocal(lat, lon)).id;
    expect(at(38.7112, -9.1305)).toBe("alfama"); // Largo do Chafariz de Dentro area
    expect(at(38.7107, -9.1372)).toBe("baixa"); // Rua Augusta
    expect(at(38.6977, -9.2066)).toBe("belem"); // Jerónimos
    expect(at(38.7128, -9.1458)).toBe("bairro-alto");
    expect(at(38.686, -9.15)).toBe("almada"); // Cacilhas
  });

  it("tiles the old hill bairros more than the Pombaline Baixa", () => {
    const byId = new Map(DISTRICTS.map((d) => [d.id, d]));
    expect(byId.get("alfama")!.tiles).toBeGreaterThan(byId.get("baixa")!.tiles * 4);
    expect(byId.get("belem")!.whitewash).toBeGreaterThan(byId.get("baixa")!.whitewash);
  });

  it("assigns the facade the same style used by its district", () => {
    for (const { id, centre, tiles, whitewash } of DISTRICTS) {
      const { x, z } = centre;
      expect(
        buildingDistrictStyle({
          id,
          tags: {},
          footprint: {
            outer: [
              { x: x - 1, z },
              { x: x + 1, z },
              { x, z: z + 1 },
            ],
            holes: [],
          },
        }),
      ).toEqual([tiles, whitewash]);
    }
  });
});

describe("riverfront districts", () => {
  it("keeps Almada south of the Tagus and names the Lisbon waterfront", () => {
    // Points sampled on the recorded Baixa → Belém drive along Av. 24 de Julho.
    expect(districtAt({ x: -1140, z: 114 }).id).not.toBe("almada");
    expect(districtAt({ x: -2332, z: 434 }).id).not.toBe("almada");
    expect(districtAt({ x: -4501, z: 1115 }).id).toBe("alcantara");
    expect(districtAt({ x: -985, z: 2150 }).id).toBe("almada"); // Cacilhas
  });
});
